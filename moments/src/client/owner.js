// Owner page: sign in, see every event with its totals and storage, create an event, reset a family password,
// delete an event (type its address to confirm). No alert/confirm/prompt: messages appear on the page.
import { api, postJson } from './shared.js';
import { TYPES, SCHEMES, STYLES, validSlug } from './presets.js';

const $ = (id) => document.getElementById(id);
const MB = 1048576;
const SPACE_MB = 5000; // the whole Cloudflare account (free plan); Poof and Vicki's page share it
const mb = (b) => Math.round(b / MB).toLocaleString();
let state = null;

// "Make one for me": 3 random words from this list joined by dashes (300 words, about 27 million passwords).
const WORDS = (
  'apple acorn amber anchor angel arrow aspen autumn badge bagel bakery balloon bamboo banjo barn basket beach beacon bear bell ' +
  'berry birch biscuit blossom blue boat bonnet book breeze brick bridge brook bubble bucket bunny butter button cabin cactus cake ' +
  'camel candle canoe canyon cardinal carrot castle cedar cello chalk cherry chestnut cider cinnamon circle clover cloud coast cocoa comet ' +
  'compass cookie copper coral cotton cozy crane crayon creek cricket crown crystal cupcake daisy dawn deer desert diamond dolphin dove ' +
  'dragon dream drum dune eagle echo elm ember falcon feather fern fiddle field fig firefly flame flute fog forest fox ' +
  'garden garnet gentle ginger glacier globe golden goose grape harbor harvest hazel heart heron hill honey horizon island ivory ivy ' +
  'jade jasmine jelly jewel jolly kettle kite kiwi koala lace ladder lagoon lake lantern lark lemon lilac lily linen lion ' +
  'lotus lucky maple marble meadow melody mint mitten moon morning moss mountain muffin nectar nest noodle oak oasis ocean olive ' +
  'orange orchard otter owl panda paper parade peach peanut pearl pebble pecan penguin pepper piano pickle pine pixel planet plum ' +
  'pocket pony poppy prairie pretzel puffin pumpkin quail quartz quiet quilt rabbit rain raven reef ribbon river robin rocket rose ' +
  'ruby saddle sage sail salmon sandal satin scarf shell silver sky sled snow sparrow spice spring spruce star stone storm ' +
  'sugar summer sun sunny swan sweater tango teapot thunder tiger toast topaz torch tulip tundra turtle twig umbrella valley velvet ' +
  'violet violin walnut waffle water wave willow wind winter wolf wren yarn yellow zebra zephyr zinnia almond aurora basil bloom ' +
  'bonfire breezy bright calm canary caramel cheer citrus clever cobalt cosmic crisp dapper dazzle dimple doodle dusk fable fiesta flannel ' +
  'frost giggle glow gravy grove happy hearth hopper jasper juniper kindle lullaby mango marigold merry mocha nimble nutmeg opal pansy'
).split(' ');
function makePassword() {
  const r = crypto.getRandomValues(new Uint32Array(3));
  return [...r].map((n) => WORDS[n % WORDS.length]).join('-');
}

