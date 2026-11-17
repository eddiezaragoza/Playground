// Family page: sign in, edit the page (kind of event, colors, slideshow style, wording), set the cover,
// approve/hide/delete photos, change the family password, make a new slideshow link, download everything.
import { BASE, api, postJson, renderCover } from './shared.js';
import { TYPES, SCHEMES, STYLES, WORDING_FIELDS } from './presets.js';

const $ = (id) => document.getElementById(id);
let state = null;
let filter = 'all';
const HOUR = 3600 * 1000;
const SLUG = BASE.split('/').pop();

// ---------- settings form: choices, live color preview, wording defaults ----------
const wordingInput = Object.fromEntries(WORDING_FIELDS.map((f) => [f, $(`s-${f}`)]));
let initialWording = {}; // what each wording box held when the form was last filled from the server
let dirty = false; // the family changed something and hasn't saved yet: don't overwrite their edits

function addOption(select, value, label) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  select.append(o);
}
for (const [id, t] of Object.entries(TYPES)) addOption($('s-type'), id, t.label);
for (const s of SCHEMES) addOption($('s-scheme'), s.id, s.label);
for (const s of STYLES) addOption($('s-style'), s.id, s.label);
for (const s of SCHEMES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.dataset.scheme = s.id;
  b.title = s.label;
  b.setAttribute('aria-label', s.label);
  b.style.background = `linear-gradient(135deg, ${s.bg} 0 50%, ${s.accent} 50% 100%)`;
  b.addEventListener('click', () => { $('s-scheme').value = s.id; $('s-scheme').dispatchEvent(new Event('change', { bubbles: true })); });
  $('s-swatches').append(b);
}

// Shows the colors right away; they are kept only after Save.
function applyScheme(id) {
  document.documentElement.dataset.scheme = id;
  document.body.dataset.scheme = id;
  for (const b of document.querySelectorAll('.swatch')) b.classList.toggle('on', b.dataset.scheme === id);
}

// The grey text in each wording box is what guests see when the box is empty: this kind of event's default.
function updatePlaceholders() {
  const t = TYPES[$('s-type').value] || TYPES.custom;
  const name = $('s-name').value.trim() || (state && state.settings.name) || '';
  for (const f of WORDING_FIELDS) {
    const def = String(t[f] || '').replaceAll('{name}', () => name);
    wordingInput[f].placeholder = def || 'None for this kind of event';
  }
}

function fillForm(settings) {
  $('s-name').value = settings.name;
  $('s-approval').checked = settings.approval;
  $('s-guestshow').checked = settings.guestShow !== false;
  $('s-type').value = settings.type in TYPES ? settings.type : 'custom';
  $('s-scheme').value = settings.scheme;
  $('s-style').value = settings.style;
  const o = settings.overrides || {};
  for (const f of WORDING_FIELDS) wordingInput[f].value = o[f] ?? '';
  initialWording = Object.fromEntries(WORDING_FIELDS.map((f) => [f, wordingInput[f].value]));
  if (['kicker', 'titleKicker', 'cardAsk', 'notePlaceholder'].some((f) => o[f])) $('s-wording').open = true;
  applyScheme(settings.scheme);
  updatePlaceholders();
  dirty = false;
}

async function refresh() {
  try {
    state = await api('/api/admin');
  } catch (e) {
    if (e.status === 401) { $('login').hidden = false; $('panel').hidden = true; $('logout').hidden = true; return; }
    alert(e.message);
    return;
  }
  $('login').hidden = true;
  $('panel').hidden = false;
  $('logout').hidden = false;
  render();
}

function render() {
  const { settings, stats, guestUrl, showKey } = state;
  const mb = (stats.bytes / 1048576).toFixed(0);
  $('stats').innerHTML = '';
  for (const [n, label] of [[stats.photos, 'photos shared'], [stats.pending, 'waiting for you'], [stats.hidden, 'hidden'], [`${mb} MB`, `of ${Math.round((state.maxBytes || 3145728000) / 1048576).toLocaleString()} MB used`]]) {
    const d = document.createElement('div');
    d.innerHTML = '<strong></strong><span></span>';
    d.querySelector('strong').textContent = n;
    d.querySelector('span').textContent = label;
    $('stats').append(d);
  }
  $('guest-url').textContent = guestUrl;
  $('open-show').href = `${BASE}/show#${showKey}`;
  document.querySelector('.admin-head h1').textContent = settings.name;
  if (!dirty && document.activeElement?.closest('#settings-form') == null) fillForm(settings);
  const missing = stats.originalsMissing || 0;
  $('download-line').textContent = missing
    ? `Photos are full size. ${missing === 1 ? '1 photo has' : `${missing} photos have`} no full-size copy, so the slideshow copy is used for ${missing === 1 ? 'it' : 'them'}.`
    : 'Photos are full size.';
  const cp = $('cover-preview');
  cp.dataset.cover = settings.coverVersion ? `${BASE}/cover?v=${settings.coverVersion}` : '';
  renderCover(cp);
  $('cover-adjust').hidden = !settings.coverVersion;
  renderGrid();
}

