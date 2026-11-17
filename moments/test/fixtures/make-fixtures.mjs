// Synthetic image files with GPS data, built in code (no binary files, no real photos).
// Layouts follow what real devices write: iPhone HEIC (ftyp heic + meta/iinf/iloc + Exif item),
// JPEG APP1 "Exif\0\0", PNG eXIf, WebP VP8X + EXIF.

const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function cat(...parts) {
  const arrs = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let i = 0;
  for (const a of arrs) { out.set(a, i); i += a.length; }
  return out;
}
const u16be = (v) => [(v >>> 8) & 255, v & 255];
const u32be = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const u32le = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
const u64be = (v) => [...u32be(Math.floor(v / 2 ** 32)), ...u32be(v >>> 0)];

// ---- CRC-32 (own copy, independent of the module under test) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---- TIFF (EXIF) block ----
// IFD0: Make "Apple" + GPS pointer. GPS IFD: LatRef N, Lat 35/1 28/1 4500/100, LonRef W, Lon 97/1 30/1 3600/100.
// Options let tests break it on purpose: gpsPointer, gpsCount, latOffset, latType.
export function tiffWithGps(le = true, o = {}) {
  const b = new Uint8Array(146);
  const dv = new DataView(b.buffer);
  const w16 = (p, v) => dv.setUint16(p, v, le);
  const w32 = (p, v) => dv.setUint32(p, v, le);
  b.set(enc(le ? 'II' : 'MM'), 0); w16(2, 42); w32(4, 8);
  w16(8, 2); // IFD0 entry count
  w16(10, 0x010f); w16(12, 2); w32(14, 6); w32(18, 38); // Make -> "Apple\0" at 38
  w16(22, 0x8825); w16(24, 4); w32(26, 1); w32(30, o.gpsPointer ?? 44); // GPS IFD pointer
  w32(34, 0); // next IFD
  b.set(enc('Apple\0'), 38);
  w16(44, o.gpsCount ?? 4); // GPS IFD entry count
  const ent = (k, tag, type, count, value) => {
    const e = 46 + k * 12;
    w16(e, tag); w16(e + 2, type); w32(e + 4, count); value(e + 8);
  };
  ent(0, 0x0001, 2, 2, (p) => b.set(enc('N\0'), p));
  ent(1, 0x0002, o.latType ?? 5, 3, (p) => w32(p, o.latOffset ?? 98));
  ent(2, 0x0003, 2, 2, (p) => b.set(enc('W\0'), p));
  ent(3, 0x0004, 5, 3, (p) => w32(p, 122));
  w32(94, 0); // GPS next IFD
  const rat = (p, vals) => vals.forEach(([n, d], k) => { w32(p + k * 8, n); w32(p + k * 8 + 4, d); });
  rat(98, [[35, 1], [28, 1], [4500, 100]]);
  rat(122, [[97, 1], [30, 1], [3600, 100]]);
  return b;
}

export const XMP_PACKET =
  '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
  '<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:tiff="http://ns.adobe.com/tiff/1.0/"' +
  ' tiff:Make="Apple" exif:GPSLatitude="35,28.75N">' +
  '<exif:GPSLongitude>97,30.6W</exif:GPSLongitude>' +
  '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';

// ---- JPEG ----
const seg = (marker, payload) => cat([0xff, marker, ...u16be(payload.length + 2)], payload);
// tiff: Uint8Array or null (no Exif). o.xmp: true or packet string. o.xmpFirst: XMP APP1 before Exif.
// o.extraExif: a second Exif APP1 with this TIFF. o.after: bytes appended after EOI (like an MPF secondary image).
// o.scan: replaces the entropy-coded bytes after SOS.
export function jpeg(tiff, o = {}) {
  const parts = [[0xff, 0xd8], seg(0xe0, cat(enc('JFIF\0'), [1, 1, 0, 0, 1, 0, 1, 0, 0]))];
  const exif = tiff ? [seg(0xe1, cat(enc('Exif\0\0'), tiff))] : [];
  if (o.extraExif) exif.push(seg(0xe1, cat(enc('Exif\0\0'), o.extraExif)));
  const xmp = o.xmp
    ? [seg(0xe1, cat(enc('http://ns.adobe.com/xap/1.0/\0'), enc(typeof o.xmp === 'string' ? o.xmp : XMP_PACKET)))]
    : [];
  parts.push(...(o.xmpFirst ? [...xmp, ...exif] : [...exif, ...xmp]));
  parts.push(seg(0xdb, new Uint8Array(65))); // DQT-shaped filler
  parts.push(seg(0xda, [1, 1, 0, 0, 63, 0])); // SOS
  parts.push(o.scan ?? [0x12, 0x34, 0xff, 0x00, 0x56, 0x78, 0x9a]); // entropy-coded data (with a stuffed FF00)
  parts.push([0xff, 0xd9]);
  if (o.after) parts.push(o.after);
  return cat(...parts);
}
export const jpegNoExif = () => jpeg(null);
export const jpegBrokenExif = () => jpeg(tiffWithGps(true, { gpsPointer: 0xffff0 }));

