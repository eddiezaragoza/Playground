// Finds and removes GPS location data from JPEG, HEIC/HEIF/AVIF, PNG and WebP files (EXIF + XMP).
// Plain ES module, no DOM and no Node APIs: runs on guest phones and in the Worker.
//
// removeGps returns a NEW array of the SAME length: GPS bytes are blanked in place, nothing moves.
// Fail closed: an unknown file type, or any metadata block we cannot fully walk, throws ExifParseError.
// removeGps re-reads its own result and throws if any GPS is still found.

export class ExifParseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ExifParseError';
  }
}
const fail = (msg) => { throw new ExifParseError(msg); };

// Bytes per value for each TIFF field type (13 = IFD offset).
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1', 'avif']);
const MAX_IFDS = 16; // IFD0 -> IFD1 -> ... chain cap (real files have 1-2)

// Bounds-checked reads. Every read takes an optional `limit` (exclusive end) that may only shrink the file bounds.
function reader(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const len = u8.length;
  const need = (off, n, limit = len) => {
    if (!Number.isSafeInteger(off) || !Number.isSafeInteger(n) || off < 0 || n < 0 || off + n > Math.min(limit, len)) {
      fail(`Read out of range (${off}+${n} > ${Math.min(limit, len)})`);
    }
  };
  return {
    len,
    need,
    byte: (o, lim) => (need(o, 1, lim), u8[o]),
    u16: (o, le, lim) => (need(o, 2, lim), dv.getUint16(o, le)),
    u32: (o, le, lim) => (need(o, 4, lim), dv.getUint32(o, le)),
    u64: (o, lim) => {
      need(o, 8, lim);
      const hi = dv.getUint32(o), lo = dv.getUint32(o + 4);
      if (hi >= 0x200000) fail('64-bit value too large');
      return hi * 2 ** 32 + lo;
    },
    str: (o, n, lim) => (need(o, n, lim), String.fromCharCode.apply(null, u8.subarray(o, o + n))),
    is: (o, s) => o >= 0 && o + s.length <= len && String.fromCharCode.apply(null, u8.subarray(o, o + s.length)) === s,
  };
}

// ---------------- EXIF / TIFF ----------------
// Walks the TIFF block at [start, end): IFD chain from IFD0, follows every GPS pointer (0x8825) and records
// every byte the GPS IFD uses (entry table incl. count and next pointer, plus out-of-line values).
function tiffGps(r, start, end, label, out) {
  end = Math.min(end, r.len);
  const bo = r.str(start, 2, end);
  if (bo !== 'II' && bo !== 'MM') fail(`${label}: bad TIFF byte order`);
  const le = bo === 'II';
  if (r.u16(start + 2, le, end) !== 42) fail(`${label}: bad TIFF magic`);
  const ifd = (off) => {
    if (off < 8) fail(`${label}: IFD offset ${off} inside header`);
    const p = start + off;
    const n = r.u16(p, le, end);
    r.need(p, 2 + n * 12 + 4, end); // entries + next-IFD pointer must fit
    return { p, n };
  };
  const gpsOffsets = new Set();
  const seen = new Set();
  for (let off = r.u32(start + 4, le, end); off !== 0;) {
    if (seen.size >= MAX_IFDS || seen.has(off)) fail(`${label}: IFD chain loops or is too long`);
    seen.add(off);
    const { p, n } = ifd(off);
    for (let i = 0; i < n; i++) {
      const e = p + 2 + i * 12;
      if (r.u16(e, le, end) !== 0x8825) continue;
      const type = r.u16(e + 2, le, end), count = r.u32(e + 4, le, end);
      if ((type !== 4 && type !== 13) || count !== 1) fail(`${label}: malformed GPS pointer`);
      gpsOffsets.add(r.u32(e + 8, le, end));
    }
    off = r.u32(p + 2 + n * 12, le, end);
  }
  for (const g of gpsOffsets) {
    const { p, n } = ifd(g);
    if (n === 0) continue; // already empty (e.g. our own output)
    out.where.push(`${label}: GPS IFD with ${n} entr${n === 1 ? 'y' : 'ies'}`);
    out.ranges.push([p, p + 2 + n * 12 + 4, 0]);
    for (let i = 0; i < n; i++) {
      const e = p + 2 + i * 12;
      const type = r.u16(e + 2, le, end), count = r.u32(e + 4, le, end);
      const size = TYPE_SIZE[type];
      if (!size) fail(`${label}: unknown TIFF type ${type} in GPS IFD`);
      const bytes = size * count;
      if (bytes > 4) {
        const vo = r.u32(e + 8, le, end);
        if (vo < 8) fail(`${label}: GPS value offset ${vo} inside header`);
        r.need(start + vo, bytes, end);
        out.ranges.push([start + vo, start + vo + bytes, 0]);
      }
    }
  }
}

