import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { openWorkspace, atomic } from './db.mjs';
import { HttpError, validate, referenceId } from './domain.mjs';
import { cookieSettings, currentActor, signIn, signOut } from './auth.mjs';
import { collections, listRecords, saveRecord, updateRecord, changeStock, stockHistory, receive, getSettings, setSettings, requests, requestDetail, addRequest, requestAction } from './workspace.mjs';
import { maxFile, listFiles, addFile, download, fileState } from './files.mjs';
import { componentLibrary, projectRequirements, saveProjectRequirement, unlinkProjectRequirement, updateSpecification } from './components.mjs';
import { offersFor, planOffer, quoteOffer, saveOffer } from './offers.mjs';
import { listWorkshops, personal, workshopAccess, workshopStores } from './workshops.mjs';
import { previewImport, commitImport, undoImport, exportCsv } from './csv.mjs';
export { createAccount } from './auth.mjs';

const loopback = new Set(['localhost','127.0.0.1','[::1]']);
const jsonValue = z.record(z.string(), z.unknown());
const staticFiles = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function requestLimit() {
  const buckets = new Map();
  return (key, limit) => {
    const now = Date.now();
    if (buckets.size >= 1024) {
      for (const [id, bucket] of buckets) if (bucket.end <= now) buckets.delete(id);
      if (buckets.size >= 1024 && !buckets.has(key)) throw new HttpError(429, 'Request limit reached. Try again in a minute.');
    }
    const stored = buckets.get(key);
    const bucket = stored?.end > now ? stored : { end: now + 60_000, count: 0 };
    if (bucket.count >= limit) throw new HttpError(429, 'Request limit reached. Try again in a minute.');
    bucket.count += 1;
    buckets.set(key, bucket);
  };
}

function body(req, limit, type) {
  if (req.headers['content-type']?.split(';')[0].trim() !== type) return Promise.reject(new HttpError(415, 'Unsupported request content type.'));
  if (req.headers['content-encoding'] || Number(req.headers['content-length']) > limit) return Promise.reject(new HttpError(413, 'Request exceeds the size limit.'));
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        reject(new HttpError(413, 'Request exceeds the size limit.'));
        return;
      }
      chunks.push(chunk);
    });
    req.once('error', reject);
    req.once('aborted', () => reject(new HttpError(400, 'The upload was interrupted.')));
    req.once('end', () => resolveBody(Buffer.concat(chunks)));
  });
}

async function parseJson(req, limit) {
  const bytes = await body(req, limit, 'application/json');
  let value;
  try { value = JSON.parse(bytes.toString('utf8')); }
  catch { throw new HttpError(400, 'Send valid JSON.'); }
  return validate(jsonValue, value);
}

function serveStatic(req, res, path, directory) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method unavailable.');
  if (path !== '/' && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)) throw new HttpError(404, 'Page not found.');
  const name = path === '/' ? 'index.html' : path.slice(1);
  const type = mime[extname(name)];
  if (!type) throw new HttpError(404, 'File not found.');
  let data;
  try { data = readFileSync(join(directory, name)); }
  catch { throw new HttpError(path === '/' ? 503 : 404, path === '/' ? 'Build the frontend before starting MakerHub.' : 'File not found.'); }
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'");
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length,
    'Cache-Control': path === '/' ? 'no-store' : 'public, max-age=31536000, immutable' });
  res.end(req.method === 'HEAD' ? undefined : data);
}

