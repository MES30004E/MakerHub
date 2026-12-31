import { createHash } from 'node:crypto';
import { googleProvider } from '../../../server/owner-google.mjs';

const clientId = 'synthetic.apps.googleusercontent.com';
const clientSecret = 'synthetic-secret';
export const email = 'owner@example.test';
export const googleCode = (authorisation,changes = {}) => {
  const params = new URL(authorisation).searchParams;
  return Buffer.from(JSON.stringify({
    redirect:params.get('redirect_uri'),challenge:params.get('code_challenge'),
    claims:{ iss:'https://accounts.google.com',aud:clientId,exp:Math.floor(Date.now()/1000)+120,
      nonce:params.get('nonce'),sub:'synthetic-owner',email,email_verified:true,...changes },
  })).toString('base64url');
};

export const fixtureGoogle = () => googleProvider({ clientId,clientSecret },async (endpoint,{ method,redirect,body }) => {
  const value = JSON.parse(Buffer.from(body.get('code'),'base64url').toString());
  const challenge = createHash('sha256').update(body.get('code_verifier')).digest('base64url');
  if (endpoint !== 'https://oauth2.googleapis.com/token' || method !== 'POST' || redirect !== 'error' ||
      body.get('client_id') !== clientId || body.get('client_secret') !== clientSecret ||
      body.get('grant_type') !== 'authorization_code' || body.get('redirect_uri') !== value.redirect ||
      challenge !== value.challenge) return Response.json({}, { status:400 });
  const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  return Response.json({ id_token:encode({ alg:'RS256' }) + '.' + encode(value.claims) + '.fixture' });
});
