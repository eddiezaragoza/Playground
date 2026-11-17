import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hmac, safeEq, passwordHash, adminToken, showToken, ownerToken } from '../../src/crypto.js';
const env = { SECRET: 'unit-secret' };
test('tokens differ per slug and version, are stable, 43 chars', async () => {
  const a = await adminToken(env, 'one', 1);
  assert.equal(a.length, 43);
  assert.equal(a, await adminToken(env, 'one', 1));
  assert.notEqual(a, await adminToken(env, 'two', 1));
  assert.notEqual(a, await adminToken(env, 'one', 2));
  assert.notEqual(await showToken(env, 'one', 1), a);
  assert.notEqual(await ownerToken(env, 1), a);
});
test('password hash depends on slug and secret', async () => {
  const h = await passwordHash(env, 'one', 'pw');
  assert.notEqual(h, await passwordHash(env, 'two', 'pw'));
  assert.notEqual(h, await passwordHash({ SECRET: 'other' }, 'one', 'pw'));
  assert.ok(safeEq(h, await passwordHash(env, 'one', ' pw ')), 'trimmed');
});
test('safeEq and hmac edge cases', async () => {
  assert.equal(safeEq('abc', 'abc'), true);
  assert.equal(safeEq('abc', 'abd'), false);
  assert.equal(safeEq('abc', 'ab'), false);
  assert.equal(safeEq(null, 'a'), false);
  assert.equal(safeEq('', ''), false, 'empty never matches');
  await assert.rejects(() => hmac({}, 'x'), /SECRET/);
});
test('sniff recognises HEIC and readImage honours the allowed set', async () => {
  const { sniff, readImage, SLIDESHOW_TYPES, ORIGINAL_TYPES } = await import('../../src/http.js');
  const heic = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic'), 0, 0, 0, 0]);
  assert.equal(sniff(heic), 'image/heic');
  assert.equal(sniff(new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypisom')])), null);
  assert.equal(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  const file = new Blob([heic]);
  assert.equal(await readImage(file, 1000, SLIDESHOW_TYPES), null);
  assert.equal((await readImage(file, 1000, ORIGINAL_TYPES)).type, 'image/heic');
  assert.equal(await readImage(file, 4, ORIGINAL_TYPES), null, 'too big');
});
