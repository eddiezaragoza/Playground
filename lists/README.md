# Shared checklists (eddiezaragoza.com/lists)

One live checklist for any trip or event page. Everyone with the page can tick, add, edit, delete and say who's bringing
what, with no sign-in. Open phones refresh every 4 seconds. Ticks made without signal are kept on the phone and sent later.

## Add one to a page
1. Open eddiezaragoza.com/lists, name the list, paste the items (`# Section` starts a section), enter the owner password.
2. Paste the snippet it gives you into the page:
   ```html
   <div data-shared-list="KEY"></div>
   <script src="/lists/embed.js"></script>
   ```
   On pages that fill themselves in with `innerHTML` (the password-protected trip pages), a script tag inside the body does
   not run. Put only the div in the body, and add this to the page's script:
   ```js
   document.head.append(Object.assign(document.createElement('script'), { src: '/lists/embed.js' }));
   ```
   For shared notes (no tick boxes), add `data-list-style="notes"` to the div.
3. Optional color: `style="--list-accent: #1f4d3a"` on the div.

**The key is the only lock on a list.** This repo is public, so put the key only inside the encrypted part of a page.
Item text for a trip goes in `private/`, which git ignores.

## Deploy
```
cd lists
npm install
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_KEY   # the password for making new lists
```

## Test
```
cp .dev.vars.example .dev.vars
npm run dev            # in another terminal:
npm run test:e2e
```
