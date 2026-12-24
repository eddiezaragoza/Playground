// Opens and re-locks the live Gatlinburg page without needing the original src/body.html. Run from gatlinburg/:
//   node tools/page.mjs unlock   asks for the page password, writes src/live/body.html and src/live/page.js
//   node tools/page.mjs build    asks again, writes gatlinburg.html (one folder up) with the edited body and script
// src/live/ holds the private page text, so git must ignore it. The password is never saved or printed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const LIVE = process.env.TRIP_PAGE || 'https://eddiezaragoza.com/gatlinburg.html'; // TRIP_PAGE is for testing
const at = (f) => new URL(`../${f}`, import.meta.url);
const BLOB = /(<script id="data" type="application\/json">)([\s\S]*?)(<\/script>)/;
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const b64 = (u8) => Buffer.from(u8).toString('base64');

// Shows a dot per character. Ignores the terminal's own control sequences (arrow keys, focus changes) and an empty Enter.
const input = process.stdin.setEncoding('utf8');
let pending = '';
let wake = () => {};
let ended = false;
input.on('data', (chunk) => { pending += chunk; wake(); }).on('end', () => { ended = true; wake(); });
async function askPassword() {
  const ask = 'Page password: ';
  process.stdout.write(ask);
  input.setRawMode?.(true);
  let typed = '';
  for (;;) {
    pending = pending.replace(/\u001b(\[[0-?]*[ -/]*[@-~]|O.)/g, '');
    while (pending) {
      const c = pending[0];
      pending = pending.slice(1);
      if (c === '\u0003') { console.log(); process.exit(1); }
      else if (c === '\r' || c === '\n') {
        if (norm(typed)) { input.setRawMode?.(false); console.log(); return typed; }
      } else if (c === '\u007f' || c === '\b') {
        if (typed) { typed = typed.slice(0, -1); process.stdout.write('\b \b'); }
      } else if (c >= ' ') { typed += c; process.stdout.write('•'); }
    }
    if (ended) throw new Error('No password was entered.');
    await new Promise((resolve) => { wake = resolve; });
  }
}
async function keyFor(password, salt, iterations, use) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
async function decrypt(html, password) {
  const d = JSON.parse(html.match(BLOB)[2]);
  const key = await keyFor(password, Buffer.from(d.salt, 'base64'), d.rounds, 'decrypt');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(d.iv, 'base64') }, key, Buffer.from(d.ct, 'base64'));
    return { rounds: d.rounds, ...JSON.parse(new TextDecoder().decode(plain)) };
  } catch { throw new Error("That password isn't right."); }
}

const mode = process.argv[2];
try {
  if (!['unlock', 'build'].includes(mode)) throw new Error('Use: node tools/page.mjs unlock | build');
  const res = await fetch(LIVE, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not load the live page (${res.status}).`);
  const html = await res.text();
  let password;
  let live; // in build mode, opening the live page first also catches a mistyped password
  for (let tries = 1; !live; tries++) {
    password = await askPassword();
    try { live = await decrypt(html, password); } catch (e) {
      if (tries === 5) throw e;
      console.log(`${e.message} Try again.`);
    }
  }
  if (mode === 'unlock') {
    mkdirSync(at('src/live/'), { recursive: true });
    for (const [f, now] of [['body.html', live.body], ['page.js', live.js]]) {
      writeFileSync(at(`src/live/${f}`), now);
      writeFileSync(at(`src/live/${f}.orig`), now); // build compares this with the live page
    }
    console.log('Unlocked into gatlinburg/src/live/');
  } else {
    // The .orig files are the page as it was unlocked. If the live page has moved on since, building would undo that change.
    for (const [f, now] of [['body.html', live.body], ['page.js', live.js]]) {
      if (readFileSync(at(`src/live/${f}.orig`), 'utf8') !== now) throw new Error('The live page changed after it was unlocked. Unlock it again first.');
    }
    if (/__[A-Z_]+__/.test(readFileSync(at('src/live/body.html'), 'utf8'))) throw new Error('A placeholder is still in body.html.');
    const next = JSON.stringify({ body: readFileSync(at('src/live/body.html'), 'utf8'), js: readFileSync(at('src/live/page.js'), 'utf8') });
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(password, salt, live.rounds, 'encrypt'), new TextEncoder().encode(next));
    const blob = JSON.stringify({ v: 1, rounds: live.rounds, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) });
    const out = html.replace(BLOB, (_, open, __, close) => open + blob + close);
    const check = await decrypt(out, password);
    if (JSON.stringify({ body: check.body, js: check.js }) !== next) throw new Error('The rebuilt page did not open correctly. Nothing was written.');
    writeFileSync(at('../gatlinburg.html'), out);
    console.log('Wrote gatlinburg.html');
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
input.destroy();
