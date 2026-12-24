// One checklist per object. The object named "guard" only counts wrong owner passwords.
import { DurableObject } from 'cloudflare:workers';

export const LIMITS = { items: 300, text: 500, section: 60, who: 40, title: 80, triesEach: 10, triesAll: 100 };
const ID = /^[a-f0-9]{32}$/;
const clean = (v, max) => [...(typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, max).join('');
const newId = () => crypto.randomUUID().replace(/-/g, '');
const today = () => new Date().toISOString().slice(0, 10);

export class ListStore extends DurableObject {
  get sql() { return this.ctx.storage.sql; }

  // Tables are only made by create(), so guessing keys never stores anything.
  exists() {
    return this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'items'").toArray().length > 0;
  }

  create(title, items) {
    if (this.exists()) return { error: 'That list already exists.' };
    const rows = (Array.isArray(items) ? items : [])
      .map((i) => ({ text: clean(i?.text, LIMITS.text), section: clean(i?.section, LIMITS.section), who: clean(i?.who, LIMITS.who) }))
      .filter((i) => i.text);
    if (rows.length > LIMITS.items) return { error: `A list can hold ${LIMITS.items} items.` };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('CREATE TABLE meta (title TEXT NOT NULL)');
      this.sql.exec('INSERT INTO meta (title) VALUES (?)', clean(title, LIMITS.title) || 'Checklist');
      this.sql.exec(`CREATE TABLE items (pos INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, text TEXT NOT NULL,
        section TEXT NOT NULL, who TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)`);
      // Remembers deleted ids, so an "add" resent by a phone with bad signal can't bring an item back.
      this.sql.exec('CREATE TABLE gone (id TEXT PRIMARY KEY)');
      for (const r of rows) this.insert(newId(), r);
    });
    return { ok: true };
  }

  insert(id, r) {
    this.sql.exec('INSERT OR IGNORE INTO items (id, text, section, who) VALUES (?, ?, ?, ?)', id, r.text, r.section, r.who);
  }

  read() {
    if (!this.exists()) return null;
    const title = this.sql.exec('SELECT title FROM meta').one().title;
    const items = this.sql.exec('SELECT id, text, section, who, done FROM items ORDER BY pos').toArray().map((i) => ({ ...i, done: !!i.done }));
    return { title, items };
  }

  // Every op can safely be sent twice. Ops touch only their own field, so two people editing different items (or one
  // ticking while another assigns) never undo each other. Invalid ops are skipped.
  apply(ops) {
    if (!this.exists()) return null;
    this.ctx.storage.transactionSync(() => {
      for (const o of ops) {
        if (!o || !ID.test(o.id)) continue;
        if (o.op === 'check') this.sql.exec('UPDATE items SET done = ? WHERE id = ?', o.done ? 1 : 0, o.id);
        else if (o.op === 'edit') {
          const text = clean(o.text, LIMITS.text);
          if (text) this.sql.exec('UPDATE items SET text = ? WHERE id = ?', text, o.id);
          if (typeof o.who === 'string') this.sql.exec('UPDATE items SET who = ? WHERE id = ?', clean(o.who, LIMITS.who), o.id);
        } else if (o.op === 'del') {
          if (this.sql.exec('DELETE FROM items WHERE id = ? RETURNING id', o.id).toArray().length) {
            this.sql.exec('INSERT OR IGNORE INTO gone (id) VALUES (?)', o.id);
          }
        } else if (o.op === 'add') {
          const text = clean(o.text, LIMITS.text);
          const n = this.sql.exec('SELECT COUNT(*) AS n FROM items').one().n;
          const gone = this.sql.exec('SELECT 1 FROM gone WHERE id = ?', o.id).toArray().length;
          if (text && !gone && n < LIMITS.items) this.insert(o.id, { text, section: clean(o.section, LIMITS.section), who: clean(o.who, LIMITS.who) });
        }
      }
    });
    return this.read();
  }

  // --- guard object only ---
  attempt(who) {
    this.sql.exec('CREATE TABLE IF NOT EXISTS tries (k TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL)');
    this.sql.exec('DELETE FROM tries WHERE day <> ?', today());
    const count = (k) => this.sql.exec('SELECT n FROM tries WHERE k = ?', k).toArray()[0]?.n || 0;
    if (count(`ip:${who}`) >= LIMITS.triesEach || count('all') >= LIMITS.triesAll) return false;
    for (const k of [`ip:${who}`, 'all']) this.sql.exec('INSERT INTO tries (k, day, n) VALUES (?, ?, 1) ON CONFLICT (k) DO UPDATE SET n = n + 1', k, today());
    return true;
  }
  refund(who) {
    this.sql.exec("UPDATE tries SET n = n - 1 WHERE k IN (?, 'all') AND n > 0", `ip:${who}`);
  }
}
