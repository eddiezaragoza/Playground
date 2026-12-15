// Guest page: pick photos, they shrink on the phone and upload two at a time, retrying through bad Wi-Fi.
import { BASE, renderCover, shrink, keepAwake, sleep } from './shared.js';
import { removeGps } from './exif-gps.js';

const $ = (id) => document.getElementById(id);
renderCover(document.querySelector('.cover'));
// The browser bar takes the scheme's background (the template can't know it).
document.querySelector('meta[name="theme-color"]')
  ?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#f7f3ee');

const NAME_KEY = 'remember-name';
try { $('name').value = localStorage.getItem(NAME_KEY) || ''; } catch { /* private mode */ }

const RAW_OK = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const RAW_MAX = 10 * 1024 * 1024;
// Full-size originals for the album download: sent in 8 MB parts, up to 30 MB, after the slideshow copy.
const PART = 8 * 1024 * 1024;
const ORIG_MAX = 30 * 1024 * 1024;
const ORIG_SKIP = new Set(['image/gif']); // the album keeps jpeg/png/webp/heic only
const awake = keepAwake();
let queue = []; // { file, li, state: 'waiting'|'sending'|'done'|'failed', name, note }
let running = false;
// Photos whose slideshow copy is in but whose full-size original gave up (offline, phone locked). The server
// takes the rest for 2 hours, so each waits here and is tried again when the page is visible and online.
const pendingOriginals = new Set(); // items, each with .origId
let resuming = false;

