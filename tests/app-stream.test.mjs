import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { request } from 'node:http';
import { test } from 'node:test';
import { fakeHost } from './fixtures/desktop/desktop.mjs';
import { setup } from './fixtures/workshop.mjs';

async function streaming(t) {
  const host = await fakeHost();
  t.after(() => host.close());
  const app = await setup(t,{ host:'makerhub.localhost',apps:{ directory:host.directory,ports:host.ports } });
  const port = Number(new URL(app.origin).port);
  const at = name => name + '.makerhub.localhost:' + port;
  // The desktop's address is another name for this server, so requests are sent by hand with that name.
  const visit = (path,{ name = 'freecad',cookie,method = 'GET',body,headers = {} } = {}) => new Promise((resolve,reject) => {
    const req = request({ host:'127.0.0.1',port,path,method,agent:false,headers:{ Host:at(name),...(cookie && { Cookie:cookie }),...headers } },res => {
      let text = '';
      res.on('data',chunk => { text += chunk; }).on('end',() => resolve({ status:res.statusCode,headers:res.headers,text }));
    });
    req.on('error',reject).end(body);
  });
  const socket = ({ name = 'freecad',cookie,origin = 'http://' + at('freecad') }) => new Promise((resolve,reject) => {
    const wire = connect(port,'127.0.0.1',() => wire.write('GET /stream HTTP/1.1\r\nHost: ' + at(name) + '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nOrigin: ' + origin + '\r\n' + (cookie ? 'Cookie: ' + cookie + '\r\n' : '') + '\r\n'));
    let text = '';
    const closed = new Promise(done => wire.once('close',done));
    wire.on('data',chunk => { text += chunk;if (text.includes('Streaming') || !text.startsWith('HTTP/1.1 101')) resolve({ text,wire,closed }); }).on('error',reject);
  });
  const act = (step,cookie = app.owner,name = 'freecad') => app.api('applications/' + name + '/' + step,{ cookie,data:{} });
  async function enter(cookie = app.owner) {
    const { status,value } = await act('open',cookie);
    assert.equal(status,200,JSON.stringify(value));
    const url = new URL(value.url);
    assert.equal(url.host,at('freecad'));
    const result = await visit(url.pathname + url.search);
    assert.equal(result.status,303);
    return { path:url.pathname + url.search,header:result.headers['set-cookie'][0],cookie:result.headers['set-cookie'][0].split(';')[0] };
  }
  return { host,app,visit,socket,act,enter,at };
}

test('starting and stopping only leaves a request for the server to act on',async t => {
  const { host,app,act } = await streaming(t);
  const states = async () => Object.fromEntries((await app.api('applications',{ cookie:app.owner })).value.map(row => [row.id,row.state]));
  assert.deepEqual(await states(),{ freecad:'stopped',bambustudio:'stopped' });
  assert.equal((await act('start')).value.state,'starting');
  assert.deepEqual([host.wanted('freecad'),host.wanted('bambustudio')],[true,false]);
  host.say('freecad','ready');
  assert.equal((await states()).freecad,'ready');
  host.say('freecad','failed The download did not finish.');
  assert.deepEqual((await app.api('applications',{ cookie:app.owner })).value[0],{ id:'freecad',name:'FreeCAD',state:'failed',problem:'The download did not finish.' });
  await new Promise(done => setTimeout(done,20));
  assert.equal((await act('start')).value.state,'starting','asking again tries again');
  await new Promise(done => setTimeout(done,20));
  host.say('freecad','ready');
  assert.equal((await act('stop')).value.state,'stopping');
  assert.equal(host.wanted('freecad'),false);
  host.say('freecad','stopped');
  assert.equal((await act('open')).status,409);
  assert.equal((await act('start',app.owner,'..%2Fetc')).status,404);
  assert.equal((await act('start',app.owner,'blender')).status,404);
});

test('going back to Bambu Studio asks for its web browser to be closed',async t => {
  const { host,app,act } = await streaming(t);
  assert.equal((await act('return',app.owner,'bambustudio')).status,409,'nothing to go back to');
  await act('start',app.owner,'bambustudio');
  host.say('bambustudio','ready');
  assert.equal((await act('return',await app.signIn('friend'),'bambustudio')).status,403);
  assert.equal(host.wanted('bambustudio.return'),false);
  assert.equal((await act('return',app.owner,'bambustudio')).value.state,'ready');
  assert.equal(host.wanted('bambustudio.return'),true);
  await act('start');
  host.say('freecad','ready');
  assert.equal((await act('return')).status,404,'FreeCAD has no web browser');
});