// ---------------- Containers: each pushes {start, end, label} TIFF blocks ----------------
function jpegTiffs(r, tiffs) {
  for (let i = 2; ;) {
    if (r.byte(i) !== 0xff) fail(`JPEG: expected a marker at ${i}`);
    let m = r.byte(i + 1);
    while (m === 0xff) m = r.byte(++i + 1); // fill bytes
    if (m === 0xda || m === 0xd9) return i; // SOS / EOI: metadata segments are over
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; } // markers without a length
    const len = r.u16(i + 2, false);
    if (len < 2) fail(`JPEG: segment length ${len} at ${i}`);
    r.need(i + 2, len);
    if (m === 0xe1 && r.is(i + 4, 'Exif\0\0')) tiffs.push({ start: i + 10, end: i + 2 + len, label: `JPEG APP1 @${i}` });
    i += 2 + len;
  }
}

// Android "motion photos" append an MP4 after the JPEG's EOI; its location atoms (©xyz, loci,
// QuickTime ISO6709 keys) are not something we can blank, so such a trailer fails closed.
// (Entropy-coded data never contains FF D9, so the first FF D9 after SOS is the primary image's EOI.)
function jpegTrailer(u8, sos) { // sos: index of the FF DA (or FF D9) where the segment walk stopped
  let eoi = u8[sos + 1] === 0xd9 ? sos : -1;
  for (let i = u8.indexOf(0xff, sos + 2); eoi < 0 && i >= 0; i = u8.indexOf(0xff, i + 1)) {
    if (u8[i + 1] === 0xd9) { eoi = i; break; }
  }
  if (eoi < 0) return;
  if (findBytes(u8, 'ftyp', eoi + 2) < 0) return;
  for (const pat of ['\xa9xyz', 'loci', 'ISO6709']) {
    if (findBytes(u8, pat, eoi + 2) >= 0) fail('JPEG: appended video carries a location');
  }
}

function pngTiffs(r, u8, tiffs, chunks) {
  for (let i = 8; ;) {
    const len = r.u32(i, false);
    const type = r.str(i + 4, 4);
    r.need(i + 8, len + 4);
    const d = i + 8;
    chunks.push([i, len]);
    if (type === 'eXIf') tiffs.push({ start: d, end: d + len, label: `PNG eXIf @${i}` });
    else if (type === 'iTXt' || type === 'zTXt' || type === 'tEXt') {
      const k = u8.subarray(d, d + Math.min(len, 80)).indexOf(0);
      if (k < 1) fail(`PNG ${type} @${i}: no keyword`);
      const kw = r.str(d, k);
      // ImageMagick stores EXIF/XMP hex-encoded in these; we can't see GPS in them.
      if (/^Raw profile type /i.test(kw)) fail(`PNG ${type} "${kw}": encoded metadata not supported`);
      if (kw === 'XML:com.adobe.xmp' && (type === 'zTXt' || (type === 'iTXt' && r.byte(d + k + 1, d + len) !== 0))) {
        fail(`PNG ${type} @${i}: compressed XMP not supported`);
      }
    }
    i += 12 + len;
    if (type === 'IEND') return;
  }
}

function webpTiffs(r, tiffs) {
  const riffEnd = 8 + r.u32(4, true);
  r.need(0, riffEnd); // truncated file -> throw
  for (let i = 12; i < riffEnd;) {
    const type = r.str(i, 4, riffEnd);
    const size = r.u32(i + 4, true, riffEnd);
    r.need(i + 8, size, riffEnd);
    if (type === 'EXIF') {
      const s = r.is(i + 8, 'Exif\0\0') ? i + 14 : i + 8;
      tiffs.push({ start: s, end: i + 8 + size, label: `WebP EXIF @${i}` });
    }
    i += 8 + size + (size & 1);
  }
}

