// Builds ../gatlinburg.html, a single static page for GitHub Pages (eddiezaragoza.com/gatlinburg.html).
// Same approach as emmy/tools/build-static.mjs: everything past the password screen is encrypted with AES-GCM using a key
// derived from the password (PBKDF2-SHA-256, 600k rounds), so the public repo only holds ciphertext. Run from gatlinburg/:
//   TRIP_PASSWORD='…' node tools/build-static.mjs
// Reads private.json (git-ignored) for the cabin address if present; otherwise shows the town only.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const pass = process.env.TRIP_PASSWORD;
if (!pass) { console.error('Set TRIP_PASSWORD'); process.exit(1); }
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const ROUNDS = 600000;
const here = (f) => new URL(`../${f}`, import.meta.url);
const read = (f) => readFileSync(here(f), 'utf8');
const css = read('src/style.css');
const js = read('src/page.js');
const priv = existsSync(here('private.json')) ? JSON.parse(read('private.json')) : {};
const lines = (priv.cabin && priv.cabin.length ? priv.cabin : ['Gatlinburg, TN 37738']).map(String);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let body = read('src/body.html')
  .replaceAll('__CABIN_HTML__', lines.map(esc).join('<br>'))
  .replaceAll('__CABIN_Q__', esc(encodeURIComponent(lines.join(', '))));
if (/__[A-Z_]+__/.test(body)) throw new Error('placeholder left: ' + body.match(/__[A-Z_]+__/)[0]);

const b64 = (u8) => Buffer.from(u8).toString('base64');
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(pass)), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ body, js }))));
const blob = JSON.stringify({ v: 1, rounds: ROUNDS, salt: b64(salt), iv: b64(iv), ct: b64(ct) });

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow">
  <meta name="referrer" content="no-referrer">
  <meta name="theme-color" content="#1f4d3a">
  <title>Gatlinburg Getaway</title>
  <meta name="claude:search" content="A password-protected family trip page for a winter mountain cabin getaway. It has a countdown, a day-by-day plan, drive notes, things to do, a weather card and a packing checklist you can tick off. Snowy pine-green and sky-blue look, like a trip itinerary or vacation planner.">
  <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🏔️</text></svg>">
  <style>
${css}
  </style>
</head>
<body class="gate">
  <!-- Built by gatlinburg/tools/build-static.mjs. The page content below is encrypted; the password unlocks it in your browser. -->
  <main class="gate-wrap" id="gate">
    <header class="hero">
      <p class="kicker">Zaragoza winter break</p>
      <h1>Gatlinburg Getaway 🏔️</h1>
      <p class="lead"><strong>Sat Dec 26 – Wed Dec 30</strong><br>Snow, mountains and a cozy cabin.</p>
    </header>
    <form id="join" class="gate-form" autocomplete="off">
      <label for="code">Password</label>
      <input id="code" name="code" type="password" inputmode="numeric" autocapitalize="none" autocorrect="off" spellcheck="false" required>
      <button type="submit">Let's go! ⛷️</button>
      <p id="msg" class="msg" role="status" aria-live="polite"></p>
      <p class="fine">Family only. Ask Papa for the password.</p>
    </form>
  </main>
  <script id="data" type="application/json">${blob}</script>
  <script>
  {
    const data = JSON.parse(document.getElementById('data').textContent);
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const KEY = 'gat:pw';
    async function open(pw) {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(pw)), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: unb64(data.salt), iterations: data.rounds, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(data.iv) }, key, unb64(data.ct));
      const { body, js } = JSON.parse(new TextDecoder().decode(plain));
      document.body.className = '';
      document.body.innerHTML = body;
      const s = document.createElement('script');
      s.textContent = js;
      document.body.appendChild(s);
      if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
    }
    const form = document.getElementById('join');
    const msg = document.getElementById('msg');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button');
      btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Unlocking…';
      try {
        await open(form.code.value);
        try { localStorage.setItem(KEY, form.code.value); } catch {}
      } catch {
        msg.className = 'msg bad'; msg.textContent = "That password isn't right."; btn.disabled = false;
      }
    });
    let saved = '';
    try { saved = localStorage.getItem(KEY) || ''; } catch {}
    if (saved) open(saved).catch(() => { try { localStorage.removeItem(KEY); } catch {} });
  }
  </script>
</body>
</html>
`;
writeFileSync(new URL('../../gatlinburg.html', import.meta.url), html);
console.log(`Wrote gatlinburg.html (${html.length} bytes)`);
