import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { openWorkspace, atomic } from './db.mjs';
import { HttpError, validate, referenceId } from './domain.mjs';
import { accountSecurity } from './account-security.mjs';
import { appStreams } from './app-stream.mjs';
import { serverStatus } from './server-status.mjs';
import { ownerGoogle, ownerGoogleConfig } from './owner-google.mjs';
import { recoveryEmail, recoveryMailer } from './recovery-email.mjs';
import { notifications, requestNews } from './push.mjs';
import { cookieSettings, currentActor, signIn, signOut, createSession, tokenHash } from './auth.mjs';
import { collections, listRecords, saveRecord, updateRecord, changeStock, stockHistory, receive, splitPurchase, weighSpool, deleteProject, deleteRequest, usePrintFilament, getSettings, setSettings, requests, requestDetail, addRequest, requestAction, materialPlan } from './workspace.mjs';
import { dropBlobs, guestPhoto, maxFile, listFiles, addFile, download, fileState } from './files.mjs';
import { authProvider, createInvite, createRequesterFlow, inviteList, profile, requestAccount, requesterAuthConfig, revokeInvite } from './requester-auth.mjs';
import { addToPerson, checkPin, followRequest, forgetDevice, guestKey, myRequests, pinLinkKey, setPin } from './guest-people.mjs';
import { guestDetail, linkedWorkshop, listedGuest, renewTracking, requestLink, setRequestLink, submitGuest, trackedGuest, trackedWorkshop } from './guest.mjs';
import { arrivingRequests, clientKey, requestLimit, signInLock } from './limits.mjs';
import { listModels, modelById, saveModel } from './models.mjs';
import { setSpecificationPicture, componentLibrary, projectRequirements, saveProjectRequirement, unlinkProjectRequirement, updateSpecification } from './components.mjs';
import { compareOffers, offersFor, planOffer, quoteOffer, saveOffer } from './offers.mjs';
import { photoSearch } from './photo-search.mjs';
import { listWorkshops, personal, workshopAccess, workshopStores } from './workshops.mjs';
import { proposalSchema, purchaseQuote } from './purchase-analysis.mjs';
import { localOcr, startPurchaseWorker } from './purchase-ocr.mjs';
import { localVision } from './purchase-vision.mjs';
import { addEvidence, addRecording, approveReview, cancelReview, contextPackage, createReview, deleteReview, getEvidence,
  getRecording, getReview, listReviews, queueReview, rejectReview, removeEvidence, removeRecording, retentionDays, saveReview, saveTranscript,
  recordingLimit, screenshotLimit, setRetention } from './purchase-reviews.mjs';
import { previewImport, commitImport, undoImport, exportCsv } from './csv.mjs';
export { createAccount } from './auth.mjs';

// Names that end in .localhost always mean this computer.
const loopback = { has:name => ['localhost','127.0.0.1','[::1]'].includes(name) || name.endsWith('.localhost') };
const jsonValue = z.record(z.string(), z.unknown());
const staticFiles = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const homeScreen = ['/sw.js','/manifest.webmanifest','/requests.webmanifest','/icon-192.png','/icon-512.png','/icon-maskable.png','/apple-touch-icon.png'];

function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function body(req, limit, type, moved) {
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
      moved?.(req);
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

function serveStatic(req, res, path, directory, frames = []) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method unavailable.');
  const page = path === '/' || path === '/request' || path === '/request/';
  const fixed = homeScreen.includes(path);
  if (!page && !fixed && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(path)) throw new HttpError(404, 'Page not found.');
  const name = page ? 'index.html' : path.slice(1);
  const type = mime[extname(name)];
  if (!type) throw new HttpError(404, 'File not found.');
  let data;
  try { data = readFileSync(join(directory, name)); }
  catch { throw new HttpError(page ? 503 : 404, page ? 'Build the frontend before starting MakerHub.' : 'File not found.'); }
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'" + (frames.length ? '; frame-src ' + frames.join(' ') : ''));
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length,
    'Cache-Control': page ? 'no-store' : fixed ? 'no-cache' : 'public, max-age=31536000, immutable' });
  res.end(req.method === 'HEAD' ? undefined : data);
}