// ISO BMFF boxes in [from, to). size 0 = to the end, size 1 = 64-bit largesize.
function boxes(r, from, to) {
  const list = [];
  for (let i = from; i < to;) {
    let size = r.u32(i, false, to);
    const type = r.str(i + 4, 4, to);
    let hdr = 8;
    if (size === 1) { size = r.u64(i + 8, to); hdr = 16; } else if (size === 0) size = to - i;
    if (size < hdr) fail(`HEIF: box '${type}' @${i} has size ${size}`);
    r.need(i, size, to);
    list.push({ type, start: i, data: i + hdr, end: i + size });
    i += size;
  }
  return list;
}
const cstr = (r, p, end) => { // null-terminated string; a missing terminator runs to `end`
  let s = '';
  while (p < end) { const c = r.byte(p++, end); if (c === 0) break; s += String.fromCharCode(c); }
  return [s, p];
};

function heifTiffs(r, tiffs) {
  for (const meta of boxes(r, 0, r.len).filter((b) => b.type === 'meta')) {
    const exifIds = new Set();
    const locs = new Map();
    let idat = null;
    for (const b of boxes(r, meta.data + 4, meta.end)) {
      if (b.type === 'idat') idat = b;
      else if (b.type === 'iinf') {
        const v = r.byte(b.data, b.end);
        for (const infe of boxes(r, b.data + 4 + (v === 0 ? 2 : 4), b.end)) {
          if (infe.type !== 'infe') continue;
          const iv = r.byte(infe.data, infe.end);
          if (iv < 2) fail(`HEIF: infe version ${iv} not supported`);
          let p = infe.data + 4;
          const id = iv === 2 ? r.u16(p, false, infe.end) : r.u32(p, false, infe.end);
          p += (iv === 2 ? 2 : 4) + 2; // item_ID + protection_index
          const itemType = r.str(p, 4, infe.end);
          p += 4;
          if (itemType === 'Exif') exifIds.add(id);
          if (itemType === 'mime') { // XMP lives in a mime item; encoded (e.g. deflate) content can't be inspected
            const [, a] = cstr(r, p, infe.end); // item_name
            const [, c] = cstr(r, a, infe.end); // content_type
            const [encoding] = cstr(r, c, infe.end);
            if (encoding) fail(`HEIF: mime item ${id} has content_encoding '${encoding}'`);
          }
        }
      } else if (b.type === 'iloc') {
        const v = r.byte(b.data, b.end);
        if (v > 2) fail(`HEIF: iloc version ${v}`);
        let p = b.data + 4;
        const a = r.byte(p, b.end), c = r.byte(p + 1, b.end);
        p += 2;
        const offSz = a >> 4, lenSz = a & 15, baseSz = c >> 4, idxSz = v ? c & 15 : 0;
        for (const s of [offSz, lenSz, baseSz, idxSz]) if (s !== 0 && s !== 4 && s !== 8) fail(`HEIF: iloc field size ${s}`);
        // Reads an unsigned big-endian field of sz bytes (0, 2, 4 or 8) at p and advances p.
        const num = (sz) => {
          const x = sz === 0 ? 0 : sz === 2 ? r.u16(p, false, b.end) : sz === 4 ? r.u32(p, false, b.end) : r.u64(p, b.end);
          p += sz;
          return x;
        };
        const count = num(v < 2 ? 2 : 4);
        for (let k = 0; k < count; k++) {
          const id = num(v < 2 ? 2 : 4);
          const method = v ? num(2) & 15 : 0;
          const dataRef = num(2);
          const base = num(baseSz);
          const n = num(2);
          const extents = [];
          for (let e = 0; e < n; e++) {
            num(idxSz);
            extents.push([num(offSz), num(lenSz)]);
          }
          locs.set(id, { method, dataRef, base, extents });
        }
      }
    }
    for (const id of exifIds) {
      const loc = locs.get(id) || fail(`HEIF: Exif item ${id} has no iloc entry`);
      if (loc.dataRef !== 0) fail(`HEIF: Exif item ${id} is in an external file`);
      if (loc.extents.length !== 1) fail(`HEIF: Exif item ${id} has ${loc.extents.length} extents`);
      const [off, len] = loc.extents[0];
      if (len === 0) fail(`HEIF: Exif item ${id} has an open-ended extent`);
      let s, limit;
      if (loc.method === 0) { s = loc.base + off; limit = r.len; } else if (loc.method === 1) {
        if (!idat) fail(`HEIF: Exif item ${id} is in idat but there is no idat`);
        s = idat.data + loc.base + off; limit = idat.end;
      } else fail(`HEIF: Exif item ${id} construction method ${loc.method}`);
      r.need(s, len, limit);
      let t = s + 4 + r.u32(s, false, s + len); // exif_tiff_header_offset
      if (t + 6 <= s + len && r.is(t, 'Exif\0\0')) t += 6;
      tiffs.push({ start: t, end: s + len, label: `HEIF Exif item ${id} @${s}` });
    }
  }
}

