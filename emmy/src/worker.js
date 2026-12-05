// Emmy's 7th birthday planning page at eddiezaragoza.com/<SLUG>.
//   /<slug>          the party code screen, then the planning page (countdown, plan, rooms, message board)
//   /<slug>/a/*      css and js
//   /<slug>/api/*    join (party code), parent sign-in, message board
// Secrets (wrangler secret put): PARTY_CODE (what guests type), ADMIN_KEY (parents' password), and PRIVATE_DETAILS:
// JSON with the house address and the room list (see private.example.json). Those stay out of this public repo, and
// nothing but the code screen is shown without the code.
import GATE_HTML from './client/gate.html';
import PAGE_HTML from './client/page.html';
import STYLE_CSS from './client/style.css';
import GATE_JS from './client/gate.js';
import PAGE_JS from './client/page.js';

export { Board } from './board.js';

const LIMITS = { nameChars: 40, textChars: 500, maxPosts: 2000 };
const EMOJI = ['🎂', '🎉', '🧱', '🎈', '🏊', '🎢', '🍕', '💖', '⭐', '🦖'];
const GUEST = 'emmy_guest';
const PARENT = 'emmy_parent';

const enc = new TextEncoder();
function b64u(buf) {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function hmac(env, msg) {
  // Keyed by both secrets: changing either one signs everybody out.
  const key = await crypto.subtle.importKey('raw', enc.encode(`${env.ADMIN_KEY}\n${env.PARTY_CODE}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
function safeEq(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.subtle.timingSafeEqual(enc.encode(a), enc.encode(b));
}
const guestToken = (env) => hmac(env, 'guest-cookie:v1');
const parentToken = (env) => hmac(env, 'parent-cookie:v1');
const personKey = (env, req) => hmac(env, `ip:${req.headers.get('CF-Connecting-IP') || 'local'}`).then((h) => h.slice(0, 22));
const ownerKey = (env, token) => hmac(env, `owner:${token}`).then((h) => h.slice(0, 22));
// Codes are compared without case or spaces: "Lego 7" and "lego7" are the same code.
const normCode = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

function headers(type, extra = {}) {
  return {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow',
    'Strict-Transport-Security': 'max-age=31536000',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'microphone=(), camera=(), geolocation=(), payment=(), usb=()',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    ...extra,
  };
}
const respond = (body, status = 200, type = 'text/html; charset=utf-8', extra = {}) => new Response(body, { status, headers: headers(type, extra) });
const json = (obj, status = 200, extra = {}) => respond(JSON.stringify(obj), status, 'application/json; charset=utf-8', extra);
const fail = (status, error) => json({ error }, status);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Fills the page with the private details. Missing or broken JSON shows "ask us" instead of failing.
function fillPage(html, base, raw) {
  let d = {};
  try { d = JSON.parse(raw || '{}') || {}; } catch {}
  const lines = Array.isArray(d.house) ? d.house.map(String).filter(Boolean) : [];
  const rooms = Array.isArray(d.rooms) ? d.rooms : [];
  const roomsHtml = rooms.length
    ? rooms.map((r, i) => `<li class="${r.birthday ? 'birthday' : r.spare ? 'spare' : ''}"><span class="num">${i + 1}</span>` +
        `<div><strong>${esc(r.who || '')}</strong><small>${esc(r.note || '')}</small></div></li>`).join('')
    : '<li><div><strong>Room list coming soon</strong></div></li>';
  return html
    .replaceAll('__BASE__', base)
    .replaceAll('__HOUSE_HTML__', lines.length ? lines.map(esc).join('<br>') : 'Ask Eddie or Connie for the address')
    .replaceAll('__HOUSE_TEXT__', esc(lines.join(', ')))
    .replaceAll('__HOUSE_Q__', esc(encodeURIComponent(lines.join(', '))))
    .replaceAll('__ROOMS_SUMMARY__', esc(d.summary || ''))
    .replaceAll('__ROOMS__', roomsHtml);
}

const cleanText = (v, max) => [...(typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()].slice(0, max).join('');

function cookieValue(req, name) {
  for (const part of (req.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}
const isGuest = async (req, env) => safeEq(cookieValue(req, GUEST), await guestToken(env)) || (await isParent(req, env));
const isParent = async (req, env) => safeEq(cookieValue(req, PARENT), await parentToken(env));
const sameOrigin = (req, url) => req.headers.get('Origin') === url.origin;

async function readJson(req, max = 8 * 1024) {
  const len = Number(req.headers.get('Content-Length'));
  if (!len || len > max) return null;
  try { return await req.json(); } catch { return null; }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const slug = (env.SLUG || 'emmy').toLowerCase();
    const base = `/${slug}`;
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path !== base && !path.startsWith(`${base}/`)) return respond('Not found', 404, 'text/plain; charset=utf-8');
    if (!env.PARTY_CODE || !env.ADMIN_KEY) return respond('This page is not set up yet (PARTY_CODE or ADMIN_KEY is missing).', 503, 'text/plain; charset=utf-8');
    const sub = path.slice(base.length) || '/';
    const stub = env.BOARD.get(env.BOARD.idFromName(slug));
    const method = req.method;
    const cookieOpts = `Path=${base}; Max-Age=${120 * 86400}; HttpOnly; Secure; SameSite=Lax`;

    if (method === 'GET') {
      if (sub === '/') {
        if (await isGuest(req, env)) return respond(fillPage(PAGE_HTML, base, env.PRIVATE_DETAILS));
        return respond(GATE_HTML.replaceAll('__BASE__', base));
      }
      const assets = { '/a/style.css': [STYLE_CSS, 'text/css'], '/a/gate.js': [GATE_JS, 'text/javascript'], '/a/page.js': [PAGE_JS, 'text/javascript'] };
      if (assets[sub]) return respond(assets[sub][0], 200, `${assets[sub][1]}; charset=utf-8`, { 'Cache-Control': 'public, max-age=300' });

      if (sub === '/api/posts') {
        if (!(await isGuest(req, env))) return fail(401, 'Please enter the party code first.');
        const mine = url.searchParams.get('me') ? await ownerKey(env, url.searchParams.get('me')) : '';
        const parent = await isParent(req, env);
        const posts = (await stub.list()).map(({ owner, ...p }) => ({ ...p, mine: owner === mine, canDelete: parent || owner === mine }));
        return json({ posts, parent });
      }
      return fail(404, 'Not found.');
    }

    if (method !== 'POST') return fail(405, 'Method not allowed.');
    if (!sameOrigin(req, url)) return fail(403, 'Please use the page on this website.');

    if (sub === '/api/join') {
      const body = await readJson(req);
      const who = await personKey(env, req);
      if (!(await stub.attempt('join', who, 30, 300))) return fail(429, 'Too many tries today. Ask Eddie or Connie for the code.');
      if (!body || !safeEq(normCode(body.code), normCode(env.PARTY_CODE))) return fail(401, "That code isn't right. Check the group text!");
      await stub.refund('join', who);
      return json({ ok: true }, 200, { 'Set-Cookie': `${GUEST}=${await guestToken(env)}; ${cookieOpts}` });
    }

    if (sub === '/api/parent') {
      const body = await readJson(req);
      const who = await personKey(env, req);
      if (!(await stub.attempt('parent', who, 10, 100))) return fail(429, 'Too many wrong passwords today.');
      if (!body || !safeEq(String(body.password || '').trim(), env.ADMIN_KEY.trim())) return fail(401, "That password isn't right.");
      await stub.refund('parent', who);
      const set = new Headers(headers('application/json; charset=utf-8'));
      set.append('Set-Cookie', `${PARENT}=${await parentToken(env)}; ${cookieOpts.replace('Lax', 'Strict')}`);
      set.append('Set-Cookie', `${GUEST}=${await guestToken(env)}; ${cookieOpts}`);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: set });
    }

    if (!(await isGuest(req, env))) return fail(401, 'Please enter the party code first.');

    if (sub === '/api/posts') {
      const b = await readJson(req);
      if (!b) return fail(400, 'That message did not come through. Please try again.');
      const name = cleanText(b.name, LIMITS.nameChars);
      const text = cleanText(b.text, LIMITS.textChars);
      const token = typeof b.me === 'string' && /^[a-f0-9]{32}$/.test(b.me) ? b.me : '';
      if (!name) return fail(400, 'Please add your name.');
      if (!text) return fail(400, 'Please write a message.');
      if (!token) return fail(400, 'Please reload the page and try again.');
      const r = await stub.add({
        who: await personKey(env, req),
        name,
        text,
        emoji: EMOJI.includes(b.emoji) ? b.emoji : EMOJI[0],
        owner: await ownerKey(env, token),
      }, { perPerson: Number(env.POSTS_PER_PERSON) || 40, siteWide: Number(env.POSTS_SITE_WIDE) || 600, maxPosts: LIMITS.maxPosts });
      return r.error ? fail(r.status, r.error) : json({ post: { ...r.post, mine: true, canDelete: true } });
    }

    const dm = sub.match(/^\/api\/posts\/([a-f0-9]{32})\/delete$/);
    if (dm) {
      const b = (await readJson(req)) || {};
      const parent = await isParent(req, env);
      const token = typeof b.me === 'string' && /^[a-f0-9]{32}$/.test(b.me) ? b.me : '';
      if (!parent && !token) return fail(403, 'Only the person who wrote it (or a parent) can delete this.');
      const status = await stub.remove(dm[1], parent ? null : await ownerKey(env, token));
      if (status === 404) return fail(404, 'That message is already gone.');
      if (status === 403) return fail(403, 'Only the person who wrote it (or a parent) can delete this.');
      return json({ ok: true });
    }
    return fail(404, 'Not found.');
  },
};
