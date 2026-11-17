import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hmac, safeEq, passwordHash, adminToken, showToken, ownerToken, newEpoch } from '../../src/crypto.js';
const env = { SECRET: 'unit-secret' };
test('tokens differ per slug, epoch and version, are stable, 43 chars', async () => {
  const a = await adminToken(env, 'one', 'e1', 1);
  assert.equal(a.length, 43);
  assert.equal(a, await adminToken(env, 'one', 'e1', 1));
  assert.notEqual(a, await adminToken(env, 'two', 'e1', 1));
  assert.notEqual(a, await adminToken(env, 'one', 'e1', 2));
  assert.notEqual(a, await adminToken(env, 'one', 'e2', 1), 'a recreated event (new epoch) gets new cookies');
  assert.notEqual(await showToken(env, 'one', 'e1', 1), a);
  assert.notEqual(await showToken(env, 'one', 'e1', 1), await showToken(env, 'one', 'e2', 1));
  assert.notEqual(await ownerToken(env, 1), a);
});
test('password hash depends on slug, epoch and secret', async () => {
  const h = await passwordHash(env, 'one', 'e1', 'pw');
  assert.notEqual(h, await passwordHash(env, 'two', 'e1', 'pw'));
  assert.notEqual(h, await passwordHash(env, 'one', 'e2', 'pw'));
  assert.notEqual(h, await passwordHash({ SECRET: 'other' }, 'one', 'e1', 'pw'));
  assert.ok(safeEq(h, await passwordHash(env, 'one', 'e1', ' pw ')), 'trimmed');
});
test('newEpoch is random, url-safe, 22 chars', () => {
  const a = newEpoch(), b = newEpoch();
  assert.equal(a.length, 22);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(a, b);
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
test('events without an epoch (made before epochs) keep the exact pre-change tokens and hash', async () => {
  // the formulas as they were before epochs existed (commit 9b8c274)
  assert.equal(await passwordHash(env, 'zkids', '', ' pw-x '), await hmac(env, 'pw:zkids:pw-x'));
  assert.equal(await adminToken(env, 'zkids', '', 3), await hmac(env, 'admin:zkids:3'));
  assert.equal(await showToken(env, 'zkids', '', 2), await hmac(env, 'show:zkids:2'));
  assert.equal(await adminToken(env, 'zkids', undefined, 3), await hmac(env, 'admin:zkids:3'), 'missing = empty');
  assert.notEqual(await adminToken(env, 'zkids', 'e1', 3), await hmac(env, 'admin:zkids:3'), 'a real epoch changes it');
});