function detect(r) {
  if (r.len >= 3 && r.is(0, '\xff\xd8\xff')) return 'jpeg';
  if (r.is(0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (r.len >= 16 && r.is(0, 'RIFF') && r.is(8, 'WEBP')) return 'webp';
  if (r.len >= 16 && r.is(4, 'ftyp')) {
    const end = Math.min(r.u32(0, false), r.len);
    const brands = [r.str(8, 4)];
    for (let p = 16; p + 4 <= end; p += 4) brands.push(r.str(p, 4));
    if (brands.some((b) => HEIF_BRANDS.has(b))) return 'heif';
  }
  fail('Unknown file type');
}

// Any "Exif\0\0" + TIFF header anywhere in the file (MPF secondary images, thumbnails, odd containers).
// Belt and braces on top of the container walks; a hit that doesn't parse throws.
function scanExifSignatures(u8, tiffs) {
  const known = new Set(tiffs.map((t) => t.start));
  for (let i = u8.indexOf(0x45); i >= 0 && i + 10 <= u8.length; i = u8.indexOf(0x45, i + 1)) {
    if (u8[i + 1] !== 0x78 || u8[i + 2] !== 0x69 || u8[i + 3] !== 0x66 || u8[i + 4] !== 0 || u8[i + 5] !== 0) continue;
    const t = i + 6;
    const ii = u8[t] === 0x49 && u8[t + 1] === 0x49 && u8[t + 2] === 0x2a && u8[t + 3] === 0;
    const mm = u8[t] === 0x4d && u8[t + 1] === 0x4d && u8[t + 2] === 0 && u8[t + 3] === 0x2a;
    if ((ii || mm) && !known.has(t)) { known.add(t); tiffs.push({ start: t, end: u8.length, label: `Exif block @${i}` }); }
  }
}

// ---------------- XMP (text) ----------------
// XMP regions (<x:xmpmeta ...</x:xmpmeta>, or a bare <rdf:RDF ...</rdf:RDF>) are found with byte searches,
// then only those regions are decoded as latin1 (1 char = 1 byte, so offsets map straight back to bytes).
// Inside them we find GPS* attributes (name="v" / name='v') and elements (<name ...>v<); values are later
// overwritten with spaces. Matching only inside regions keeps random bytes in compressed image data from
// matching. GPS property names found OUTSIDE any region throw.
const GPS_NAME = /(<?)((?:[A-Za-z_][\w.-]*:)?GPS[A-Za-z]+)/gi;
const GPS_STRAY = ['exif:GPS', 'GPSLatitude', 'GPSLongitude']; // case-sensitive, long: never random bytes
const REGION_TAGS = [['<x:xmpmeta', '</x:xmpmeta>'], ['<rdf:RDF', '</rdf:RDF>']];
const ATTR_VALUE = /\s*=\s*(?:"([^"]{0,8192})"|'([^']{0,8192})')/y;
const ATTR_START = /\s*=/y;
const ELEM_VALUE = /(?:\s[^<>]{0,8192})?>([^<]{0,8192})</y;
const ELEM_EMPTY = /(?:\s[^<>]{0,8192})?\/>/y;
function latin1(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return s;
}
// Index of the ASCII/latin1 string `pat` in u8 at or after `from`, or -1.
function findBytes(u8, pat, from = 0) {
  const first = pat.charCodeAt(0), n = pat.length;
  for (let i = u8.indexOf(first, from); i >= 0 && i + n <= u8.length; i = u8.indexOf(first, i + 1)) {
    let k = 1;
    while (k < n && u8[i + k] === pat.charCodeAt(k)) k++;
    if (k === n) return i;
  }
  return -1;
}
function xmpRegions(u8) {
  const found = [];
  for (const [open, close] of REGION_TAGS) {
    for (let i = findBytes(u8, open); i >= 0; i = findBytes(u8, open, i + 1)) {
      const e = findBytes(u8, close, i);
      if (e < 0) fail(`XMP: ${open} @${i} is never closed`);
      found.push([i, e + close.length]);
    }
  }
  found.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const g of found) {
    const last = merged[merged.length - 1];
    if (last && g[0] <= last[1]) last[1] = Math.max(last[1], g[1]); else merged.push(g);
  }
  return merged;
}
function textGps(u8, out) {
  if (findBytes(u8, 'x\0m\0p\0m\0e\0t\0a') >= 0) fail('XMP: UTF-16/32 packets not supported');
  const regions = xmpRegions(u8);
  const inRegion = (i) => regions.some(([a, b]) => i >= a && i < b);
  for (const pat of GPS_STRAY) {
    for (let i = findBytes(u8, pat); i >= 0; i = findBytes(u8, pat, i + 1)) {
      if (!inRegion(i)) fail(`GPS text outside XMP @${i}`);
    }
  }
  for (const [a, b] of regions) {
    const s = latin1(u8.subarray(a, b));
    for (const m of s.matchAll(GPS_NAME)) xmpValue(s, m, a, out);
  }
}
function xmpValue(s, m, base, out) {
  const after = m.index + m[0].length;
  let v, vStart;
  if (m[1] === '<') {
    ELEM_EMPTY.lastIndex = after;
    if (ELEM_EMPTY.test(s)) return; // self-closing, no value
    ELEM_VALUE.lastIndex = after;
    const e = ELEM_VALUE.exec(s);
    if (!e) fail(`XMP: unreadable <${m[2]}> @${m.index}`);
    v = e[1];
    vStart = e.index + e[0].length - 1 - v.length;
  } else {
    ATTR_START.lastIndex = after;
    if (!ATTR_START.test(s)) return; // the word GPS... not used as an attribute
    ATTR_VALUE.lastIndex = after;
    const a = ATTR_VALUE.exec(s);
    if (!a) fail(`XMP: unreadable ${m[2]}= @${m.index}`);
    v = a[1] ?? a[2];
    vStart = a.index + a[0].length - 1 - v.length;
  }
  if (!/\S/.test(v)) return; // already blank
  out.where.push(`XMP ${m[2]} @${base + vStart}`);
  out.ranges.push([base + vStart, base + vStart + v.length, 0x20]);
}

