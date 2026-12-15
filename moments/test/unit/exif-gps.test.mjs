import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findGps, removeGps, ExifParseError } from '../../src/exif-gps.js';
import * as F from '../fixtures/make-fixtures.mjs';

// Bytes outside the GPS data must not change; length must not change.
function checkClean(input) {
  assert.equal(findGps(input).found, true, 'fixture really has GPS');
  const out = removeGps(input);
  assert.equal(out.length, input.length);
  assert.equal(findGps(out).found, false);
  let changed = 0; for (let i = 0; i < out.length; i++) if (out[i] !== input[i]) changed++;
  assert.ok(changed > 0 && changed < 200, `changed ${changed} bytes`);
  assert.ok(Buffer.from(out).includes(Buffer.from('Apple')), 'other EXIF (Make) kept');
  for (const nums of [[35, 1, 28, 1, 4500, 100], [97, 1, 30, 1, 3600, 100]]) {
    for (const le of [true, false]) {
      const raw = Buffer.alloc(24);
      nums.forEach((v, k) => (le ? raw.writeUInt32LE(v, k * 4) : raw.writeUInt32BE(v, k * 4)));
      assert.ok(!Buffer.from(out).includes(raw), 'raw coordinate values are wiped, not just unlinked');
    }
  }
  return out;
}
for (const le of [true, false]) {
  test(`JPEG, ${le ? 'little' : 'big'}-endian`, () => checkClean(F.jpeg(F.tiffWithGps(le))));
}
test('JPEG with XMP GPS', () => {
  const out = removeGps(F.jpeg(F.tiffWithGps(true), { xmp: true }));
  assert.ok(!/35,28|97,30/.test(Buffer.from(out).toString('latin1')));
});
test('HEIC, Exif item in mdat', () => checkClean(F.heic(F.tiffWithGps(false), { method: 0 })));
test('HEIC, Exif item in idat', () => checkClean(F.heic(F.tiffWithGps(false), { method: 1 })));
test('PNG eXIf (CRC still valid)', () => {
  const out = removeGps(F.png(F.tiffWithGps(true)));
  assert.equal(findGps(out).found, false);
  assert.ok(F.pngCrcsValid(out));
});
test('WebP EXIF', () => checkClean(F.webp(F.tiffWithGps(true))));
test('no metadata: unchanged', () => {
  const f = F.jpegNoExif();
  assert.equal(findGps(f).found, false);
  assert.deepEqual(removeGps(f), f);
});
test('broken EXIF fails closed', () => {
  assert.throws(() => removeGps(F.jpegBrokenExif()), ExifParseError);
});
test('unknown container: not an image we know → throws', () => {
  assert.throws(() => removeGps(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), ExifParseError);
});

// ---------- Beyond the plan list: layouts seen in the wild ----------
const latin1 = (u8) => Buffer.from(u8).toString('latin1');

test('HEIC, iPhone-style payload (offset 6 + "Exif\\0\\0")', () =>
  checkClean(F.heic(F.tiffWithGps(false), { method: 0, apple: true })));
test('HEIC, iloc version 2 (32-bit item ids)', () =>
  checkClean(F.heic(F.tiffWithGps(false), { ilocVersion: 2 })));
test('HEIC, iloc version 0 (no construction method)', () =>
  checkClean(F.heic(F.tiffWithGps(true), { ilocVersion: 0 })));
test('HEIC, 64-bit mdat box size', () =>
  checkClean(F.heic(F.tiffWithGps(false), { largeMdat: true })));
test('HEIC, idat + iloc v2 + little-endian TIFF', () =>
  checkClean(F.heic(F.tiffWithGps(true), { method: 1, ilocVersion: 2 })));
test('WebP EXIF with "Exif\\0\\0" prefix', () =>
  checkClean(F.webp(F.tiffWithGps(false), { exifHeader: true })));

