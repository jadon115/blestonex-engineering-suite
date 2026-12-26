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
- Corrected drawing alone, to send back to a client: full size, no side panel, triangles or clouds. Made when issuing
  (tick it under Output) or later from any issued revision.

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

## Module 3: Panel Designer
- I/O list to schematic sheets, terminal plan, cable schedule, wire list, priced BOQ and issued PDF.
- Loops drawn so far: 2-wire 4-20 mA inputs through an RN221N barrier, powered by the PLC card, or powered from the
  panel's 24 V over a fused terminal.

## Module 4: Loops
- One loop sheet per instrument (field, junction box, panel, PLC), made from Panel Designer's rows, so terminals,
  cores, wire marks and pins always equal the panel schematic.
- Junction boxes with their own terminals, one short cable per instrument and shared cables to the panel.
- Existing panels by others: terminals and channels are typed, and only the loop sheets and field cables are produced.
- Loop check values (0 to 100 %) with as-found and as-left columns; can be switched off per project.
- Issue all loops, only new or changed ones, or a choice; every loop sheet carries its own revisions.

## Module 5: SLD

Single-line diagrams of the power supply, for low voltage (400/230 V, 50 Hz unless changed in the project).

- Sources (transformer, utility supply, generator, solar inverter), changeover, boards, and one feeder list per board.
  Type the list, paste it from Excel, or import CSV/.xlsx.
- You choose breakers and cables. BES checks them and never changes an entry: load current, running load per phase,
  Ib ≤ In ≤ Iz with derating, voltage drop added up from the source, overload of sources, breaking capacity, and two
  supplies without a changeover. Click a number to see its working.
- A failed check blocks the issue until the entry changes or the engineer types why it is accepted. The reason is printed.
- Overall diagram, one diagram per board (long boards continue on more sheets), power cable schedule, load and supply
  summary, and a priced BOQ per board. A3 by default, A4 as an option.

Limits: cable ratings are not built in (without one, the cable is reported as "not checked"). The fault level is
In ÷ uk at the transformer, not a short-circuit study. No grading, arc flash or motor-start voltage dip.

## Module 6: Project Advisor

From a typed job or a list of equipment to a recommended control system, starters, instruments and panel parts, each with its reason, and a priced early estimate.

1. **Brief** (optional): type or paste the job in plain words, for example "2 blowers 15 kW with VFD, one duty one standby, DO control, outdoor panel". BES matches equipment names, numbers and units; it does not understand sentences. It marks every word it did not use, and adds nothing until you have checked the list. Your own names and abbreviations go in Library > Advisor > Own words. It works offline and sends nothing anywhere.
2. **Questions**: only what the rules use. "Not sure" uses a stated assumption, which is printed.
3. **Equipment**: motors, valves, instruments and panels; each type brings its usual signals.
4. **Recommendations**: every line shows its working, its rule and the other parts that fit. Choose your own part, change a quantity, lock a line, or mark it not needed.
5. **BOQ & issue**: estimate with manual lines and a branded PDF (BOQ, reasons, equipment and signals, assumptions, open points). The total is marked incomplete while any part or price is missing.
6. **Send to modules**: motors to the SLD, signals to a panel's I/O list. It only adds rows; it never changes or doubles one.

The rules, equipment types and control platforms are in Library > Advisor and are edited in forms. The starter rules are common practice, not a standard, and stay marked "not reviewed" until you accept them. A project keeps its own copy of the rules. Part numbers come only from the Library. Limits of a controller that could not be confirmed from the maker are shown as "not checked".

Not worked out here: enclosure size and heat, PLC memory and speed, cable and breaker sizes, safety levels, and hazardous-area loop calculations.

`tests/unit/advisor-reference.py` is a second calculation of channel and module counts, written apart from the app.

## Develop
```
npm install
npm run dev          # local dev server
npm test             # unit tests
npm run build && npm run test:e2e   # end-to-end in Chrome against a sample drawing set
npm run build && npm run test:e2e:library   # Library end-to-end in Chrome (made-up data only)
npm run build && npm run test:e2e:panel     # Panel Designer, same
npm run build && npm run test:e2e:loops     # Loops, same
npm run build && npm run test:e2e:sld       # SLD, same
npm run build && npm run test:e2e:advisor   # Project Advisor, same
```
The price formula is checked against an independent table made with Python's exact decimal maths
(`tests/unit/price-table.py` writes `price-table.json`).
The e2e and some unit tests need a real drawing set described in `tests/fixtures/sample.local.json` (pdf path, expected title-block values, template); client drawings
are confidential and are never committed.