// A tiny MP4-shaped trailer, like an Android motion photo; withLocation adds a moov/udta/©xyz atom.
export function mp4Trailer(withLocation) {
  const loc = withLocation ? box('moov', box('udta', box('\xa9xyz', u16be(17), u16be(0x15c7), enc('+35.4792-097.5100/')))) : [];
  return cat(box('ftyp', enc('mp42'), u32be(0), enc('isommp42')), loc, box('mdat', enc('fake-video')));
}

// ---- HEIC (ISO BMFF / HEIF) ----
const box =(type, ...payload) => { const p = cat(...payload); return cat(u32be(8 + p.length), enc(type), p); };
const full = (type, v, ...payload) => box(type, [v, 0, 0, 0], ...payload);
// method 0: Exif payload in mdat (absolute offset); method 1: in idat (offset relative to idat data).
// apple: payload = BE 6 + "Exif\0\0" + TIFF (what iPhones write); default BE 0 + TIFF.
// ilocVersion 0/1/2; largeMdat: mdat uses size=1 + 64-bit largesize.
export function heic(tiff, { method = 0, apple = false, ilocVersion = 1, largeMdat = false } = {}) {
  const payload = cat(apple ? cat(u32be(6), enc('Exif\0\0')) : u32be(0), tiff);
  const image = enc('fake-hevc-image-data');
  const ftyp = box('ftyp', enc('heic'), u32be(0), enc('mif1heic'));
  const build = (imgOff, exifOff) => {
    const id = (v) => (ilocVersion === 2 ? u32be(v) : u16be(v));
    const item = (itemId, m, off, len) =>
      cat(id(itemId), ilocVersion ? u16be(m) : [], u16be(0), u16be(1), u32be(off), u32be(len));
    const iloc = full('iloc', ilocVersion, [0x44, 0x00], ilocVersion === 2 ? u32be(2) : u16be(2),
      item(1, 0, imgOff, image.length), item(2, method, exifOff, payload.length));
    const infe = (itemId, t) => full('infe', 2, u16be(itemId), u16be(0), enc(t), [0]);
    const meta = full('meta', 0,
      full('hdlr', 0, u32be(0), enc('pict'), new Uint8Array(12), [0]),
      full('pitm', 0, u16be(1)),
      full('iinf', 0, u16be(2), infe(1, 'hvc1'), infe(2, 'Exif')),
      iloc,
      method === 1 ? box('idat', payload) : []);
    const body = method === 0 ? cat(image, payload) : image;
    const mdat = largeMdat ? cat(u32be(1), enc('mdat'), u64be(16 + body.length), body) : box('mdat', body);
    return { file: cat(ftyp, meta, mdat), metaLen: meta.length };
  };
  const dataStart = ftyp.length + build(0, 0).metaLen + (largeMdat ? 16 : 8);
  return build(dataStart, method === 0 ? dataStart + image.length : 0).file;
}

// ---- PNG ----
const chunk = (type, data) => { const td = cat(enc(type), data); return cat(u32be(td.length - 4), td, u32be(crc32(td))); };
// o.xmp: add an iTXt XML:com.adobe.xmp chunk; o.xmpCompressed sets its compression flag.
export function png(tiff, o = {}) {
  return cat(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    chunk('IHDR', cat(u32be(1), u32be(1), [8, 2, 0, 0, 0])),
    tiff ? chunk('eXIf', tiff) : [],
    o.xmp ? chunk('iTXt', cat(enc('XML:com.adobe.xmp\0'), [o.xmpCompressed ? 1 : 0, 0, 0, 0], enc(XMP_PACKET))) : [],
    chunk('IDAT', enc('fake-idat')),
    chunk('IEND', []),
  );
}
export function pngCrcsValid(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (let i = 8; i < u8.length;) {
    const len = dv.getUint32(i);
    if (i + 12 + len > u8.length) return false;
    if (crc32(u8.subarray(i + 4, i + 8 + len)) !== dv.getUint32(i + 8 + len)) return false;
    i += 12 + len;
  }
  return true;
}

// ---- WebP ----
const riffChunk = (type, data) => cat(enc(type), u32le(data.length), data, data.length & 1 ? [0] : []);
export function webp(tiff, { exifHeader = false } = {}) {
  const body = cat(
    enc('WEBP'),
    riffChunk('VP8X', [0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // EXIF flag set, 1x1 canvas
    riffChunk('VP8 ', enc('odd-vp8')), // odd length -> padding byte
    riffChunk('EXIF', exifHeader ? cat(enc('Exif\0\0'), tiff) : tiff),
  );
  return cat(enc('RIFF'), u32le(body.length), body);
}
