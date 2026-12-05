# Emmy's 7th birthday (eddiezaragoza.com/emmy)

A planning page for Emmy's LEGOLAND day and pool house sleepover, **Sat Dec 12 – Sun Dec 13, 2026**.
It's a Cloudflare Worker on the `/emmy*` route; the rest of the site stays on GitHub Pages.

- **Party code screen.** You need the code to see the page (house address, kids' names, room list). Codes ignore case and spaces.
- **Countdown** to 10:00 AM ET on Dec 12. It changes to "party time" during the trip and "thank you" after checkout.
- **Plan, where (map links), rooms, tickets and house cost, packing checklist** (the checklist is saved on each phone).
- **Add to calendar** downloads an .ics file with both parts of the trip.
- **Message board.** Name, a sticker and a message (500 characters max). It refreshes every 20 seconds while open. People can delete
  their own messages from the phone they posted on. Parents sign in under "Parents" at the bottom and can delete any message.

## Set up / deploy
```
cd emmy
npm install
npx wrangler secret put PARTY_CODE   # what guests type, e.g. lego7. Type it at the prompt.
npx wrangler secret put ADMIN_KEY    # the parents' password
npx wrangler secret put PRIVATE_DETAILS < private.json   # house address + room list
npm run deploy
```
Changing PARTY_CODE or ADMIN_KEY signs everyone out.

**This repo is public**, so the house address and the room list (kids' names) are never committed. They live in the
`PRIVATE_DETAILS` secret. Copy `private.example.json` to `private.json` (git ignores it), fill it in, and run the command above.
To change rooms later, edit `private.json` and run that same line again; no redeploy needed.

## Limits
40 posts per person per day, 600 site-wide (env `POSTS_PER_PERSON` / `POSTS_SITE_WIDE`), 2,000 messages total.
30 wrong party codes and 10 wrong parent passwords per person per day. Posts must come from this site (Origin check).
Messages are shown with `textContent`, so nothing anyone types runs as code.

## Test
```
cp .dev.vars.example .dev.vars
npm run dev            # in another terminal:
npm run test:e2e       # 7 API tests: code screen, wrong codes, posting, trimming, limits, delete rules, parent sign-in
```

## Change the details
Text is in `src/client/page.html`. The countdown time is in `src/client/page.js` (`START`, `CHECKOUT`), and so is the calendar file.

## Static version (no Cloudflare needed): eddiezaragoza.com/emmy.html
`emmy.html` at the repo root is a single page for GitHub Pages with everything except the message board.
The content past the password screen is encrypted (AES-GCM, key from the password via PBKDF2-SHA-256, 600k rounds),
so the public repo only holds ciphertext. Passwords ignore case, spaces and punctuation. Rebuild after any change, or to change the password:
```
cd emmy
EMMY_PASSWORD='your phrase' node tools/build-static.mjs   # needs private.json
```
