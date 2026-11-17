# Moments: reusable event photo sharing + live slideshow

**Date:** 2026-11-17 · **Status:** approved design, not built
**Builds on:** `remember/` (the celebration-of-life app live at eddiezaragoza.com/vicki)
**Style preview used to choose colors and slideshow styles:** `docs/moments-preview.html`

## Goal

Run the Remember experience for any event (memorial, wedding, birthday, anniversary, reunion, party)
without writing code or deploying per event. The owner (Eddie) creates an event from an owner page; the
event's family gets their own password, admin page, slideshow link and QR cards.

## Hard constraint: the live Vicki site is not touched

- New folder `moments/`, created by copying `remember/`. Nothing under `remember/` is edited.
- New Worker `moments`, own Durable Object classes, own routes (`eddiezaragoza.com/e/*`).
  No shared code, storage, secrets or routes with the `remember` Worker.
- Every deploy of `moments` is followed by a check that `/vicki`, `/vicki/admin`, `/vicki/card` return 200
  and that the `remember` Worker's current version ID is unchanged.

## Platform limits that shape the design

- Cloudflare **free plan**: about 10 ms CPU per request, 100 MB request body, Durable Object (SQLite) storage
  5 GB per account **shared with Poof and the remember Worker**, 2 MB per stored value.
- No R2 (decided: stay on Durable Object storage; 200–300 photos per event is the expected size).

## Addresses

| Path | Who | What |
|---|---|---|
| `/e/owner` | Eddie (owner password) | Create, list and delete events; storage use |
| `/e/<slug>` | Guests | Upload photos (name and note optional) |
| `/e/<slug>/show#<key>` | TV operator | Slideshow |
| `/e/<slug>/admin` | Family (event password) | Wording, colors, slideshow style, cover, approve/hide/delete, slideshow link, album download |
| `/e/<slug>/card` | Print | QR cards |

Slugs: lowercase letters, digits and hyphens, 3–40 characters. Reserved: `owner`, `a`, `api`, `admin`, `show`, `card`.

## Components

1. **`src/worker.js` – router.** Parses `/e/<slug>/...`, serves pages and assets, checks Origin on writes,
   checks cookies/keys, forwards to the right Durable Object. Unknown slug → 404 page.
2. **`src/registry.js` – `Registry` Durable Object (one instance, `idFromName('registry')`).** List of events:
   slug, name, type, created date, photo count, bytes used. Updated by each event after every write/delete
   (best effort; the owner page can ask each event to recount).
3. **`src/event.js` – `EventStore` Durable Object (one per event, `idFromName(slug)`).** Based on
   `remember/src/memorial.js`: settings, photos table, 1 MB chunk table. Adds: per-photo `original` blob
   (chunked), `original_state` (`ok` / `missing` / `not_kept_location`), original MIME type and file name,
   password hash, key versions.
4. **`src/presets.js` – event types, color schemes, slideshow style names.** Single source of truth used by
   worker (server-rendered pages) and client.
5. **Client pages** (`src/client/`): `guest`, `show`, `admin`, `card` (from remember) + new `owner`.
6. **`src/client/exif-gps.js` – location removal** (pure function, unit-tested in Node).
7. **`src/client/show-styles/*.js` – one renderer per slideshow style**, sharing one queue engine.

## Auth

- Secrets: `OWNER_KEY` (owner password) and `SECRET` (random 32+ bytes, server key for HMACs).
  Set via temp file + pipe (never `! npx wrangler secret put`).
- Event password: stored as `HMAC(SECRET, 'pw:' + slug + ':' + password)`. No slow password hashing
  (PBKDF2) because of the 10 ms CPU limit; the server key makes a stolen database useless on its own.
- Admin cookie: `HMAC(SECRET, 'admin:' + slug + ':' + pwVersion)`, `HttpOnly; Secure; SameSite=Strict; Path=/e/<slug>`.
  Changing the event password bumps `pwVersion` and signs everyone out.
