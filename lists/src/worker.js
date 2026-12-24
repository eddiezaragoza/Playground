// Shared checklists for any page on eddiezaragoza.com.
//   /lists              make a new list (owner password), get the snippet to paste into a page
//   /lists/embed.js     the widget: <div data-shared-list="KEY"></div> plus this script
//   /lists/api/new      POST {password, title, items}
//   /lists/api/l/<key>  GET the list, POST {ops} to change it
// A list's key is 32 random hex characters. Whoever has the key can read and edit that list, so put it only on pages
// that are themselves private (it sits inside the encrypted part of the trip pages).
import NEW_HTML from './client/new.html';
import NEW_JS from './client/new.js';
import EMBED_JS from './client/embed.js';

export { ListStore } from './list.js';

const enc = new TextEncoder();
function headers(type, extra = {}) {
  return {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow',
    'Strict-Transport-Security': 'max-age=31536000',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    ...extra,
  };
}
const respond = (body, status = 200, type = 'text/html; charset=utf-8', extra = {}) => new Response(body, { status, headers: headers(type, extra) });
const json = (obj, status = 200) => respond(JSON.stringify(obj), status, 'application/json; charset=utf-8');
const fail = (status, error) => json({ error }, status);

// Compares digests, so neither the length nor the contents leak through timing.
async function samePassword(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(String(s ?? '').trim()))));
  return crypto.subtle.timingSafeEqual(x, y);
}

async function readJson(req, max = 64 * 1024) {
  const text = await req.text();
  if (!text || text.length > max) return null;
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '');
    const get = req.method === 'GET';
    const store = (name) => env.LISTS.get(env.LISTS.idFromName(name));

    if (get && path === '/lists') return respond(NEW_HTML);
    if (get && path === '/lists/new.js') return respond(NEW_JS, 200, 'text/javascript; charset=utf-8');
    if (get && path === '/lists/embed.js') return respond(EMBED_JS, 200, 'text/javascript; charset=utf-8', { 'Cache-Control': 'public, max-age=300' });
    if (!path.startsWith('/lists/api/')) return respond('Not found', 404, 'text/plain; charset=utf-8');

    if (!get) {
      if (req.method !== 'POST') return fail(405, 'Method not allowed.');
      if (req.headers.get('Origin') !== url.origin) return fail(403, 'Please use the page on this website.');
    }

    if (path === '/lists/api/new' && !get) {
      if (!env.ADMIN_KEY) return fail(503, 'Not set up yet (ADMIN_KEY is missing).');
      const guard = store('guard');
      const who = req.headers.get('CF-Connecting-IP') || 'local';
      // Counted before the check, so a burst of guesses can't slip through. Refunded when right.
      if (!(await guard.attempt(who))) return fail(429, 'Too many wrong passwords today.');
      const b = await readJson(req);
      if (!b || !(await samePassword(b.password, env.ADMIN_KEY))) return fail(401, "That password isn't right.");
      await guard.refund(who);
      const key = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');
      const r = await store(key).create(b.title, b.items);
      return r.error ? fail(400, r.error) : json({ key });
    }

    const m = path.match(/^\/lists\/api\/l\/([a-f0-9]{32})$/);
    if (!m) return fail(404, 'Not found.');
    if (get) {
      const list = await store(m[1]).read();
      return list ? json(list) : fail(404, 'This checklist was not found.');
    }
    const b = await readJson(req);
    if (!b || !Array.isArray(b.ops) || !b.ops.length || b.ops.length > 200) return fail(400, 'That change did not come through.');
    const list = await store(m[1]).apply(b.ops);
    return list ? json(list) : fail(404, 'This checklist was not found.');
  },
};