function addOption(select, value, label) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  select.append(o);
}
for (const [id, t] of Object.entries(TYPES)) addOption($('c-type'), id, t.label);
for (const s of SCHEMES) addOption($('c-scheme'), s.id, s.label);
for (const s of STYLES) addOption($('c-style'), s.id, s.label);

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    const t = btn.textContent;
    btn.textContent = 'Copied ✓';
    setTimeout(() => { btn.textContent = t; }, 1500);
    return true;
  } catch {
    btn.textContent = 'Select and copy';
    return false;
  }
}
// Fallback when the clipboard is blocked: select the text so a long-press / Ctrl+C copies it.
function selectText(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

async function refresh() {
  try {
    state = await api('/api/events');
  } catch (e) {
    if (e.status === 401) { $('login').hidden = false; $('panel').hidden = true; $('logout').hidden = true; return; }
    $('login').hidden = true;
    $('panel').hidden = false;
    $('list-msg').className = 'note-line error';
    $('list-msg').textContent = e.message;
    return;
  }
  $('login').hidden = true;
  $('panel').hidden = false;
  $('logout').hidden = false;
  renderStorage();
  renderEvents();
  checkSlug();
}

function renderStorage() {
  const used = state.totalBytes / MB;
  const pct = Math.min(100, (used / SPACE_MB) * 100);
  $('storage-bar').firstElementChild.style.width = `${pct.toFixed(1)}%`;
  $('storage-bar').setAttribute('aria-valuenow', String(Math.round(used)));
  $('storage-text').textContent = `Moments uses ${mb(state.totalBytes)} of ${SPACE_MB.toLocaleString()} MB (Poof and Vicki's page also use this space).`;
  const full = state.totalBytes >= state.accountBytes;
  $('storage-hint').textContent = `${state.events.length} ${state.events.length === 1 ? 'event' : 'events'}. Each event can hold up to ${mb(state.eventBytes)} MB. `
    + (full ? `New events are paused: Moments is past ${mb(state.accountBytes)} MB. Delete an old event first.`
      : `New events can be made until Moments reaches ${mb(state.accountBytes)} MB.`);
}

function cell(tr, text, label, cls = '') {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  if (label) td.dataset.label = label;
  if (text !== undefined) td.textContent = text;
  tr.append(td);
  return td;
}

function renderEvents() {
  const body = $('events');
  body.textContent = '';
  if (!state.events.length) {
    const tr = document.createElement('tr');
    cell(tr, 'No events yet. Create one below.', '', 'empty').colSpan = 7;
    body.append(tr);
    return;
  }
  const events = [...state.events].sort((a, b) => (b.created || 0) - (a.created || 0));
  for (const e of events) {
    const tr = document.createElement('tr');
    tr.className = 'event-row';
    tr.dataset.slug = e.slug;
    const nameTd = cell(tr);
    const b = document.createElement('b');
    b.textContent = e.name;
    nameTd.append(b);
    const addr = cell(tr, undefined, 'Address');
    const a = document.createElement('a');
    a.className = 'addr';
    a.href = e.url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = e.url.replace(/^https?:\/\//, '');
    addr.append(a);
    cell(tr, (TYPES[e.type] || {}).label || e.type, 'Kind');
    cell(tr, String(e.photos || 0), 'Photos', 'num');
    cell(tr, mb(e.bytes || 0), 'MB', 'num');
    cell(tr, e.created ? new Date(e.created).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : '', 'Created');
    const acts = document.createElement('div');
    acts.className = 'acts';
    cell(tr).append(acts);

    const panelRow = document.createElement('tr');
    panelRow.className = 'panel-row';
    panelRow.hidden = true;
    const panel = cell(panelRow);
    panel.colSpan = 7;

    const link = (label, href) => {
      const l = document.createElement('a');
      l.className = 'button tiny secondary';
      l.href = href;
      l.target = '_blank';
      l.rel = 'noopener';
      l.textContent = label;
      acts.append(l);
    };
    const button = (label, fn, cls = 'secondary') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `button tiny ${cls}`;
      btn.textContent = label;
      btn.addEventListener('click', () => fn(btn));
      acts.append(btn);
      return btn;
    };
    link('Open admin', `${e.url}/admin`);
    button('Guest link', async (btn) => {
      if (await copyText(e.url, btn)) return;
      btn.textContent = 'Guest link';
      // Clipboard blocked: show the link in the row panel, selected, ready to copy by hand.
      const d = box('<p>Copy the guest link:</p><p class="mono"></p><div class="row"><button type="button" class="button small secondary">Close</button></div>');
      const code = d.querySelector('.mono');
      code.textContent = e.url;
      d.querySelector('button').addEventListener('click', () => closePanel(panelRow));
      openPanel(panelRow, panel, d);
      selectText(code);
    });
    link('QR cards', `${e.url}/card`);
    button('New family password', () => openPanel(panelRow, panel, passwordPanel(e, panelRow)));
    button('Delete', () => openPanel(panelRow, panel, deletePanel(e, panelRow)), 'danger');

    body.append(tr, panelRow);
  }
}

// One open panel at a time.
function openPanel(row, td, content) {
  for (const r of document.querySelectorAll('.events tr.panel-row')) if (r !== row) { r.hidden = true; r.firstElementChild.textContent = ''; }
  td.textContent = '';
  td.append(content);
  row.hidden = false;
  content.querySelector('input')?.focus();
}
const closePanel = (row) => { row.hidden = true; row.firstElementChild.textContent = ''; };

function box(html) {
  const d = document.createElement('div');
  d.className = 'confirm-box';
  d.innerHTML = html;
  return d;
}

function passwordPanel(e, row) {
  const d = box(`<p>A new family password for <b></b>. Everyone on the family page signs in again with it.</p>
    <div class="field"><div class="pw-row"><input type="text" minlength="4" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="New family password">
    <button type="button" class="button small secondary" data-act="make">Make one for me</button></div></div>
    <div class="row"><button type="button" class="button small" data-act="save">Save password</button>
    <button type="button" class="button small secondary" data-act="cancel">Cancel</button></div>
    <p class="note-line" role="status"></p>`);
  d.querySelector('b').textContent = e.name;
  const input = d.querySelector('input');
  const msg = d.querySelector('.note-line');
  input.value = makePassword();
  d.querySelector('[data-act=make]').addEventListener('click', () => { input.value = makePassword(); });
  d.querySelector('[data-act=cancel]').addEventListener('click', () => closePanel(row));
  const save = d.querySelector('[data-act=save]');
  save.addEventListener('click', async () => {
    msg.className = 'note-line';
    msg.textContent = '';
    const pw = input.value;
    if (pw.trim().length < 4) { msg.className = 'note-line error'; msg.textContent = 'The family password needs at least 4 characters.'; return; }
    save.disabled = true;
    try {
      await postJson(`/api/events/${e.slug}/password`, { password: pw });
      msg.className = 'note-line ok';
      msg.textContent = '';
      const t = document.createElement('span');
      t.textContent = 'Saved ✓ New family password: ';
      const code = document.createElement('span');
      code.className = 'mono';
      code.textContent = pw;
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'button tiny secondary';
      c.textContent = 'Copy';
      c.addEventListener('click', async () => { if (!(await copyText(pw, c))) selectText(code); });
      msg.append(t, code, ' ', c);
    } catch (err) {
      msg.className = 'note-line error';
      msg.textContent = err.message;
    } finally { save.disabled = false; }
  });
  return d;
}

function deletePanel(e, row) {
  const d = box(`<p><b>Delete this event for good?</b> Every photo and note is removed and cannot be brought back.
    Download the album from the family page first if anyone wants it.</p>
    <label class="field"><span>Type the address <span class="mono"></span> to confirm</span>
    <input type="text" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <div class="row"><button type="button" class="button small danger" data-act="delete" disabled>Delete event</button>
    <button type="button" class="button small secondary" data-act="cancel">Cancel</button></div>
    <p class="note-line error" role="alert"></p>`);
  d.querySelector('.field .mono').textContent = e.slug;
  const input = d.querySelector('input');
  const del = d.querySelector('[data-act=delete]');
  const msg = d.querySelector('.note-line');
  input.addEventListener('input', () => { del.disabled = input.value.trim().toLowerCase() !== e.slug; });
  d.querySelector('[data-act=cancel]').addEventListener('click', () => closePanel(row));
  del.addEventListener('click', async () => {
    if (input.value.trim().toLowerCase() !== e.slug) return;
    del.disabled = true;
    msg.textContent = '';
    try {
      await postJson(`/api/events/${e.slug}/delete`, { confirm: e.slug });
      $('list-msg').className = 'note-line ok';
      $('list-msg').textContent = `Deleted ${e.name} (${e.slug}).`;
      await refresh();
    } catch (err) {
      msg.textContent = err.message;
      del.disabled = false;
    }
  });
  return d;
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

// ---------- create ----------
const slugValue = () => $('c-slug').value.trim().toLowerCase();
function checkSlug() {
  const s = slugValue();
  const out = $('c-check');
  if (!s) { out.className = 'slug-check'; out.textContent = `The guest link will be ${location.host}/e/your-address`; return false; }
  const preview = `${location.host}/e/${s}`;
  if (!validSlug(s)) {
    out.className = 'slug-check bad';
    out.textContent = `${preview}: use a-z, 0-9 and single dashes, 3 to 40 characters, not starting or ending with a dash${['owner', 'a', 'api', 'admin', 'show', 'card'].includes(s) ? ' (this word is reserved)' : ''}.`;
    return false;
  }
  if (state && state.events.some((e) => e.slug === s)) { out.className = 'slug-check bad'; out.textContent = `${preview} is already taken.`; return false; }
  out.className = 'slug-check ok';
  out.textContent = `${preview} ✓ available`;
  return true;
}
$('c-slug').addEventListener('input', checkSlug);
$('c-make-pw').addEventListener('click', () => { $('c-password').value = makePassword(); });

$('create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('c-error');
  err.textContent = '';
  if (!checkSlug()) { err.textContent = 'Please fix the address first.'; $('c-slug').focus(); return; }
  const name = $('c-name').value.trim();
  if (!name) { err.textContent = 'Please give the event a name.'; $('c-name').focus(); return; }
  const password = $('c-password').value;
  if (password.trim().length < 4) { err.textContent = 'The family password needs at least 4 characters.'; $('c-password').focus(); return; }
  const body = { slug: slugValue(), name, type: $('c-type').value, scheme: $('c-scheme').value, style: $('c-style').value, password };
  const max = $('c-max').value.trim();
  if (max) {
    const n = Number(max);
    if (!Number.isInteger(n) || n < 1 || n > 300) { err.textContent = 'The photo limit must be a whole number from 1 to 300 (or leave it empty).'; $('c-max').focus(); return; }
    body.maxPhotos = n;
  }
  $('c-submit').disabled = true;
  try {
    const r = await postJson('/api/events', body);
    $('cr-guest').textContent = r.url;
    $('cr-admin').textContent = `${r.url}/admin`;
    $('cr-password').textContent = password;
    $('cr-copied').textContent = '';
    $('created').hidden = false;
    $('create-form').reset();
    await refresh();
    $('created').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (x) { err.textContent = x.message; } finally { $('c-submit').disabled = false; }
});

for (const btn of document.querySelectorAll('[data-copy]')) {
  btn.addEventListener('click', async () => { const el = $(btn.dataset.copy); if (!(await copyText(el.textContent, btn))) selectText(el); });
}
$('cr-copy-all').addEventListener('click', async (e) => {
  const text = `Guest link: ${$('cr-guest').textContent}\nFamily page: ${$('cr-admin').textContent}\nFamily password: ${$('cr-password').textContent}`;
  if (await copyText(text, e.target)) $('cr-copied').textContent = '';
  else { selectText($('created').querySelector('dl')); $('cr-copied').textContent = 'Copy blocked: the text is selected, press Ctrl+C.'; }
});
$('cr-close').addEventListener('click', () => { $('created').hidden = true; $('cr-password').textContent = ''; });

refresh();
