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

test('style.css has a color block for every scheme, with every token', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../src/client/style.css', import.meta.url), 'utf8');
  for (const s of SCHEMES) {
    const m = css.match(new RegExp(`html\\[data-scheme="${s.id}"\\][^{]*\\{([^}]*)\\}`));
    assert.ok(m, `style.css has no block for scheme ${s.id}`);
    const toks = { bg: s.bg, card: s.card, ink: s.ink, muted: s.muted, line: s.line, accent: s.accent,
      'accent-ink': s.accentInk, 'accent-soft': s.soft, show: s.show, glow: s.glow };
    for (const [k, v] of Object.entries(toks)) assert.ok(m[1].includes(`--${k}:${v};`), `${s.id} --${k} should be ${v}`);
    assert.ok(m[1].includes(`color-scheme: ${s.id === 'midnight' ? 'dark' : 'light'}`), `${s.id} color-scheme`);
  }
  assert.ok(!/prefers-color-scheme/.test(css), 'schemes are fixed looks; no OS dark-mode override');
});

test('wording keeps $& and $\' in a name literal', () => {
  const name = "A $& and $' B";
  const w = wording('memorial', name, {});
  assert.ok(w.intro.includes(name), w.intro);
  assert.equal(wording('birthday', name, { kicker: 'For {name}!' }).kicker, `For ${name}!`);
});