test('only the signed-in owner can reach the desktop',async t => {
  const { host,app,visit,socket,act,enter,at } = await streaming(t);
  await act('start');
  host.say('freecad','ready');
  const friend = await app.signIn('friend');
  for (const step of ['start','stop','open']) assert.equal((await act(step,friend)).status,403,step);
  assert.equal((await app.api('applications',{ cookie:friend })).status,403);
  assert.equal((await app.api('applications')).status,401);

  assert.equal((await visit('/')).status,401);
  assert.equal((await visit('/',{ cookie:app.owner })).status,401,'the MakerHub cookie does not open it');
  assert.equal((await visit('/',{ headers:{ Authorization:'Basic ' + btoa('makerhub:synthetic-desktop-password') } })).status,401);
  assert.match((await socket({})).text,/^HTTP\/1\.1 401/);
  assert.equal(host.desktop.seen.length,0,'nothing reached the desktop');

  const { path,header,cookie } = await enter();
  assert.match(header,/HttpOnly; SameSite=Strict/);
  assert.equal((await visit(path)).status,401,'the link works once');
  assert.equal((await visit(path.replace(/.$/,'x'))).status,401);
  const page = await visit('/',{ cookie:cookie + '; theme=dark' });
  assert.equal(page.status,200);
  assert.match(page.text,/FreeCAD/);
  assert.equal(page.headers['x-frame-options'],undefined);
  assert.match(page.headers['content-security-policy'],new RegExp("frame-ancestors 'self' http://" + at('x').slice(2)));
  const [{ headers }] = host.desktop.seen;
  assert.equal(headers.cookie,'theme=dark','the pass is not handed to the desktop');
  assert.equal(headers.host,at('freecad'));
  assert.equal((await visit('/',{ cookie,name:'bambu' })).status,401,'a pass opens one desktop');
  assert.equal((await visit('/',{ cookie,name:'other' })).status,421);

  const upload = await visit('/api/upload',{ cookie,method:'POST',body:'x'.repeat(200_000),headers:{ Origin:'http://' + at('freecad') } });
  assert.deepEqual([upload.status,upload.text],[200,'200000']);
  assert.equal((await visit('/api/upload',{ cookie,method:'POST',body:'x',headers:{ Origin:'https://example.test' } })).status,403);
  assert.equal((await visit('/api/upload',{ cookie,method:'POST',body:'x' })).status,403);
});

test('the stream opens for the owner and ends when they sign out',async t => {
  const { host,app,socket,visit,act,enter } = await streaming(t);
  await act('start');
  host.say('freecad','ready');
  const { cookie } = await enter();
  assert.match((await socket({ cookie,origin:'https://example.test' })).text,/^HTTP\/1\.1 403/);
  assert.match((await socket({ cookie,name:'other' })).text,/^HTTP\/1\.1 421/);
  const live = await socket({ cookie });
  assert.match(live.text,/^HTTP\/1\.1 101[\s\S]*Streaming/);
  assert.equal((await app.api('session',{ cookie:app.owner,method:'DELETE' })).status,200);
  assert.equal((await visit('/',{ cookie })).status,401);
  await live.closed;
  for (let tries = 0;host.desktop.sockets.size && tries < 50;tries++) await new Promise(done => setTimeout(done,20));
  assert.equal(host.desktop.sockets.size,0);
});

test('a desktop that has gone away gives a clear answer',async t => {
  const { host,visit,socket,act,enter } = await streaming(t);
  await act('start');
  host.say('freecad','ready');
  const { cookie } = await enter();
  await host.desktop.close();
  assert.equal((await visit('/',{ cookie })).status,502);
  assert.match((await socket({ cookie })).text,/^HTTP\/1\.1 502/);
});

test('without the server job the applications say so and no extra address answers',async t => {
  const app = await setup(t,{ host:'makerhub.localhost' });
  assert.deepEqual((await app.api('applications',{ cookie:app.owner })).value.map(row => row.state),['unavailable','unavailable']);
  assert.equal((await app.api('applications/freecad/start',{ cookie:app.owner,data:{} })).status,409);
  const home = await fetch(app.origin + '/');
  assert.doesNotMatch(home.headers.get('content-security-policy') ?? '',/frame-src/);
});
