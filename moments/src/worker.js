// Moments: photo sharing + live slideshow for any event, at eddiezaragoza.com/e/<slug>.
//   /e/owner             owner page: create events, list them with totals, reset a family password, delete
//   /e/<slug>            guests (no account): pick photos on their phone, they upload and go into the album
//   /e/<slug>/show#<k>   full-screen slideshow; the key is showToken(slug, epoch, showVersion)
//   /e/<slug>/admin      family: settings, cover photo, hide/approve/delete, download everything, slideshow link
//   /e/<slug>/card       printable QR card for the tables
// Secrets (wrangler secret put): OWNER_KEY (owner password), SECRET (signs every cookie, link and password hash).
// Without both, every address answers 503 (fail closed).
import GUEST_HTML from './client/guest.html';
import GUEST_JS from './client/guest.js';
import SHOW_HTML from './client/show.html';
import SHOW_JS from './client/show.js';
import SHOW_STYLES_JS from './client/show-styles.js';
import ADMIN_HTML from './client/admin.html';
import ADMIN_JS from './client/admin.js';
import CARD_HTML from './client/card.html';
import OWNER_HTML from './client/owner.html';
import OWNER_JS from './client/owner.js';
import STYLE_CSS from './client/style.css';
import SHARED_JS from './client/shared.js';
import PRESETS_JS from './client/presets.js';
import EXIF_JS from './client/exif-gps.js';
import { TYPES, SCHEMES, STYLES, DEFAULT_SCHEME, DEFAULT_STYLE, WORDING_FIELDS, wording, validSlug } from './presets.js';
import { safeEq, passwordHash, adminToken, showToken, ownerToken, personKey, newEpoch } from './crypto.js';
import { respond, json, fail, esc, cleanText, cookieValue, readJson, readImage, photoResponse, qrSvg } from './http.js';

export { EventStore } from './event.js';
export { Registry } from './registry.js';

const MB = 1024 * 1024;
const LIMITS = {
  photoBytes: 10 * MB, // one slideshow copy after the phone shrinks it
  thumbBytes: 300 * 1024,
  bodyBytes: 11 * MB, // whole upload request (photo + preview + name + note)
  partBytes: 8 * MB, // one part of a full-size original
  nameChars: 60,
  noteChars: 500,
  maxPhotos: 3000,
  eventBytes: 1.5 * 1024 * MB, // default per event (env MAX_BYTES)
  accountBytes: 3 * 1024 * MB, // no new events past this (free plan: 5 GB of DO storage for the whole account)
};
// Caps for the text settings; wording fields not listed get 200.
const TEXT_CAPS = { name: 60, subtitle: 120, intro: 600 };
const TYPE_IDS = new Set(Object.keys(TYPES));
const SCHEME_IDS = new Set(SCHEMES.map((s) => s.id));
const STYLE_IDS = new Set(STYLES.map((s) => s.id));
const ADMIN_COOKIE = 'moments_admin';
const OWNER_COOKIE = 'moments_owner';
const OWNER_BASE = '/e/owner';
const TEXT = 'text/plain; charset=utf-8';
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif' };

// What the pages show. cfg comes from EventStore.config() (all settings are strings).
function pageSettings(cfg) {
  const w = wording(cfg.type, cfg.name, cfg.overrides || {});
  return {
    name: cfg.name,
    subtitle: w.subtitle,
    intro: w.intro,
    approval: cfg.approval === '1',
    guestShow: cfg.guestShow !== '0', // missing = on (events made before this setting)
    coverVersion: cfg.coverVersion || '',
    type: cfg.type,
    scheme: cfg.scheme || DEFAULT_SCHEME,
    style: cfg.style || DEFAULT_STYLE,
    maxPhotos: Number(cfg.maxPhotos) || LIMITS.maxPhotos,
    wording: w,
    overrides: cfg.overrides || {},
  };
}