export function createApp({ root, origin, directory = staticFiles, demo = false }) {
  let publicUrl = new URL(origin);
  if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password ||
      publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash || (publicUrl.protocol === 'http:' && !loopback.has(publicUrl.hostname))) {
    throw new Error('Configure an HTTPS origin or a loopback HTTP origin.');
  }
  const secure = publicUrl.protocol === 'https:';
  if (demo && (secure || !loopback.has(publicUrl.hostname))) throw new Error('Demo mode requires loopback HTTP.');
  const dataRoot = resolve(root);
  const registry = openWorkspace(dataRoot);
  const stores = workshopStores(registry,dataRoot);
  const throttle = requestLimit();
  let uploads = 0;

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (req.headers.host !== publicUrl.host || !req.url?.startsWith('/') || req.url.startsWith('//')) {
      throw new HttpError(421, 'Use the configured MakerHub address.');
    }
    const url = new URL(req.url, publicUrl);
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname, directory);
    const parts = url.pathname.slice(5).split('/');
    if (parts.length > 3 || parts.some(part => !/^[a-zA-Z0-9_-]+$/.test(part))) throw new HttpError(404, 'Endpoint not found.');
    const [kind, key, action] = parts;
    const method = req.method;
    if (!['GET','POST','PATCH','DELETE'].includes(method)) throw new HttpError(405, 'Method unavailable.');
    if (method !== 'GET') {
      if (req.headers.origin !== publicUrl.origin) throw new HttpError(403, 'This request did not originate in MakerHub.');
      throttle('write:' + req.socket.remoteAddress, 240);
    }
    if (kind === 'health' && !key && method === 'GET') {
      registry.prepare('SELECT 1').get();
      return json(res, 200, { ok: true, demo });
    }
    const cookie = cookieSettings(publicUrl.origin,secure);
    const account = currentActor(registry, req, cookie);
    function sessionView(account) {
      if (!account) return { actor:null,demo };
      return { actor:{ username:account.username,role:account.role },workspaces:listWorkshops(registry,account),demo };
    }
    if (kind === 'session' && !key) {
      if (method === 'GET') return json(res, 200, sessionView(account));
      if (method === 'POST') {
        throttle('login:' + req.socket.remoteAddress, 24);
        const input = await parseJson(req, 8192);
        const signed = atomic(registry, () => signIn(registry, req, res, cookie, input));
        const account = registry.prepare('SELECT id,username,role FROM accounts WHERE username=?').get(signed.username);
        return json(res, 200, sessionView(account));
      }
      if (method === 'DELETE') {
        signOut(registry, req, res, cookie);
        return json(res, 200, { actor: null, demo });
      }
    }
    if (!account) throw new HttpError(401, 'Sign in to continue.');
    function assertSession() {
      if (currentActor(registry, req, cookie)?.id !== account.id) throw new HttpError(401, 'Sign in to continue.');
    }
    if (kind === 'workspaces') {
      if (method === 'GET' && !key) return json(res, 200, listWorkshops(registry,account));
      if (method === 'GET' && action === 'members') return json(res, 200, stores.members(account,key));
      const input = await parseJson(req,8192);
      assertSession();
      if (method === 'POST' && !key) return json(res, 201, stores.create(account,input));
      if (method === 'PATCH' && key && !action) return json(res, 200, stores.update(account,key,input));
      if (method === 'POST' && action === 'members') return json(res, 200, stores.setMember(account,key,input));
      throw new HttpError(404,'Endpoint not found.');
    }
    const requested = url.searchParams.getAll('workspace');
    if (requested.length > 1) throw new HttpError(400, 'Choose one workspace.');
    const scope = workshopAccess(registry, account, requested[0] ?? personal);
    const { db, root: storageRoot } = stores.get(scope.id);
    const actor = { ...account,role:scope.role };
    function assertScope() {
      assertSession();
      if (workshopAccess(registry,account,scope.id).role !== scope.role) throw new HttpError(403, 'Workspace access changed. Reopen the workspace.');
    }
    if (actor.role !== 'owner' && !['requests','files'].includes(kind)) throw new HttpError(403, 'Owner access is required.');

    if (kind === 'files' && method === 'POST' && !key) {
      if (uploads >= 3) throw new HttpError(429, 'Three uploads are already in progress. Try again shortly.');
      uploads += 1;
      try {
        const bytes = await body(req, maxFile, 'application/octet-stream');
        assertScope();
        const target = url.searchParams.get('target');
        const targetId = url.searchParams.get('id');
        const name = url.searchParams.get('name');
        const result = addFile(db, storageRoot, actor, target, targetId, name, bytes);
        return json(res, result.status, result.value);
      } finally {
        uploads -= 1;
      }
    }
    const input = method === 'POST' || method === 'PATCH' ? await parseJson(req, kind === 'csv' ? 524288 : 65536) : {};
    if (method !== 'GET') assertScope();
    if (kind === 'files') {
      if (method === 'GET' && !key) return json(res, 200, listFiles(db, actor, url.searchParams.get('target'), url.searchParams.get('id')));
      const id = referenceId(key);
      if (method === 'GET' && !action) {
        const preview = url.searchParams.get('preview') === '1';
        const { file, bytes, type } = download(db, storageRoot, actor, id, preview);
        const disposition = preview ? 'inline' : "attachment; filename*=UTF-8''" + encodeURIComponent(file.name).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16));
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length, 'Content-Disposition': disposition });
        return res.end(bytes);
      }
      if (method === 'POST' && ['trash','restore'].includes(action)) return json(res, 200, fileState(db, actor, id, action === 'restore'));
    }
    if (kind === 'requests') {
      if (method === 'GET' && !key) return json(res, 200, requests(db, actor));
      if (method === 'POST' && !key && actor.role === 'friend') return json(res, 201, atomic(db, () => addRequest(db, actor, input)));
      if (key && method === 'GET' && !action) return json(res, 200, requestDetail(db, actor, referenceId(key)));
      if (key && action && method === 'POST') {
        const result = atomic(db, () => requestAction(db, actor, referenceId(key), action, input));
        return json(res, result.status, result.value);
      }
    }
    if (kind === 'component-specs' && !action) {
      if (method === 'GET' && !key) return json(res, 200, componentLibrary(db));
      if (method === 'PATCH' && key) return json(res, 200, updateSpecification(db,referenceId(key),input));
    }
    if (kind === 'projects' && key && action === 'requirements') {
      const project = referenceId(key);
      if (method === 'GET') return json(res, 200, projectRequirements(db,project));
      if (method === 'POST') return json(res, 200, atomic(db, () => saveProjectRequirement(db,project,input)));
      if (method === 'DELETE') return json(res, 200, unlinkProjectRequirement(db,project,referenceId(url.searchParams.get('spec'))));
    }
    if (kind === 'inventory' && key && action === 'offers') {
      const item = referenceId(key);
      if (method === 'GET') return json(res, 200, offersFor(db,item));
      if (method === 'POST') return json(res, 201, saveOffer(db,item,null,input));
    }
    if (kind === 'supplier-offers' && key) {
      const id = referenceId(key);
      if (method === 'PATCH' && !action) {
        const { itemId,...terms } = input;
        return json(res, 200, saveOffer(db,referenceId(itemId),id,terms));
      }
      if (method === 'POST' && action === 'quote') return json(res, 200, quoteOffer(db,id,input));
      if (method === 'POST' && action === 'plan') return json(res, 201, atomic(db, () => planOffer(db,id,input)));
    }
    if (collections.includes(kind)) {
      if (method === 'GET' && !key) return json(res, 200, listRecords(db, kind));
      if (method === 'POST' && !key) return json(res, 201, atomic(db, () => saveRecord(db, kind, input)));
      if (kind === 'purchases' && method === 'POST' && action === 'receive') return json(res, 200, atomic(db, () => receive(db, referenceId(key))));
      if (method === 'PATCH' && key && !action) return json(res, 200, updateRecord(db, kind, referenceId(key), input));
      if (kind === 'tasks' && method === 'GET' && key === 'export' && !action) {
        const tasks = listRecords(db, 'tasks').map(({ id, projectId, title, status, priority, deadline, scheduled, minutes, updatedAt }) =>
          ({ id, projectId, title, completed: status === 'Done', priority, deadline: deadline || null, scheduled: scheduled || null, durationMinutes: minutes, updatedAt, source: 'makerhub' }));
        res.setHeader('Content-Disposition', 'attachment; filename="makerhub-tasks.json"');
        return json(res, 200, { version: 1, tasks });
      }
    }
    if (kind === 'stock' && !key) {
      if (method === 'GET') return json(res, 200, stockHistory(db));
      if (method === 'POST') return json(res, 201, atomic(db, () => changeStock(db, input)));
    }
    if (kind === 'settings' && !key) {
      if (method === 'GET') return json(res, 200, getSettings(db));
      if (method === 'PATCH') return json(res, 200, setSettings(db, input));
    }
    if (kind === 'csv' && key && !action) {
      if (method === 'GET') {
        const csv = exportCsv(db, key);
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="makerhub-' + key + '.csv"' });
        return res.end(csv);
      }
      if (method === 'POST' && key === 'preview') return json(res, 200, previewImport(db, input));
      if (method === 'POST' && key === 'import') return json(res, 201, commitImport(db, input));
      if (method === 'POST' && key === 'undo') return json(res, 200, undoImport(db, referenceId(input.id)));
    }
    throw new HttpError(404, 'Endpoint not found.');
  }

  const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000, maxHeaderSize: 8192 }, (req, res) => {
    handle(req, res).catch(error => {
      if (res.headersSent || res.destroyed) return;
      if (error instanceof HttpError) return json(res, error.status, { error: error.message });
      console.error('MakerHub request failed', error.code ?? error.name);
      return json(res, 500, { error: 'MakerHub could not complete the operation.' });
    });
  });
  server.maxConnections = 60;
  return {
    db: registry,
    get origin() { return publicUrl.origin; },
    listen(port, host = '127.0.0.1') {
      if (demo && host !== '127.0.0.1') throw new Error('Demo mode binds to IPv4 loopback only.');
      return new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(port, host, () => {
          server.removeListener('error', fail);
          if (publicUrl.port === '0') {
            publicUrl = new URL(publicUrl);
            publicUrl.port = String(server.address().port);
          }
          done();
        });
      });
    },
    async close() {
      if (server.listening) await new Promise(done => server.close(done));
      stores.close();
      registry.close();
    },
  };
}
