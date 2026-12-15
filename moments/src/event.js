// One EventStore Durable Object per event (named by its slug). It keeps every shared photo (slideshow copy,
// small preview, full-size original), who shared it and their note, the event settings and the daily counters,
// all in the object's SQLite storage. Photos are split into 1 MB chunks because one SQLite value can hold at most
// 2 MB (same approach as Remember and Poof).
//
// Nothing is created until init() runs: every other public method returns null for an event that was never
// created, so a request for a random slug never makes storage. The worker turns null into a 404.
import { DurableObject } from 'cloudflare:workers';
import { safeEq } from './crypto.js';
import { sniff, ORIGINAL_TYPES } from './http.js';
import { TYPES, SCHEMES, STYLES, WORDING_FIELDS } from './presets.js';

const MB = 1024 * 1024;
const CHUNK = MB;
const ORIGINAL_MAX = 30 * MB; // one full-size original
const PART_MAX = 8 * MB; // one upload request of an original; ≤ 8 chunks, so seq = part * 100 + i never collides
const MAX_PARTS = 8; // 8 x 8 MB is already more than ORIGINAL_MAX
const ORIGINAL_WINDOW = 2 * 3600 * 1000; // originals must arrive within 2 h of the slideshow copy
const MISSING_AFTER = 3600 * 1000; // stats() counts originals still missing after 1 h
const today = () => new Date().toISOString().slice(0, 10);
const STATUSES = new Set(['live', 'pending', 'hidden']);
const TYPE_IDS = new Set(Object.keys(TYPES));
const SCHEME_IDS = new Set(SCHEMES.map((s) => s.id));
const STYLE_IDS = new Set(STYLES.map((s) => s.id));
const PLAIN_SETTINGS = ['name', 'approval', 'type', 'scheme', 'style', 'guestShow'];
const origId = (id) => `o:${id}`;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export class EventStore extends DurableObject {
  get sql() { return this.ctx.storage.sql; }

  // ---------- life cycle ----------
  exists() {
    if (this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").toArray().length === 0) return false;
    return this.sql.exec("SELECT 1 FROM settings WHERE k = 'created' AND v != ''").toArray().length > 0;
  }

  // Creates the tables and the first settings. Returns false if the event already exists.
  // `epoch`: random per incarnation (crypto.newEpoch()); the password hash must already be made with it.
  init({ slug, name, type, scheme, style, pwHash, maxPhotos, epoch }) {
    if (this.exists() || typeof pwHash !== 'string' || !pwHash || typeof epoch !== 'string' || !epoch) return false;
    const sql = this.sql;
    this.ctx.storage.transactionSync(() => {
      sql.exec(`CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY, ts INTEGER NOT NULL, name TEXT NOT NULL, note TEXT NOT NULL,
        status TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, thumb BLOB,
        orig_state TEXT NOT NULL DEFAULT 'none', orig_type TEXT, orig_size INTEGER NOT NULL DEFAULT 0,
        orig_parts INTEGER NOT NULL DEFAULT 0, who TEXT NOT NULL DEFAULT '')`);
      sql.exec('CREATE TABLE IF NOT EXISTS chunks (id TEXT NOT NULL, seq INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, seq))');
      sql.exec('CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
      sql.exec('CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL)');
      this.#put({ slug, name, type, scheme, style, pwHash, epoch, pwVersion: 1, showVersion: 1, maxPhotos, created: Date.now() });
    });
    return true;
  }

  // Deletes everything this event stored.
  async destroy() {
    if (!this.exists()) return null;
    await this.ctx.storage.deleteAll();
    return { totals: { photos: 0, bytes: 0 } };
  }

  // ---------- counters (one UTC day each), same as Remember ----------
  #take(key, max) {
    const row = this.sql.exec('SELECT day, n FROM counters WHERE k = ?', key).toArray()[0];
    const n = row && row.day === today() ? row.n : 0;
    if (n >= max) return false;
    this.sql.exec('INSERT OR REPLACE INTO counters (k, day, n) VALUES (?, ?, ?)', key, today(), n + 1);
    return true;
  }
  #give(key) {
    this.sql.exec('UPDATE counters SET n = n - 1 WHERE k = ? AND day = ? AND n > 0', key, today());
  }

  // Wrong event passwords: counted before the check (so a burst can't slip through) and refunded when right.
  loginAttempt(who, perPerson, siteWide) {
    if (!this.exists()) return null;
    if (!this.#take(`login:${who}`, perPerson)) return false;
    if (!this.#take('login:all', siteWide)) { this.#give(`login:${who}`); return false; }
    return true;
  }
  loginRefund(who) {
    if (!this.exists()) return null;
    this.#give(`login:${who}`); this.#give('login:all');
    return true;
  }

  // ---------- settings ----------
  #settings() {
    const out = {};
    for (const r of this.sql.exec('SELECT k, v FROM settings')) out[r.k] = r.v;
    return out;
  }
  #put(values) {
    for (const [k, v] of Object.entries(values)) this.sql.exec('INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)', k, String(v ?? ''));
  }

  // Everything but the password hash. `overrides` holds the stored wording overrides (w_<field>) keyed by field,
  // ready for presets.wording(type, name, overrides).
  config() {
    if (!this.exists()) return null;
    const s = this.#settings();
    delete s.pwHash;
    const overrides = {};
    for (const f of WORDING_FIELDS) if (s[`w_${f}`] !== undefined) overrides[f] = s[`w_${f}`];
    return { ...s, overrides };
  }

  // Only these keys are accepted; anything else is ignored. Wording fields are stored as w_<field>; an empty
  // string deletes the override so the event type's default wording is used again. Returns config().
  setSettings(values) {
    if (!this.exists()) return null;
    const v = values || {};
    this.ctx.storage.transactionSync(() => {
      for (const k of PLAIN_SETTINGS) {
        if (v[k] === undefined) continue;
        if (k === 'approval' || k === 'guestShow') this.#put({ [k]: v[k] === true || v[k] === '1' || v[k] === 1 ? '1' : '0' });
        else if (k === 'type' && !TYPE_IDS.has(v.type)) continue;
        else if (k === 'scheme' && !SCHEME_IDS.has(v.scheme)) continue;
        else if (k === 'style' && !STYLE_IDS.has(v.style)) continue;
        else if (k === 'name' && !String(v.name).trim()) continue;
        else this.#put({ [k]: v[k] });
      }
      for (const f of WORDING_FIELDS) {
        if (v[f] === undefined || v[f] === null) continue;
        if (String(v[f]) === '') this.sql.exec('DELETE FROM settings WHERE k = ?', `w_${f}`);
        else this.#put({ [`w_${f}`]: v[f] });
      }
    });
    return this.config();
  }

  // Returns the new pwVersion (old admin cookies stop working).
  setPassword(hash) {
    if (!this.exists()) return null;
    const pwVersion = Number(this.#settings().pwVersion || 1) + 1;
    this.#put({ pwHash: hash, pwVersion });
    return pwVersion;
  }
  // Returns the new showVersion (old slideshow links stop working).
  newShowLink() {
    if (!this.exists()) return null;
    const showVersion = Number(this.#settings().showVersion || 1) + 1;
    this.#put({ showVersion });
    return showVersion;
  }
  checkPassword(hash) {
    if (!this.exists()) return null;
    return safeEq(hash, this.#settings().pwHash || '');
  }

  // ---------- photos ----------
  #totals() {
    const r = this.sql.exec(`SELECT COALESCE(SUM(id != '_cover'), 0) AS n,
      COALESCE(SUM(size + orig_size + COALESCE(LENGTH(thumb), 0)), 0) AS bytes FROM photos`).toArray()[0];
    return { photos: r.n, bytes: r.bytes };
  }

  // bytes counts everything stored (slideshow copies, previews, originals, cover).
  stats() {
    if (!this.exists()) return null;
    const t = this.#totals();
    const r = this.sql.exec(`SELECT COALESCE(SUM(status = 'pending'), 0) AS pending, COALESCE(SUM(status = 'hidden'), 0) AS hidden,
      COALESCE(SUM(orig_state IN ('none', 'uploading') AND ts < ?), 0) AS missing
      FROM photos WHERE id != '_cover'`, Date.now() - MISSING_AFTER).toArray()[0];
    return { photos: t.photos, bytes: t.bytes, pending: r.pending, hidden: r.hidden, originalsMissing: r.missing };
  }

  // limits: { perPerson, siteWide, maxBytes, maxPhotos? } (the event's maxPhotos setting wins over limits.maxPhotos).
  // Returns { status: 200, id, photoStatus, totals } or { status, error }.
  addPhoto({ who, bytes, type, thumb, name, note }, limits) {
    if (!this.exists()) return null;
    const s = this.#settings();
    const maxPhotos = Number(s.maxPhotos) || limits.maxPhotos || Infinity;
    const t = this.#totals();
    const adding = bytes.byteLength + (thumb ? thumb.byteLength : 0);
    if (t.photos >= maxPhotos || t.bytes + adding > limits.maxBytes) {
      return { status: 507, error: 'The photo album is full. Please let the hosts know.' };
    }
    if (!this.#take(`up:${who}`, limits.perPerson)) {
      return { status: 429, error: "You've shared a lot of photos today. Thank you! Please try again tomorrow." };
    }
    if (!this.#take('up:all', limits.siteWide)) {
      this.#give(`up:${who}`);
      return { status: 429, error: 'Too many photos were shared today. Please try again tomorrow.' };
    }
    const id = crypto.randomUUID().replace(/-/g, '');
    const status = s.approval === '1' ? 'pending' : 'live';
    this.#store(id, bytes, type, thumb, name, note, status, who, 'uploading');
    return { status: 200, id, photoStatus: status, totals: this.#totals() };
  }

  #store(id, bytes, type, thumb, name, note, status, who, origState) {
    const u8 = new Uint8Array(bytes);
    this.ctx.storage.transactionSync(() => {
      this.#dropData(id);
      for (let off = 0, seq = 0; off < u8.length; off += CHUNK, seq++) {
        this.sql.exec('INSERT INTO chunks (id, seq, data) VALUES (?, ?, ?)', id, seq, u8.slice(off, off + CHUNK).buffer);
      }
      this.sql.exec(`INSERT INTO photos (id, ts, name, note, status, type, size, thumb, who, orig_state)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, Date.now(), name, note, status, type, u8.length, thumb || null, who, origState);
    });
  }

  #read(chunkId) {
    const parts = this.sql.exec('SELECT data FROM chunks WHERE id = ? ORDER BY seq', chunkId).toArray().map((r) => new Uint8Array(r.data));
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out;
  }

  setCover(bytes, type) {
    if (!this.exists()) return null;
    this.#store('_cover', bytes, type, null, '', '', 'hidden', '', 'none');
    this.#put({ coverVersion: Date.now() });
    return this.config();
  }
  removeCover() {
    if (!this.exists()) return null;
    this.#dropData('_cover');
    this.#put({ coverVersion: '' });
    return this.config();
  }

  // which: 'full' | 'thumb'. Returns null when missing, or when `onlyLive` and the photo isn't live.
  getPhoto(id, which, onlyLive) {
    if (!this.exists()) return null;
    const row = this.sql.exec('SELECT status, type, thumb FROM photos WHERE id = ?', id).toArray()[0];
    if (!row || (onlyLive && row.status !== 'live')) return null;
    if (which === 'thumb' && row.thumb) return { type: 'image/jpeg', bytes: row.thumb };
    return { type: row.type, bytes: this.#read(id).buffer };
  }

  // Newest first. onlyLive leaves out pending and hidden photos (for the slideshow) and the original's details.
  list(onlyLive) {
    if (!this.exists()) return null;
    if (onlyLive) {
      return this.sql.exec("SELECT id, ts, name, note, status, size FROM photos WHERE status = 'live' AND id != '_cover' ORDER BY ts DESC").toArray();
    }
    return this.sql.exec(`SELECT id, ts, name, note, status, size, orig_state, orig_type, orig_size
      FROM photos WHERE id != '_cover' ORDER BY ts DESC`).toArray();
  }

  setStatus(id, status) {
    if (!this.exists()) return null;
    if (!STATUSES.has(status) || id === '_cover') return false;
    return this.sql.exec('UPDATE photos SET status = ? WHERE id = ?', status, id).rowsWritten > 0;
  }

  // Returns { found, totals }.
  remove(id) {
    if (!this.exists()) return null;
    if (id === '_cover') return { found: false, totals: this.#totals() };
    const found = this.sql.exec('SELECT 1 FROM photos WHERE id = ?', id).toArray().length > 0;
    this.ctx.storage.transactionSync(() => this.#dropData(id));
    return { found, totals: this.#totals() };
  }

  #dropData(id) {
    this.sql.exec('DELETE FROM chunks WHERE id = ?', id);
    this.sql.exec('DELETE FROM chunks WHERE id = ?', origId(id));
    this.sql.exec('DELETE FROM photos WHERE id = ?', id);
  }

  // ---------- originals (full size, for the album download) ----------
  // Drops the parts so the browser can start over, but only while the original is still uploading: an
  // overlapping bad finish must never wipe an original that another request just finished.
  #resetOriginal(id) {
    this.ctx.storage.transactionSync(() => {
      const row = this.sql.exec('SELECT orig_state FROM photos WHERE id = ?', id).toArray()[0];
      if (!row || row.orig_state !== 'uploading') return;
      this.sql.exec('DELETE FROM chunks WHERE id = ?', origId(id));
      this.sql.exec("UPDATE photos SET orig_parts = 0, orig_size = 0, orig_type = NULL WHERE id = ? AND orig_state = 'uploading'", id);
    });
  }

  // The uploader's photo row, if it may still receive its original. Returns the row or an { status, error }.
  #uploadingRow(id, who) {
    if (typeof id !== 'string' || id === '_cover') return { status: 404, error: 'Photo not found.' };
    const row = this.sql.exec('SELECT ts, who, orig_state, orig_parts, orig_size FROM photos WHERE id = ?', id).toArray()[0];
    if (!row || !row.who || row.who !== who) return { status: 404, error: 'Photo not found.' };
    if (row.orig_state !== 'uploading') return { status: 409, error: 'This photo is already complete.' };
    if (Date.now() - row.ts > ORIGINAL_WINDOW) return { status: 410, error: 'Too late to add the full-size photo.' };
    return { row };
  }

  // Parts arrive in order (0, 1, 2, ...), each ≤ 8 MB, total ≤ 30 MB and within the event's byte cap.
  // Returns { status: 200, parts, size } or { status, error }.
  addOriginalPart(id, who, part, bytes, maxBytes = Infinity) {
    if (!this.exists()) return null;
    const r = this.#uploadingRow(id, who);
    if (!r.row) return r;
    const row = r.row;
    const u8 = new Uint8Array(bytes);
    if (Number.isInteger(part) && part >= MAX_PARTS) return { status: 413, error: 'This photo is too big.' };
    if (!Number.isInteger(part) || part !== row.orig_parts) return { status: 409, error: 'Parts must arrive in order.' };
    if (u8.length === 0 || u8.length > PART_MAX) return { status: 413, error: 'This part is too big.' };
    if (row.orig_size + u8.length > ORIGINAL_MAX) return { status: 413, error: 'This photo is too big.' };
    if (this.#totals().bytes + u8.length > maxBytes) return { status: 507, error: 'The photo album is full. Please let the hosts know.' };
    this.ctx.storage.transactionSync(() => {
      for (let off = 0, i = 0; off < u8.length; off += CHUNK, i++) {
        this.sql.exec('INSERT OR REPLACE INTO chunks (id, seq, data) VALUES (?, ?, ?)', origId(id), part * 100 + i, u8.slice(off, off + CHUNK).buffer);
      }
      this.sql.exec('UPDATE photos SET orig_parts = orig_parts + 1, orig_size = orig_size + ? WHERE id = ?', u8.length, id);
    });
    return { status: 200, parts: row.orig_parts + 1, size: row.orig_size + u8.length };
  }

  // Checks the reassembled original: size, SHA-256 (hex) and real type (jpeg/png/webp/heic). On any failure the
  // parts are dropped so the browser can start over. Location removal is best effort in the browser; the
  // server does not check for GPS. Returns { status: 200, type, totals } or { status, error }.
  async finishOriginal(id, who, { size, sha256, type } = {}) {
    if (!this.exists()) return null;
    const r = this.#uploadingRow(id, who);
    if (!r.row) return r;
    const failed = (status, error) => { this.#resetOriginal(id); return { status, error }; };
    if (r.row.orig_parts === 0) return failed(400, 'The full-size photo did not arrive.');
    const bytes = this.#read(origId(id));
    if (bytes.length !== r.row.orig_size || bytes.length !== Number(size)) return failed(400, 'The full-size photo did not arrive complete.');
    const digest = hex(await crypto.subtle.digest('SHA-256', bytes));
    if (typeof sha256 !== 'string' || digest !== sha256.toLowerCase()) return failed(400, 'The full-size photo was damaged on the way.');
    const sniffed = sniff(bytes.subarray(0, 12));
    // `type` from the browser is only a label (it may say image/heif or be empty); the sniffed type is stored.
    if (!sniffed || !ORIGINAL_TYPES.has(sniffed)) return failed(415, 'This kind of photo cannot be kept.');
    // The digest awaited, so re-check the row is still ours and still uploading before marking it done.
    const again = this.#uploadingRow(id, who);
    if (!again.row || again.row.orig_size !== bytes.length) return again.row ? failed(409, 'The full-size photo changed while checking.') : again;
    this.sql.exec("UPDATE photos SET orig_state = 'ok', orig_type = ? WHERE id = ?", sniffed, id);
    return { status: 200, type: sniffed, totals: this.#totals() };
  }

  // Admin only (the worker checks). Returns { type, bytes } or null when there is no finished original.
  getOriginal(id) {
    if (!this.exists()) return null;
    const row = this.sql.exec('SELECT orig_state, orig_type FROM photos WHERE id = ?', id).toArray()[0];
    if (!row || row.orig_state !== 'ok') return null;
    return { type: row.orig_type, bytes: this.#read(origId(id)).buffer };
  }
}
