// Full flow against `wrangler dev --port 8788` (needs .dev.vars from .dev.vars.example: OWNER_KEY=test-owner-password,
// SECRET, UPLOADS_PER_PERSON=12). Run the dev server with a fresh --persist-to, then: npm run test:e2e
// Each run uses fresh addresses (CF-Connecting-IP) and event slugs so earlier runs don't get in the way.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const ORIGIN = process.env.BASE_URL || 'http://localhost:8788';
const OWNER = 'test-owner-password';
const run = Math.floor(Math.random() * 200) + 20;
const ip = (n) => `10.${run}.0.${n}`;
const SA = `t${run}a`;
const SB = `t${run}b`;
const B = `${ORIGIN}/e/${SA}`;
const BB = `${ORIGIN}/e/${SB}`;
const PASSWORD = 'pw-a';
const MB = 1024 * 1024;

const JPEG = (n = 2000) => { const b = new Uint8Array(n); b.set([0xff, 0xd8, 0xff, 0xe0]); return b; };
const PNG = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const sha = (u8) => createHash('sha256').update(u8).digest('hex');
const jsonHeaders = (extra = {}) => ({ Origin: ORIGIN, 'Content-Type': 'application/json', ...extra });

async function upload({ base = B, photo = JPEG(), thumb, name = '', note = '', from = ip(1), origin = ORIGIN } = {}) {
  const f = new FormData();
  f.append('photo', new Blob([photo]), 'p.jpg');
  if (thumb) f.append('thumb', new Blob([thumb]), 't.jpg');
  f.append('name', name);
  f.append('note', note);
  const res = await fetch(`${base}/api/upload`, { method: 'POST', body: f, headers: { Origin: origin, 'CF-Connecting-IP': from } });
  return { status: res.status, body: await res.json() };
}

let ownerCookie = '';
async function owner(path, body, method = 'POST', c = ownerCookie) {
  const res = await fetch(`${ORIGIN}/e/owner${path}`, {
    method, headers: jsonHeaders({ Cookie: c, 'CF-Connecting-IP': ip(200) }), body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}
async function login(base, password, from = ip(98)) {
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: jsonHeaders({ 'CF-Connecting-IP': from }), body: JSON.stringify({ password }) });
  return { status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], set: r.headers.get('set-cookie') };
}

