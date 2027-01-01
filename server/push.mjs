import { createCipheriv, createECDH, hkdfSync, randomBytes, sign } from 'node:crypto';
import { z } from 'zod';
import { HttpError, validate } from './domain.mjs';

const curve = 'prime256v1';
const maxDevices = 10;
const day = 86_400;
// Browsers only hand out addresses at their maker's own service, so MakerHub never sends anywhere else.
const services = /^(?:fcm\.googleapis|[a-z0-9-]+\.google)\.com$|^updates\.push\.services\.mozilla\.com$|^(?:[a-z0-9-]+\.)?push\.apple\.com$|^[a-z0-9-]+\.notify\.windows\.com$/;
const bytes = value => Buffer.from(value,'base64url');
const encoded = value => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

const address = z.string().max(2048).refine(value => {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return url?.protocol === 'https:' && !url.port && !url.username && !url.password && services.test(url.hostname);
},'This browser uses a notification service MakerHub does not know.');
const key = size => z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).refine(value => bytes(value).length === size);
const subscription = z.object({ endpoint:address,keys:z.object({ p256dh:key(65).refine(onCurve),auth:key(16) }) });
const chosen = z.strictObject({ endpoint:address });

function onCurve(value) {
  const ecdh = createECDH(curve);
  ecdh.generateKeys();
  try { return Boolean(ecdh.computeSecret(bytes(value))); } catch { return false; }
}

