# Eddie Zaragoza — Personal Portfolio

**Live site:** [eddiezaragoza.github.io/Playground](https://eddiezaragoza.github.io/Playground/)

Personal portfolio website showcasing my Salesforce expertise, development skills, and project work.

## Featured Projects

- **[Quickforce](https://github.com/eddiezaragoza/Quickforce)** — Chrome extension (Manifest V3) that adds an Alt+S shortcut to toggle between Salesforce Lightning pages and Object Manager Setup. [Chrome Web Store](https://chromewebstore.google.com/detail/quickforce/pnccohdkpccdnpaionhplfkepdolpnhi)
- **[Salesforce Health Check](https://github.com/eddiezaragoza/Salesforce-Health-Check)** — Open-source org assessment tool shipping as a Node.js CLI and a Visualforce page. Built at CrossCountry Consulting.
- **[Habit Tracker](https://github.com/eddiezaragoza/habit-tracker)** — Full-featured habit tracking app on Google Apps Script and Google Sheets. Zero dependencies, 5,800 lines of vanilla JS.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Markup | HTML5 |
| Styling | CSS3 (custom properties, responsive grid) |
| Interactivity | Vanilla JavaScript (typing animation, scroll effects, mobile nav) |

## Gym Buddy (eddiezaragoza.com/gym)

A phone-first workout logger that reads the planned session from Notion and writes your results back. It runs as a
Cloudflare Worker on the `/gym*` route, so the Notion token stays server-side, and it's password protected. Setup,
secrets (`NOTION_TOKEN`, `APP_PASSWORD`, `COOKIE_SECRET`) and the Plan JSON format are in
[gym-buddy/README.md](gym-buddy/README.md).

## Remember (eddiezaragoza.com/vicky)

Photo sharing and a live slideshow for a celebration of life. Guests scan a QR code and pick photos on their phone, no account
needed, and the photos appear in a full-screen slideshow while it runs. Cloudflare Worker + Durable Object on the `/vicky*` route.
See [remember/README.md](remember/README.md).

## Emmy's birthday (eddiezaragoza.com/emmy)

Planning page for Emmy's 7th birthday at LEGOLAND Florida: countdown, plan, rooms and a guest message board, behind a party code.
Cloudflare Worker + Durable Object on the `/emmy*` route. See [emmy/README.md](emmy/README.md).

## Glasses Vision

A reusable toolkit for footage from Meta glasses: video → frames → Claude vision → typed answers, plus voice output.
Comes with an after-the-game chess review (rebuilds the game from a recording, then flags mistakes with Stockfish). It
is analysis-only and gives no help during a game. See [glasses-vision/README.md](glasses-vision/README.md).

## Contact

- Email: [edward.zaragoza@gmail.com](mailto:edward.zaragoza@gmail.com)
- LinkedIn: [linkedin.com/in/eddie-zaragoza-895796](https://www.linkedin.com/in/eddie-zaragoza-895796/)
- GitHub: [github.com/eddiezaragoza](https://github.com/eddiezaragoza)
