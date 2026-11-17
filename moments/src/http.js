// Response and request helpers, moved out of Remember's worker.js (same behaviour) so worker.js and event.js share them.
import qrcode from 'qrcode-generator';

export function headers(type, extra = {}) {
  return {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', // the slideshow link carries its key after the #; never leak the page URL
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow',
    'Strict-Transport-Security': 'max-age=31536000',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'microphone=(), geolocation=(), payment=(), usb=()',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; " +
      "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    ...extra,
  };
}
export const respond = (body, status = 200, type = 'text/html; charset=utf-8', extra = {}) => new Response(body, { status, headers: headers(type, extra) });
export const json = (obj, status = 200, extra = {}) => respond(JSON.stringify(obj), status, 'application/json; charset=utf-8', extra);
export const fail = (status, error) => json({ error }, status);

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  const size = n + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path fill="#000" d="${d}"/></svg>`;
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1']);
// Which kind of image the bytes really are (never trust the browser's label). Needs the first 12 bytes.
export function sniff(u8) {
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'image/jpeg';
  if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return 'image/png';
  if (u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x38) return 'image/gif';
  if (String.fromCharCode(...u8.slice(0, 4)) === 'RIFF' && String.fromCharCode(...u8.slice(8, 12)) === 'WEBP') return 'image/webp';
  if (String.fromCharCode(...u8.slice(4, 8)) === 'ftyp' && HEIC_BRANDS.has(String.fromCharCode(...u8.slice(8, 12)))) return 'image/heic';
  return null;
}

// Slideshow copies: browsers can't show HEIC, so it stays out. Originals (album download) may be HEIC.
export const SLIDESHOW_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
export const ORIGINAL_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);

export const cleanText = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);

export function cookieValue(req, name) {
  for (const part of (req.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

export async function readJson(req, max = 8 * 1024) {
  const len = Number(req.headers.get('Content-Length'));
  if (!len || len > max) return null;
  try { return await req.json(); } catch { return null; }
}

// `allowed`: a Set of sniffed types to accept (SLIDESHOW_TYPES or ORIGINAL_TYPES).
export async function readImage(file, max, allowed = SLIDESHOW_TYPES) {
  if (!file || typeof file === 'string' || file.size === 0 || file.size > max) return null;
  const bytes = await file.arrayBuffer();
  const type = sniff(new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)));
  return type && allowed.has(type) ? { bytes, type } : null;
}

export function photoResponse(p, cache, extra = {}) {
  return new Response(p.bytes, {
    headers: {
      'Content-Type': p.type,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Robots-Tag': 'noindex, nofollow',
      ...extra,
    },
  });
}
