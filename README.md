# KZ Broadcast · design prototype

A clickable prototype of the KZ Broadcast portal, built from the design canvas.
It behaves like the real site: it opens at log in, and the sidebar moves between
Broadcasts, Templates, Brands, Users and Audit Logs. Filters, panels and dialogs work.
All data is sample data and nothing is saved.

- `project/` — the screens exported from the design canvas (`*.dc.html`), its styles and fonts.
  This folder is replaced when the design is updated.
- `src/runtime.js` — the small runtime that renders the screens in the browser.
- `build.js` — builds the site into `dist/`: only the pages you can reach by clicking from log in.

Build locally: `npm install && npm run build`, then open `dist/index.html` through any static server.

Vercel: import this repository; the settings come from `vercel.json`
(build `npm run build`, output `dist`). Every push to `main` deploys the new design.