test('JPEG: XMP APP1 before Exif APP1, plus a second Exif APP1 with GPS', () => {
  const f = F.jpeg(F.tiffWithGps(true), { xmp: true, xmpFirst: true, extraExif: F.tiffWithGps(false) });
  const r = findGps(f);
  assert.equal(r.found, true);
  assert.ok(r.where.length >= 4, r.where.join(' | ')); // 2 TIFF + 2 XMP values
  const out = removeGps(f);
  assert.equal(out.length, f.length);
  assert.equal(findGps(out).found, false);
  assert.ok(!/35,28|97,30/.test(latin1(out)));
  assert.ok(latin1(out).includes('tiff:Make="Apple"'), 'non-GPS XMP kept');
});

test('JPEG: GPS only in a second image after EOI (MPF-style) is still found', () => {
  const f = F.jpeg(null, { after: F.jpeg(F.tiffWithGps(true)) });
  assert.equal(findGps(f).found, true);
  checkClean(f);
});

test('XMP only (no EXIF): both attribute and element forms found and blanked', () => {
  const f = F.jpeg(null, { xmp: true });
  const r = findGps(f);
  assert.deepEqual(r.where.length, 2, r.where.join(' | '));
  const out = removeGps(f);
  assert.equal(out.length, f.length);
  const s = latin1(out);
  assert.ok(s.includes('exif:GPSLatitude="         "'), 'attribute value replaced by spaces of the same length');
  assert.ok(s.includes('<exif:GPSLongitude>        </exif:GPSLongitude>'));
});

