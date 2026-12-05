// Full flow against `npm run dev` (needs .dev.vars from .dev.vars.example).
// Run: npm run dev   (in another terminal)   then: npm run test:e2e
// Each run uses fresh addresses (CF-Connecting-IP) so the daily counters from earlier runs don't get in the way.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const ORIGIN = process.env.BASE_URL || 'http://localhost:8787';
const B = `${ORIGIN}/emmy`;
const run = Math.floor(Math.random() * 200) + 20;
const ip = (n) => `10.${run}.1.${n}`;
const token = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function post(path, body, { cookie = '', from = ip(1), origin = ORIGIN } = {}) {
  const res = await fetch(`${B}${path}`, {
    method: 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json', 'CF-Connecting-IP': from },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}
const cookieFrom = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
async function join(from = ip(1)) {
  const r = await post('/api/join', { code: ' LEGO 7 ' }, { from });
  assert.equal(r.status, 200);
  return cookieFrom(r);
}
const list = (cookie, me = '') => fetch(`${B}/api/posts?me=${me}`, { headers: { Cookie: cookie } }).then(async (r) => ({ status: r.status, body: await r.json() }));

test('without the code only the code screen shows', async () => {
  const r = await fetch(B);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Party code/);
  assert.doesNotMatch(html, /Example Street/, 'address hidden');
  assert.doesNotMatch(html, /Guest family/, 'room list hidden');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await list('')).status, 401);
  assert.equal((await fetch(`${ORIGIN}/emmyx`)).status, 404);
  assert.equal((await fetch(`${B}/nope`)).status, 404);
  for (const a of ['/a/style.css', '/a/gate.js', '/a/page.js']) assert.equal((await fetch(B + a)).status, 200, a);
});

test('party code: wrong refused, cross-site refused, right one (any case/spaces) lets you in', async () => {
  assert.equal((await post('/api/join', { code: 'nope' }, { from: ip(2) })).status, 401);
  assert.equal((await post('/api/join', { code: 'lego7' }, { origin: 'https://evil.example' })).status, 403);
  const cookie = await join(ip(2));
  assert.match(cookie, /emmy_guest=/);
  const html = await fetch(B, { headers: { Cookie: cookie } }).then((r) => r.text());
  assert.match(html, /123 Example Street<br>Davenport/);
  assert.match(html, /Guest family/);
  assert.match(html, /query=123%20Example%20Street%2C%20Davenport/);
  assert.match(html, /id="board"/);
});

test('party code: too many wrong tries are blocked', async () => {
  let last;
  for (let i = 0; i < 31; i++) last = await post('/api/join', { code: `wrong${i}` }, { from: ip(3) });
  assert.equal(last.status, 429);
});

test('message board: post, escape, list, only the writer can delete', async () => {
  const cookie = await join(ip(4));
  const me = token();
  const other = token();
  assert.equal((await post('/api/posts', { name: '', text: 'hi', me }, { cookie, from: ip(4) })).status, 400);
  assert.equal((await post('/api/posts', { name: 'A', text: '   ', me }, { cookie, from: ip(4) })).status, 400);
  assert.equal((await post('/api/posts', { name: 'A', text: 'hi', me }, { from: ip(4) })).status, 401, 'needs the code');
  const r = await post('/api/posts', { name: '<b>Sam</b>', text: 'Happy birthday Emmy! <script>x</script>', emoji: '🦖', me }, { cookie, from: ip(4) });
  assert.equal(r.status, 200);
  assert.equal(r.body.post.emoji, '🦖');
  const bad = await post('/api/posts', { name: 'B', text: 'x', emoji: 'NOT', me }, { cookie, from: ip(4) });
  assert.equal(bad.body.post.emoji, '🎂', 'unknown sticker falls back');

  const mine = await list(cookie, me);
  const p = mine.body.posts.find((x) => x.id === r.body.post.id);
  assert.ok(p.mine && p.canDelete);
  assert.equal(p.name, '<b>Sam</b>', 'stored as text; the page renders with textContent');
  assert.equal(p.owner, undefined, 'owner hash never sent');
  const theirs = await list(cookie, other);
  assert.equal(theirs.body.posts.find((x) => x.id === p.id).canDelete, false);

  assert.equal((await post(`/api/posts/${p.id}/delete`, { me: other }, { cookie, from: ip(4) })).status, 403);
  assert.equal((await post(`/api/posts/${p.id}/delete`, { me }, { cookie, from: ip(4) })).status, 200);
  assert.equal((await post(`/api/posts/${p.id}/delete`, { me }, { cookie, from: ip(4) })).status, 404);
});

test('long messages are trimmed to 500 characters', async () => {
  const cookie = await join(ip(5));
  const r = await post('/api/posts', { name: 'N'.repeat(80), text: '🎉'.repeat(900), me: token() }, { cookie, from: ip(5) });
  assert.equal([...r.body.post.text].length, 500);
  assert.equal([...r.body.post.name].length, 40);
});

test('posts per person per day are limited', async () => {
  const cookie = await join(ip(6));
  const me = token();
  let last;
  for (let i = 0; i < 7; i++) last = await post('/api/posts', { name: 'Spam', text: `m${i}`, me }, { cookie, from: ip(6) });
  assert.equal(last.status, 429); // POSTS_PER_PERSON=6 in .dev.vars
});

test('parent sign-in can delete anyone\'s message', async () => {
  const guest = await join(ip(7));
  const r = await post('/api/posts', { name: 'Kid', text: 'oops', me: token() }, { cookie: guest, from: ip(7) });
  assert.equal((await post('/api/parent', { password: 'wrong' }, { from: ip(8) })).status, 401);
  const login = await post('/api/parent', { password: 'test-parent-password' }, { from: ip(8) });
  assert.equal(login.status, 200);
  const parent = cookieFrom(login);
  assert.match(parent, /emmy_parent=/);
  assert.match(parent, /emmy_guest=/, 'parents are let in too');
  const l = await list(parent);
  assert.equal(l.body.parent, true);
  assert.ok(l.body.posts.find((x) => x.id === r.body.post.id).canDelete);
  assert.equal((await post(`/api/posts/${r.body.post.id}/delete`, {}, { cookie: parent, from: ip(8) })).status, 200);
});
