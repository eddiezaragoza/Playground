import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, SCHEMES, STYLES, DEFAULT_STYLE, wording, validSlug } from '../../src/presets.js';

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('every scheme passes WCAG AA for text and buttons', () => {
  for (const s of SCHEMES) {
    assert.ok(ratio(s.ink, s.bg) >= 4.5, `${s.id} ink/bg`);
    assert.ok(ratio(s.ink, s.card) >= 4.5, `${s.id} ink/card`);
    assert.ok(ratio(s.muted, s.bg) >= 4.5, `${s.id} muted/bg`);
    assert.ok(ratio(s.accentInk, s.accent) >= 4.5, `${s.id} accentInk/accent`);
    assert.ok(ratio(s.accent, s.card) >= 3, `${s.id} accent on card (outline buttons, large text)`);
  }
});
test('8 schemes, 6 styles, crossfade default, 6 types', () => {
  assert.equal(SCHEMES.length, 8);
  assert.deepEqual(STYLES.map((s) => s.id), ['crossfade', 'zoom', 'slide', 'polaroids', 'wall', 'filmstrip']);
  assert.equal(DEFAULT_STYLE, 'crossfade');
  assert.deepEqual(Object.keys(TYPES), ['memorial', 'wedding', 'birthday', 'anniversary', 'party', 'custom']);
});
test('wording fills the name and lets overrides win', () => {
  const w = wording('memorial', 'Vicki', {});
  assert.equal(w.kicker, 'In loving memory of');
  assert.match(w.cardAsk, /photos of Vicki/);
  assert.equal(wording('wedding', 'Ana & Luis', { kicker: 'Hooray for' }).kicker, 'Hooray for');
  assert.equal(wording('custom', 'X', {}).kicker, '');
});
test('slug rules', () => {
  assert.ok(validSlug('smith-wedding'));
  for (const bad of ['ab', 'owner', 'a', 'api', 'Smith', 'x'.repeat(41), '-lead', 'trail-', 'two--dash', 'sp ace']) assert.ok(!validSlug(bad), bad);
});
