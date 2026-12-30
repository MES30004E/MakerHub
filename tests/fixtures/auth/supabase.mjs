import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';

export function authFixture() {
  const users = new Map();
  const sessions = new Map();
  const oauthCodes = new Map();
  let offline = false;
  const user = entry => ({
    id:entry.id,email:entry.email,email_confirmed_at:entry.verified ? '2026-12-01T00:00:00Z' : null,
    is_anonymous:false,app_metadata:{},user_metadata:{ role:'owner' },aud:'authenticated',role:'authenticated',
    created_at:'2026-12-01T00:00:00Z',
  });
  function session(entry) {
    const token = randomUUID();
    sessions.set(token,entry);
    return { access_token:token,refresh_token:randomUUID(),expires_in:3600,token_type:'bearer',user:user(entry) };
  }
  const server = createServer(async (req,res) => {
    const url = new URL(req.url,'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const send = (status,value) => {
      res.writeHead(status,{ 'Content-Type':'application/json' });
      res.end(JSON.stringify(value));
    };
    const reject = () => send(400,{ code:'invalid_credentials',msg:'Synthetic rejection' });
    if (offline) return send(503,{ msg:'Fixture offline' });
    if (url.pathname === '/auth/v1/settings') return send(200,{ external:{ email:true,google:true,apple:false },disable_signup:false });
    if (url.pathname === '/auth/v1/signup') {
      const entry = { id:randomUUID(),email:data.email,password:data.password,verified:false,code:'123456',codeType:'email' };
      if (!users.has(entry.email)) users.set(entry.email,entry);
      return send(200,user(entry));
    }
    if (url.pathname === '/auth/v1/recover') {
      const entry = users.get(data.email);
      if (entry) { entry.code = '654321';entry.codeType = 'recovery'; }
      return send(200,{});
    }
    if (url.pathname === '/auth/v1/verify') {
      const entry = users.get(data.email);
      if (!entry || entry.code !== data.token || entry.codeType !== data.type) return reject();
      entry.verified = true;
      entry.code = null;
      return send(200,session(entry));
    }
    if (url.pathname === '/auth/v1/authorize') {
      const callback = new URL(url.searchParams.get('redirect_to'));
      const challenge = url.searchParams.get('code_challenge');
      if (url.searchParams.get('provider') !== 'google' || !challenge || url.searchParams.get('code_challenge_method') !== 's256') return reject();
      const email = 'google-fixture@example.test';
      if (!users.has(email)) users.set(email,{ id:randomUUID(),email,verified:true });
      const code = randomUUID();
      oauthCodes.set(code,{ entry:users.get(email),challenge });
      callback.searchParams.set('code',code);
      res.writeHead(303,{ Location:callback.href });
      return res.end();
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
      const flow = oauthCodes.get(data.auth_code);
      if (!flow || typeof data.code_verifier !== 'string' ||
          createHash('sha256').update(data.code_verifier).digest('base64url') !== flow.challenge) return reject();
      oauthCodes.delete(data.auth_code);
      return send(200,session(flow.entry));
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const entry = users.get(data.email);
      if (!entry || !entry.verified || entry.password !== data.password) return reject();
      return send(200,session(entry));
    }
    if (url.pathname === '/auth/v1/user') {
      const entry = sessions.get(req.headers.authorization?.slice(7));
      if (!entry) return reject();
      if (req.method === 'PUT') entry.password = data.password;
      return send(200,user(entry));
    }
    return send(404,{ msg:'Unknown fixture endpoint' });
  });
  return {
    server,
    setOffline(value) { offline = value; },
    async start(port=0) {
      await new Promise(resolve => server.listen(port,'127.0.0.1',resolve));
      return 'http://127.0.0.1:'+server.address().port;
    },
    close() { return new Promise(resolve => server.close(resolve)); },
  };
}
