import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const page = `<!doctype html><title>Desktop</title><h1>FreeCAD</h1><p id="state">Connecting</p><script>
const socket = new WebSocket('ws://' + location.host + '/stream');
socket.onmessage = event => { document.querySelector('#state').textContent = event.data; };
socket.onclose = () => { document.querySelector('#state').textContent = 'Disconnected'; };
</script>`;

/** Stands in for the FreeCAD container: a page and a stream behind a password. */
export async function fakeDesktop(password) {
  const seen = [];
  const sockets = new Set();
  const allowed = req => {
    seen.push({ method:req.method,url:req.url,headers:req.headers });
    return req.headers.authorization === 'Basic ' + Buffer.from('makerhub:' + password).toString('base64');
  };
  const server = createServer((req,res) => {
    if (!allowed(req)) { res.writeHead(401);return res.end(); }
    if (req.method === 'POST') { let size = 0;req.on('data',chunk => { size += chunk.length; }).on('end',() => res.end(String(size)));return; }
    res.writeHead(200,{ 'Content-Type':'text/html','X-Frame-Options':'DENY','Set-Cookie':'desktop=1; Path=/' });
    res.end(page);
  });
  server.on('upgrade',(req,socket) => {
    if (!allowed(req)) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
    sockets.add(socket);
    socket.on('close',() => sockets.delete(socket)).on('error',() => {}).on('end',() => socket.destroy()).resume();
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    const text = Buffer.from('Streaming');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    socket.write(Buffer.concat([Buffer.from([0x81,text.length]),text]));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const frame = text => Buffer.concat([Buffer.from([0x81,text.length]),Buffer.from(text)]);
  return { say:text => { for (const socket of sockets) socket.write(frame(text)); },port:server.address().port,seen,sockets,close:() => new Promise(resolve => { for (const socket of sockets) socket.destroy();server.closeAllConnections();server.close(resolve); }) };
}

/** Stands in for the job on the server: starts and stops the desktop when MakerHub asks. */
export async function fakeHost({ watch = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(),'makerhub-apps-'));
  for (const folder of ['wanted','state','shared']) mkdirSync(join(directory,folder));
  const password = 'synthetic-desktop-password';
  const desktop = await fakeDesktop(password);
  const say = (app,state) => writeFileSync(join(directory,'state',app),state + '\n');
  for (const app of ['freecad','bambustudio']) { say(app,'stopped');writeFileSync(join(directory,'state',app + '.password'),password + '\n'); }
  const wanted = app => existsSync(join(directory,'wanted',app));
  const before = {};
  const timer = watch && setInterval(() => {
    for (const app of ['freecad','bambustudio']) {
      const now = wanted(app);
      if (now !== Boolean(before[app])) { say(app,now ? 'starting' : 'stopped');if (now) setTimeout(() => { if (wanted(app)) say(app,'ready'); },700); }
      before[app] = now;
    }
    // The stand-in shows the web page Bambu Studio opened until someone goes back.
    if (wanted('bambustudio.return')) { rmSync(join(directory,'wanted','bambustudio.return'));desktop.say('Back in the app'); }
  },100);
  return { directory,desktop,say,wanted,ports:{ freecad:desktop.port,bambustudio:desktop.port },
    remove:() => rmSync(directory,{ recursive:true,force:true }),
    async close() { clearInterval(timer);await desktop.close();this.remove(); } };
}
