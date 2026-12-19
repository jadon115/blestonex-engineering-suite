# Blestonex Engineering Suite (BES)

Offline-first engineering tool for automation and electrical projects. Runs in Chrome or Edge,
installs as an app (PWA), keeps everything on the laptop (IndexedDB, `.bes` project files). No server, no login.

## Module 1: Redline & As-Built Reissue
- Import client/vendor drawing sets (vector PDF, scanned PDF, photos; A4 to A0).
- Title-block template: set once per drawing set, reads structure, page and title of every page.
- Mark up with touchpad or mouse: clouds, add/delete lines and wires, symbols, text, strike-out,
  cross-out, callouts. Snaps to the drawing's own vector geometry.
- Change register with EPLAN-style locations (`=STRUCTURE/PAGE.COLUMN`, e.g. `=PUMPS1/12.4`), CSV export.
- Issue a revision: redline PDF and clean as-built PDF (original kept as vector, side panel with the
  issuing party's branding and revision table), changes locked as incorporated.

## Develop
```
npm install
npm run dev          # local dev server
npm test             # unit tests
npm run build && npm run test:e2e   # end-to-end in Chrome against a sample drawing set
```
The e2e and some unit tests need a real drawing set described in `tests/fixtures/sample.local.json` (pdf path, expected title-block values, template); client drawings
are confidential and are never committed.
