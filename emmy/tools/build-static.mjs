// Builds ../emmy.html: a single static page for GitHub Pages (eddiezaragoza.com/emmy.html) while the Worker isn't deployed.
// Everything past the password screen (plan, address, rooms, tickets...) is encrypted with AES-GCM using a key derived
// from the password (PBKDF2-SHA-256, 600k rounds), so the public repo only holds ciphertext. No message board: that needs
// the Worker. Run from emmy/:
//   EMMY_PASSWORD='your phrase' node tools/build-static.mjs
// Reads private.json (git-ignored) for the address and rooms. Passwords ignore case, spaces and punctuation.
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const pass = process.env.EMMY_PASSWORD;
if (!pass) { console.error('Set EMMY_PASSWORD'); process.exit(1); }
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const ROUNDS = 600000;

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const page = read('src/client/page.html');
const css = read('src/client/style.css');
const js = read('src/client/page.js');
const d = JSON.parse(read('private.json'));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const lines = d.house.map(String);
const rooms = d.rooms.map((r, i) => `<li class="${r.birthday ? 'birthday' : r.spare ? 'spare' : ''}"><span class="num">${i + 1}</span>` +
  `<div><strong>${esc(r.who)}</strong><small>${esc(r.note || '')}</small></div></li>`).join('');

// The body between <body> and the script tag, without the message board, the board tab and the parents' sign-in.
let body = page.slice(page.indexOf('<body>') + 6, page.indexOf('<script'));
body = body
  .replace(/\s*<a href="#board">[^<]*<\/a>/, '')
  .replace(/<section id="board"[\s\S]*?<\/section>/, '')
  .replace(/<details id="parent">[\s\S]*?<\/details>/, '')
  .replaceAll('__HOUSE_HTML__', lines.map(esc).join('<br>'))
  .replaceAll('__HOUSE_TEXT__', esc(lines.join(', ')))
  .replaceAll('__HOUSE_Q__', esc(encodeURIComponent(lines.join(', '))))
  .replaceAll('__ROOMS_SUMMARY__', esc(d.summary || ''))
  .replaceAll('__ROOMS__', rooms);
if (/__[A-Z_]+__/.test(body)) throw new Error('placeholder left: ' + body.match(/__[A-Z_]+__/)[0]);

const b64 = (u8) => Buffer.from(u8).toString('base64');
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(pass)), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ROUNDS, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const payload = JSON.stringify({ body, js });
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(payload)));
const blob = JSON.stringify({ v: 1, rounds: ROUNDS, salt: b64(salt), iv: b64(iv), ct: b64(ct) });

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow">
  <meta name="referrer" content="no-referrer">
  <meta name="theme-color" content="#e3000b">
  <title>Emmy's 7th Birthday</title>
  <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🎂</text></svg>">
  <style>
${css}
  </style>
</head>
<body class="gate">
  <!-- Built by emmy/tools/build-static.mjs. The page content below is encrypted; the password unlocks it in your browser. -->
  <main class="gate-card brick" id="gate">
    <div class="studs" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <p class="kicker">You're invited to</p>
    <h1>Emmy's <span class="seven">7th</span> Birthday Adventure</h1>
    <p class="lead">LEGOLAND Florida &amp; pool house sleepover<br><strong>Sat Dec 12 – Sun Dec 13</strong></p>
    <form id="join" autocomplete="off">
      <label for="code">Password</label>
      <input id="code" name="code" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="From the group text" required>
      <button type="submit">Let's build! 🧱</button>
      <p id="msg" class="msg" role="status" aria-live="polite"></p>
    </form>
    <p class="fine">The password keeps the house address and the kids' info private.</p>
  </main>
  <script id="data" type="application/json">${blob}</script>
  <script>
  {
    const data = JSON.parse(document.getElementById('data').textContent);
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const KEY = 'emmy:pw';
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
      btn.disabled = true;
      msg.className = 'msg';
      msg.textContent = 'Unlocking…';
      try {
        await open(form.code.value);
        try { localStorage.setItem(KEY, form.code.value); } catch {}
      } catch {
        msg.className = 'msg bad';
        msg.textContent = "That password isn't right. Check the group text!";
        btn.disabled = false;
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
writeFileSync(new URL('../../emmy.html', import.meta.url), html);
console.log(`Wrote emmy.html (${html.length} bytes)`);