let cookie = '';
async function admin(path, body, method = 'POST', base = B, c = cookie) {
  const res = await fetch(`${base}${path}`, {
    method, headers: jsonHeaders({ Cookie: c, 'CF-Connecting-IP': ip(99) }), body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}
const state = (base = B, c = cookie) => admin('/api/admin', null, 'GET', base, c).then((r) => r.body);

before(async () => {
  const r = await fetch(`${ORIGIN}/e/owner/api/login`, { method: 'POST', headers: jsonHeaders({ 'CF-Connecting-IP': ip(200) }), body: JSON.stringify({ password: OWNER }) });
  assert.equal(r.status, 200, 'owner login (is .dev.vars set up?)');
  ownerCookie = r.headers.get('set-cookie').split(';')[0];
  let c = await owner('/api/events', { slug: SA, name: 'Vicky', type: 'memorial', password: PASSWORD });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  c = await owner('/api/events', { slug: SB, name: 'Ana & Luis', type: 'wedding', password: 'pw-b', maxPhotos: 3 });
  assert.equal(c.status, 200, JSON.stringify(c.body));
});

// ---------- ported from Remember ----------

test('pages render and unknown paths 404', async () => {
  for (const p of ['', '/', '/show', '/admin', '/card']) {
    const r = await fetch(B + p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  }
  for (const a of ['guest.js', 'show.js', 'show-styles.js', 'admin.js', 'shared.js', 'style.css', 'presets.js', 'exif-gps.js']) {
    assert.equal((await fetch(`${B}/a/${a}`)).status, 200, a);
  }
  assert.equal((await fetch(`${ORIGIN}/e/${SA}x`)).status, 404);
  assert.equal((await fetch(`${B}/nope`)).status, 404);
  assert.equal((await fetch(`${B}/a/nope.js`)).status, 404);
  const qr = await fetch(`${B}/qr.svg`);
  assert.equal(qr.headers.get('content-type'), 'image/svg+xml');
  assert.match(await qr.text(), /^<svg/);
});

test('admin login: wrong password refused, right one sets a cookie', async () => {
  let r = await fetch(`${B}/api/admin`);
  assert.equal(r.status, 401);
  let l = await login(B, 'nope');
  assert.equal(l.status, 401);
  r = await fetch(`${B}/api/login`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  assert.equal(r.status, 403, 'cross-site login refused');
  l = await login(B, ` ${PASSWORD} `);
  assert.equal(l.status, 200);
  assert.match(l.set, /HttpOnly/);
  assert.match(l.set, /SameSite=Strict/);
  assert.match(l.set, /Path=\/e\/t\d+a;/);
  cookie = l.cookie;
  const s = await state();
  assert.ok(s.showKey && s.showKey.length === 43);
  // a forged cookie is not an admin
  r = await fetch(`${B}/api/admin`, { headers: { Cookie: 'moments_admin=' + 'A'.repeat(43) } });
  assert.equal(r.status, 401);
  await admin('/api/settings', { approval: false });
});

test('guests can watch the slideshow without a key while guestShow is on (live photos only)', async () => {
  let s = await state();
  assert.equal(s.settings.guestShow, true, 'on by default');
  assert.match(await (await fetch(B)).text(), /<a class="button secondary watch" href="\/e\/t\d+a\/show" >/, 'guest page shows the button');
  const live = await upload({ name: 'Live one', from: ip(40) });
  const hid = await upload({ name: 'Hidden one', from: ip(40) });
  await admin(`/api/photo/${hid.body.id}`, { status: 'hidden' });
  await admin('/api/settings', { approval: true });
  const wait = await upload({ name: 'Waiting one', from: ip(40) });
  assert.equal(wait.body.status, 'pending');
  await admin('/api/settings', { approval: false });
  let r = await fetch(`${B}/api/show`);
  assert.equal(r.status, 200, 'no key needed');
  const ids = (await r.json()).photos.map((p) => p.id);
  assert.ok(ids.includes(live.body.id));
  assert.ok(!ids.includes(hid.body.id) && !ids.includes(wait.body.id), 'hidden and waiting photos never show');

  const off = await admin('/api/settings', { guestShow: false });
  assert.equal(off.body.settings.guestShow, false);
  assert.match(await (await fetch(B)).text(), /<a class="button secondary watch" href="\/e\/t\d+a\/show" hidden>/, 'button hidden');
  assert.equal((await fetch(`${B}/api/show`)).status, 403, 'off: key needed again');
  assert.equal((await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': s.showKey } })).status, 200);
  assert.equal((await fetch(`${B}/api/show`, { headers: { Cookie: cookie } })).status, 200, 'admin cookie still works');
  for (const id of [live.body.id, hid.body.id, wait.body.id]) await admin(`/api/photo/${id}`, { action: 'delete' });
  s = await state();
  assert.equal(s.settings.guestShow, false, 'stays off (the rest of the suite expects keys)');
});

test('guests upload photos; the slideshow sees them with name and note', async () => {
  const { showKey } = await state();
  const a = await upload({ name: 'Aunt Linda', note: 'Lake Tahoe, 1987 <3', thumb: JPEG(300) });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.status, 'live');
  const b = await upload({ photo: PNG(), name: '', note: '' });
  assert.equal(b.status, 200);

  let r = await fetch(`${B}/api/show`);
  assert.equal(r.status, 403, 'slideshow data needs the key');
  r = await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': 'x'.repeat(43) } });
  assert.equal(r.status, 403);
  r = await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': showKey } });
  assert.equal(r.status, 200);
  const show = await r.json();
  const pa = show.photos.find((p) => p.id === a.body.id);
  assert.equal(pa.name, 'Aunt Linda');
  assert.equal(pa.note, 'Lake Tahoe, 1987 <3');
  assert.ok(show.photos.find((p) => p.id === b.body.id));
  assert.equal(show.style, 'crossfade');

  r = await fetch(`${B}/p/${a.body.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal((await r.arrayBuffer()).byteLength, 2000);
  r = await fetch(`${B}/t/${a.body.id}`);
  assert.equal((await r.arrayBuffer()).byteLength, 300, 'preview served');
  r = await fetch(`${B}/t/${b.body.id}`);
  assert.equal(r.headers.get('content-type'), 'image/png', 'no preview: falls back to the photo');
});

test('big photos are stored in chunks and come back byte-for-byte', async () => {
  const big = JPEG(3.5 * MB);
  for (let i = 4; i < big.length; i += 997) big[i] = i % 251;
  const r = await upload({ photo: big, from: ip(2) });
  assert.equal(r.status, 200);
  const back = new Uint8Array(await (await fetch(`${B}/p/${r.body.id}`)).arrayBuffer());
  assert.equal(back.length, big.length);
  assert.ok(back.every((v, i) => v === big[i]));
});

test('uploads that are not photos, too big, or from other sites are refused', async () => {
  let r = await upload({ photo: new TextEncoder().encode('<html><script>alert(1)</script>') });
  assert.equal(r.status, 415);
  r = await upload({ photo: new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]) }); // HEIC header
  assert.equal(r.status, 415);
  r = await upload({ photo: JPEG(11.5 * MB) });
  assert.equal(r.status, 413);
  r = await upload({ origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  const res = await fetch(`${B}/api/upload`, { method: 'PUT', headers: { Origin: ORIGIN } });
  assert.equal(res.status, 405);
});

test('names and notes are cleaned and capped', async () => {
  const r = await upload({ name: 'x'.repeat(200) + '\u0000', note: 'y'.repeat(900), from: ip(3) });
  const p = (await state()).photos.find((x) => x.id === r.body.id);
  assert.equal(p.name.length, 60);
  assert.equal(p.note.length, 500);
});

test('hiding a photo takes it out of the slideshow; admins can still see it; delete removes it', async () => {
  const r = await upload({ name: 'Hide me', from: ip(4) });
  const id = r.body.id;
  assert.equal((await admin(`/api/photo/${id}`, { status: 'hidden' })).status, 200);
  const { showKey } = await state();
  const show = await (await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': showKey } })).json();
  assert.ok(!show.photos.some((p) => p.id === id));
  assert.equal((await fetch(`${B}/p/${id}`)).status, 404, 'hidden photo not served to guests');
  assert.equal((await fetch(`${B}/p/${id}`, { headers: { Cookie: cookie } })).status, 200, 'admin still sees it');
  assert.equal((await admin(`/api/photo/${id}`, { status: 'bogus' })).status, 404);
  assert.equal((await admin(`/api/photo/${id}`, { action: 'delete' })).status, 200);
  assert.equal((await fetch(`${B}/p/${id}`, { headers: { Cookie: cookie } })).status, 404);
  assert.equal((await admin(`/api/photo/${id}`, { action: 'delete' })).status, 404);
  let res = await fetch(`${B}/api/photo/${'a'.repeat(32)}`, { method: 'POST', headers: jsonHeaders(), body: '{"action":"delete"}' });
  assert.equal(res.status, 401);
  res = await fetch(`${B}/api/photo/${'a'.repeat(32)}`, { method: 'POST', headers: { Origin: 'https://evil.example', Cookie: cookie, 'Content-Type': 'application/json' }, body: '{"action":"delete"}' });
  assert.equal(res.status, 403);
});

test('approval mode: new photos wait until the family approves them', async () => {
  await admin('/api/settings', { approval: true });
  const r = await upload({ name: 'Needs approval', from: ip(5) });
  assert.equal(r.body.status, 'pending');
  const { showKey } = await state();
  let show = await (await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': showKey } })).json();
  assert.ok(!show.photos.some((p) => p.id === r.body.id));
  await admin(`/api/photo/${r.body.id}`, { status: 'live' });
  show = await (await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': showKey } })).json();
  assert.ok(show.photos.some((p) => p.id === r.body.id));
  await admin('/api/settings', { approval: false });
});

test('settings show on the pages and are escaped', async () => {
  const s = await admin('/api/settings', { name: 'Vicky <b>', subtitle: '1958 – 2026 · "Celebration" of Life', intro: '' });
  assert.equal(s.status, 200);
  const html = await (await fetch(B)).text();
  assert.match(html, /<h1>Vicky &lt;b&gt;<\/h1>/);
  assert.match(html, /&quot;Celebration&quot;/);
  assert.match(html, /Share your favorite photos of Vicky &lt;b&gt;/, 'empty message falls back to the default');
  // text typed by the family that looks like a placeholder is not filled in again
  await admin('/api/settings', { name: '__INTRO__' });
  assert.match(await (await fetch(B)).text(), /<h1>__INTRO__<\/h1>/);
  await admin('/api/settings', { name: 'Vicky', subtitle: 'Celebration of Life' });
});

test('cover photo: set, served, removed', async () => {
  const f = new FormData();
  f.append('photo', new Blob([JPEG(5000)]), 'c.jpg');
  let r = await fetch(`${B}/api/cover`, { method: 'POST', body: f, headers: { Origin: ORIGIN, Cookie: cookie } });
  assert.equal(r.status, 200);
  const { settings } = await r.json();
  assert.ok(settings.coverVersion);
  assert.match(await (await fetch(B)).text(), /data-cover="\/e\/t\d+a\/cover\?v=\d+"/);
  assert.equal((await (await fetch(`${B}/cover`)).arrayBuffer()).byteLength, 5000);
  assert.ok(!(await state()).photos.some((p) => p.id === '_cover'), 'cover is not one of the photos');
  const rm = new FormData();
  rm.append('remove', '1');
  r = await fetch(`${B}/api/cover`, { method: 'POST', body: rm, headers: { Origin: ORIGIN, Cookie: cookie } });
  assert.equal(r.status, 200);
  assert.equal((await fetch(`${B}/cover`)).status, 404);
  r = await fetch(`${B}/api/cover`, { method: 'POST', body: f, headers: { Origin: ORIGIN } });
  assert.equal(r.status, 401);
});

test('one person is limited per day (12 in the test setup), others are not', async () => {
  const who = ip(6);
  let last;
  for (let i = 0; i < 13; i++) last = await upload({ from: who, photo: JPEG(100) });
  assert.equal(last.status, 429);
  assert.match(last.body.error, /tomorrow/);
  assert.equal((await upload({ from: ip(7), photo: JPEG(100) })).status, 200);
});

test('logout clears the cookie', async () => {
  const r = await admin('/api/logout', {});
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /Max-Age=0/);
});

// ---------- owner ----------

test('owner: login rules, list, create rules', async () => {
  let r = await fetch(`${ORIGIN}/e/owner`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /data-base="\/e\/owner"/);
  for (const a of ['owner.js', 'shared.js', 'style.css', 'presets.js']) assert.equal((await fetch(`${ORIGIN}/e/owner/a/${a}`)).status, 200, a);
  r = await fetch(`${ORIGIN}/e/owner/api/login`, { method: 'POST', headers: jsonHeaders({ 'CF-Connecting-IP': ip(201) }), body: '{"password":"nope"}' });
  assert.equal(r.status, 401);
  r = await fetch(`${ORIGIN}/e/owner/api/login`, { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ password: OWNER }) });
  assert.equal(r.status, 403);
  r = await fetch(`${ORIGIN}/e/owner/api/login`, { method: 'POST', headers: jsonHeaders({ 'CF-Connecting-IP': ip(201) }), body: JSON.stringify({ password: OWNER }) });
  assert.match(r.headers.get('set-cookie'), /Path=\/e\/owner;/);

  assert.equal((await owner('/api/events', null, 'GET', '')).status, 401);
  assert.equal((await owner('/api/events', null, 'GET', 'moments_owner=' + 'A'.repeat(43))).status, 401);
  const list = (await owner('/api/events', null, 'GET')).body.events;
  assert.equal(list.find((e) => e.slug === SA).type, 'memorial');
  assert.equal(list.find((e) => e.slug === SB).type, 'wedding');

  assert.equal((await owner('/api/events', { slug: `t${run}c`, name: 'x', type: 'party', password: 'abcd' }, 'POST', '')).status, 401, 'needs owner cookie');
  for (const slug of ['owner', 'api', 'admin', 'a', 'ab', 'Bad Slug', '-x-y', 'a--b', 'x'.repeat(41)]) {
    assert.equal((await owner('/api/events', { slug, name: 'x', type: 'party', password: 'abcd' })).status, 400, slug);
  }
  assert.equal((await owner('/api/events', { slug: `t${run}c`, name: 'x', type: 'nope', password: 'abcd' })).status, 400, 'bad type');
  assert.equal((await owner('/api/events', { slug: `t${run}c`, name: 'x', type: 'party', password: 'abc' })).status, 400, 'short password');
  assert.equal((await owner('/api/events', { slug: `t${run}c`, name: '', type: 'party', password: 'abcd' })).status, 400, 'no name');
  assert.equal((await owner('/api/events', { slug: `t${run}c`, name: 'x', type: 'party', password: 'abcd', scheme: 'neon' })).status, 400, 'bad scheme');
  assert.equal((await owner('/api/events', { slug: SA, name: 'x', type: 'party', password: 'abcd' })).status, 409, 'duplicate');
});

test('unknown events 404; secrets-missing and odd paths behave', async () => {
  for (const p of ['/e/nobody-here', '/e/nobody-here/admin', '/e/nobody-here/api/admin', '/e/', '/e/owner/nope']) {
    assert.equal((await fetch(`${ORIGIN}${p}`)).status, 404, p);
  }
  const r = await fetch(`${ORIGIN}/e/nobody-here/api/login`, { method: 'POST', headers: jsonHeaders(), body: '{"password":"x"}' });
  assert.equal(r.status, 404);
  const up = await fetch(`${ORIGIN}/e/${SA.toUpperCase()}/show?s=8`, { redirect: 'manual' });
  assert.equal(up.status, 308);
  assert.equal(up.headers.get('location'), `${B}/show?s=8`);
});

// ---------- isolation ----------

test("isolation: one event's cookie, slideshow key and photo ids don't work on another", async () => {
  cookie = (await login(B, PASSWORD)).cookie;
  const s = await state();
  assert.equal((await admin('/api/admin', null, 'GET', BB)).status, 401);
  const cbb = (await login(BB, 'pw-b')).cookie;
  assert.equal((await admin('/api/settings', { guestShow: false }, 'POST', BB, cbb)).status, 200);
  assert.equal((await fetch(`${BB}/api/show`, { headers: { 'X-Show-Key': s.showKey } })).status, 403);
  const p = s.photos.find((x) => x.status === 'live');
  assert.equal((await fetch(`${B}/p/${p.id}`)).status, 200);
  assert.equal((await fetch(`${BB}/p/${p.id}`)).status, 404);
  assert.equal((await login(BB, PASSWORD)).status, 401, "A's password is not B's");
});

// ---------- wording / scheme / style ----------

test('wording, scheme and style show on the pages', async () => {
  let html = await (await fetch(BB)).text();
  assert.match(html, /data-scheme="lavender"/);
  assert.match(html, /<p class="kicker">Celebrating<\/p>/);
  assert.match(html, /<h1>Ana &amp; Luis<\/h1>/);
  assert.match(await (await fetch(B)).text(), /<p class="kicker">In loving memory of<\/p>/);
  const cb = (await login(BB, 'pw-b')).cookie;
  let r = await admin('/api/settings', { scheme: 'ocean', style: 'polaroids', kicker: 'Together <forever>' }, 'POST', BB, cb);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.settings.wording.kicker, 'Together <forever>');
  html = await (await fetch(BB)).text();
  assert.match(html, /data-scheme="ocean"/);
  assert.match(html, /data-style="polaroids"/);
  assert.match(html, /<p class="kicker">Together &lt;forever&gt;<\/p>/);
  assert.match(await (await fetch(`${BB}/card`)).text(), /Together &lt;forever&gt;/);
  assert.equal((await admin('/api/settings', { scheme: 'neon' }, 'POST', BB, cb)).status, 400);
  assert.equal((await admin('/api/settings', { style: 'spin' }, 'POST', BB, cb)).status, 400);
  assert.equal((await admin('/api/settings', { type: 'nope' }, 'POST', BB, cb)).status, 400);
  r = await admin('/api/settings', { kicker: '' }, 'POST', BB, cb);
  assert.equal(r.body.settings.wording.kicker, 'Celebrating', 'empty override goes back to the default');
  r = await admin('/api/settings', { kicker: 'k'.repeat(500) }, 'POST', BB, cb);
  assert.equal(r.body.settings.wording.kicker.length, 200, 'capped');
  await admin('/api/settings', { kicker: '' }, 'POST', BB, cb);
});

// ---------- originals ----------

async function part(id, n, bytes, from = ip(10), base = B) {
  const r = await fetch(`${base}/api/original/${id}/part/${n}`, { method: 'POST', body: bytes, headers: { Origin: ORIGIN, 'CF-Connecting-IP': from, 'Content-Type': 'application/octet-stream' } });
  return { status: r.status, body: await r.json() };
}
async function finish(id, body, from = ip(10)) {
  const r = await fetch(`${B}/api/original/${id}/finish`, { method: 'POST', body: JSON.stringify(body), headers: jsonHeaders({ 'CF-Connecting-IP': from }) });
  return { status: r.status, body: await r.json() };
}
const original = (n) => { const b = JPEG(n); for (let i = 4; i < b.length; i += 1013) b[i] = i % 241; return b; };

test('originals: parts, checks, download', async () => {
  const up = await upload({ from: ip(10) });
  const id = up.body.id;
  let row = (await state()).photos.find((p) => p.id === id);
  assert.equal(row.orig_state, 'uploading');

  const big = original(9 * MB);
  const [p0, p1] = [big.subarray(0, 8 * MB), big.subarray(8 * MB)];
  assert.equal((await part(id, 1, p1)).status, 409, 'out of order');
  assert.equal((await part(id, 0, p0, ip(11))).status, 404, 'another person');
  assert.equal((await part(id, 0, new Uint8Array(8 * MB + 1))).status, 413, 'part too big');
  assert.equal((await part(id, 0, p0)).status, 200);
  assert.equal((await part(id, 1, p1)).status, 200);
  // wrong checksum: parts are dropped, still uploading
  let f = await finish(id, { size: big.length, sha256: '0'.repeat(64), type: 'image/jpeg' });
  assert.equal(f.status, 400);
  row = (await state()).photos.find((p) => p.id === id);
  assert.equal(row.orig_state, 'uploading');
  assert.equal(row.orig_size, 0);
  // again, properly
  assert.equal((await part(id, 0, p0)).status, 200);
  assert.equal((await part(id, 1, p1)).status, 200);
  f = await finish(id, { size: big.length, sha256: sha(big), type: 'image/jpeg' });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  row = (await state()).photos.find((p) => p.id === id);
  assert.equal(row.orig_state, 'ok');
  assert.equal(row.orig_size, big.length);
  assert.equal((await part(id, 2, p1)).status, 409, 'already complete');

  assert.equal((await fetch(`${B}/o/${id}`)).status, 401, 'originals need the family cookie');
  const r = await fetch(`${B}/o/${id}`, { headers: { Cookie: cookie } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="[a-f0-9]{32}\.jpg"$/);
  const back = new Uint8Array(await r.arrayBuffer());
  assert.equal(back.length, big.length);
  assert.equal(sha(back), sha(big));
  const st = (await state()).stats;
  assert.ok(st.bytes >= big.length, 'original counts toward bytes');
});

test('originals: over 30 MB refused; part number 8+ refused', async () => {
  const id = (await upload({ from: ip(12) })).body.id;
  const chunk = original(8 * MB);
  for (let n = 0; n < 3; n++) assert.equal((await part(id, n, chunk, ip(12))).status, 200, `part ${n}`);
  assert.equal((await part(id, 3, chunk, ip(12))).status, 413, '32 MB > 30 MB');
  assert.equal((await part(id, 8, JPEG(10), ip(12))).status, 413, 'part 8');
  assert.equal((await part('f'.repeat(32), 0, JPEG(10), ip(12))).status, 404, 'unknown photo');
});

// ---------- limits ----------

test('photo limit: B (maxPhotos 3) is full after 3', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await upload({ base: BB, from: ip(20 + i) })).status, 200);
  const r = await upload({ base: BB, from: ip(23) });
  assert.equal(r.status, 507);
  assert.match(r.body.error, /full/);
});

// ---------- links / passwords ----------

test('new slideshow link and new password sign the old ones out', async () => {
  const old = (await state()).showKey;
  const r = await admin('/api/show-link', {});
  assert.equal(r.status, 200);
  assert.equal((await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': old } })).status, 403);
  assert.equal((await fetch(`${B}/api/show`, { headers: { 'X-Show-Key': r.body.showKey } })).status, 200);
  assert.equal((await state()).showKey, r.body.showKey);

  assert.equal((await admin('/api/password', { password: 'abc' })).status, 400, 'too short');
  const p = await admin('/api/password', { password: 'pw-a-new' });
  assert.equal(p.status, 200);
  const fresh = p.headers.get('set-cookie').split(';')[0];
  assert.equal((await admin('/api/admin', null, 'GET', B, cookie)).status, 401, 'old cookie signed out');
  assert.equal((await admin('/api/admin', null, 'GET', B, fresh)).status, 200, 'fresh cookie works');
  assert.equal((await login(B, PASSWORD)).status, 401);
  assert.equal((await login(B, 'pw-a-new')).status, 200);

  // the owner can reset a family password
  assert.equal((await owner(`/api/events/${SA}/password`, { password: 'pw-a-owner' })).status, 200);
  assert.equal((await admin('/api/admin', null, 'GET', B, fresh)).status, 401);
  const l = await login(B, 'pw-a-owner');
  assert.equal(l.status, 200);
  cookie = l.cookie;
  assert.equal((await owner(`/api/events/nobody-here/password`, { password: 'abcd' })).status, 404);
});

test('owner list shows totals (recount)', async () => {
  const r = await owner(`/api/events/${SA}/recount`, {});
  assert.equal(r.status, 200);
  const e = (await owner('/api/events', null, 'GET')).body.events.find((x) => x.slug === SA);
  const st = (await state()).stats;
  assert.equal(e.photos, st.photos);
  assert.equal(e.bytes, st.bytes);
  assert.ok(e.photos > 5);
});

// ---------- delete ----------

test('delete: needs the right confirm, removes everything, the address can be reused', async () => {
  // credentials from the old event, to prove they don't carry over to a new event at the same address
  const oldCookie = (await login(BB, 'pw-b')).cookie;
  const oldShowKey = (await state(BB, oldCookie)).showKey;
  assert.equal((await fetch(`${BB}/api/show`, { headers: { 'X-Show-Key': oldShowKey } })).status, 200);
  assert.equal((await owner(`/api/events/${SB}/delete`, { confirm: 'nope' })).status, 400);
  assert.equal((await owner(`/api/events/${SB}/delete`, { confirm: SB }, 'POST', '')).status, 401);
  assert.equal((await owner(`/api/events/${SB}/delete`, { confirm: SB })).status, 200);
  assert.equal((await fetch(BB)).status, 404);
  assert.equal((await fetch(`${BB}/api/show`)).status, 404);
  assert.ok(!(await owner('/api/events', null, 'GET')).body.events.some((e) => e.slug === SB));
  assert.equal((await owner(`/api/events/${SB}/delete`, { confirm: SB })).status, 404, 'already gone');

  const c = await owner('/api/events', { slug: SB, name: 'Again', type: 'birthday', password: 'pw-b2' });
  assert.equal(c.status, 200);
  const cb = (await login(BB, 'pw-b2')).cookie;
  const s = await state(BB, cb);
  assert.equal(s.stats.photos, 0);
  assert.equal(s.settings.type, 'birthday');
  assert.equal(s.settings.scheme, 'lavender', 'old settings are gone');
  assert.equal((await admin('/api/admin', null, 'GET', BB, oldCookie)).status, 401, 'old admin cookie is dead');
  assert.equal(s.settings.guestShow, true, 'guestShow back to its default (on)');
  await admin('/api/settings', { guestShow: false }, 'POST', BB, cb); // so the key decides below
  assert.equal((await fetch(`${BB}/api/show`, { headers: { 'X-Show-Key': oldShowKey } })).status, 403, 'old slideshow key is dead');
  assert.notEqual(s.showKey, oldShowKey);
  assert.equal((await login(BB, 'pw-b')).status, 401, 'old password does not work');
});
