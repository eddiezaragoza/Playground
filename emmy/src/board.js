// The guest message board for Emmy's birthday page: messages plus daily counters, in the object's SQLite storage.
import { DurableObject } from 'cloudflare:workers';

const today = () => new Date().toISOString().slice(0, 10);

export class Board extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY, ts INTEGER NOT NULL, name TEXT NOT NULL, emoji TEXT NOT NULL,
      text TEXT NOT NULL, owner TEXT NOT NULL)`);
    sql.exec('CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL)');
  }

  get sql() { return this.ctx.storage.sql; }

  // Takes one from a daily allowance. Returns false (and takes nothing) once `max` is reached.
  take(key, max) {
    const row = this.sql.exec('SELECT day, n FROM counters WHERE k = ?', key).toArray()[0];
    const n = row && row.day === today() ? row.n : 0;
    if (n >= max) return false;
    this.sql.exec('INSERT OR REPLACE INTO counters (k, day, n) VALUES (?, ?, ?)', key, today(), n + 1);
    return true;
  }
  give(key) {
    this.sql.exec('UPDATE counters SET n = n - 1 WHERE k = ? AND day = ? AND n > 0', key, today());
  }

  // Wrong codes and passwords: counted before the check (so a burst can't slip through) and refunded when right.
  attempt(kind, who, perPerson, siteWide) {
    if (!this.take(`${kind}:${who}`, perPerson)) return false;
    if (!this.take(`${kind}:all`, siteWide)) { this.give(`${kind}:${who}`); return false; }
    return true;
  }
  refund(kind, who) { this.give(`${kind}:${who}`); this.give(`${kind}:all`); }

  // Newest first. `owner` is a hash of the poster's device token; the worker turns it into a "mine" flag.
  list(limit = 300) {
    return this.sql.exec('SELECT id, ts, name, emoji, text, owner FROM posts ORDER BY ts DESC LIMIT ?', limit).toArray();
  }

  add({ who, name, emoji, text, owner }, limits) {
    const count = this.sql.exec('SELECT COUNT(*) AS n FROM posts').toArray()[0].n;
    if (count >= limits.maxPosts) return { status: 507, error: 'The message board is full. Please text Eddie or Connie instead.' };
    if (!this.take(`post:${who}`, limits.perPerson)) return { status: 429, error: "You've posted a lot today. Thank you! Try again tomorrow." };
    if (!this.take('post:all', limits.siteWide)) {
      this.give(`post:${who}`);
      return { status: 429, error: 'Lots of messages today! Please try again tomorrow.' };
    }
    const id = crypto.randomUUID().replace(/-/g, '');
    const ts = Date.now();
    this.sql.exec('INSERT INTO posts (id, ts, name, emoji, text, owner) VALUES (?, ?, ?, ?, ?, ?)', id, ts, name, emoji, text, owner);
    return { status: 200, post: { id, ts, name, emoji, text } };
  }

  // Deletes when `owner` matches, or always when owner is null (parents).
  remove(id, owner) {
    const row = this.sql.exec('SELECT owner FROM posts WHERE id = ?', id).toArray()[0];
    if (!row) return 404;
    if (owner !== null && row.owner !== owner) return 403;
    this.sql.exec('DELETE FROM posts WHERE id = ?', id);
    return 200;
  }
}