export function createApp({ root, origin, directory = staticFiles, demo = false, ocr = localOcr(), vision = localVision(), ocrInterval, visionRetryMs, requesterAuth = requesterAuthConfig(), google = demo ? null : ownerGoogleConfig(), mail = demo ? null : recoveryMailer(), push = demo ? null : fetch, photos = photoSearch(), trustProxy = false, backupDirectory = null, apps, patience = 30_000 }) {
  let publicUrl = new URL(origin);
  if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password ||
      publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash || (publicUrl.protocol === 'http:' && !loopback.has(publicUrl.hostname))) {
    throw new Error('Configure an HTTPS origin or a loopback HTTP origin.');
  }
  const secure = publicUrl.protocol === 'https:';
  if (demo && (secure || !loopback.has(publicUrl.hostname))) throw new Error('Demo mode requires loopback HTTP.');
  const portal = authProvider(requesterAuth,publicUrl);
  const dataRoot = resolve(root);
  const registry = openWorkspace(dataRoot);
  const requester = createRequesterFlow(portal,registry);
  const stores = workshopStores(registry,dataRoot);
  const worker = startPurchaseWorker(() => registry.prepare('SELECT id FROM workshops WHERE archived_at IS NULL ORDER BY id').all()
    .flatMap(({ id }) => {
      try { return [stores.get(id).db]; }
      catch { return []; }
    }),{ ocr,vision,interval:ocrInterval,visionRetryMs });
  const throttle = requestLimit();
  const arriving = arrivingRequests(patience);
  const signInAttempts = signInLock();
  const pinAttempts = signInLock(Date.now,'PINs');
  const security = accountSecurity(registry,() => publicUrl);
  const emailRecovery = recoveryEmail(registry,() => publicUrl,mail);
  const notices = notifications(registry,() => publicUrl,push);
  // Runs one side's action on a request, then tells the other side if it brought news.
  function watched(workshopId,db,id,task,byOwner = false) {
    const before = typeof id === 'string' ? requestNews(db,id) : undefined;
    const result = task();
    const after = requestNews(db,typeof id === 'string' ? id : result.id);
    if (byOwner) notices.tellFriend(workshopId,db,before,after);
    else notices.tellOwners(workshopId,before,after);
    return result;
  }
  const googleSignIn = ownerGoogle(registry,() => publicUrl,google,security.requireConfirmed);
  const streams = appStreams(registry,() => publicUrl,apps);
  let uploads = 0;
  let guestUploads = 0;

  // Each guest key is scoped to a form, a tracking link, a device list or a PIN sign-in.
  async function guest(req,res,url,step) {
    const address = clientKey(req,trustProxy);
    throttle('guest:' + address,120);
    const { method } = req;
    const key = req.headers['x-guest-key'];
    if (step === 'form' && method === 'GET') { const { id,name } = linkedWorkshop(registry,key);return json(res,200,{ workshop:name,workspace:id }); }
    if (step === 'requests' && method === 'POST') {
      linkedWorkshop(registry,key);
      throttle('guest-new:' + address,6);
      const input = await parseJson(req,65536);
      const workshop = linkedWorkshop(registry,key);
      const { db } = stores.get(workshop.id);
      return json(res,201,{ ...watched(workshop.id,db,input.clientRequestId,() => atomic(db,() => submitGuest(db,input))),workspace:workshop.id });
    }
    const scopes = url.searchParams.getAll('workspace');
    if (scopes.length > 1) throw new HttpError(400,'Choose one workspace.');
    const place = () => { const workshop = trackedWorkshop(registry,scopes[0] ?? personal);return { ...stores.get(workshop.id),workshop }; };
    const tokenFor = id => registry.prepare('SELECT token FROM guest_links WHERE workshop_id=?').get(id)?.token;
    if (step === 'sign-in' && method === 'POST') {
      throttle('guest-pin:' + address,10);
      const input = await parseJson(req,4096);
      const byUsername = key === undefined;
      const direct = pinLinkKey.safeParse(key).success;
      const workshop = byUsername || direct ? trackedWorkshop(registry,scopes[0] ?? personal) : linkedWorkshop(registry,key);
      const token = byUsername || direct ? tokenFor(workshop.id) : key;
      if (direct && !token) throw new HttpError(404,'This sign-in link is no longer active. Open My requests at /request.');
      const { db } = stores.get(workshop.id);
      const person = checkPin(db,input,pinAttempts,address,workshop.id,direct ? { key,token } : undefined);
      return json(res,200,{ ...atomic(db,() => addToPerson(db,person,token)),workshop:workshop.name,workspace:workshop.id });
    }
    // These use the key of a device, which opens only the requests on its own list.
    if (step === 'mine' && method === 'GET') { const { db,workshop } = place();return json(res,200,{ ...myRequests(db,key,tokenFor(workshop.id)),workshop:workshop.name }); }
    if (['follow','pin','forget'].includes(step) && method === 'POST') {
      throttle('guest-list:' + address,30);
      const input = await parseJson(req,4096);
      const { db,workshop } = place();
      if (step === 'forget') return json(res,200,atomic(db,() => forgetDevice(db,key)));
      const token = tokenFor(workshop.id);
      if (step === 'pin') return json(res,200,{ ...atomic(db,() => setPin(db,key,input,token)),workshop:workshop.name });
      if (!guestKey.safeParse(key).success) throw new HttpError(404,'This device could not be remembered.');
      const { requestId } = trackedGuest(db,input.trackingKey);
      const list = atomic(db,() => {
        if (!followRequest(db,key,requestId)) throw new HttpError(409,'This list is full. Use the tracking link to open this request.');
        return myRequests(db,key,token);
      });
      return json(res,200,{ ...list,workshop:workshop.name });
    }
    const alerts = /^notifications(?:-(off|test))?$/.exec(step);
    if (alerts && (method === 'POST' || (method === 'GET' && !alerts[1]))) {
      throttle('guest-alerts:' + address,30);
      const input = method === 'POST' ? await parseJson(req,8192) : undefined;
      const { db,workshop } = place();
      return json(res,200,await notices.guest(db,key,method === 'GET' ? 'state' : alerts[1] ?? 'on',input,workshop.id));
    }
    const listed = url.searchParams.get('request');
    const open = () => {
      const { workshop,...store } = place();
      return { ...store,workshop,actor:listed ? listedGuest(store.db,key,referenceId(listed)) : trackedGuest(store.db,key) };
    };
    const { db,root:storageRoot,workshop,actor } = open();
    if (step === 'request' && method === 'GET') return json(res,200,{ ...guestDetail(db,actor),workshop:workshop.name });
    if (step === 'photo' && method === 'GET') {
      const { bytes,type } = guestPhoto(db,storageRoot,actor,referenceId(url.searchParams.get('id')));
      res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");
      res.writeHead(200,{ 'Content-Type':type,'Content-Length':bytes.length });
      return res.end(bytes);
    }
    if (step === 'files' && method === 'POST') {
      if (guestUploads >= 2) throw new HttpError(429,'Other uploads are in progress. Try again shortly.');
      guestUploads += 1;
      try {
        const bytes = await body(req,maxFile,'application/octet-stream',arriving.moved);
        open();
        const { status,value } = addFile(db,storageRoot,actor,'requests',actor.requestId,url.searchParams.get('name'),bytes);
        return json(res,status,{ id:value.id,name:value.name,size:value.size });
      } finally { guestUploads -= 1; }
    }
    if (['message','submit','cancel','accept'].includes(step) && method === 'POST') {
      if (step === 'message') throttle('guest-message:' + address,10);
      const input = await parseJson(req,65536);
      open();
      const { status } = watched(workshop.id,db,actor.requestId,() => atomic(db,() => requestAction(db,actor,actor.requestId,step,input)));
      return json(res,status,{ ...guestDetail(db,actor),workshop:workshop.name });
    }
    throw new HttpError(404,'Endpoint not found.');
  }

  async function handle(req, res) {
    if (!arriving.begin(req,clientKey(req,trustProxy))) {
      res.setHeader('Connection','close');
      throw new HttpError(429,'Too many requests are still arriving. Try again shortly.');
    }
    const desktop = streams.match(req);
    if (desktop) return streams.handle(req,res,desktop,arriving.moved);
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
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname, directory, streams.origins());
    const parts = url.pathname.slice(5).split('/');
    if (parts.length > 3 || parts.some(part => !/^[a-zA-Z0-9_-]+$/.test(part))) throw new HttpError(404, 'Endpoint not found.');
    const [kind, key, action] = parts;
    const method = req.method;
    if (!['GET','POST','PATCH','DELETE'].includes(method)) throw new HttpError(405, 'Method unavailable.');
    if (method !== 'GET') {
      if (req.headers.origin !== publicUrl.origin) throw new HttpError(403, 'This request did not originate in MakerHub.');
      throttle('write:' + clientKey(req,trustProxy), 240);
    }
    if (kind === 'health' && !key && method === 'GET') {
      registry.prepare('SELECT 1').get();
      return json(res, 200, { ok: true, demo });
    }
    const cookie = cookieSettings(publicUrl.origin,secure);
    const account = currentActor(registry, req, cookie);
    function sessionView(account) {
      if (!account) return { actor:null,demo,requesterAuth:Boolean(portal),passkeys:security.offered(),google:googleSignIn.offered(),...(emailRecovery.available() && { emailRecovery:true }) };
      return { actor:{ username:account.username,role:account.role,...(account.requester ? { requester:true } : {}) },...(account.role === 'owner' && streams.available() && { applications:true }),...(notices.available() && { notifications:true }),workspaces:listWorkshops(registry,account),demo,requesterAuth:Boolean(portal),
        ...(!registry.prepare('SELECT 1 FROM tours_seen WHERE account_id=?').get(account.id) && { tour:true }) };
    }
    if (kind === 'google' && !action) {
      const visitor = clientKey(req,trustProxy);
      throttle('login:' + visitor,24);
      if (key === 'callback' && method === 'GET') {
        const location = await googleSignIn.callback(req,res,cookie,url.searchParams);
        res.writeHead(303,{ Location:location });
        return res.end();
      }
      if (key === 'finish' && method === 'POST') {
        await parseJson(req,8192);
        return json(res,200,googleSignIn.finish(req,res,cookie));
      }
      throw new HttpError(404,'Endpoint not found.');
    }
    if (kind === 'requester-auth' && !action) {
      if (!key && method === 'GET') {
        const status = portal ? await portal.options() : { configured:false,available:false,email:false,signup:false,google:false,apple:false };
        return json(res,200,status);
      }
      if (key === 'profile' && account && ['GET','PATCH'].includes(method)) {
        const changes = method === 'PATCH' ? await parseJson(req,8192) : undefined;
        if (currentActor(registry,req,cookie)?.id !== account.id) throw new HttpError(401,'Sign in to continue.');
        return json(res,200,profile(registry,account,changes));
      }
      const callback = '/api/requester-auth/callback';
      const oauthCookie = cookie.name+'_oauth';
      const flowCookie = (value,expires) => oauthCookie+'='+value+'; Path=/; Max-Age='+expires+'; HttpOnly; SameSite=Lax'+(secure ? '; Secure' : '');
      const finish = ({ verified,inviteHash,canEnrol }) => atomic(registry,() => {
        if (account || currentActor(registry,req,cookie)) throw new HttpError(409,'Sign out of MakerHub before changing accounts.');
        const selected = requestAccount(registry,verified,inviteHash,canEnrol);
        const header = createSession(registry,req,cookie,selected.account.id,verified.lifetime);
        return { ...selected,header };
      });
      function browserFlow() {
        const prefix = oauthCookie+'=';
        const values = (req.headers.cookie ?? '').split(';').map(value => value.trim()).filter(value => value.startsWith(prefix));
        return values.length === 1 ? values[0].slice(prefix.length) : undefined;
      }
      if (key === 'callback' && method === 'GET') {
        throttle('requester-auth:'+clientKey(req,trustProxy),24);
        try {
          if (account) throw new HttpError(401,'Sign-in expired.');
          const next = await requester.complete(browserFlow(),url.searchParams);
          res.writeHead(303,{ Location:'/#requester?resume=1','Set-Cookie':flowCookie(next,120) });
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          res.writeHead(303,{ Location:'/#requester?error=sign-in','Set-Cookie':flowCookie('',0) });
        }
        return res.end();
      }
      if (method === 'POST' && key) {
        throttle('requester-auth:'+clientKey(req,trustProxy),24);
        if (account) throw new HttpError(409,'Sign out of MakerHub before changing accounts.');
        const input = await parseJson(req,8192);
        const result = key === 'finish' ? requester.finish(browserFlow()) : await requester.submit(key,input,new URL(callback,publicUrl).href);
        if (result.verified) {
          const { account:member,workspace,header } = finish(result);
          res.setHeader('Set-Cookie',key === 'finish' ? [header,flowCookie('',0)] : header);
          return json(res,200,{ ...sessionView(member),workspace });
        }
        if (result.secret) res.setHeader('Set-Cookie',flowCookie(result.secret,600));
        return json(res,result.status,result.data);
      }
      throw new HttpError(404,'Requester action not found.');
    }
    if (kind === 'guest' && !action) return guest(req,res,url,key);
    // Wrong passwords and wrong recovery codes count together, so one cannot be used to get round the other's lockout.
    async function countGuesses(visitor,task) {
      signInAttempts.check(visitor);
      try {
        const result = await task();
        signInAttempts.passed(visitor);
        return result;
      } catch (error) {
        if (error.status === 401 || error.guess) signInAttempts.failed(visitor);
        throw error;
      }
    }
    if (kind === 'session' && key === 'tour' && !action && method === 'POST') {
      await parseJson(req,1024);
      const current = currentActor(registry,req,cookie);
      if (!current) throw new HttpError(401,'Sign in to continue.');
      registry.prepare('INSERT OR IGNORE INTO tours_seen VALUES (?)').run(current.id);
      return json(res,200,sessionView(current));
    }
    if (kind === 'session' && key && !action && method === 'POST') {
      const visitor = clientKey(req,trustProxy);
      throttle('login:' + visitor,24);
      const input = await parseJson(req,32_768);
      if (key === 'google') return json(res,200,googleSignIn.beginSignIn(req,res,cookie,input));
      if (key === 'passkey-options') return json(res,200,await security.signInOptions(res,cookie));
      if (key === 'passkey') return json(res,200,sessionView(await security.passkeySignIn(req,res,cookie,input)));
      if (key === 'recovery') return json(res,200,sessionView(await countGuesses(visitor,() => security.recover(req,res,cookie,input))));
      if (key === 'recovery-email') {
        emailRecovery.request(visitor,input);
        return json(res,202,{ accepted:true });
      }
      if (key === 'reset-email') {
        const result = emailRecovery.reset(input);
        streams.recheck();
        return json(res,200,result);
      }
      throw new HttpError(404,'Endpoint not found.');
    }
    if (kind === 'session' && !key) {
      if (method === 'GET') return json(res, 200, sessionView(account));
      if (method === 'POST') {
        const visitor = clientKey(req,trustProxy);
        throttle('login:' + visitor, 24);
        const input = await parseJson(req, 8192);
        const signed = await countGuesses(visitor,() => atomic(registry, () => signIn(registry, req, res, cookie, input)));
        const account = registry.prepare('SELECT id,username,role FROM accounts WHERE username=?').get(signed.username);
        return json(res, 200, sessionView(account));
      }
      if (method === 'DELETE') {
        signOut(registry, req, res, cookie);
        streams.recheck();
        return json(res,200,sessionView(null));
      }
    }
    if (!account) throw new HttpError(401, 'Sign in to continue.');
    function assertSession() {
      if (currentActor(registry, req, cookie)?.id !== account.id) throw new HttpError(401, 'Sign in to continue.');
    }
    // The desktops belong to this computer and not to a workspace, so only the owner's account can use them.
    if (kind === 'applications') {
      if (account.role !== 'owner') throw new HttpError(403,'Owner access is required.');
      if (method === 'GET' && !key) return json(res,200,streams.overview());
      if (method === 'GET' && key === 'shared' && !action) return json(res,200,streams.shared().list());
      if (method === 'GET' && key === 'download' && !action) {
        const bytes = streams.shared().read(url.searchParams.get('name'),64 * 1024 * 1024);
        res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");
        res.writeHead(200,{ 'Content-Type':'application/octet-stream','Content-Length':bytes.length,'Content-Disposition':'attachment' });
        return res.end(bytes);
      }
      if (method === 'POST' && key && action) {
        await parseJson(req,1024);
        assertSession();
        return json(res,200,streams.act(key,action,tokenHash(req,cookie)));
      }
      throw new HttpError(404,'Endpoint not found.');
    }
    if (kind === 'security') {
      if (account.requester) throw new HttpError(403,'Requester accounts manage sign-in with their own provider.');
      const overview = () => ({ ...security.overview(account),google:googleSignIn.overview(account),emailRecovery:emailRecovery.overview(account) });
      if (method === 'GET' && !key) return json(res,200,overview());
      if (method === 'DELETE' && key === 'passkey' && action) {
        security.removePasskey(req,cookie,account,action);
        return json(res,200,overview());
      }
      if (method === 'DELETE' && key === 'google' && !action) {
        googleSignIn.disconnect(req,cookie,account);
        return json(res,200,overview());
      }
      if (method === 'DELETE' && key === 'recovery-email' && !action) {
        security.requireConfirmed(req,cookie);
        emailRecovery.remove(account);
        return json(res,200,overview());
      }
      if (method !== 'POST' || !key || action) throw new HttpError(404,'Endpoint not found.');
      const visitor = clientKey(req,trustProxy);
      throttle('login:' + visitor,24);
      const input = await parseJson(req,32_768);
      assertSession();
      if (key === 'google') {
        const workspace = url.searchParams.get('workspace');
        if (workspace && workshopAccess(registry,account,workspace).role !== 'owner') throw new HttpError(403,'Workspace owner access is required.');
        return json(res,200,googleSignIn.beginLink(req,res,cookie,account,workspace));
      }
      if (key === 'confirm-options') return json(res,200,await security.confirmOptions(res,cookie,account));
      if (key === 'passkey-options') return json(res,200,await security.addOptions(req,res,cookie,account));
      if (key === 'recovery-codes') return json(res,201,{ codes:security.makeCodes(req,cookie,account),...overview() });
      if (key === 'recovery-email' || key === 'verify-recovery-email') {
        security.requireConfirmed(req,cookie);
        if (key === 'recovery-email') {
          await emailRecovery.startVerification(account,input);
          return json(res,202,{ sent:true });
        }
        emailRecovery.verify(account,input);
        return json(res,200,overview());
      }
      if (key === 'confirm') {
        const confirm = () => security.confirm(req,cookie,account,input);
        await (input.password === undefined ? confirm() : countGuesses(visitor,confirm));
      } else if (key === 'passkey') await security.addPasskey(req,cookie,account,input);
      else if (key === 'password') security.changePassword(req,cookie,account,input);
      else throw new HttpError(404,'Endpoint not found.');
      return json(res,key === 'passkey' ? 201 : 200,overview());
    }
    if (kind === 'notifications' && !action) {
      if (!notices.available()) throw new HttpError(404,'Notifications are unavailable here.');
      if (method === 'GET' && !key) return json(res,200,notices.overview(account));
      throttle('notifications:' + account.id,20);
      const input = await parseJson(req,8192);
      assertSession();
      if (method === 'POST' && !key) return json(res,200,notices.add(account,tokenHash(req,cookie),input));
      if (method === 'DELETE' && !key) return json(res,200,notices.remove(account,input));
      if (method === 'POST' && key === 'test') return json(res,200,await notices.test(account,input));
      throw new HttpError(404,'Endpoint not found.');
    }
    if (kind === 'workspaces') {
      if (method === 'GET' && !key) return json(res, 200, listWorkshops(registry,account));
      if (method === 'GET' && action === 'members') return json(res, 200, stores.members(account,key));
      if (method === 'GET' && action === 'guest-link') return json(res,200,requestLink(registry,account,key,publicUrl));
      if (action === 'invites' && key && portal && method === 'GET') return json(res,200,inviteList(registry,account,key));
      const input = await parseJson(req,8192);
      assertSession();
      if (method === 'POST' && action === 'guest-link') return json(res,200,setRequestLink(registry,account,key,input,publicUrl));
      if (action === 'invites' && key && portal) {
        if (method === 'POST') return json(res,201,createInvite(registry,account,key,input,publicUrl));
        if (method === 'PATCH') {
          revokeInvite(registry,account,key,input);
          return json(res,200,inviteList(registry,account,key));
        }
      }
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
    if (kind === 'server-status' && !key && method === 'GET') {
      if (account.role !== 'owner') throw new HttpError(403,'Server status is available to server owners.');
      return json(res,200,serverStatus(storageRoot,backupDirectory));
    }

    if (kind === 'purchase-reviews' && key && ['evidence','recording'].includes(action) && method === 'POST') {
      if (uploads >= 3) throw new HttpError(429, 'Three uploads are already in progress. Try again shortly.');
      uploads += 1;
      try {
        const bytes = await body(req,action === 'recording' ? recordingLimit : screenshotLimit,'application/octet-stream',arriving.moved);
        assertScope();
        const id = referenceId(key);
        const name = url.searchParams.get('name');
        const result = atomic(db,() => action === 'recording' ? addRecording(db,id,name,bytes)
          : addEvidence(db,id,name,bytes,url.searchParams.get('at'),url.searchParams.get('recording')));
        return json(res,result.duplicate ? 200 : 201,result.review);
      } finally { uploads -= 1; }
    }
    if (kind === 'files' && method === 'POST' && !key) {
      if (uploads >= 3) throw new HttpError(429, 'Three uploads are already in progress. Try again shortly.');
      uploads += 1;
      try {
        const bytes = await body(req, maxFile, 'application/octet-stream', arriving.moved);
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
    if (kind === 'purchase-reviews') {
      if (!key && method === 'GET') return json(res,200,listReviews(db));
      if (!key && method === 'POST') return json(res,201,atomic(db,() => createReview(db,input)));
      if (key === 'options' && !action) {
        if (method === 'GET') return json(res,200,{ ocr:worker.ocr,vision:worker.vision,days:retentionDays(db) });
        if (method === 'PATCH') return json(res,200,setRetention(db,input));
      }
      const id = referenceId(key);
      if (action === 'recording') {
        if (method === 'GET') {
          const file = getRecording(db,id);
          const name = encodeURIComponent(file.name).replace(/['()*]/g,char => '%' + char.charCodeAt(0).toString(16));
          res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");
          res.writeHead(200,{ 'Content-Type':file.type,'Content-Length':file.bytes.length,
            'Content-Disposition':"attachment; filename*=UTF-8''" + name });
          return res.end(file.bytes);
        }
        if (method === 'DELETE') return json(res,200,atomic(db,() => removeRecording(db,id)));
      }
      if (action === 'evidence') {
        const image = referenceId(url.searchParams.get('image'));
        if (method === 'GET') {
          const file = getEvidence(db,id,image);
          res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");
          res.writeHead(200,{ 'Content-Type':file.type,'Content-Length':file.bytes.length });
          return res.end(file.bytes);
        }
        if (method === 'DELETE') return json(res,200,atomic(db,() => removeEvidence(db,id,image)));
      }
      if (method === 'GET' && !action) return json(res,200,getReview(db,id));
      if (method === 'GET' && action === 'context') return json(res,200,contextPackage(db,id));
      if (method === 'PATCH' && !action) return json(res,200,atomic(db,() => saveReview(db,id,input)));
      if (method === 'DELETE' && !action) return json(res,200,atomic(db,() => deleteReview(db,id)));
      if (method === 'POST' && action === 'preview') {
        getReview(db,id);
        const proposal = validate(proposalSchema,input.proposal);
        purchaseQuote(proposal);
        return json(res,200,proposal);
      }
      if (method === 'POST' && action === 'transcript') return json(res,200,atomic(db,() => saveTranscript(db,id,input)));
      if (method === 'POST' && action === 'approve') return json(res,200,atomic(db,() => approveReview(db,id,input)));
      if (method === 'POST' && action === 'reject') return json(res,200,atomic(db,() => rejectReview(db,id,input)));
      if (method === 'POST' && action === 'analyse') {
        if (!worker.ocr) throw new HttpError(409,'Local OCR is unavailable. Paste a transcript or enter the product details.');
        return json(res,202,atomic(db,() => queueReview(db,id)));
      }
      if (method === 'POST' && action === 'vision') {
        if (!worker.vision) throw new HttpError(409,'Local vision is unavailable. Use OCR or enter the product details.');
        return json(res,202,atomic(db,() => queueReview(db,id,input)));
      }
      if (method === 'POST' && action === 'cancel') {
        const status = atomic(db,() => cancelReview(db,id));
        worker.cancel(db,id);
        return json(res,200,status);
      }
    }
    if (kind === 'models' && !action) {
      if (method === 'GET' && !key) return json(res,200,listModels(db));
      if (method === 'GET' && key) return json(res,200,modelById(db,referenceId(key)));
      if (method === 'POST' && !key) return json(res,201,atomic(db,() => saveModel(db,input)));
      if (method === 'PATCH' && key) return json(res,200,atomic(db,() => saveModel(db,input,referenceId(key))));
    }
    // The applications belong to this computer's owner, who may not be the only owner of a workspace.
    if (kind === 'files' && method === 'POST' && (key === 'import' ? !action : action === 'share')) {
      if (account.role !== 'owner') throw new HttpError(403,'Owner access is required.');
      const shared = streams.shared();
      if (key === 'import') {
        const { target,id,name } = input;
        const result = addFile(db,storageRoot,actor,target,id,name,shared.read(name,maxFile));
        return json(res,result.status,result.value);
      }
      const { file,bytes } = download(db,storageRoot,actor,referenceId(key),false);
      return json(res,200,shared.add(file.name,bytes));
    }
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
      if (method === 'POST' && !key && actor.role === 'friend') return json(res,201,watched(scope.id,db,input.clientRequestId,() => atomic(db,() => {
        if (actor.requester) stores.ensureRequester(db,actor);
        return addRequest(db,actor,input);
      })));
      if (key && method === 'GET' && !action) return json(res, 200, requestDetail(db, actor, referenceId(key)));
      if (key && method === 'DELETE' && !action) {
        if (actor.role !== 'owner') throw new HttpError(403,'Owner access is required.');
        const id = referenceId(key),updatedAt = url.searchParams.get('updatedAt');
        if (!updatedAt) throw new HttpError(400,'Say which version of the request to delete.');
        dropBlobs(db,storageRoot,atomic(db,() => deleteRequest(db,actor,id,updatedAt)));
        return json(res,200,{ id });
      }
      if (key && action === 'guest-link' && method === 'POST') {
        if (actor.role !== 'owner') throw new HttpError(403,'Owner access is required.');
        return json(res,200,renewTracking(db,referenceId(key),scope.id,publicUrl));
      }
      if (key && action && method === 'POST') {
        const act = () => atomic(db, () => requestAction(db, actor, referenceId(key), action, input));
        const result = watched(scope.id,db,referenceId(key),act,actor.role === 'owner');
        return json(res, result.status, result.value);
      }
    }
    if (kind === 'photo-search' && method === 'GET' && !action) {
      if (!key) {
        throttle('photo-search:' + account.id,20);
        return json(res,200,await photos.find(url.searchParams.get('q') ?? ''));
      }
      const { bytes,type } = await photos.picture(referenceId(key));
      res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");
      res.writeHead(200,{ 'Content-Type':type,'Content-Length':bytes.length });
      return res.end(bytes);
    }
    if (kind === 'component-specs' && key && action === 'picture' && method === 'POST') {
      return json(res, 200, atomic(db, () => setSpecificationPicture(db,referenceId(key),input)));
    }
    if (kind === 'component-specs' && !action) {
      if (method === 'GET' && !key) return json(res, 200, componentLibrary(db));
      if (method === 'PATCH' && key) return json(res, 200, updateSpecification(db,referenceId(key),input));
    }
    if (kind === 'projects' && key && action === 'material-plan' && method === 'GET') {
      return json(res,200,atomic(db,() => materialPlan(db,referenceId(key)),{ deferred:true }));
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
    if (kind === 'inventory' && key && action === 'compare-offers' && method === 'POST') {
      return json(res,200,atomic(db,() => compareOffers(db,referenceId(key),input),{ deferred:true }));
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
      if (kind === 'purchases' && method === 'POST' && action === 'shares') return json(res,200,atomic(db,() => splitPurchase(db,referenceId(key),input)));
      if (kind === 'purchases' && method === 'POST' && action === 'receive') return json(res, 200, atomic(db, () => receive(db, referenceId(key))));
      if (kind === 'inventory' && method === 'POST' && action === 'weigh') return json(res,200,atomic(db,() => weighSpool(db,referenceId(key),input)));
      if (kind === 'prints' && method === 'POST' && action === 'filament') return json(res,200,atomic(db,() => usePrintFilament(db,referenceId(key),input)));
      if (method === 'PATCH' && key && !action) {
        const save = () => updateRecord(db, kind, referenceId(key), input);
        const request = kind === 'prints' ? db.prepare('SELECT request_id AS id FROM prints WHERE id=?').get(key)?.id : null;
        return json(res, 200, request ? watched(scope.id,db,request,save,true) : save());
      }
      if (kind === 'projects' && method === 'DELETE' && key && !action) {
        const id = referenceId(key),updatedAt = url.searchParams.get('updatedAt');
        if (!updatedAt) throw new HttpError(400,'Say which version of the project to delete.');
        dropBlobs(db,storageRoot,atomic(db,() => deleteProject(db,id,updatedAt)));
        return json(res,200,{ id });
      }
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

  const server = createServer({ requestTimeout: 600_000, headersTimeout: 10_000, maxHeaderSize: 8192 }, (req, res) => {
    handle(req, res).catch(error => {
      if (res.headersSent || res.destroyed) return;
      if (error.retryAfter) res.setHeader('Retry-After',error.retryAfter);
      if (error instanceof HttpError) return json(res, error.status, { error: error.message,...(error.confirm && { confirm:true }) });
      console.error('MakerHub request failed', error.code ?? error.name);
      return json(res, 500, { error: 'MakerHub could not complete the operation.' });
    });
  });
  server.on('upgrade',(req,socket,head) => streams.upgrade(req,socket,head));
  server.maxConnections = 100;
  // The web server in front reuses connections for two minutes. Closing them sooner would drop requests.
  if (trustProxy) server.keepAliveTimeout = 125_000;
  return {
    db: registry,
    get origin() { return publicUrl.origin; },
    requestTimeout: server.requestTimeout,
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
      streams.close();
      notices.close();
      if (server.listening) await new Promise(done => server.close(done));
      await worker.close();
      stores.close();
      registry.close();
    },
  };
}
