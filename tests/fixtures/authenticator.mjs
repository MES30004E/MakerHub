import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const sha256 = data => createHash('sha256').update(data).digest();
const text = value => Buffer.concat([Buffer.from([0x60 + value.length]),Buffer.from(value)]);
const flags = { present:1,verified:4,synced:24,created:64 };

/** A passkey device in software. It makes real signatures, so the server checks them exactly as it would Touch ID's. */
export function authenticator(origin) {
  const site = new URL(origin);
  const id = randomBytes(32);
  const { privateKey,publicKey } = generateKeyPairSync('ec',{ namedCurve:'P-256' });
  let userHandle;
  const about = ({ verified = true,counter = 0,created = false,host = site.hostname }) => {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(counter);
    const state = flags.present | flags.synced | (verified ? flags.verified : 0) | (created ? flags.created : 0);
    return Buffer.concat([sha256(host),Buffer.from([state]),count]);
  };
  const client = (type,challenge,from) => Buffer.from(JSON.stringify({ type,challenge,origin:from ?? site.origin,crossOrigin:false }));
  const credential = response => ({ id:id.toString('base64url'),rawId:id.toString('base64url'),type:'public-key',clientExtensionResults:{},response });
  return {
    id:id.toString('base64url'),
    create(options,changes = {}) {
      userHandle = options.user.id;
      const { x,y } = publicKey.export({ format:'jwk' });
      const key = Buffer.concat([Buffer.from('a5010203262001215820','hex'),Buffer.from(x,'base64url'),Buffer.from('225820','hex'),Buffer.from(y,'base64url')]);
      const data = Buffer.concat([about({ ...changes,created:true }),Buffer.alloc(16),Buffer.from([0,id.length]),id,key]);
      const attestation = Buffer.concat([Buffer.from([0xa3]),text('fmt'),text('none'),text('attStmt'),Buffer.from([0xa0]),text('authData'),Buffer.from([0x58,data.length]),data]);
      return credential({ clientDataJSON:client('webauthn.create',options.challenge,changes.origin).toString('base64url'),attestationObject:attestation.toString('base64url'),transports:['internal'] });
    },
    use(options,changes = {}) {
      const data = about(changes);
      const clientData = client('webauthn.get',options.challenge,changes.origin);
      return credential({ clientDataJSON:clientData.toString('base64url'),authenticatorData:data.toString('base64url'),
        signature:sign('sha256',Buffer.concat([data,sha256(clientData)]),privateKey).toString('base64url'),userHandle:changes.userHandle ?? userHandle });
    },
  };
}
