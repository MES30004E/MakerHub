import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createApp, createAccount } from '../../server/app.mjs';

export const password = 'synthetic-test-password-2026';
/** Winds a workspace back past the account security migrations. */
export const withoutAccountSecurity = 'DROP TABLE guest_push; DROP TRIGGER push_signed_out; DROP TABLE push_devices; DROP TABLE push_key; DROP TABLE tours_seen; DROP TABLE recovery_emails; DROP TABLE guest_follows; DROP TABLE guest_devices; DROP TABLE guest_people; ALTER TABLE requests DROP COLUMN cleared_at; DROP TABLE owner_google; DROP TABLE passkeys; DROP TABLE recovery_codes; ALTER TABLE sessions DROP COLUMN confirmed;';
export const secret = () => randomBytes(32).toString('hex');
export const keyFrom = link => new URLSearchParams(new URL(link).hash.split('?')[1]).get('key');

export async function setup(t,{ host = '127.0.0.1',...options } = {}) {
  const root = mkdtempSync(join(tmpdir(),'makerhub-guest-'));
  t.after(() => rmSync(root,{ recursive:true,force:true }));
  let app = createApp({ push:null,...options,root,origin:'http://' + host + ':0' });
  for (const [username,role] of [['owner','owner'],['friend','friend'],['guest','friend']]) createAccount(app.db,username,role,password);
  await app.listen(0);
  const origin = app.origin;
  t.after(() => app.close());
  async function api(path,{ cookie,key,data,raw,method = data || raw ? 'POST' : 'GET',headers = {} } = {}) {
    const response = await fetch(origin + '/api/' + path,{
      method,headers:{ Connection:'close',...(cookie && { Cookie:cookie }),...(key && { 'X-Guest-Key':key }),
        ...(method !== 'GET' && { Origin:origin,'Content-Type':raw ? 'application/octet-stream' : 'application/json' }),...headers },
      body:raw ?? (data && JSON.stringify(data)),
    });
    return { status:response.status,value:await response.json(),response };
  }
  async function signIn(username) {
    const result = await api('session',{ data:{ username,password } });
    assert.equal(result.status,200);
    return result.response.headers.getSetCookie()[0].split(';')[0];
  }
  const owner = await signIn('owner');
  async function link(workshop = 'personal') {
    const result = await api('workspaces/' + workshop + '/guest-link',{ cookie:owner,data:{ enabled:true } });
    assert.equal(result.status,200,JSON.stringify(result.value));
    return keyFrom(result.value.link);
  }
  return { root,api,signIn,owner,link,origin,get db() { return app.db; },
    async restart(whileStopped) { await app.close();whileStopped?.();app = createApp({ push:null,...options,root,origin });await app.listen(Number(new URL(origin).port)); } };
}
