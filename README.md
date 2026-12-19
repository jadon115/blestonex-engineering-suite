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

## Module 2: Library
- Catalogue of parts with cost, currency, landed-cost factor and markup; sell price in NGN:
  `Sell = round up(Cost x Rate x Landed factor x (1 + Markup))`, margin shown beside markup.
  Values come from the part, else its supplier, else its category, else the default.
- One exchange rate per currency (typed in, dated, never fetched), with a per-part fixed quote rate when needed.
  A rate change shows how many parts re-price before it is saved; every change can be undone.
- Supplier price lists from CSV or Excel `.xlsx`: column matching remembered per supplier, preview of
  new / changed / unchanged rows, bad rows listed by row number.
- Symbols in IEC 60617 and ANSI/NEMA (chosen per project), same connection-point names in both;
  add your own from SVG. Typicals (first: RN221N active barrier 4-20 mA loop) with a form editor.
- Branding profiles (issuing parties) live here; each project keeps its own copy.
- Projects copy the parts and prices they use, so a `.bes` file opens anywhere with the same prices;
  "Check library for new prices" shows old and new before updating.
- Backup / restore / merge the whole library as one `.beslib` file.
- Comes with unpriced template parts (Siemens, Rockwell, Schneider PLC families) checked against the makers' sites.

## Develop
```
npm install
npm run dev          # local dev server
npm test             # unit tests
npm run build && npm run test:e2e   # end-to-end in Chrome against a sample drawing set
npm run build && npm run test:e2e:library   # Library end-to-end in Chrome (made-up data only)
```
The price formula is checked against an independent table made with Python's exact decimal maths
(`tests/unit/price-table.py` writes `price-table.json`).
The e2e and some unit tests need a real drawing set described in `tests/fixtures/sample.local.json` (pdf path, expected title-block values, template); client drawings
are confidential and are never committed.
