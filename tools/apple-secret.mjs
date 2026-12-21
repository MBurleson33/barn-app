// Makes the "Secret Key (for OAuth)" that Supabase needs for Sign in with Apple.
// Apple only allows it to last 6 months, so run this again before it expires.
//
//   node tools/apple-secret.mjs <path-to-AuthKey.p8> <TEAM_ID> <KEY_ID> <SERVICES_ID>
//   e.g. node tools/apple-secret.mjs ~/Downloads/AuthKey_ABC123.p8 7QD66T6W9F ABC123 org.thejesusbarn.app.signin
//
// Paste the printed value into Supabase → Authentication → Sign In / Providers → Apple → Secret Key.
import { readFileSync } from 'node:fs';
import { createPrivateKey, sign } from 'node:crypto';

const [p8, teamId, keyId, servicesId] = process.argv.slice(2);
if (!p8 || !teamId || !keyId || !servicesId) {
  console.error('Usage: node tools/apple-secret.mjs <AuthKey.p8> <TEAM_ID> <KEY_ID> <SERVICES_ID>');
  process.exit(1);
}
const b64url = b => Buffer.from(b).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const exp = now + 180 * 24 * 60 * 60; // 180 days (Apple's limit is about 182)
const header = { alg: 'ES256', kid: keyId, typ: 'JWT' };
const payload = { iss: teamId, iat: now, exp, aud: 'https://appleid.apple.com', sub: servicesId };
const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
const key = createPrivateKey(readFileSync(p8));
const sig = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
console.log(`${data}.${b64url(sig)}`);
console.error(`\nExpires ${new Date(exp * 1000).toDateString()} — set a reminder to run this again a week before.`);