/** Encrypts a message so that only the browser can read it, as RFC 8291 sets out. Tests pass fixed keys to match its example. */
export function seal(text,{ p256dh,auth },{ ecdh = createECDH(curve),salt = randomBytes(16) } = {}) {
  let sender;
  try { sender = ecdh.getPublicKey(); } catch { sender = ecdh.generateKeys(); }
  const receiver = bytes(p256dh);
  const secret = hkdfSync('sha256',ecdh.computeSecret(receiver),bytes(auth),Buffer.concat([Buffer.from('WebPush: info\0'),receiver,sender]),32);
  const derive = (info,size) => Buffer.from(hkdfSync('sha256',secret,salt,Buffer.from('Content-Encoding: ' + info + '\0'),size));
  const cipher = createCipheriv('aes-128-gcm',derive('aes128gcm',16),derive('nonce',12));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt,size,Buffer.from([sender.length]),sender,cipher.update(Buffer.concat([Buffer.from(text),Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);
}

/** What the owner would want to know about a request. Compare two readings to see what just happened. */
export const requestNews = (db,id) => db.prepare(`SELECT r.id,r.status,json_extract(r.data,'$.name') AS name,
    coalesce((SELECT g.name FROM guest_requests g WHERE g.request_id=r.id),a.username) AS person,
    (SELECT count(*) FROM messages WHERE request_id=r.id AND role='friend') AS replies,
    (SELECT count(*) FROM request_quotes WHERE request_id=r.id AND accepted_by='friend') AS accepted
  FROM requests r JOIN accounts a ON a.id=r.account_id WHERE r.id=?`).get(id);

function headlines(before,after) {
  const { id,name,person } = after;
  const both = person + ': ' + name;
  // Message text and prices stay out, because anyone near the phone can read a lock screen.
  return [
    after.status === 'Submitted' && before?.status !== 'Submitted' && { title:'New print request',body:both,tag:id + ':new' },
    after.replies > (before?.replies ?? 0) && { title:'Reply from ' + person,body:name,tag:id + ':reply' },
    after.accepted > (before?.accepted ?? 0) && { title:'Price accepted',body:both,tag:id + ':price' },
  ].filter(Boolean);
}

export function notifications(db,origin,deliver) {
  const stop = new AbortController();
  const available = () => Boolean(deliver);
  function sender() {
    const ecdh = createECDH(curve);
    const saved = db.prepare('SELECT private FROM push_key').get();
    if (saved) ecdh.setPrivateKey(bytes(saved.private));
    else {
      ecdh.generateKeys();
      db.prepare('INSERT INTO push_key VALUES (1,?)').run(ecdh.getPrivateKey('base64url'));
    }
    return ecdh;
  }
  function authorization(endpoint) {
    const ecdh = sender(),point = ecdh.getPublicKey();
    const jwk = { kty:'EC',crv:'P-256',d:ecdh.getPrivateKey('base64url'),x:point.subarray(1,33).toString('base64url'),y:point.subarray(33).toString('base64url') };
    const claims = { aud:new URL(endpoint).origin,exp:Math.floor(Date.now() / 1000) + day / 2,sub:origin().origin };
    const unsigned = encoded({ typ:'JWT',alg:'ES256' }) + '.' + encoded(claims);
    const signature = sign('sha256',Buffer.from(unsigned),{ key:jwk,format:'jwk',dsaEncoding:'ieee-p1363' });
    return 'vapid t=' + unsigned + '.' + signature.toString('base64url') + ', k=' + point.toString('base64url');
  }
  async function send(device,message) {
    const { status } = await deliver(device.endpoint,{ method:'POST',redirect:'error',signal:AbortSignal.any([stop.signal,AbortSignal.timeout(10_000)]),
      headers:{ Authorization:authorization(device.endpoint),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:String(day),Urgency:'high' },
      body:seal(JSON.stringify(message),device) });
    if (stop.signal.aborted) return false;
    if ([404,410].includes(status)) db.prepare('DELETE FROM push_devices WHERE endpoint=?').run(device.endpoint);
    return status >= 200 && status < 300;
  }
  const overview = account => ({ key:sender().getPublicKey('base64url'),
    devices:db.prepare('SELECT count(*) AS total FROM push_devices WHERE account_id=?').get(account.id).total });

  return {
    available,overview,
    add(account,session,input) {
      const { endpoint,keys } = validate(subscription,input);
      db.prepare(`INSERT INTO push_devices VALUES (?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET account_id=excluded.account_id,
        p256dh=excluded.p256dh,auth=excluded.auth,session=excluded.session`).run(endpoint,account.id,keys.p256dh,keys.auth,session,new Date().toISOString());
      db.prepare(`DELETE FROM push_devices WHERE account_id=? AND endpoint NOT IN
        (SELECT endpoint FROM push_devices WHERE account_id=? ORDER BY created_at DESC,rowid DESC LIMIT ?)`).run(account.id,account.id,maxDevices);
      return overview(account);
    },
    remove(account,input) {
      db.prepare('DELETE FROM push_devices WHERE account_id=? AND endpoint=?').run(account.id,validate(chosen,input).endpoint);
      return overview(account);
    },
    async test(account,input) {
      const device = db.prepare('SELECT * FROM push_devices WHERE account_id=? AND endpoint=?').get(account.id,validate(chosen,input).endpoint);
      if (!device) throw new HttpError(404,'Notifications are off on this device. Turn them on first.');
      const sent = await send(device,{ title:'Notifications are on',body:'MakerHub will tell you about print requests here.',url:'/#requests',tag:'test' }).catch(() => false);
      if (!sent) throw new HttpError(502,'The notification could not be sent. Turn notifications off and on again, then try once more.');
      return overview(account);
    },
    /** Tells the workspace's owners. It never delays or fails the friend's own request. */
    tell(workshopId,before,after) {
      const news = available() && after ? headlines(before,after) : [];
      if (!news.length) return;
      const url = (workshopId === 'personal' ? '/' : '/?' + new URLSearchParams({ workspace:workshopId })) + '#requests';
      setImmediate(async () => {
        if (stop.signal.aborted) return;
        const devices = db.prepare(`SELECT d.* FROM push_devices d JOIN workshop_members m ON m.account_id=d.account_id
          WHERE m.workshop_id=? AND m.role='owner'`).all(workshopId);
        const sent = await Promise.all(devices.flatMap(device => news.map(item => send(device,{ ...item,url }).catch(() => false))));
        if (!stop.signal.aborted && sent.includes(false)) console.warn('MakerHub could not deliver a notification.');
      });
    },
    close() { stop.abort(); },
  };
}
