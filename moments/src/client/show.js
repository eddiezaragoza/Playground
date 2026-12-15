// Slideshow: goes through every shared photo in shuffled order, shows new photos first as they arrive,
// and drops photos the family hides. ?s=8 sets the seconds per photo (default 7). The look comes from a
// renderer in show-styles.js (event setting, ?style=<id>, S cycles); this file owns the queue.
import { api, renderCover, keepAwake } from './shared.js';
import { STYLES } from './presets.js';
import { createRenderer } from './show-styles.js';

const $ = (id) => document.getElementById(id);
const BASE = document.body.dataset.base;
const params = new URLSearchParams(location.search);
const SECONDS = Math.min(60, Math.max(3, Number(params.get('s')) || 7));
const POLL_MS = 20000;
const TITLE_EVERY = 25; // show the "In loving memory" card again after this many photos
const key = location.hash.slice(1);
const guest = !key; // a guest from the guest page (allowed when the family turned on "Guests can watch")

renderCover(document.querySelector('#title-card .cover'));

const photos = new Map(); // id -> { id, name, note, ts }
let fresh = []; // ids that arrived while the show was running: shown next, oldest first
const freshIds = new Set(); // fresh ids not drawn yet (wall/polaroids/filmstrip outline them)
let deck = []; // shuffled ids still to show this round
let history = []; // ids already shown (for the back key)
let histPos = -1;
let sinceTitle = 0; // photo-equivalents since the title card (a wall tile counts as a fraction of a photo)
let lastDelay = SECONDS * 1000;
let timer = null;
let paused = false;
let started = false;
let showCaptions = params.get('captions') !== '0';
let showQr = params.has('qr') ? params.get('qr') !== '0' : !guest; // guests are already on the guest page
let lastId = null;
const awake = keepAwake();
const stage = $('stage');
const styleIds = STYLES.map((s) => s.id);
let styleId = [params.get('style'), document.body.dataset.style].find((s) => styleIds.includes(s)) || styleIds[0];
let r = null;
let toastTimer = null;

function useStyle(id) {
  if (r) r.destroy();
  styleId = id;
  document.body.dataset.activeStyle = id;
  r = createRenderer(id, stage, { seconds: SECONDS, count: () => photos.size });
  r.setCaptions(showCaptions);
  r.pause(paused);
  if ($('title-card').classList.contains('on')) r.title(true);
}

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2000);
}

async function nextStyle() {
  const id = styleIds[(styleIds.indexOf(styleId) + 1) % styleIds.length];
  useStyle(id);
  toast(`Style: ${STYLES.find((s) => s.id === id).label}`);
  if ($('title-card').classList.contains('on')) return schedule();
  clearTimeout(timer);
  const cur = history[histPos];
  if (cur && photos.has(cur)) await showPhoto(cur, false);
  schedule();
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

async function load(first) {
  let data;
  try {
    data = await api('/api/show', { headers: key ? { 'X-Show-Key': key } : {} });
  } catch (e) {
    if (e.status === 403 || e.status === 401) {
      $('start-msg').textContent = e.message;
      $('go').hidden = true;
      return false;
    }
    return true; // network hiccup: keep showing what we have and try again later
  }
  const seen = new Set();
  for (const p of data.photos) {
    seen.add(p.id);
    if (!photos.has(p.id)) {
      photos.set(p.id, p);
      if (!first) { fresh.push(p.id); freshIds.add(p.id); }
    } else photos.set(p.id, p);
  }
  for (const id of [...photos.keys()]) if (!seen.has(id)) photos.delete(id); // hidden or deleted by the family
  fresh = fresh.filter((id) => photos.has(id));
  for (const id of freshIds) if (!photos.has(id)) freshIds.delete(id);
  deck = deck.filter((id) => photos.has(id));
  if (history.some((id) => !photos.has(id))) {
    histPos = history.slice(0, histPos + 1).filter((id) => photos.has(id)).length - 1;
    history = history.filter((id) => photos.has(id));
  }
  if (r && r.prune(new Set(photos.keys())) && started && !paused) schedule(); // a wall/strip refills its gap soon
  const n = photos.size;
  $('count').textContent = n === 0 ? 'Photos people share will appear here.' : `${n} photo${n === 1 ? '' : 's'} shared with love`;
  if (first) $('start-msg').textContent = n ? `${n} photo${n === 1 ? '' : 's'} so far. New photos appear automatically as people share them.` : 'No photos yet. They will appear automatically as people share them.';
  return true;
}

function refill() {
  if (deck.length) return;
  deck = shuffle([...photos.keys()]);
  if (deck.length > 1 && deck[deck.length - 1] === lastId) deck.unshift(deck.pop()); // no repeat across rounds
}

function nextId() {
  if (fresh.length) return fresh.shift();
  refill();
  return deck.pop() || null;
}

// The id nextId() will return, without taking it (for preloading). Reshuffles early if the deck is empty.
function peekId() {
  if (fresh.length) return fresh[0];
  refill();
  return deck[deck.length - 1] || null;
}

function preload(id) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(img.src));
    img.onerror = () => resolve(null);
    img.src = `${BASE}/p/${id}`;
  });
}