function renderGrid() {
  const grid = $('grid');
  grid.textContent = '';
  const list = state.photos.filter((p) => filter === 'all' || p.status === filter);
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = filter === 'all' ? 'No photos yet. Share the guest link and they will show up here.' : 'Nothing here.';
    grid.append(p);
    return;
  }
  for (const p of list) {
    const fig = document.createElement('figure');
    fig.className = `tile ${p.status}`;
    fig.innerHTML = `<a target="_blank" rel="noopener"><img loading="lazy" alt=""></a><figcaption><b></b><span class="when"></span><span class="note"></span></figcaption><div class="actions"></div>`;
    fig.querySelector('a').href = `${BASE}/p/${p.id}`;
    fig.querySelector('img').src = `${BASE}/t/${p.id}`;
    fig.querySelector('b').textContent = p.name || 'Someone';
    fig.querySelector('.when').textContent = new Date(p.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    fig.querySelector('.note').textContent = p.note;
    if ((p.orig_state === 'none' || p.orig_state === 'uploading') && Date.now() - p.ts > HOUR) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = 'Full size missing';
      badge.title = 'The full-size photo never arrived. The slideshow copy is still here and goes in the album.';
      fig.querySelector('figcaption').append(badge);
    }
    const actions = fig.querySelector('.actions');
    const add = (label, fn, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `button tiny ${cls}`;
      b.textContent = label;
      b.onclick = async () => { b.disabled = true; try { await fn(); await refresh(); } catch (e) { alert(e.message); b.disabled = false; } };
      actions.append(b);
    };
    if (p.status === 'pending') add('Approve', () => postJson(`/api/photo/${p.id}`, { status: 'live' }));
    if (p.status === 'hidden') add('Show again', () => postJson(`/api/photo/${p.id}`, { status: 'live' }));
    if (p.status !== 'hidden') add('Hide', () => postJson(`/api/photo/${p.id}`, { status: 'hidden' }), 'secondary');
    add('Delete', async () => {
      if (!confirm('Delete this photo for good? This cannot be undone.')) throw new Error('Not deleted.');
      await postJson(`/api/photo/${p.id}`, { action: 'delete' });
    }, 'danger');
    if (p.status !== 'live') {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = p.status === 'pending' ? 'Waiting for you' : 'Hidden';
      fig.prepend(tag);
    }
    grid.append(fig);
  }
}

// ---------- sign in / out ----------
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-error').textContent = '';
  try {
    await postJson('/api/login', { password: $('password').value });
    $('password').value = '';
    refresh();
  } catch (err) { $('login-error').textContent = err.message; }
});
$('logout').addEventListener('click', async () => { await postJson('/api/logout', {}); location.reload(); });

// ---------- links ----------
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); const t = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => { btn.textContent = t; }, 1500); } catch { prompt('Copy this link:', text); }
}
$('copy-guest').addEventListener('click', (e) => copy(state.guestUrl, e.target));
$('copy-show').addEventListener('click', (e) => copy(`${location.origin}${BASE}/show#${state.showKey}`, e.target));

// ---------- new slideshow link ----------
$('new-show').addEventListener('click', () => { $('new-show-box').hidden = false; $('show-msg').textContent = ''; });
$('new-show-no').addEventListener('click', () => { $('new-show-box').hidden = true; });
$('new-show-yes').addEventListener('click', async (e) => {
  const btn = e.target;
  const msg = $('show-msg');
  btn.disabled = true;
  try {
    const r = await postJson('/api/show-link', {});
    state.showKey = r.showKey;
    $('open-show').href = `${BASE}/show#${r.showKey}`;
    $('new-show-box').hidden = true;
    msg.className = 'note-line ok';
    msg.textContent = state.settings.guestShow
      ? "New slideshow link made: copy this one for the screen. Guests can still watch from the upload page while 'Guests can watch the slideshow' is ticked. Untick it to make the slideshow private again."
      : 'New slideshow link made. The old one no longer works: copy this one for the screen.';
  } catch (err) {
    msg.className = 'note-line error';
    msg.textContent = err.message;
  } finally { btn.disabled = false; }
});