function onPick(e) {
  const files = [...e.target.files].filter((f) => !f.type || f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
  const skipped = e.target.files.length - files.length;
  e.target.value = '';
  if (!files.length) {
    if (skipped) alert('Only photos can be shared here (not videos).');
    return;
  }
  const name = $('name').value.trim();
  const note = $('note').value.trim();
  try { localStorage.setItem(NAME_KEY, name); } catch { /* private mode */ }
  $('note').value = ''; // a note belongs to this batch; the next batch starts fresh

  $('start').hidden = true;
  $('progress').hidden = false;
  $('done-actions').hidden = true;
  for (const file of files) {
    const li = document.createElement('li');
    li.innerHTML = '<span class="thumb"></span><span class="label">Waiting…</span>';
    $('items').prepend(li);
    queue.push({ file, li, state: 'waiting', name, note });
  }
  if (skipped) addNotice(`${skipped} video${skipped > 1 ? 's were' : ' was'} skipped. Only photos can be shared here.`);
  run();
}

function addNotice(text) {
  const li = document.createElement('li');
  li.className = 'notice';
  li.textContent = text;
  $('items').prepend(li);
}

function setState(item, state, label) {
  item.state = state;
  item.li.className = state;
  item.li.querySelector('.label').textContent = label;
}

// Changes the words next to a photo without changing its state (used once the slideshow copy is in).
function setLabel(item, label) {
  item.li.querySelector('.label').textContent = label;
}

function updateBar() {
  const total = queue.length;
  const done = queue.filter((q) => q.state === 'done').length;
  const failed = queue.filter((q) => q.state === 'failed').length;
  const pct = total ? Math.round(((done + failed) / total) * 100) : 0;
  $('bar-fill').style.width = `${pct}%`;
  document.querySelector('.bar').setAttribute('aria-valuenow', String(pct));
  if (done + failed < total) {
    $('status-title').textContent = `Sending ${done + 1 > total ? total : done + 1} of ${total}…`;
    $('status-text').textContent = "Please keep this page open until it's done.";
  }
  return { total, done, failed };
}

// A refusal from the server that no retry will change (too big, not a photo, daily limit, album full).
class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Runs `request` (returns a fetch promise) up to 5 times through bad Wi-Fi. Server errors (500, 502, 503) and
// dropped connections are retried; a refusal (any other non-2xx, or 507) throws Refused at once. `alreadyDone`
// lists statuses that, on a retry (or on any try with firstTryToo), mean the work is already on the server.
// Returns the parsed JSON body.
async function withRetry(request, { onTry, alreadyDone = [], firstTryToo = false } = {}) {
  let lastErr = 'Could not send. Check your connection and tap "Try again".';
  for (let attempt = 0; attempt < 5; attempt++) {
    onTry?.(attempt);
    let res;
    try { res = await request(); } catch { res = null; /* offline or dropped: retry */ }
    if (res) {
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      if ((attempt > 0 || firstTryToo) && alreadyDone.includes(res.status)) return { ok: true, landedEarlier: true };
      if (res.status < 500 || res.status === 507) throw new Refused(res.status, data.error || 'This photo could not be shared.');
      if (data.error) lastErr = data.error;
    }
    if (attempt < 4) await sleep([1500, 4000, 8000, 15000][attempt]);
  }
  throw new Error(lastErr);
}

const toBlob = (u8, type) => new Blob([u8], type ? { type } : {});
const hexOf = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// Location removal is best effort: if this file can't be parsed, the bytes go up unchanged.
function withoutLocation(u8) {
  try { return removeGps(u8); } catch { return u8; }
}

// Sends the slideshow copy, then (on success) the full-size original. A failed original never fails the item.
async function send(item) {
  setState(item, 'sending', 'Getting it ready…');
  const small = await shrink(item.file, 2560, 0.85, 480);
  const form = new FormData();
  if (small) {
    form.append('photo', small.photo, 'photo.jpg');
    if (small.thumb) form.append('thumb', small.thumb, 'thumb.jpg');
    showThumb(item, small.thumb || small.photo);
  } else if (RAW_OK.has(item.file.type) && item.file.size <= RAW_MAX) {
    // This browser can't redraw it, so the photo itself is the slideshow copy (location removed if possible).
    const raw = withoutLocation(new Uint8Array(await item.file.arrayBuffer()));
    form.append('photo', toBlob(raw, item.file.type), 'photo');
  } else {
    setState(item, 'failed', "This photo type can't be read here. Try taking a screenshot of it and sharing that.");
    item.final = true;
    return;
  }
  form.append('name', item.name);
  form.append('note', item.note);

  let id;
  try {
    const data = await withRetry(() => fetch(`${BASE}/api/upload`, { method: 'POST', body: form, credentials: 'same-origin' }), {
      onTry: (attempt) => setState(item, 'sending', attempt ? `Sending… (try ${attempt + 1})` : 'Sending…'),
    });
    id = data.id;
  } catch (e) {
    setState(item, 'failed', e.message);
    if (e instanceof Refused) item.final = true;
    return;
  }
  setState(item, 'done', 'Shared ✓');
  if (!id) return;
  item.origId = id;
  await tryOriginal(item);
}

// One go at an item's original. Lost connection: it waits in pendingOriginals for the next chance. A refusal
// (too big, too late, album full, damaged twice): the album just won't have this one at full size.
// Either way the slideshow copy is in, so the item stays "Shared ✓".
async function tryOriginal(item) {
  try {
    const kept = await sendOriginal(item, item.origId);
    pendingOriginals.delete(item);
    setLabel(item, kept ? 'Shared ✓ (full size too)' : 'Shared ✓');
  } catch (e) {
    if (e instanceof Refused) {
      pendingOriginals.delete(item);
      setLabel(item, 'Shared ✓');
    } else {
      pendingOriginals.add(item);
      setLabel(item, 'Shared ✓ · full size will finish when the connection is back');
    }
  }
}

// Tries every waiting original once more, one at a time (only one 30 MB file in memory), then updates the page.
async function resumeOriginals() {
  if (resuming || running || !pendingOriginals.size) return;
  if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
  resuming = true;
  holdPage();
  try {
    for (const item of [...pendingOriginals]) await tryOriginal(item);
  } finally {
    resuming = false;
    holdPage();
    finish();
  }
}

// Keeps the screen on and asks "are you sure?" on leaving while uploads or waiting originals remain.
function holdPage() {
  if (running || resuming || pendingOriginals.size) {
    awake.on();
    window.onbeforeunload = () => true;
  } else {
    awake.off();
    window.onbeforeunload = null;
  }
}

// Uploads the full-size photo (location removed when possible) in parts, then asks the server to check it.
// Returns true when the server kept it, false when it was skipped. Tries the whole thing twice, since a failed
// check makes the server drop the parts so the browser can start over.
async function sendOriginal(item, id) {
  if (item.file.size > ORIG_MAX || ORIG_SKIP.has(item.file.type)) return false;
  setLabel(item, 'Shared ✓ · sending the full-size photo…');
  const bytes = withoutLocation(new Uint8Array(await item.file.arrayBuffer()));
  if (bytes.length > ORIG_MAX) return false;
  const sha256 = hexOf(await crypto.subtle.digest('SHA-256', bytes));
  for (let round = 0; ; round++) {
    try {
      for (let part = 0, off = 0; off < bytes.length; part++, off += PART) {
        const body = bytes.subarray(off, off + PART);
        // Parts go in order, so a 409 here means the server already has this part (an earlier try landed
        // before its answer was lost, or this is a resume) or the whole photo. Carry on; the size and SHA-256
        // check at finish decides whether what the server holds is right.
        await withRetry(() => fetch(`${BASE}/api/original/${id}/part/${part}`, { method: 'POST', body, credentials: 'same-origin' }),
          { alreadyDone: [409], firstTryToo: true });
      }
      // 409 = "already complete": an earlier finish landed before its answer was lost.
      await withRetry(() => fetch(`${BASE}/api/original/${id}/finish`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ size: bytes.length, sha256, type: item.file.type || '' }),
      }), { alreadyDone: [409], firstTryToo: true });
      return true;
    } catch (e) {
      // Only a failed check (400: damaged or incomplete) is worth one fresh start: the server dropped the
      // parts, so part 0 starts clean. Too big, too late or album full won't change.
      if (round >= 1 || !(e instanceof Refused) || e.status !== 400) throw e;
    }
  }
}

