// Emmy's birthday page: countdown, calendar file, packing checklist and the message board.
(() => {
  const base = location.pathname.replace(/\/+$/, '');
  const $ = (id) => document.getElementById(id);

  // ---------- countdown ----------
  // LEGOLAND Florida is on Eastern time; December is EST (UTC-5).
  const START = Date.parse('2026-12-12T10:00:00-05:00');
  const CHECKOUT = Date.parse('2026-12-13T10:00:00-05:00');
  const pad = (n) => String(n).padStart(2, '0');
  function tick() {
    const now = Date.now();
    if (now >= CHECKOUT) {
      $('cd-title').textContent = 'Thank you for celebrating Emmy! 💖';
      $('clock').hidden = true;
      $('cd-note').textContent = 'Leave a note on the message board with your favorite moment.';
      return false;
    }
    if (now >= START) {
      $('cd-title').textContent = "It's party time! 🎉";
      $('clock').hidden = true;
      $('cd-note').textContent = 'Happy 7th birthday, Emmy!';
      return true;
    }
    let s = Math.floor((START - now) / 1000);
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    $('cd-d').textContent = d;
    $('cd-h').textContent = pad(h);
    $('cd-m').textContent = pad(m);
    $('cd-s').textContent = pad(s);
    return true;
  }
  if (tick()) { const t = setInterval(() => { if (!tick()) clearInterval(t); }, 1000); }

  // ---------- calendar file ----------
  const house = (document.getElementById('where').dataset.house || '').replace(/[\\,;]/g, (c) => `\\${c}`).replace(/[\r\n]+/g, ' ');
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//eddiezaragoza.com//emmy//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', 'UID:emmy-7th-legoland-2026@eddiezaragoza.com', 'DTSTAMP:20261201T000000Z',
    'DTSTART:20261212T143000Z', 'DTEND:20261212T210000Z',
    "SUMMARY:Emmy's 7th birthday - LEGOLAND (meet at entrance 10 AM)",
    'LOCATION:LEGOLAND Florida Resort\\, 1 Legoland Way\\, Winter Haven\\, FL 33884',
    'DESCRIPTION:Arrive and park by 9:30 AM. Meet at the front entrance at 10:00 AM.',
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', "DESCRIPTION:Emmy's LEGOLAND day is tomorrow!", 'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT', 'UID:emmy-7th-sleepover-2026@eddiezaragoza.com', 'DTSTAMP:20261201T000000Z',
    'DTSTART:20261212T210000Z', 'DTEND:20261213T150000Z',
    "SUMMARY:Emmy's 7th birthday sleepover (pool house)",
    `LOCATION:${house}`,
    'DESCRIPTION:Check-in 4:00 PM Saturday. Checkout 10:00 AM Sunday.',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
  $('ics').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));

  // ---------- packing checklist (saved on this device) ----------
  const PACK = 'emmy:pack';
  let packed = {};
  try { packed = JSON.parse(localStorage.getItem(PACK) || '{}'); } catch {}
  for (const box of document.querySelectorAll('#checklist input')) {
    box.checked = !!packed[box.dataset.k];
    box.addEventListener('change', () => {
      packed[box.dataset.k] = box.checked;
      try { localStorage.setItem(PACK, JSON.stringify(packed)); } catch {}
    });
  }

  // ---------- message board (only on the Worker version; the static page has no server) ----------
  if (!$('post')) return;
  const EMOJI = ['🎂', '🎉', '🧱', '🎈', '🏊', '🎢', '🍕', '💖', '⭐', '🦖'];
  const ME_KEY = 'emmy:me';
  let me = '';
  try { me = localStorage.getItem(ME_KEY) || ''; } catch {}
  if (!/^[a-f0-9]{32}$/.test(me)) {
    me = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem(ME_KEY, me); } catch {}
  }
  const nameBox = $('p-name');
  const textBox = $('p-text');
  try { nameBox.value = localStorage.getItem('emmy:name') || ''; } catch {}
  let emoji = EMOJI[0];
  const picker = $('emoji');
  EMOJI.forEach((e, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = e;
    b.setAttribute('aria-pressed', String(i === 0));
    b.setAttribute('aria-label', `Sticker ${e}`);
    b.addEventListener('click', () => {
      emoji = e;
      for (const o of picker.querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b));
    });
    picker.appendChild(b);
  });
  const left = () => { $('p-left').textContent = `${500 - [...textBox.value].length} left`; };
  textBox.addEventListener('input', left);

  function ago(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  let posts = [];
  function render() {
    const list = $('posts');
    list.textContent = '';
    for (const p of posts) {
      const li = document.createElement('li');
      if (p.mine) li.className = 'mine';
      const sticker = document.createElement('span');
      sticker.className = 'sticker';
      sticker.textContent = p.emoji;
      const body = document.createElement('div');
      const head = document.createElement('p');
      head.className = 'who';
      const name = document.createElement('strong');
      name.textContent = p.name;
      const when = document.createElement('small');
      when.textContent = ago(p.ts);
      head.append(name, ' ', when);
      const text = document.createElement('p');
      text.className = 'text';
      text.textContent = p.text;
      body.append(head, text);
      li.append(sticker, body);
      if (p.canDelete) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'del';
        del.textContent = 'Delete';
        del.addEventListener('click', () => remove(p));
        li.append(del);
      }
      list.append(li);
    }
    $('posts-empty').hidden = posts.length > 0;
  }

  async function load() {
    try {
      const res = await fetch(`${base}/api/posts?me=${me}`, { cache: 'no-store' });
      if (res.status === 401) { location.reload(); return; }
      if (!res.ok) return;
      const body = await res.json();
      posts = body.posts;
      document.body.classList.toggle('parent', !!body.parent);
      render();
    } catch {}
  }

  async function send(url, data) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, body };
  }

  $('post').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    const msg = $('p-msg');
    btn.disabled = true;
    msg.className = 'msg';
    msg.textContent = 'Posting…';
    try {
      const r = await send(`${base}/api/posts`, { name: nameBox.value, text: textBox.value, emoji, me });
      if (r.ok) {
        try { localStorage.setItem('emmy:name', nameBox.value.trim()); } catch {}
        posts = [r.body.post, ...posts.filter((p) => p.id !== r.body.post.id)];
        render();
        textBox.value = '';
        left();
        msg.textContent = 'Posted! 🎉';
      } else {
        msg.className = 'msg bad';
        msg.textContent = r.body.error || 'That did not post. Please try again.';
      }
    } catch {
      msg.className = 'msg bad';
      msg.textContent = 'No connection. Please try again.';
    }
    btn.disabled = false;
  });

  async function remove(p) {
    if (!confirm('Delete this message?')) return;
    try {
      const r = await send(`${base}/api/posts/${p.id}/delete`, { me });
      if (r.ok || r.body.error === 'That message is already gone.') {
        posts = posts.filter((x) => x.id !== p.id);
        render();
      } else alert(r.body.error || 'Could not delete. Please try again.');
    } catch { alert('No connection. Please try again.'); }
  }

  load();
  // New messages show up without reloading, but only while the page is on screen.
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });

  // ---------- parent sign-in ----------
  $('parent-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('pw-msg');
    try {
      const r = await send(`${base}/api/parent`, { password: $('pw').value });
      msg.className = r.ok ? 'msg' : 'msg bad';
      msg.textContent = r.ok ? 'Signed in. You can delete any message now.' : (r.body.error || 'Please try again.');
      if (r.ok) { $('pw').value = ''; load(); }
    } catch { msg.className = 'msg bad'; msg.textContent = 'No connection. Please try again.'; }
  });
})();