// ---------- settings ----------
$('settings-form').addEventListener('input', (e) => {
  dirty = true;
  if (e.target.id === 's-name') updatePlaceholders();
});
$('settings-form').addEventListener('change', (e) => {
  dirty = true;
  if (e.target.id === 's-type') updatePlaceholders();
  if (e.target.id === 's-scheme') applyScheme(e.target.value);
});
$('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('settings-error').textContent = '';
  const body = {
    name: $('s-name').value, approval: $('s-approval').checked, guestShow: $('s-guestshow').checked,
    type: $('s-type').value, scheme: $('s-scheme').value, style: $('s-style').value,
  };
  // Only wording the family edited is sent. Untouched boxes keep following the event type and the name;
  // a box emptied on purpose sends '' (back to the default).
  for (const f of WORDING_FIELDS) if (wordingInput[f].value !== initialWording[f]) body[f] = wordingInput[f].value;
  try {
    const r = await postJson('/api/settings', body);
    state.settings = r.settings;
    fillForm(r.settings);
    $('saved').textContent = 'Saved ✓';
    setTimeout(() => { $('saved').textContent = ''; }, 2000);
    document.activeElement?.blur();
    refresh();
  } catch (err) { $('settings-error').textContent = err.message; }
});

// ---------- family password ----------
$('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('pw-error').textContent = '';
  $('pw-saved').textContent = '';
  const pw = $('new-password').value;
  if (pw.trim().length < 4) { $('pw-error').textContent = 'The family password needs at least 4 characters.'; return; }
  try {
    await postJson('/api/password', { password: pw });
    $('new-password').value = '';
    $('pw-saved').textContent = 'Saved ✓ Share the new password with the family.';
  } catch (err) { $('pw-error').textContent = err.message; }
});

// ---------- cover photo: crop and center in the page ----------
// The editor's square is exactly the saved cover; the circle on top is what the round frames show.
const crop = { bmp: null, cx: 0, cy: 0, zoom: 1, pointers: new Map(), pinch: 0 };
const cropView = $('crop-view');
const cropCanvas = $('crop-canvas');
const cropSide = () => cropView.clientWidth;
const cropScale = () => Math.max(cropSide() / crop.bmp.width, cropSide() / crop.bmp.height) * crop.zoom;

// Keep the photo covering the whole square (no empty space can reach the circle).
function clampCrop() {
  const half = cropSide() / 2 / cropScale();
  crop.cx = Math.min(Math.max(crop.cx, half), crop.bmp.width - half);
  crop.cy = Math.min(Math.max(crop.cy, half), crop.bmp.height - half);
}
function drawCrop() {
  if (!crop.bmp) return;
  const v = cropSide();
  const dpr = window.devicePixelRatio || 1;
  if (cropCanvas.width !== Math.round(v * dpr)) { cropCanvas.width = cropCanvas.height = Math.round(v * dpr); }
  clampCrop();
  const s = cropScale();
  const g = cropCanvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, v, v);
  g.drawImage(crop.bmp, v / 2 - crop.cx * s, v / 2 - crop.cy * s, crop.bmp.width * s, crop.bmp.height * s);
  $('crop-zoom').value = String(crop.zoom);
}
function setZoom(z) { crop.zoom = Math.min(4, Math.max(1, z)); drawCrop(); }
function moveBy(dx, dy) { const s = cropScale(); crop.cx -= dx / s; crop.cy -= dy / s; drawCrop(); }