// ---------------- PNG CRC ----------------
let CRC_TABLE;
function crc32(u8) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------- Public API ----------------
function collect(u8) {
  if (!(u8 instanceof Uint8Array)) fail('Expected a Uint8Array');
  const r = reader(u8);
  const out = { where: [], ranges: [], pngChunks: null };
  const tiffs = [];
  const kind = detect(r);
  if (kind === 'jpeg') jpegTrailer(u8, jpegTiffs(r, tiffs));
  else if (kind === 'png') pngTiffs(r, u8, tiffs, (out.pngChunks = []));
  else if (kind === 'webp') webpTiffs(r, tiffs);
  else heifTiffs(r, tiffs);
  scanExifSignatures(u8, tiffs);
  for (const t of tiffs) tiffGps(r, t.start, t.end, t.label, out);
  textGps(u8, out);
  return out;
}

export function findGps(u8) {
  const { where } = collect(u8);
  return { found: where.length > 0, where };
}

export function removeGps(u8) {
  const found = collect(u8);
  const out = new Uint8Array(u8); // copy, same length
  for (const [s, e, fill] of found.ranges) out.fill(fill, s, e);
  if (found.pngChunks) { // re-sign every chunk we changed
    const dv = new DataView(out.buffer);
    for (const [i, len] of found.pngChunks) {
      const a = i + 4, b = i + 8 + len;
      let changed = false;
      for (let k = a; k < b && !changed; k++) changed = out[k] !== u8[k];
      if (changed) dv.setUint32(b, crc32(out.subarray(a, b)));
    }
  }
  const again = findGps(out);
  if (again.found) fail(`GPS still present after removal: ${again.where.join('; ')}`);
  return out;
}