- Owner cookie: `HMAC(SECRET, 'owner:' + ownerVersion)`, `Path=/e/owner`. It only works on the owner page.
  To get into an event's admin page, the owner uses that event's family password, or resets it from the
  owner page ("Set a new family password").
- Slideshow key: `HMAC(SECRET, 'show:' + slug + ':' + showVersion)`. Admin page has "Make a new slideshow link"
  (bumps `showVersion`). Unlike Remember, changing the password does **not** change the slideshow link.
- Wrong-password limit: 20 per person (HMAC'd IP) per day per event, 20 per day on the owner page.

## Event types and wording

Each type fills these fields; the family can override each one on the admin page. `Custom` starts blank.

| Field | Memorial | Wedding | Birthday | Anniversary | Reunion / Party |
|---|---|---|---|---|---|
| Kicker (pages + title card) | In loving memory of | Celebrating | Happy birthday, | Celebrating | Welcome to |
| Card ask | Do you have photos of {name}? Please share them with us. | Share your photos from the day! | Share your favorite photos of {name}! | Share your photos of the happy couple! | Share your photos from tonight! |
| Upload button | Choose photos from my phone | (same for all types) | | | |
| Note placeholder | Where was this? What do you remember? | A wish or a memory for the couple | A birthday wish or a story | A wish or a memory | Who's in this photo? |

## Color schemes

Eight fixed looks, each a set of the existing CSS tokens (`--bg --card --ink --muted --line --accent
--accent-ink --accent-soft`) plus the slideshow background: Lavender (Remember's palette), Sage,
Navy & Gold, Blush, Ocean, Sunflower, Classic, Midnight (dark). Exact values: `docs/moments-preview.html`.
Pages render with `data-scheme="<name>"` on `<html>`. Schemes are fixed looks; there is no automatic
dark variant (Midnight is the dark choice). Every scheme must pass WCAG AA (4.5:1) for body text and
for button text on the accent color; checked by a test.

## Slideshow

- One engine (from `remember/src/client/show.js`): shuffled order, new photos first, title card every 25
  photos, captions (C), QR corner (Q), pause (Space/K), arrows, fullscreen (F), `?s=` seconds per photo.
- Six styles: **Crossfade** (default; exactly Remember's current look: crossfade with a gentle 7% zoom and a blurred background fill), **Slow zoom** (stronger 14% zoom with a pan), **Slide**, **Polaroids**, **Photo wall** (6 at once),
  **Filmstrip**. Family picks the default on the admin page; **S** cycles styles live on the TV; `?style=` in
  the link overrides. `prefers-reduced-motion` turns movement into plain crossfades.
- Styles use only the slideshow copies (≤ 2560 px), never originals.

## Photos: three versions each

1. **Slideshow copy** – JPEG, longest side ≤ 2560 px, redrawn on the phone (as Remember does; this also
   handles HEIC display and orientation and has no metadata).
2. **Preview** – JPEG ≤ 480 px.
3. **Original** – the exact file the guest picked, with GPS location blanked (see below). Up to 30 MB.
   Accepted: JPEG, HEIC/HEIF, PNG, WebP. Videos are skipped with a note, as today.

**Upload order:** request 1 sends the slideshow copy + preview (photo appears on the TV). Request 2 sends
the original, split into ≤ 8 MB requests (each stored as 1 MB chunks), then a "finish" call that checks the
total size and SHA-256 the phone computed. Two photos upload at a time, 5 retries with backoff, screen kept
awake (as today). If the original never finishes, the photo keeps `original_state = missing` and the admin
page shows "Original missing – slideshow copy only".

## Location removal (GPS)

`exif-gps.js` takes the file bytes and returns new bytes **of the same length** with GPS data blanked in
place, so nothing else in the file moves or changes:

- **EXIF (TIFF) block** – find IFD0, follow tag `0x8825` (GPS IFD pointer). Zero every byte the GPS IFD
  uses: its entries, any values stored at offsets outside the entries, and set its entry count to 0 and its
  next-IFD pointer to 0. The result is a valid, empty GPS IFD. Handles both byte orders (`II` and `MM`).
- **Where the EXIF block lives:** JPEG APP1 `Exif\0\0`; HEIC/HEIF `Exif` item located through the `iinf` and
  `iloc` boxes inside `meta`; PNG `eXIf` chunk (PNG CRC recomputed for that chunk); WebP `EXIF` chunk.
- **XMP** – if an XMP packet contains `exif:GPS*` or `GPSLatitude`/`GPSLongitude` attributes or elements,
  replace their values with spaces of the same length.
- **Fail closed:** if a file has a metadata block the parser cannot fully walk, or GPS tags are still
  present when re-read after blanking, the original is **not uploaded**; the photo keeps its slideshow copy
  with `original_state = not_kept_location` and the admin page says "Original not kept: location couldn't be
  removed". Files with no EXIF/XMP are uploaded as-is.
- The server re-runs the same check on the finished original and refuses it if GPS remains.

## Limits

- Per event: 300 photos and 1.5 GB (all three versions). Env `MAX_PHOTOS`, `MAX_BYTES`.
- Per person per day per event: 400 uploads; per event per day: 4,000 (as Remember).
- Owner page shows total bytes of all Moments events against the 5 GB account limit, with the note that
  Poof and Vicki's page also use it. Creating an event is refused when Moments events already use 3 GB.

## Album download (admin page)

- **"Download full-size album"** – originals (or slideshow copy where the original is missing/not kept,
  named `…-slideshow-copy.jpg`), plus `memories.csv` (file, name, note, time, original state). Built in the
  browser as stored (uncompressed) zip parts of up to ~400 MB, downloaded one after another, fetching one
  photo at a time so memory stays low.
- **"Download small copies"** – slideshow copies only, one zip.
- A line above the buttons: "Photos are full size. Location has been removed."

## Owner page

- Sign in with `OWNER_KEY`.
- Event list: name, address, type, photos, storage used, created date, links (guest, admin, card).
- Create event form: address (slug), name, type, color scheme, slideshow style, family password
  (with "make one for me", 3 random words). Shows the links to send the family after creating.
- Reset an event's family password.
- Delete event: type the slug to confirm; deletes every photo and setting in that event's Durable Object
  (`deleteAll`) and removes it from the registry. Cannot be undone; the page says so.

## Error handling

- Same as Remember for uploads (per-photo status, retries, "too big", "not a photo").
- Event full (photos or bytes): guest page says "This album is full. Thank you!" and stops uploading.
- Unknown event: plain 404 page with no list of events.
- Registry out of date: owner page "Recount" asks each event for its real totals.

## Testing

- **Unit (Node `node --test`):** `exif-gps.js` on fixture files – JPEG (big- and little-endian EXIF),
  iPhone HEIC, PNG with eXIf, WebP with EXIF, a file with XMP GPS, a file with no metadata, a deliberately
  broken EXIF block (must fail closed). Each check: GPS gone, file length unchanged, all non-GPS bytes
  unchanged. Fixtures are generated by a script, or are public-domain sample files with their source noted;
  no personal photos in the public repo.
- **Contrast:** every scheme's text and button colors ≥ 4.5:1.
- **End-to-end (against `wrangler dev`):** all 12 Remember tests ported to an event created through the owner
  API, plus: owner login and limit; create/list/delete event; two events isolated (photos, passwords,
  cookies, slideshow keys); reserved and invalid slugs refused; original upload in parts, byte-for-byte back,
  SHA mismatch refused; server refuses an original that still has GPS; missing-original state; event full;
  new slideshow link invalidates the old one; password change signs out admins.
- **Browser (Playwright, local):** slideshow opens in each of the 6 styles without console errors; S cycles
  styles; guest page renders in each scheme at phone width.
- **After each deploy:** the Vicki checks listed at the top.

## Out of scope (not now)

- Invite codes / public sign-up, R2 storage, video uploads, auto-delete, moving Vicki's event into Moments.
