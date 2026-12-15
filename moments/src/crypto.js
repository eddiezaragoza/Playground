// Tokens and password hashes for Moments, all HMAC-SHA-256 with env.SECRET.
// Versions (pwVersion, showVersion, ownerVersion) are part of each token, so bumping one signs that link/cookie out.
const enc = new TextEncoder();
export function b64u(buf) {
  let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const keys = new Map();
async function key(secret) {
  if (!keys.has(secret)) keys.set(secret, await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  return keys.get(secret);
}
export async function hmac(env, msg) {
  if (!env.SECRET) throw new Error('SECRET is missing');
  return b64u(await crypto.subtle.sign('HMAC', await key(env.SECRET), enc.encode(msg)));
}
// Constant-time compare that works in both Workers and Node (no crypto.subtle.timingSafeEqual needed).
export function safeEq(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b || a.length !== b.length) return false;
  const x = enc.encode(a), y = enc.encode(b);
  if (x.length !== y.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
// `epoch` is random per event incarnation (set at EventStore.init), so deleting an event and creating the same
// slug again never lets an old cookie, slideshow link or password hash work on the new event.
// Events created before epochs existed have none: an empty epoch adds nothing, so their HMAC inputs are exactly
// the old ones (`pw:<slug>:<pw>`, `admin:<slug>:<v>`, `show:<slug>:<v>`) and their logins, cookies and links keep working.
// Slugs and epochs never contain ':', so the two forms can't be confused.
const ep = (epoch) => (typeof epoch === 'string' && epoch ? `:${epoch}` : '');
export const newEpoch = () => b64u(crypto.getRandomValues(new Uint8Array(16)));
export const passwordHash = (env, slug, epoch, pw) => hmac(env, `pw:${slug}${ep(epoch)}:${String(pw).trim()}`);
export const adminToken = (env, slug, epoch, v) => hmac(env, `admin:${slug}${ep(epoch)}:${v}`);
export const showToken = (env, slug, epoch, v) => hmac(env, `show:${slug}${ep(epoch)}:${v}`);
export const ownerToken = (env, v) => hmac(env, `owner:${v}`);
export const personKey = (env, req) => hmac(env, `ip:${req.headers.get('CF-Connecting-IP') || 'local'}`).then((h) => h.slice(0, 22));
