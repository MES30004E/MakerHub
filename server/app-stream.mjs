import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { HttpError } from './domain.mjs';
import { digest } from './files.mjs';
import { sharedFiles } from './shared-files.mjs';

// `label` goes in front of MakerHub's own address. Each application has its own, so its page cannot act as MakerHub.
const applications = [
  { id:'freecad',name:'FreeCAD',label:'freecad',port:4242 },
  { id:'bambustudio',name:'Bambu Studio',label:'bambu',port:4241,browser:true },
];
const enterPath = '/makerhub-open';
const passes = 100;
const perConnection = new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','proxy-connection','te','trailer','transfer-encoding','upgrade']);
const safe = new Set(['GET','HEAD','OPTIONS']);
const reasons = { 401:'Unauthorized',403:'Forbidden',421:'Misdirected Request',502:'Bad Gateway' };

/**
 * Shows desktop applications from this computer to the signed-in owner, each at its own address.
 * MakerHub cannot start programs itself. It leaves a file in `wanted`, and a job on the server answers in `state`.
 */
export function appStreams(registry,address,{ directory = null,ports = {} } = {}) {
  const configured = Boolean(directory && existsSync(join(directory,'state')));
  const tickets = new Map();
  const grants = new Map();
  const open = new Map();
  const cookieName = () => (address().protocol === 'https:' ? '__Host-' : '') + 'makerhub_stream';
  const originOf = app => { const { protocol,host } = address();return protocol + '//' + app.label + '.' + host; };
  const wantedFile = app => join(directory,'wanted',app.id);
  const read = name => { try { return readFileSync(join(directory,'state',name),'utf8').trim(); } catch { return ''; } };

  function view(app) {
    const { id,name } = app;
    if (!configured) return { id,name,state:'unavailable' };
    const [,state,problem] = /^(\w*) ?([^]*)$/.exec(read(id));
    if (!existsSync(wantedFile(app))) return { id,name,state:!state || ['stopped','failed'].includes(state) ? 'stopped' : 'stopping' };
    // Asking again after a problem makes the request newer than the answer.
    const asked = statSync(wantedFile(app)).mtimeMs > statSync(join(directory,'state',id),{ throwIfNoEntry:false })?.mtimeMs;
    if (state === 'failed' && !asked) return { id,name,state,problem:problem.slice(0,200) };
    return { id,name,state:state === 'ready' ? 'ready' : 'starting' };
  }

  // A pass lasts only as long as the sign-in it came from.
  const signedIn = session => Boolean(registry.prepare("SELECT 1 FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.digest=? AND s.expires>? AND a.role='owner'").get(session,Date.now()));
  function sweep() {
    for (const [key,{ expires }] of tickets) if (expires <= Date.now()) tickets.delete(key);
    for (const [key,{ session }] of grants) if (!signedIn(session)) grants.delete(key);
    while (grants.size >= passes) grants.delete(grants.keys().next().value);
    while (tickets.size >= passes) tickets.delete(tickets.keys().next().value);
  }
  function recheck() {
    for (const [socket,session] of open) if (!signedIn(session)) socket.destroy();
  }
  const timer = setInterval(recheck,5000).unref();

  function act(id,step,session) {
    const app = applications.find(row => row.id === id);
    if (!app || !['start','stop','open',...(app.browser ? ['return'] : [])].includes(step)) throw new HttpError(404,'Endpoint not found.');
    if (!configured) throw new HttpError(409,'Applications are not set up on this server yet.');
    if (step === 'stop' || (step === 'start' && view(app).state === 'failed')) rmSync(wantedFile(app),{ force:true });
    if (step === 'start' && !existsSync(wantedFile(app))) writeFileSync(wantedFile(app),'');
    if (['start','stop'].includes(step)) return view(app);
    if (view(app).state !== 'ready') throw new HttpError(409,app.name + ' is not ready yet.');
    if (step === 'return') {
      writeFileSync(wantedFile(app) + '.return','');
      return view(app);
    }
    sweep();
    const ticket = randomBytes(32).toString('hex');
    tickets.set(digest(ticket),{ app:id,session,expires:Date.now() + 60_000 });
    return { url:originOf(app) + enterPath + '?ticket=' + ticket };
  }

  function passFor(req,app) {
    const prefix = cookieName() + '=';
    const mine = (req.headers.cookie ?? '').split(';').map(value => value.trim()).filter(value => value.startsWith(prefix));
    const grant = mine.length === 1 ? grants.get(digest(mine[0].slice(prefix.length))) : undefined;
    return grant?.app === app.id && signedIn(grant.session) ? grant : null;
  }

  function target(req,app,extra = {}) {
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !perConnection.has(name)));
    const cookies = (headers.cookie ?? '').split(';').map(value => value.trim()).filter(value => value && !value.startsWith(cookieName() + '='));
    if (cookies.length) headers.cookie = cookies.join('; '); else delete headers.cookie;
    headers.authorization = 'Basic ' + Buffer.from('makerhub:' + read(app.id + '.password')).toString('base64');
    return { host:'127.0.0.1',port:ports[app.id] ?? app.port,method:req.method,path:req.url,headers:{ ...headers,...extra },agent:false };
  }

  function refuse(res,status,text) {
    if (res.headersSent) return res.destroy();
    const home = address().origin;
    res.writeHead(status,{ 'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self' " + home });
    res.end('<!doctype html><meta charset="utf-8"><title>MakerHub</title><body style="font:16px system-ui;padding:32px;color-scheme:light dark"><p>' + text + '</p><p><a target="_top" href="' + home + '/#applications">Open MakerHub</a></p>');
  }

  function enter(req,res,app) {
    const key = digest(new URL(req.url,originOf(app)).searchParams.get('ticket') ?? '');
    const ticket = tickets.get(key);
    tickets.delete(key);
    if (ticket?.app !== app.id || ticket.expires <= Date.now() || !signedIn(ticket.session)) return refuse(res,401,'This link has been used or has expired. Open ' + app.name + ' from MakerHub again.');
    const token = randomBytes(32).toString('hex');
    grants.set(digest(token),{ app:app.id,session:ticket.session });
    res.writeHead(303,{ Location:'/','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Set-Cookie':cookieName() + '=' + token + '; Path=/; HttpOnly; SameSite=Strict' + (address().protocol === 'https:' ? '; Secure' : '') });
    res.end();
  }

  return {
    available:() => configured,
    shared() {
      if (!configured || !existsSync(join(directory,'shared'))) throw new HttpError(409,'The shared folder is not set up on this server yet.');
      return sharedFiles(join(directory,'shared'));
    },
    overview:() => applications.map(view),
    act,
    recheck,
    origins:() => configured ? applications.map(originOf) : [],
    match:req => configured ? applications.find(app => req.headers.host === app.label + '.' + address().host) : undefined,
    handle(req,res,app,moved) {
      if (req.method === 'GET' && req.url.split('?')[0] === enterPath) return enter(req,res,app);
      if (!passFor(req,app)) return refuse(res,401,'Sign in to MakerHub to use ' + app.name + '.');
      if (!safe.has(req.method) && req.headers.origin !== originOf(app)) return refuse(res,403,'This request did not come from ' + app.name + '.');
      const upstream = request(target(req,app),reply => {
        const headers = Object.fromEntries(Object.entries(reply.headers).filter(([name]) => !perConnection.has(name) && name !== 'x-frame-options'));
        const policy = "frame-ancestors 'self' " + address().origin;
        headers['content-security-policy'] = [policy,...[headers['content-security-policy'] ?? []].flat()];
        res.writeHead(reply.statusCode,{ ...headers,'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow' });
        reply.on('error',() => res.destroy()).pipe(res);
      });
      upstream.on('error',() => refuse(res,502,app.name + ' is not answering. Go back to MakerHub and open it again.'));
      res.on('close',() => upstream.destroy());
      req.on('data',() => moved(req)).pipe(upstream);
    },
    upgrade(req,socket,head) {
      const deny = status => socket.end('HTTP/1.1 ' + status + ' ' + reasons[status] + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.on('error',() => socket.destroy());
      const app = this.match(req);
      if (!app) return deny(421);
      const pass = passFor(req,app);
      if (!pass) return deny(401);
      if (req.headers.origin !== originOf(app)) return deny(403);
      const upstream = request(target(req,app,{ connection:'Upgrade',upgrade:req.headers.upgrade }));
      upstream.on('upgrade',(reply,wire,first) => {
        open.set(socket,pass.session);
        const lines = reply.rawHeaders.reduce((text,value,index) => text + value + (index % 2 ? '\r\n' : ': '),'');
        socket.write('HTTP/1.1 101 Switching Protocols\r\n' + lines + '\r\n');
        if (first.length) socket.write(first);
        if (head.length) wire.write(head);
        for (const stream of [socket,wire]) stream.setNoDelay(true).setTimeout(0);
        wire.on('error',() => socket.destroy()).on('close',() => socket.destroy()).pipe(socket);
        socket.on('close',() => { open.delete(socket);wire.destroy(); }).pipe(wire);
      });
      upstream.on('response',reply => { reply.resume();deny(502); });
      upstream.on('error',() => deny(502));
      upstream.end();
    },
    close() {
      clearInterval(timer);
      for (const socket of open.keys()) socket.destroy();
    },
  };
}
