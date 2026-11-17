// Owner page (minimal): sign in, list events with their totals, create a new event.
import { api, postJson } from './shared.js';
import { TYPES } from './presets.js';

const $ = (id) => document.getElementById(id);
const mb = (b) => `${(b / 1048576).toFixed(0)} MB`;

for (const [id, t] of Object.entries(TYPES)) {
  const o = document.createElement('option');
  o.value = id;
  o.textContent = t.label;
  $('c-type').append(o);
}

async function refresh() {
  let state;
  try {
    state = await api('/api/events');
  } catch (e) {
    if (e.status === 401) { $('login').hidden = false; $('panel').hidden = true; $('logout').hidden = true; return; }
    alert(e.message);
    return;
  }
  $('login').hidden = true;
  $('panel').hidden = false;
  $('logout').hidden = false;

  $('stats').textContent = '';
  for (const [n, label] of [[state.events.length, 'events'], [mb(state.totalBytes), `of ${mb(state.accountBytes)} used`]]) {
    const d = document.createElement('div');
    d.innerHTML = '<strong></strong><span></span>';
    d.querySelector('strong').textContent = n;
    d.querySelector('span').textContent = label;
    $('stats').append(d);
  }

  const list = $('events');
  list.textContent = '';
  if (!state.events.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No events yet. Create one below.';
    list.append(p);
  }
  for (const e of state.events) {
    const fig = document.createElement('figure');
    fig.className = 'tile';
    fig.innerHTML = '<figcaption><b></b><span class="when"></span><a class="mono" target="_blank" rel="noopener"></a><span></span></figcaption><div class="actions"></div>';
    fig.querySelector('b').textContent = e.name;
    fig.querySelector('.when').textContent = (TYPES[e.type] || {}).label || e.type;
    const a = fig.querySelector('a');
    a.href = e.url;
    a.textContent = e.url.replace(/^https?:\/\//, '');
    fig.querySelector('figcaption span:last-child').textContent = `${e.photos} photos · ${mb(e.bytes)}`;
    const admin = document.createElement('a');
    admin.className = 'button tiny secondary';
    admin.href = `${e.url}/admin`;
    admin.target = '_blank';
    admin.rel = 'noopener';
    admin.textContent = 'Family page';
    fig.querySelector('.actions').append(admin);
    list.append(fig);
  }
}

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

$('c-slug').addEventListener('input', () => {
  $('c-preview').textContent = $('c-slug').value ? `${location.origin}/e/${$('c-slug').value.trim().toLowerCase()}` : '';
});

$('create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('c-error').textContent = '';
  $('c-saved').textContent = '';
  try {
    const r = await postJson('/api/events', {
      slug: $('c-slug').value.trim().toLowerCase(), name: $('c-name').value, type: $('c-type').value, password: $('c-password').value,
    });
    $('create-form').reset();
    $('c-preview').textContent = '';
    $('c-saved').textContent = `Created ✓ ${r.url}`;
    refresh();
  } catch (err) { $('c-error').textContent = err.message; }
});

refresh();