function closeCrop() {
  $('crop').hidden = true;
  crop.bmp?.close?.();
  crop.bmp = null;
  crop.pointers.clear();
}
async function openCrop(source) {
  closeCrop();
  $('crop').hidden = false;
  $('crop-error').textContent = '';
  $('crop-status').textContent = 'Loading…';
  cropView.hidden = false;
  $('crop-save').disabled = true;
  let bmp = null;
  try { bmp = await createImageBitmap(source, { imageOrientation: 'from-image' }); } catch {
    try { bmp = await createImageBitmap(source); } catch { bmp = null; }
  }
  $('crop-status').textContent = '';
  if (!bmp) {
    cropView.hidden = true;
    $('crop-error').textContent = "This photo type can't be read here. Try a JPEG or a screenshot.";
    return;
  }
  crop.bmp = bmp;
  crop.cx = bmp.width / 2;
  crop.cy = bmp.height / 2;
  crop.zoom = 1;
  $('crop-save').disabled = false;
  drawCrop();
  $('crop').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  cropView.focus({ preventScroll: true });
}

cropView.addEventListener('pointerdown', (e) => {
  cropView.setPointerCapture(e.pointerId);
  crop.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  crop.pinch = 0;
});
cropView.addEventListener('pointermove', (e) => {
  const prev = crop.pointers.get(e.pointerId);
  if (!prev || !crop.bmp) return;
  const now = { x: e.clientX, y: e.clientY };
  crop.pointers.set(e.pointerId, now);
  if (crop.pointers.size === 1) { moveBy(now.x - prev.x, now.y - prev.y); return; }
  const [a, b] = [...crop.pointers.values()];
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  if (crop.pinch) setZoom(crop.zoom * (d / crop.pinch));
  crop.pinch = d;
});
const pointerUp = (e) => { crop.pointers.delete(e.pointerId); crop.pinch = 0; };
cropView.addEventListener('pointerup', pointerUp);
cropView.addEventListener('pointercancel', pointerUp);
cropView.addEventListener('wheel', (e) => { if (!crop.bmp) return; e.preventDefault(); setZoom(crop.zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
cropView.addEventListener('keydown', (e) => {
  if (!crop.bmp) return;
  const step = e.shiftKey ? 40 : 10;
  const keys = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  if (keys[e.key]) { e.preventDefault(); moveBy(...keys[e.key]); }
  else if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(crop.zoom * 1.1); }
  else if (e.key === '-' || e.key === '_') { e.preventDefault(); setZoom(crop.zoom / 1.1); }
});
$('crop-zoom').addEventListener('input', (e) => setZoom(Number(e.target.value)));
window.addEventListener('resize', drawCrop);
$('crop-cancel').addEventListener('click', closeCrop);

$('crop-save').addEventListener('click', async () => {
  if (!crop.bmp) return;
  const side = cropSide() / cropScale(); // the visible square, in photo pixels
  const out = Math.max(1, Math.min(1200, Math.round(side)));
  const c = document.createElement('canvas');
  c.width = c.height = out;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, out, out);
  g.drawImage(crop.bmp, crop.cx - side / 2, crop.cy - side / 2, side, side, 0, 0, out, out);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
  c.width = c.height = 0;
  if (!blob) { $('crop-error').textContent = 'Could not make the cover. Please try again.'; return; }
  const form = new FormData();
  form.append('photo', blob, 'cover.jpg');
  $('crop-save').disabled = true;
  $('crop-status').textContent = 'Saving…';
  try {
    await api('/api/cover', { method: 'POST', body: form });
    closeCrop();
    refresh();
  } catch (err) {
    $('crop-error').textContent = err.message;
    $('crop-save').disabled = false;
  } finally { $('crop-status').textContent = ''; }
});

$('cover-file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) openCrop(file);
});
$('cover-adjust').addEventListener('click', async () => {
  try {
    const res = await fetch(`${BASE}/cover?v=${state.settings.coverVersion}`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('Could not load the cover photo.');
    openCrop(await res.blob());
  } catch (err) { $('crop').hidden = false; cropView.hidden = true; $('crop-save').disabled = true; $('crop-error').textContent = err.message; }
});
$('cover-remove').addEventListener('click', async () => {
  if (!confirm('Remove the cover photo?')) return;
  const form = new FormData();
  form.append('remove', '1');
  try { await api('/api/cover', { method: 'POST', body: form }); refresh(); } catch (err) { alert(err.message); }
});

for (const b of document.querySelectorAll('.tabs button')) {
  b.addEventListener('click', () => {
    filter = b.dataset.filter;
    for (const o of document.querySelectorAll('.tabs button')) o.classList.toggle('on', o === b);
    renderGrid();
  });
}

// ---------- download everything as .zip files ----------
// Photos are already compressed, so the zip just stores them (no extra squeezing): fast, and no library needed.
// Big albums are split into parts so a phone or older laptop doesn't run out of memory.
const PART_BYTES = 400 * 1048576; // small copies
const FULL_PART_BYTES = 150 * 1048576; // full-size album: smaller parts so phones and older laptops keep up
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function makeZip(files) { // files: [{ name, data: Uint8Array, date: Date }]
  const te = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = te.encode(f.name);
    const crc = crc32(f.data);
    const d = f.date;
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, time, true); local.setUint16(12, date, true);
    local.setUint32(14, crc, true); local.setUint32(18, f.data.length, true); local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(local, name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
    c.setUint32(20, f.data.length, true); c.setUint32(24, f.data.length, true); c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(c, name);
    offset += 30 + name.length + f.data.length;
  }
  const size = central.reduce((a, p) => a + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic' };
const safeName = (s) => (s || 'someone').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 30) || 'someone';
// A cell starting with = + - @ (or tab / CR) could run as a formula in Excel or Sheets: prefix a ' so it stays text.
const csvCell = (s) => {
  let v = String(s ?? '');
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return `"${v.replace(/"/g, '""')}"`;
};

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const getPhoto = async (path) => {
  const res = await fetch(`${BASE}${path}`, { credentials: 'same-origin' });
  if (!res.ok) return null;
  return { type: (res.headers.get('Content-Type') || 'image/jpeg').split(';')[0].trim(), data: new Uint8Array(await res.arrayBuffer()) };
};

// full: the full-size original where there is one (else the slideshow copy, named "-slideshow-copy");
// otherwise only the slideshow copies (smaller and quicker).
async function download(full) {
  const status = $('download-status');
  const list = [...state.photos].sort((a, b) => a.ts - b.ts); // oldest first, numbered in the order they were shared
  if (!list.length) { status.textContent = 'No photos yet.'; return; }
  const buttons = [$('download-full'), $('download-small')];
  for (const b of buttons) b.disabled = true;
  const name = full ? `${SLUG}-photos` : `${SLUG}-small-copies`;
  const rows = [['File', 'Shared by', 'Note', 'Shared at', 'Status', 'Full size']];
  let batch = [];
  let batchBytes = 0;
  let part = 1;
  let skipped = 0;
  const partBytes = full ? FULL_PART_BYTES : PART_BYTES;
  const flush = (last) => {
    if (!batch.length) return;
    if (last) batch.push({ name: 'memories.csv', data: new TextEncoder().encode('\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')), date: new Date() });
    const multi = !(last && part === 1);
    const zip = makeZip(batch);
    batch = []; // the Blob has the bytes now: let the photo arrays go
    saveBlob(zip, multi ? `${name}-part-${part}.zip` : `${name}.zip`);
    part++;
    batchBytes = 0;
  };
  try {
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      status.textContent = `Getting photo ${i + 1} of ${list.length}…`;
      let got = full && p.orig_state === 'ok' ? await getPhoto(`/o/${p.id}`) : null;
      const isFull = !!got;
      if (!got) got = await getPhoto(`/p/${p.id}`);
      if (!got) { skipped++; continue; }
      const when = new Date(p.ts);
      const suffix = full && !isFull ? '-slideshow-copy' : '';
      const file = `${String(i + 1).padStart(4, '0')}-${safeName(p.name)}${suffix}.${EXT[got.type] || 'jpg'}`;
      rows.push([file, p.name, p.note, when.toLocaleString(), p.status, isFull ? 'yes' : 'no']);
      if (batchBytes + got.data.length > partBytes) flush(false);
      batch.push({ name: file, data: got.data, date: when });
      batchBytes += got.data.length;
    }
    flush(true);
    const saved = part > 2 ? `Done. Saved in ${part - 1} parts (the last one also has memories.csv with everyone's notes).` : "Done. The zip also has memories.csv with everyone's notes.";
    status.textContent = skipped ? `Done. ${skipped} photo${skipped === 1 ? '' : 's'} couldn't be downloaded – try again.${part > 1 ? ` ${saved.slice(6)}` : ''}` : saved;
  } catch (err) {
    status.textContent = `Download stopped: ${err.message}`;
  } finally {
    for (const b of buttons) b.disabled = false;
  }
}
$('download-full').addEventListener('click', () => download(true));
$('download-small').addEventListener('click', () => download(false));

refresh();