// One pass over the template, so text the family typed (say "__INTRO__") is never filled in again.
function fill(html, base, s, origin) {
  const guestUrl = `${origin}${base}`;
  const w = s.wording || {};
  const values = {
    BASE: base,
    NAME: s.name,
    SUBTITLE: s.subtitle,
    INTRO: s.intro,
    COVER: s.coverVersion ? `${base}/cover?v=${s.coverVersion}` : '',
    INITIAL: [...String(s.name || '').trim()][0] || '♥',
    GUEST_URL: guestUrl,
    GUEST_URL_SHORT: guestUrl.replace(/^https?:\/\//, ''),
    SCHEME: s.scheme || DEFAULT_SCHEME,
    STYLE: s.style || DEFAULT_STYLE,
    KICKER: w.kicker || '',
    TITLE_KICKER: w.titleKicker || '',
    CARD_ASK: w.cardAsk || '',
    NOTE_PLACEHOLDER: w.notePlaceholder || '',
    WATCH_HIDDEN: s.guestShow ? '' : 'hidden',
  };
  return html.replace(/__([A-Z]+(?:_[A-Z]+)*)__/g, (m, k) => (k in values ? esc(values[k]) : m));
}

const sameOrigin = (req, url) => req.headers.get('Origin') === url.origin;
const cookie = (name, value, path, maxAge) => `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
const asset = (body, type) => respond(body, 200, `${type}; charset=utf-8`, { 'Cache-Control': 'public, max-age=300' });
const ASSETS = {
  'style.css': [STYLE_CSS, 'text/css'], 'shared.js': [SHARED_JS, 'text/javascript'], 'presets.js': [PRESETS_JS, 'text/javascript'],
};
const EVENT_ASSETS = { ...ASSETS, 'guest.js': [GUEST_JS, 'text/javascript'], 'show.js': [SHOW_JS, 'text/javascript'], 'show-styles.js': [SHOW_STYLES_JS, 'text/javascript'],
  'admin.js': [ADMIN_JS, 'text/javascript'], 'exif-gps.js': [EXIF_JS, 'text/javascript'] };
const OWNER_ASSETS = { ...ASSETS, 'owner.js': [OWNER_JS, 'text/javascript'] };

// Text settings from a request, cleaned and capped. Unknown keys and nulls are ignored. Returns { out } or { error }.
function cleanSettings(b) {
  const out = {};
  if (b.name !== undefined && b.name !== null) {
    const name = cleanText(b.name, TEXT_CAPS.name);
    if (!name) return { error: 'Please give the event a name.' };
    out.name = name;
  }
  for (const f of WORDING_FIELDS) if (b[f] !== undefined && b[f] !== null) out[f] = cleanText(b[f], TEXT_CAPS[f] || 200);
  if (b.approval !== undefined && b.approval !== null) out.approval = b.approval === true || b.approval === '1' || b.approval === 1;
  if (b.guestShow !== undefined && b.guestShow !== null) out.guestShow = b.guestShow === true || b.guestShow === '1' || b.guestShow === 1;
  if (b.type !== undefined && b.type !== null) { if (!TYPE_IDS.has(b.type)) return { error: 'Unknown event type.' }; out.type = b.type; }
  if (b.scheme !== undefined && b.scheme !== null) { if (!SCHEME_IDS.has(b.scheme)) return { error: 'Unknown color scheme.' }; out.scheme = b.scheme; }
  if (b.style !== undefined && b.style !== null) { if (!STYLE_IDS.has(b.style)) return { error: 'Unknown slideshow style.' }; out.style = b.style; }
  return { out };
}
const goodPassword = (pw) => typeof pw === 'string' && pw.trim().length >= 4 && pw.length <= 200;

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (!path.startsWith('/e/')) return respond('Not found', 404, TEXT);
    if (!env.OWNER_KEY || !env.SECRET) return respond('This page is not set up yet (OWNER_KEY or SECRET is missing).', 503, TEXT);
    const method = req.method;
    if (method !== 'GET' && method !== 'POST') return fail(405, 'Method not allowed.');
    if (method === 'POST' && !sameOrigin(req, url)) return fail(403, 'Please use the page on this website.');

    const registry = env.REGISTRY.get(env.REGISTRY.idFromName('registry'));
    const later = (p) => ctx.waitUntil(Promise.resolve(p).catch(() => {})); // best effort, after the response
    const seg = path.split('/')[2];
    const rest = path.slice(3 + seg.length) || '/';

    if (seg === 'owner') return owner(req, env, url, rest, registry, later);

    // Friendly for typed addresses: /e/Smith-Wedding goes to /e/smith-wedding.
    if (seg !== seg.toLowerCase() && validSlug(seg.toLowerCase())) {
      return Response.redirect(`${url.origin}/e/${seg.toLowerCase()}${rest === '/' ? '' : rest}${url.search}`, 308);
    }
    if (!validSlug(seg)) return fail(404, 'Not found.');
    return event(req, env, url, seg, rest, registry, later);
  },
};

// ---------- owner ----------
async function owner(req, env, url, sub, registry, later) {
  const method = req.method;
  const isOwner = async () => safeEq(cookieValue(req, OWNER_COOKIE), await ownerToken(env, await registry.ownerVersion()));

  if (method === 'GET') {
    if (sub === '/') return respond(OWNER_HTML.replaceAll('__BASE__', OWNER_BASE));
    const am = sub.match(/^\/a\/([a-z-]+\.(?:js|css))$/);
    if (am && OWNER_ASSETS[am[1]]) return asset(...OWNER_ASSETS[am[1]]);
    if (sub === '/api/events') {
      if (!(await isOwner())) return fail(401, 'Please sign in.');
      const events = (await registry.list()).map((e) => ({ ...e, url: `${url.origin}/e/${e.slug}` }));
      return json({ events, totalBytes: await registry.totalBytes(), accountBytes: LIMITS.accountBytes,
        eventBytes: Number(env.MAX_BYTES) || LIMITS.eventBytes, types: Object.keys(TYPES) });
    }
    return fail(404, 'Not found.');
  }

  if (sub === '/api/login') {
    const body = await readJson(req);
    const who = await personKey(env, req);
    if (!(await registry.take(`owner:${who}`, 20))) return fail(429, 'Too many wrong passwords today. Try again tomorrow.');
    if (!(await registry.take('owner:all', 100))) { await registry.give(`owner:${who}`); return fail(429, 'Too many wrong passwords today. Try again tomorrow.'); }
    if (!body || !safeEq(String(body.password || '').trim(), String(env.OWNER_KEY).trim())) return fail(401, "That password isn't right.");
    await registry.give(`owner:${who}`);
    await registry.give('owner:all');
    const token = await ownerToken(env, await registry.ownerVersion());
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(OWNER_COOKIE, token, OWNER_BASE, 30 * 86400) });
  }
  if (sub === '/api/logout') return json({ ok: true }, 200, { 'Set-Cookie': cookie(OWNER_COOKIE, '', OWNER_BASE, 0) });

  if (!(await isOwner())) return fail(401, 'Please sign in.');

  if (sub === '/api/events') {
    const b = await readJson(req);
    if (!b) return fail(400, 'Bad request.');
    const slug = typeof b.slug === 'string' ? b.slug.trim().toLowerCase() : '';
    if (!validSlug(slug)) return fail(400, 'The address can use a-z, 0-9 and single dashes (3 to 40 characters), and some words are reserved.');
    const name = cleanText(b.name, TEXT_CAPS.name);
    if (!name) return fail(400, 'Please give the event a name.');
    if (!TYPE_IDS.has(b.type)) return fail(400, 'Unknown event type.');
    const scheme = b.scheme ?? DEFAULT_SCHEME;
    const style = b.style ?? DEFAULT_STYLE;
    if (!SCHEME_IDS.has(scheme)) return fail(400, 'Unknown color scheme.');
    if (!STYLE_IDS.has(style)) return fail(400, 'Unknown slideshow style.');
    if (!goodPassword(b.password)) return fail(400, 'The family password needs at least 4 characters.');
    let maxPhotos = LIMITS.maxPhotos;
    if (b.maxPhotos !== undefined && b.maxPhotos !== null) {
      maxPhotos = Number(b.maxPhotos);
      if (!Number.isInteger(maxPhotos) || maxPhotos < 1 || maxPhotos > LIMITS.maxPhotos) return fail(400, `Photo limit must be 1 to ${LIMITS.maxPhotos}.`);
    }
    if ((await registry.totalBytes()) >= LIMITS.accountBytes) return fail(507, 'Storage is full. Delete an old event first.');
    if (await registry.has(slug)) return fail(409, 'That address is already taken.');
    const stub = env.EVENTS.get(env.EVENTS.idFromName(slug));
    const epoch = newEpoch();
    const ok = await stub.init({ slug, name, type: b.type, scheme, style, pwHash: await passwordHash(env, slug, epoch, b.password), maxPhotos, epoch });
    if (!ok) return fail(409, 'That address is already taken.'); // orphan storage: refuse rather than adopt it
    await registry.add(slug, name, b.type);
    return json({ ok: true, slug, url: `${url.origin}/e/${slug}` });
  }

  const em = sub.match(/^\/api\/events\/([a-z0-9-]+)\/(password|delete|recount)$/);
  if (em) {
    const [, slug, action] = em;
    if (!validSlug(slug)) return fail(404, 'Event not found.');
    const stub = env.EVENTS.get(env.EVENTS.idFromName(slug));
    const b = (await readJson(req)) || {};
    if (action === 'password') {
      if (!goodPassword(b.password)) return fail(400, 'The family password needs at least 4 characters.');
      const cfg = await stub.config();
      if (!cfg) return fail(404, 'Event not found.');
      const v = await stub.setPassword(await passwordHash(env, slug, cfg.epoch || '', b.password));
      return v === null ? fail(404, 'Event not found.') : json({ ok: true });
    }
    if (action === 'delete') {
      if (b.confirm !== slug) return fail(400, 'Type the event address to confirm.');
      const r = await stub.destroy();
      const listed = await registry.remove(slug);
      return r || listed ? json({ ok: true }) : fail(404, 'Event not found.');
    }
    const st = await stub.stats();
    if (!st) return fail(404, 'Event not found.');
    await registry.update(slug, { photos: st.photos, bytes: st.bytes });
    return json({ ok: true, photos: st.photos, bytes: st.bytes });
  }
  return fail(404, 'Not found.');
}

// ---------- one event ----------
async function event(req, env, url, slug, sub, registry, later) {
  const method = req.method;
  const base = `/e/${slug}`;
  const stub = env.EVENTS.get(env.EVENTS.idFromName(slug));
  const cfg = await stub.config();
  if (!cfg) return method === 'GET' && !sub.startsWith('/api/') ? respond('Not found', 404, TEXT) : fail(404, 'Not found.');
  const epoch = cfg.epoch || ''; // '' for events made before epochs existed (same tokens as before)
  const settings = pageSettings(cfg);
  const maxBytes = Number(env.MAX_BYTES) || LIMITS.eventBytes;
  const adminTok = () => adminToken(env, slug, epoch, Number(cfg.pwVersion) || 1);
  const showTok = () => showToken(env, slug, epoch, Number(cfg.showVersion) || 1);
  const isAdmin = async () => safeEq(cookieValue(req, ADMIN_COOKIE), await adminTok());
  const syncTotals = (t) => { if (t) later(registry.update(slug, { photos: t.photos, bytes: t.bytes })); };

  if (method === 'GET') {
    const pages = { '/': GUEST_HTML, '/show': SHOW_HTML, '/admin': ADMIN_HTML, '/card': CARD_HTML };
    if (pages[sub]) return respond(fill(pages[sub], base, settings, url.origin));
    const am = sub.match(/^\/a\/([a-z-]+\.(?:js|css))$/);
    if (am && EVENT_ASSETS[am[1]]) return asset(...EVENT_ASSETS[am[1]]);
    if (sub === '/qr.svg') return respond(qrSvg(`${url.origin}${base}`), 200, 'image/svg+xml', { 'Cache-Control': 'public, max-age=3600' });

    if (sub === '/cover') {
      const p = await stub.getPhoto('_cover', 'full', false);
      return p ? photoResponse(p, 'public, max-age=86400') : fail(404, 'No cover photo yet.');
    }
    const m = sub.match(/^\/(p|t)\/([a-f0-9]{32})$/);
    if (m) {
      const p = await stub.getPhoto(m[2], m[1] === 't' ? 'thumb' : 'full', !(await isAdmin()));
      // private: browsers keep it (the slideshow loops without re-downloading); shared caches don't.
      return p ? photoResponse(p, 'private, max-age=604800') : fail(404, 'Photo not found.');
    }
    const om = sub.match(/^\/o\/([a-f0-9]{32})$/);
    if (om) {
      if (!(await isAdmin())) return fail(401, 'Please sign in.');
      const p = await stub.getOriginal(om[1]);
      if (!p) return fail(404, 'No full-size photo for this one.');
      return photoResponse(p, 'private, no-store', { 'Content-Disposition': `attachment; filename="${om[1]}.${EXT[p.type] || 'bin'}"` });
    }

    if (sub === '/api/show') {
      // Guests may watch without a key when the family allows it (live photos only, like /p/<id>).
      const ok = settings.guestShow || safeEq(req.headers.get('X-Show-Key') || '', await showTok()) || (await isAdmin());
      if (!ok) return fail(403, 'This slideshow link is not valid. Copy it again from the admin page.');
      const photos = (await stub.list(true)).map(({ id, ts, name, note }) => ({ id, ts, name, note }));
      return json({ name: settings.name, subtitle: settings.subtitle, coverVersion: settings.coverVersion,
        type: settings.type, scheme: settings.scheme, style: settings.style, wording: settings.wording, photos });
    }
    if (sub === '/api/admin') {
      if (!(await isAdmin())) return fail(401, 'Please sign in.');
      return json({ settings, stats: await stub.stats(), photos: await stub.list(false), showKey: await showTok(),
        guestUrl: `${url.origin}${base}`, maxBytes });
    }
    return fail(404, 'Not found.');
  }

  // ---------- guests: share a photo ----------
  if (sub === '/api/upload') {
    const len = Number(req.headers.get('Content-Length'));
    if (!len) return fail(411, 'Please try again.');
    if (len > LIMITS.bodyBytes) return fail(413, 'That photo is too large.');
    let form;
    try { form = await req.formData(); } catch { return fail(400, 'That upload did not come through. Please try again.'); }
    const photo = await readImage(form.get('photo'), LIMITS.photoBytes);
    if (!photo) return fail(415, "That file isn't a photo we can show. Try a screenshot of it instead.");
    const thumb = await readImage(form.get('thumb'), LIMITS.thumbBytes);
    const r = await stub.addPhoto({
      who: await personKey(env, req),
      bytes: photo.bytes,
      type: photo.type,
      thumb: thumb && thumb.type === 'image/jpeg' ? thumb.bytes : null,
      name: cleanText(form.get('name'), LIMITS.nameChars),
      note: cleanText(form.get('note'), LIMITS.noteChars),
    }, {
      perPerson: Number(env.UPLOADS_PER_PERSON) || 400,
      siteWide: Number(env.UPLOADS_SITE_WIDE) || 4000,
      maxPhotos: LIMITS.maxPhotos,
      maxBytes,
    });
    if (r.error) return fail(r.status, r.error);
    syncTotals(r.totals);
    return json({ ok: true, id: r.id, status: r.photoStatus });
  }

  // Full-size original for the album download, in parts of up to 8 MB, from the same person who shared the photo.
  const partM = sub.match(/^\/api\/original\/([a-f0-9]{32})\/part\/(\d{1,3})$/);
  if (partM) {
    const len = Number(req.headers.get('Content-Length'));
    if (!len) return fail(411, 'Please try again.');
    if (len > LIMITS.partBytes) return fail(413, 'This part is too big.');
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength !== len || bytes.byteLength > LIMITS.partBytes) return fail(400, 'This part did not arrive complete.');
    const r = await stub.addOriginalPart(partM[1], await personKey(env, req), Number(partM[2]), bytes, maxBytes);
    return r.status === 200 ? json({ ok: true, parts: r.parts, size: r.size }) : fail(r.status, r.error);
  }
  const finM = sub.match(/^\/api\/original\/([a-f0-9]{32})\/finish$/);
  if (finM) {
    const b = await readJson(req);
    if (!b) return fail(400, 'Bad request.');
    const r = await stub.finishOriginal(finM[1], await personKey(env, req), { size: b.size, sha256: b.sha256, type: b.type });
    if (r.status !== 200) return fail(r.status, r.error);
    syncTotals(r.totals);
    return json({ ok: true, type: r.type });
  }

  // ---------- family ----------
  if (sub === '/api/login') {
    const body = await readJson(req);
    const who = await personKey(env, req);
    if (!(await stub.loginAttempt(who, 20, 200))) return fail(429, 'Too many wrong passwords today. Try again tomorrow.');
    const pw = body && typeof body.password === 'string' ? body.password : '';
    if (!pw.trim() || !(await stub.checkPassword(await passwordHash(env, slug, epoch, pw)))) return fail(401, "That password isn't right.");
    await stub.loginRefund(who);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(ADMIN_COOKIE, await adminTok(), base, 90 * 86400) });
  }
  if (sub === '/api/logout') return json({ ok: true }, 200, { 'Set-Cookie': cookie(ADMIN_COOKIE, '', base, 0) });

  if (!(await isAdmin())) return fail(401, 'Please sign in.');

  if (sub === '/api/settings') {
    const b = await readJson(req);
    if (!b || typeof b !== 'object') return fail(400, 'Bad request.');
    const c = cleanSettings(b);
    if (c.error) return fail(400, c.error);
    const next = await stub.setSettings(c.out);
    if (c.out.name !== undefined || c.out.type !== undefined) later(registry.update(slug, { name: next.name, type: next.type }));
    return json({ settings: pageSettings(next) });
  }
  if (sub === '/api/password') {
    const b = await readJson(req);
    if (!b || !goodPassword(b.password)) return fail(400, 'The family password needs at least 4 characters.');
    const v = await stub.setPassword(await passwordHash(env, slug, epoch, b.password));
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(ADMIN_COOKIE, await adminToken(env, slug, epoch, v), base, 90 * 86400) });
  }
  if (sub === '/api/show-link') {
    const v = await stub.newShowLink();
    return json({ ok: true, showKey: await showToken(env, slug, epoch, v) });
  }
  if (sub === '/api/cover') {
    const len = Number(req.headers.get('Content-Length'));
    if (!len || len > LIMITS.bodyBytes) return fail(413, 'That photo is too large.');
    const form = await req.formData().catch(() => null);
    if (form && form.get('remove') === '1') return json({ settings: pageSettings(await stub.removeCover()) });
    const photo = form && (await readImage(form.get('photo'), LIMITS.photoBytes));
    if (!photo) return fail(415, "That file isn't a photo we can show.");
    return json({ settings: pageSettings(await stub.setCover(photo.bytes, photo.type)) });
  }
  const pm = sub.match(/^\/api\/photo\/([a-f0-9]{32})$/);
  if (pm) {
    const b = await readJson(req);
    if (!b) return fail(400, 'Bad request.');
    if (b.action === 'delete') {
      const r = await stub.remove(pm[1]);
      if (!r || !r.found) return fail(404, 'Photo not found.');
      syncTotals(r.totals);
      return json({ ok: true });
    }
    return (await stub.setStatus(pm[1], b.status)) ? json({ ok: true }) : fail(404, 'Photo not found.');
  }
  return fail(404, 'Not found.');
}
