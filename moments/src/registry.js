// One Registry Durable Object (named 'registry') lists every event for the owner page and keeps the owner's
// daily login counters and owner cookie version. Photos never live here; each event has its own EventStore.
import { DurableObject } from 'cloudflare:workers';

const today = () => new Date().toISOString().slice(0, 10);
const UPDATABLE = ['name', 'type', 'photos', 'bytes'];

export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS events (slug TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL,
      created INTEGER NOT NULL, photos INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL)`);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  }

  get sql() { return this.ctx.storage.sql; }

  // ---------- events ----------
  list() { return this.sql.exec('SELECT * FROM events ORDER BY created DESC').toArray(); }
  has(slug) { return this.sql.exec('SELECT 1 FROM events WHERE slug = ?', slug).toArray().length > 0; }
  totalBytes() { return this.sql.exec('SELECT COALESCE(SUM(bytes),0) AS b FROM events').toArray()[0].b; }
  add(slug, name, type) {
    if (this.has(slug)) return false;
    this.sql.exec('INSERT INTO events (slug, name, type, created, updated) VALUES (?, ?, ?, ?, ?)', slug, name, type, Date.now(), Date.now());
    return true;
  }
  update(slug, fields) { // { name?, type?, photos?, bytes? }
    for (const [k, v] of Object.entries(fields)) if (UPDATABLE.includes(k)) this.sql.exec(`UPDATE events SET ${k} = ?, updated = ? WHERE slug = ?`, v, Date.now(), slug);
  }
  remove(slug) { return this.sql.exec('DELETE FROM events WHERE slug = ?', slug).rowsWritten > 0; }

  // ---------- counters (one UTC day each), same as Remember's memorial.js ----------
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

  // ---------- owner cookie version ----------
  ownerVersion() { return Number(this.sql.exec("SELECT v FROM kv WHERE k = 'ownerVersion'").toArray()[0]?.v || 1); }
}