test('XMP: single-quoted, unprefixed, odd spacing', () => {
  const pkt = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description GPSLatitude = '35,28.75N' ` +
    `exif:GPSLongitude="97,30.6W"><exif:GPSAltitude rdf:parseType="Literal">123/1</exif:GPSAltitude>` +
    `<exif:GPSMapDatum/></rdf:Description></x:xmpmeta>`;
  const f = F.jpeg(null, { xmp: pkt });
  assert.equal(findGps(f).where.length, 3);
  const out = removeGps(f);
  assert.ok(!/35,28|97,30|123\/1/.test(latin1(out)));
});

test('PNG with iTXt XMP GPS: blanked and CRCs recomputed', () => {
  const f = F.png(F.tiffWithGps(false), { xmp: true });
  const out = removeGps(f);
  assert.equal(findGps(out).found, false);
  assert.ok(!/35,28|97,30/.test(latin1(out)));
  assert.ok(F.pngCrcsValid(out));
});

test('already clean: removeGps is idempotent', () => {
  const once = removeGps(F.heic(F.tiffWithGps(false), { method: 1 }));
  assert.deepEqual(removeGps(once), once);
});

test('works on a Uint8Array view with a non-zero byteOffset', () => {
  const f = F.jpeg(F.tiffWithGps(false));
  const big = new Uint8Array(f.length + 37);
  big.set(f, 37);
  const view = big.subarray(37);
  const out = removeGps(view);
  assert.equal(out.length, f.length);
  assert.equal(findGps(out).found, false);
  assert.deepEqual(big.subarray(37), f, 'input not modified');
});

test('input is never modified', () => {
  const f = F.jpeg(F.tiffWithGps(true), { xmp: true });
  const copy = f.slice();
  removeGps(f);
  assert.deepEqual(f, copy);
});

// ---------- Adversarial: must fail closed, never hang ----------
const throwsBoth = (f, msg) => {
  assert.throws(() => findGps(f), ExifParseError, msg);
  assert.throws(() => removeGps(f), ExifParseError, msg);
};

test('GPS IFD pointer past the end of the TIFF block throws', () => throwsBoth(F.jpegBrokenExif()));
test('GPS value offset past the end throws', () =>
  throwsBoth(F.jpeg(F.tiffWithGps(true, { latOffset: 5000 }))));
test('huge GPS entry count throws (does not hang)', () =>
  throwsBoth(F.jpeg(F.tiffWithGps(false, { gpsCount: 0xffff }))));
test('unknown TIFF type in a GPS entry throws', () =>
  throwsBoth(F.jpeg(F.tiffWithGps(true, { latType: 99 }))));
test('GPS pointer to offset 0 throws', () =>
  throwsBoth(F.jpeg(F.tiffWithGps(true, { gpsPointer: 0 }))));

test('JPEG segment with length 0 throws', () => {
  const f = F.jpeg(F.tiffWithGps(true));
  f[4] = 0; f[5] = 0; // APP0 length
  throwsBoth(f);
});
test('truncated JPEG (no SOS) throws', () => throwsBoth(F.jpeg(F.tiffWithGps(true)).subarray(0, 60)));

test('HEIC box with size < 8 throws (no infinite loop)', () => {
  const f = F.heic(F.tiffWithGps(false));
  const ftypLen = new DataView(f.buffer).getUint32(0);
  f.set([0, 0, 0, 4], ftypLen); // meta box size = 4
  throwsBoth(f);
});
test('truncated HEIC throws', () => throwsBoth(F.heic(F.tiffWithGps(false)).subarray(0, 200)));
test('HEIC Exif extent beyond the file throws', () => {
  const f = F.heic(F.tiffWithGps(false), { method: 1 }); // idat: extent must stay inside idat
  const s = latin1(f);
  const iloc = s.indexOf('iloc');
  // after 'iloc': version/flags 4, sizes 2, count 2, then 16-byte items; last 4 bytes of item 2 = extent_length
  const itemEnd = iloc + 4 + 4 + 2 + 2 + 2 * 16;
  new DataView(f.buffer).setUint32(itemEnd - 4, 0x7fff);
  throwsBoth(f);
});

test('PNG compressed XMP throws (cannot inspect)', () =>
  throwsBoth(F.png(F.tiffWithGps(true), { xmp: true, xmpCompressed: true })));
test('UTF-16 XMP throws (cannot inspect)', () => {
  const pkt16 = Buffer.from('<x:xmpmeta GPSLatitude="35,28N"/>', 'utf16le').toString('latin1');
  throwsBoth(F.jpeg(null, { xmp: pkt16 }));
});
test('empty and tiny inputs throw', () => {
  throwsBoth(new Uint8Array(0));
  throwsBoth(new Uint8Array([0xff, 0xd8]));
});
test('non-Uint8Array input throws', () => {
  assert.throws(() => findGps('hello'), ExifParseError);
  assert.throws(() => removeGps(new ArrayBuffer(10)), ExifParseError);
});

// ---------- XMP regions: random image bytes must not match, stray GPS text must not slip by ----------
test('GPS-like bytes in image data outside XMP are ignored (no false reject, no change)', () => {
  const junk = Buffer.from('..gpsAb="zz" <GPSfoo1 x GPSqq= 9 <gpsz>', 'latin1');
  const f = F.jpeg(F.tiffWithGps(true), { scan: junk });
  const out = checkClean(f);
  assert.ok(latin1(out).includes(junk.toString('latin1')), 'image bytes untouched');
});
test('GPS property text outside any XMP region throws', () => {
  throwsBoth(F.jpeg(null, { scan: Buffer.from('xx exif:GPSLatitude="35,28N" xx', 'latin1') }));
});
test('unclosed <x:xmpmeta throws', () => {
  throwsBoth(F.jpeg(null, { xmp: '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF>' }));
});
test('bare <rdf:RDF> packet without x:xmpmeta is still scanned', () => {
  const f = F.jpeg(null, { xmp: '<rdf:RDF><rdf:Description exif:GPSLatitude="35,28.75N"/></rdf:RDF>' });
  assert.equal(findGps(f).found, true);
  assert.ok(!/35,28/.test(latin1(removeGps(f))));
});

// ---------- Motion photos (MP4 appended after the JPEG) ----------
test('motion photo whose video has a location atom throws', () =>
  throwsBoth(F.jpeg(F.tiffWithGps(true), { after: F.mp4Trailer(true) })));
test('motion photo without a video location is cleaned normally', () =>
  checkClean(F.jpeg(F.tiffWithGps(true), { after: F.mp4Trailer(false) })));