// One Image kept warm with the next photo so it is in the browser cache when its turn comes.
const ahead = new Image();
function preloadNext() {
  const id = peekId();
  if (id && !ahead.src.endsWith(`/p/${id}`)) ahead.src = `${BASE}/p/${id}`;
}

function showTitle() {
  $('title-card').classList.add('on');
  r.title(true);
  $('caption').hidden = true;
  sinceTitle = 0;
}

async function showPhoto(id, count = true) {
  const src = await preload(id);
  if (!src) { photos.delete(id); return false; }
  const p = photos.get(id);
  if (!p) return false; // hidden while it loaded
  const wasFresh = freshIds.delete(id);
  await r.show({ id, src, name: p.name || '', note: p.note || '', fresh: wasFresh });
  if ($('title-card').classList.contains('on')) { $('title-card').classList.remove('on'); r.title(false); }
  setCaption(p);
  lastId = id;
  if (count) sinceTitle += Math.min(1, lastDelay / (SECONDS * 1000));
  return true;
}

function setCaption(p) {
  const cap = $('caption');
  if (r.caption !== 'box') { cap.hidden = true; return; }
  const who = p && p.name ? `Shared by ${p.name}` : '';
  const note = p && p.note ? p.note : '';
  cap.querySelector('.who').textContent = who;
  cap.querySelector('.note').textContent = note.length > 220 ? `${note.slice(0, 217)}…` : note;
  cap.hidden = !showCaptions || (!who && !note);
}

async function advance(step = 1) {
  clearTimeout(timer);
  if (step < 0) {
    if (histPos > 0) { histPos--; await showPhoto(history[histPos]); }
  } else if (histPos < history.length - 1) {
    histPos++;
    await showPhoto(history[histPos]);
  } else if (!photos.size || (sinceTitle >= TITLE_EVERY && !fresh.length)) {
    showTitle();
  } else {
    let id = nextId();
    let tries = 0;
    let ok = false;
    while (id && !(ok = await showPhoto(id)) && tries++ < 5) id = nextId();
    if (id && ok) { history.push(id); if (history.length > 300) history.shift(); histPos = history.length - 1; }
  }
  preloadNext();
  schedule();
}

function schedule() {
  clearTimeout(timer);
  if (paused) return;
  const titleOn = $('title-card').classList.contains('on');
  lastDelay = !photos.size ? 5000 : titleOn ? SECONDS * 1000 : r.tickMs;
  timer = setTimeout(() => advance(1), lastDelay);
}

function setPaused(v) {
  paused = v;
  $('paused').hidden = !v;
  r.pause(v);
  if (v) clearTimeout(timer); else schedule();
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function applyToggles() {
  $('qr').hidden = !showQr;
  r.setCaptions(showCaptions);
  const id = history[histPos];
  if (id && photos.has(id) && !$('title-card').classList.contains('on')) setCaption(photos.get(id));
}

async function start() {
  if (started) return;
  started = true;
  $('start').hidden = true;
  document.documentElement.requestFullscreen?.().catch(() => {});
  awake.on();
  showTitle();
  timer = setTimeout(() => advance(1), 4000);
  setInterval(() => load(false), POLL_MS);
}

document.addEventListener('keydown', (e) => {
  if (!started) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } return; }
  if (e.key === ' ' || e.key === 'k') { e.preventDefault(); setPaused(!paused); }
  else if (e.key === 'ArrowRight') advance(1);
  else if (e.key === 'ArrowLeft') advance(-1);
  else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === 'c' || e.key === 'C') { showCaptions = !showCaptions; applyToggles(); }
  else if (e.key === 'q' || e.key === 'Q') { showQr = !showQr; applyToggles(); }
  else if (e.key === 's' || e.key === 'S') nextStyle();
});

// Hide the mouse pointer when it isn't moving.
let idle;
document.addEventListener('mousemove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => document.body.classList.add('idle'), 2500);
});
document.addEventListener('dblclick', () => started && toggleFullscreen());

$('go').addEventListener('click', start);
// Phones have no keyboard: for guests a tap on the left third goes back, anywhere else goes forward.
if (guest) {
  document.querySelector('.start-box .keys').textContent = 'Tap the right side for the next photo, the left side to go back.';
  $('stage').addEventListener('click', (e) => { if (started) advance(e.clientX < innerWidth / 3 ? -1 : 1); });
}
useStyle(styleId);
applyToggles();
load(true);
