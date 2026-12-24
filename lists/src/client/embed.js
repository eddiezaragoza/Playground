// Shared checklist widget. On any eddiezaragoza.com page:
//   <div data-shared-list="KEY"></div><script src="/lists/embed.js"></script>
// Notes instead of a checklist (no tick boxes): add data-list-style="notes" to the div.
// Color: set --list-accent on the div or any parent. Ticks made without signal are kept on the phone and sent later.
(() => {
  const POLL_MS = 4000;
  const CSS = `
    :host { display: block; font: inherit; color: inherit; --a: var(--list-accent, #a8761f); }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .top { display: flex; justify-content: space-between; gap: 12px; font-weight: 800; color: var(--a); }
    .status { font-weight: 600; font-size: .85em; opacity: .85; text-align: right; }
    h3 { margin: 18px 0 2px; font-size: 1.08em; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; align-items: center; border-bottom: 2px dashed rgba(128,128,128,.25); }
    .row { flex: 1; min-width: 0; display: flex; gap: 12px; align-items: center; min-height: 48px; padding: 8px 4px; }
    label.row { cursor: pointer; }
    input[type=checkbox] { width: 26px; height: 26px; flex: none; margin: 0; accent-color: var(--a); }
    .text { overflow-wrap: anywhere; }
    li.done .text { text-decoration: line-through; opacity: .6; }
    .who { display: inline-block; margin-left: 8px; padding: 1px 9px; border-radius: 99px; font-size: .8em; font-weight: 700; background: rgba(128,128,128,.18); }
    button { font: inherit; font-weight: 700; min-height: 44px; padding: 8px 14px; border-radius: 12px; border: 2px solid var(--a); background: transparent; color: var(--a); cursor: pointer; }
    button.main { background: var(--a); color: #fff; }
    button.edit { border: 0; min-width: 44px; padding: 8px; font-size: .85em; }
    form { display: grid; gap: 8px; width: 100%; padding: 12px 0; }
    form.add { margin-top: 14px; }
    input[type=text] { font: inherit; font-size: 16px; width: 100%; min-height: 44px; padding: 8px 12px; border: 2px solid rgba(128,128,128,.45); border-radius: 12px; background: #fff; color: #1b2228; }
    .btns { display: flex; flex-wrap: wrap; gap: 8px; }
    :focus-visible { outline: 3px solid var(--a); outline-offset: 2px; }`;

  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');

  function mount(host) {
    const key = host.dataset.sharedList;
    if (host.shadowRoot || !/^[a-f0-9]{32}$/.test(key)) return;
    const notes = host.dataset.listStyle === 'notes';
    const maxText = notes ? 500 : 120;
    const whoLabel = notes ? "Who's writing" : "Who's bringing it";
    const api = `/lists/api/l/${key}`;
    const QKEY = `lists:queue:${key}`;
    const CKEY = `lists:copy:${key}`;
    const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
    const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

    let server = load(CKEY, null); // last list from the server
    let queue = load(QKEY, []);    // changes the server has not confirmed
    let editing = '';
    let busy = false;
    let offline = false;
    let missing = false;

    const root = host.attachShadow({ mode: 'open' });
    const count = el('span');
    const status = el('span', { className: 'status' });
    status.setAttribute('role', 'status');
    const body = el('div');
    const sections = el('datalist', { id: 'sections' });
    const addText = el('input', { type: 'text', placeholder: notes ? 'Add a note' : 'Add an item', maxLength: maxText, required: true });
    addText.setAttribute('aria-label', notes ? 'New note' : 'New item');
    // The second box: the section on a checklist, the writer's name on notes.
    const addMore = el('input', { type: 'text', placeholder: notes ? `${whoLabel} (optional)` : 'Section (optional)', maxLength: notes ? 40 : 60 });
    addMore.setAttribute('aria-label', notes ? whoLabel : 'Section');
    if (!notes) addMore.setAttribute('list', 'sections');
    const add = el('form', { className: 'add' }, addText, addMore, sections, el('div', { className: 'btns' }, el('button', { className: 'main', textContent: 'Add' })));
    root.append(el('style', { textContent: CSS }), el('div', { className: 'top' }, count, status), body, add);

    // What this phone shows: the server's list with our unconfirmed changes on top.
    function view() {
      const items = (server?.items || []).map((i) => ({ ...i }));
      for (const o of queue) {
        const at = items.findIndex((i) => i.id === o.id);
        if (o.op === 'add') { if (at < 0) items.push({ id: o.id, text: o.text, section: o.section, who: o.who, done: false }); }
        else if (at < 0) continue;
        else if (o.op === 'check') items[at].done = o.done;
        else if (o.op === 'edit') { items[at].text = o.text; items[at].who = o.who; }
        else if (o.op === 'del') items.splice(at, 1);
      }
      return items;
    }

    function row(i) {
      const li = el('li', { className: i.done ? 'done' : '' });
      li.dataset.id = i.id;
      if (editing === i.id) {
        const text = el('input', { type: 'text', value: i.text, maxLength: maxText, required: true });
        text.setAttribute('aria-label', notes ? 'Note' : 'Item');
        const who = el('input', { type: 'text', value: i.who, maxLength: 40, placeholder: whoLabel });
        who.setAttribute('aria-label', whoLabel);
        const cancel = el('button', { type: 'button', textContent: 'Cancel', onclick: () => { editing = ''; render(true); } });
        const del = el('button', { type: 'button', textContent: 'Delete', onclick: () => {
          if (confirm(`Delete "${i.text}" for everyone?`)) { editing = ''; change({ op: 'del', id: i.id }); }
        } });
        const form = el('form', {}, text, who, el('div', { className: 'btns' }, el('button', { className: 'main', textContent: 'Save' }), cancel, del));
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (!text.value.trim()) return;
          editing = '';
          change({ op: 'edit', id: i.id, text: text.value.trim(), who: who.value.trim() });
        });
        li.append(form);
        return li;
      }
      const box = el('input', { type: 'checkbox', checked: i.done, onchange: () => change({ op: 'check', id: i.id, done: box.checked }) });
      const words = el('span', { className: 'text', textContent: i.text });
      const label = el(notes ? 'div' : 'label', { className: 'row' }, ...(notes ? [] : [box]), el('span', {}, words, ...(i.who ? [el('span', { className: 'who', textContent: i.who })] : [])));
      const edit = el('button', { type: 'button', className: 'edit', textContent: 'Edit', onclick: () => {
        editing = i.id; render(true); root.querySelector('li form input')?.focus();
      } });
      edit.setAttribute('aria-label', `Edit ${i.text}`);
      li.append(label, edit);
      return li;
    }

    let drawn = '';
    function render(force) {
      const items = view();
      add.hidden = !server || missing;
      count.textContent = !server ? '' : notes ? `${items.length} note${items.length === 1 ? '' : 's'}` : `${items.filter((i) => i.done).length} of ${items.length} done`;
      status.textContent = missing ? 'Not found' : offline ? (queue.length ? `No signal. ${queue.length} to send` : 'No signal') : server ? 'Shared live' : 'Loading…';
      if (editing && !items.some((i) => i.id === editing)) { editing = ''; force = true; }
      const now = JSON.stringify(items);
      if (!force && (editing || now === drawn)) return; // never redraw under someone who is typing
      drawn = now;
      const focus = root.activeElement?.closest('li')?.dataset.id;
      const groups = new Map();
      for (const i of items) groups.set(i.section, [...(groups.get(i.section) || []), i]);
      body.replaceChildren(...[...groups].flatMap(([name, list]) => [...(name ? [el('h3', { textContent: name })] : []), el('ul', {}, ...list.map(row))]));
      sections.replaceChildren(...[...groups.keys()].filter(Boolean).map((value) => el('option', { value })));
      if (focus && !editing) root.querySelector(`li[data-id="${focus}"] input`)?.focus();
    }

    function change(op) { queue.push(op); save(QKEY, queue); render(true); sync(); }

    async function sync() {
      if (busy || missing) return;
      busy = true;
      const sent = queue.slice(0, 200);
      try {
        const res = await fetch(api, {
          ...(sent.length ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: sent }) } : {}),
          signal: AbortSignal.timeout(15000),
        });
        if (res.status === 404) missing = true;
        else if (!res.ok) throw new Error(res.status);
        else {
          server = await res.json();
          queue = queue.slice(sent.length);
          save(QKEY, queue); save(CKEY, server);
          offline = false;
        }
      } catch { offline = true; }
      busy = false;
      render();
      if (queue.length && !offline && !missing) sync();
    }

    add.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = addText.value.trim();
      if (!text) return;
      addText.value = '';
      const more = addMore.value.trim();
      change({ op: 'add', id: newId(), text, section: notes ? '' : more, who: notes ? more : '' });
      addText.focus();
    });
    render(true);
    sync();
    setInterval(() => { if (!document.hidden) sync(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
    addEventListener('online', sync);
  }

  const mountAll = () => document.querySelectorAll('[data-shared-list]').forEach(mount);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll); else mountAll();
})();