function showThumb(item, blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.alt = '';
  img.onload = () => URL.revokeObjectURL(url);
  img.src = url;
  item.li.querySelector('.thumb').append(img);
}

async function run() {
  if (running) return;
  running = true;
  holdPage(); // screen on, and "are you sure?" if they try to leave mid-upload
  const worker = async () => {
    for (;;) {
      const next = queue.find((q) => q.state === 'waiting');
      if (!next) return;
      next.state = 'sending';
      await send(next);
      updateBar();
    }
  };
  updateBar();
  await Promise.all([worker(), worker()]);
  running = false;
  holdPage();
  finish();
  resumeOriginals(); // anything that gave up during the run gets one more go if we're online now
}

function finish() {
  const { done, failed } = updateBar();
  const retryable = queue.filter((q) => q.state === 'failed' && !q.final).length;
  if (failed === 0) {
    $('status-title').textContent = 'Thank you ♥';
    $('status-text').textContent = done === 1 ? 'Your photo was shared.' : `All ${done} photos were shared.`;
  } else {
    $('status-title').textContent = done ? `${done} shared, ${failed} didn't go through` : "Your photos didn't go through";
    $('status-text').textContent = retryable ? 'You can try those again below.' : 'See the notes next to each photo.';
  }
  if (pendingOriginals.size) {
    const n = pendingOriginals.size;
    $('status-text').textContent += ` ${n} full-size photo${n > 1 ? 's' : ''} will finish sending when the connection is back. Please keep this page open.`;
  }
  $('retry').hidden = retryable === 0;
  $('done-actions').hidden = false;
}

$('retry').addEventListener('click', () => {
  for (const q of queue) if (q.state === 'failed' && !q.final) setState(q, 'waiting', 'Waiting…');
  $('done-actions').hidden = true;
  run();
});
document.addEventListener('visibilitychange', resumeOriginals);
window.addEventListener('online', resumeOriginals);
$('pick').addEventListener('change', onPick);
$('snap').addEventListener('change', onPick);
