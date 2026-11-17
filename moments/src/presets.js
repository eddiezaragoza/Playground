// Event types, color schemes and slideshow styles. Used by the worker (filling pages) and the browser.
export const TYPES = {
  memorial: { label: 'Memorial', kicker: 'In loving memory of', titleKicker: 'In loving memory',
    cardAsk: 'Do you have photos of {name}? Please share them with us.',
    intro: "Share your favorite photos of {name}. They'll be part of the slideshow. Thank you for sharing your memories.",
    notePlaceholder: 'Where was this? What do you remember?', subtitle: 'Celebration of Life' },
  wedding: { label: 'Wedding', kicker: 'Celebrating', titleKicker: 'Celebrating',
    cardAsk: 'Share your photos from the day!', intro: 'Share your photos from the day. They will show up on the big screen!',
    notePlaceholder: 'A wish or a memory for the couple', subtitle: 'Our wedding' },
  birthday: { label: 'Birthday', kicker: 'Happy birthday,', titleKicker: 'Happy birthday',
    cardAsk: 'Share your favorite photos of {name}!', intro: 'Share your favorite photos of {name}. They will show up on the big screen!',
    notePlaceholder: 'A birthday wish or a story', subtitle: '' },
  anniversary: { label: 'Anniversary', kicker: 'Celebrating', titleKicker: 'Celebrating',
    cardAsk: 'Share your photos of the happy couple!', intro: 'Share your photos of {name}. They will show up on the big screen!',
    notePlaceholder: 'A wish or a memory', subtitle: '' },
  party: { label: 'Reunion / Party', kicker: 'Welcome to', titleKicker: 'Welcome to',
    cardAsk: 'Share your photos from tonight!', intro: 'Share your photos from tonight. They will show up on the big screen!',
    notePlaceholder: "Who's in this photo?", subtitle: '' },
  custom: { label: 'Custom', kicker: '', titleKicker: '', cardAsk: 'Share your photos with us!',
    intro: 'Share your photos. They will show up on the big screen!', notePlaceholder: 'Add a note', subtitle: '' },
};
export const WORDING_FIELDS = ['kicker', 'titleKicker', 'cardAsk', 'intro', 'notePlaceholder', 'subtitle'];

export function wording(type, name, overrides = {}) {
  const base = TYPES[type] || TYPES.custom;
  const out = {};
  for (const f of WORDING_FIELDS) {
    const v = overrides[f] !== undefined && overrides[f] !== null ? overrides[f] : base[f];
    out[f] = String(v).replaceAll('{name}', () => name); // a function, so $& or $' in a name stays literal
  }
  return out;
}

// Same token names as style.css. `show` is the slideshow title-card background.
export const SCHEMES = [
  { id: 'lavender', label: 'Lavender', bg: '#f7f3ee', card: '#ffffff', ink: '#2b2433', muted: '#6b6273', line: '#e6dfd6', accent: '#6b4c8a', accentInk: '#ffffff', soft: '#efe8f5', show: '#120e16', glow: '#3a2d47' },
  { id: 'sage', label: 'Sage', bg: '#f2f4ef', card: '#ffffff', ink: '#22302a', muted: '#55635b', line: '#dde3da', accent: '#4a7559', accentInk: '#ffffff', soft: '#e3eee5', show: '#0e1410', glow: '#2c3d31' },
  { id: 'navy', label: 'Navy & Gold', bg: '#f5f3ee', card: '#ffffff', ink: '#1b2340', muted: '#5b6178', line: '#e3e0d6', accent: '#1f3a68', accentInk: '#ffffff', soft: '#f1e6c8', show: '#0b1022', glow: '#24304f' },
  { id: 'blush', label: 'Blush', bg: '#fbf3f1', card: '#ffffff', ink: '#3a2629', muted: '#73595d', line: '#f0dfdb', accent: '#a84a61', accentInk: '#ffffff', soft: '#f8e2e6', show: '#1a0f12', glow: '#4a2a33' },
  { id: 'ocean', label: 'Ocean', bg: '#eef4f6', card: '#ffffff', ink: '#16303a', muted: '#4e6870', line: '#d6e4e8', accent: '#1b6f80', accentInk: '#ffffff', soft: '#d9ecf0', show: '#08151a', glow: '#1d3a44' },
  { id: 'sunflower', label: 'Sunflower', bg: '#fffaf0', card: '#ffffff', ink: '#2e2a1e', muted: '#665d48', line: '#efe4cc', accent: '#a0590e', accentInk: '#ffffff', soft: '#fcebc6', show: '#16120a', glow: '#3e3218' },
  { id: 'classic', label: 'Classic', bg: '#fafafa', card: '#ffffff', ink: '#111111', muted: '#5f5f5f', line: '#e2e2e2', accent: '#111111', accentInk: '#ffffff', soft: '#ececec', show: '#000000', glow: '#2a2a2a' },
  { id: 'midnight', label: 'Midnight', bg: '#14161c', card: '#1d2029', ink: '#ece9e2', muted: '#a3a3ad', line: '#2c303b', accent: '#d6b26e', accentInk: '#14161c', soft: '#2a2b33', show: '#07080b', glow: '#2a2a33' },
];
export const DEFAULT_SCHEME = 'lavender';
export const schemeById = (id) => SCHEMES.find((s) => s.id === id) || SCHEMES[0];

export const STYLES = [
  { id: 'crossfade', label: 'Crossfade' }, { id: 'zoom', label: 'Slow zoom' }, { id: 'slide', label: 'Slide' },
  { id: 'polaroids', label: 'Polaroids' }, { id: 'wall', label: 'Photo wall' }, { id: 'filmstrip', label: 'Filmstrip' },
];
export const DEFAULT_STYLE = 'crossfade';

const RESERVED = new Set(['owner', 'a', 'api', 'admin', 'show', 'card']);
export const validSlug = (s) => typeof s === 'string' && /^[a-z0-9](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$/.test(s) && !RESERVED.has(s);
