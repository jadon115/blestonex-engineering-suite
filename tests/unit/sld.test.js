// SLD: calculations against numbers worked out separately (sld-reference.py, a phasor calculation that shares no code
// with the app), every check made to fail, sheets, import, BOQ and migration. All data is made up.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createProject, migrateProject, validateProject } from '../../src/core/model.js';
import { createSld, newBoard, newSource, newFeeder, removeBoard, parseRating, parseCableSize, cableSize, waysOf } from '../../src/sld/model.js';
import { deriveSld, voltageDrop } from '../../src/sld/derive.js';
import { buildSldSheets } from '../../src/sld/sheets.js';
import { parseWaysText, previewWays, applyWays, readWays } from '../../src/sld/import.js';
import { parseAmount } from '../../src/library/pricing.js';
import { buildPanelPdf } from '../../src/panel/pdf.js';
import { frameOf, textWidth } from '../../src/panel/sheets.js';

const sys = createSld();
const put = (o, f) => { const { breaker, cable, ...rest } = f; Object.assign(o, rest); Object.assign(o.breaker, breaker); Object.assign(o.cable, cable); return o; };
const kit = (p) => ({
  board: (f) => { const b = newBoard(p, f); p.assemblies.push(b); return b; },
  source: (kind, b, f) => { const s = put(newSource(p, kind, b.id), f); p.sld.sources.push(s); return s; },
  way: (b, f) => { const w = put(newFeeder(p, b.id, { kind: f.kind }), f); p.feeders.push(w); return w; },
});

/** Main board on a transformer and a generator, with an MCC and a distribution board. */
function plant() {
  const p = createProject({ number: 'T-1', name: 'Test works' });
  p.sld = createSld();
  const k = kit(p);
  const mdb = k.board({ name: 'Main board', changeover: { mode: 'auto', In: 800 } });
  const mcc = k.board({ tag: '+MCC1', name: 'Blowers' });
  const db = k.board({ tag: '+DB1', name: 'Lights' });
  const T = k.source('transformer', mdb, { kVA: 500, ukPct: 4, breaker: { type: 'ACB', In: 800, Icu: 36 }, cable: { mm2: 240, runs: 3, lengthM: 20, ratingA: 400, derate: 0.8 } });
  const G = k.source('generator', mdb, { kVA: 250, breaker: { In: 400, Icu: 36 }, cable: { mm2: 240, lengthM: 30, ratingA: 450 } });
  const toMcc = k.way(mdb, { kind: 'board', refId: mcc.id, breaker: { In: 400, Icu: 36 }, cable: { mm2: 185, lengthM: 40, ratingA: 410 } });
  const toDb = k.way(mdb, { kind: 'board', refId: db.id, breaker: { In: 63, Icu: 25 }, cable: { cores: 5, mm2: 16, lengthM: 30, ratingA: 80 } });
  const m9 = k.way(mdb, { kind: 'motor', tag: '-M9', load: 30, pf: 0.86, effPct: 92, starter: 'SD', duty: 'standby', breaker: { In: 80, Icu: 36 }, cable: { mm2: 25, lengthM: 55, ratingA: 100 } });
  const m = [1, 2, 3].map((i) => k.way(mcc, { kind: 'motor', tag: `-M${i}`, load: 45, pf: 0.85, effPct: 93.9, starter: 'VFD', inputA: 80, duty: i === 3 ? 'standby' : 'duty', breaker: { In: 100, Icu: 25 }, cable: { mm2: 35, lengthM: 80 + 5 * i, ratingA: 120 } }));
  const m4 = k.way(mcc, { kind: 'motor', tag: '-M4', load: 7.5, pf: 0.83, effPct: 89, starter: 'DOL', breaker: { type: 'MPCB', min: 13, In: 18, Icu: 50 }, cable: { mm2: 4, lengthM: 60, ratingA: 30 } });
  k.way(mcc, { kind: 'motor', tag: '-M6', load: 4, pf: 0.82, effPct: 87, starter: 'SS', breaker: { type: 'MPCB', min: 6, In: 10, Icu: 50 }, cable: { mm2: 2.5, lengthM: 40, ratingA: 22 } });
  const e1 = k.way(db, { kind: 'lighting', tag: '-E1', load: 2, pf: 0.95, phases: 1, line: 'L1', breaker: { type: 'MCB', In: 16, Icu: 20 }, cable: { cores: 3, mm2: 4, lengthM: 70, ratingA: 30 }, accept: 'Lamps accept 5 %', acceptFor: ['drop'] });
  k.way(db, { kind: 'sockets', tag: '-X1', load: 3, pf: 0.95, phases: 1, line: 'L2', demand: 0.5, breaker: { type: 'RCBO', In: 20, Icu: 20 }, cable: { cores: 3, mm2: 2.5, lengthM: 25, ratingA: 25 } });
  k.way(db, { kind: 'other', tag: '-AC1', load: 2.2, unit: 'kVA', pf: 0.9, phases: 1, line: 'L3', breaker: { type: 'MCB', In: 16, Icu: 20 }, cable: { cores: 3, mm2: 2.5, lengthM: 25, ratingA: 25 } });
  return { p, k, mdb, mcc, db, T, G, toMcc, toDb, m9, m, m4, e1 };
}
const wayOf = (d, tag) => d.boards.flatMap((n) => n.ways).find((w) => w.tag === tag);
const nodeOf = (d, tag) => d.boards.find((n) => n.tag === tag);

describe('calculations match a separate calculation', () => {
  const x = plant(), d = deriveSld(x.p, null);
  it('load currents', () => {
    expect(wayOf(d, '-M9').load.amps).toBeCloseTo(54.7286, 3);
    expect(wayOf(d, '-M4').load.amps).toBeCloseTo(14.6546, 3);
    expect(wayOf(d, '-M1').load.amps).toBe(80); // the drive's input current
    expect(wayOf(d, '-M1').load.cableAmps).toBeCloseTo(81.3781, 3); // the motor current in its cable
    expect(wayOf(d, '-E1').load.amps).toBeCloseTo(9.1533, 3);
    expect(wayOf(d, '-AC1').load.amps).toBeCloseTo(9.5652, 3);
  });
  it('running load per board and phase: duty only, demand factors, single-phase ways on their phase', () => {
    expect(nodeOf(d, '+MCC1').total.amps).toBeCloseTo(182.6956, 3);
    nodeOf(d, '+DB1').total.mags.forEach((v, i) => expect(v).toBeCloseTo([9.1533, 6.8650, 9.5652][i], 3));
    const t = nodeOf(d, '+MDB').total;
    t.mags.forEach((v, i) => expect(v).toBeCloseTo([191.6431, 189.4043, 192.2286][i], 3));
    expect(t.P).toBeCloseTo(114.3513, 3); expect(t.S).toBeCloseTo(132.3683, 3);
  });
  it('voltage drop added up from the worst source', () => {
    expect(nodeOf(d, '+MDB').vd.pct).toBeCloseTo(0.313802, 5);
    expect(nodeOf(d, '+MCC1').vd.pct).toBeCloseTo(0.791610, 5);
    for (const [t, v] of [['-M3', 2.859459], ['-M4', 2.680965], ['-M9', 1.429647], ['-E1', 3.633807], ['-X1', 3.179330]]) expect(wayOf(d, t).vd).toBeCloseTo(v, 5);
  });
  it('transformer and generator: rated current, loading, fault level', () => {
    expect(d.sources[0].In).toBeCloseTo(721.6878, 3); expect(d.sources[0].faultKA).toBeCloseTo(18.0422, 3); expect(d.sources[0].loading).toBeCloseTo(26.63597, 4);
    expect(d.sources[1].In).toBeCloseTo(360.8439, 3); expect(d.sources[1].loading).toBeCloseTo(53.27195, 4); expect(d.sources[1].loadingKW).toBeCloseTo(57.17566, 4);
  });
  it('aluminium, parallel runs and the published examples', () => {
    expect(voltageDrop(sys, { material: 'Al', mm2: 120, runs: 2, lengthM: 100 }, 300, 0.8, 3).pct).toBeCloseTo(1.939897, 5);
    // electrical-installation.org, worked examples (rounded there)
    expect(voltageDrop(sys, { mm2: 35, material: 'Cu', runs: 1, lengthM: 50 }, 100, 0.8, 3).volts).toBeCloseTo(5.1, 0);
    expect(voltageDrop(sys, { mm2: 2.5, material: 'Cu', runs: 1, lengthM: 20 }, 20, 1, 1).volts).toBeCloseTo(7.6, 1);
  });
  it('shows the working', () => {
    expect(wayOf(d, '-M9').load.work.join(' ')).toMatch(/30 kW \/ 92.00 %.*54\.7 A/);
    expect(d.sources[0].faultWork[0]).toMatch(/721\.7 A × 100 \/ 4 = 18\.0 kA/);
    expect(wayOf(d, '-M4').dropWork.at(-1)).toMatch(/0\.79 % \+ this cable 1\.89 % = 2\.68 %/);
  });
  it('a sound plant has no blocking problem, and an accepted check is only a warning', () => {
    expect(d.errors).toEqual([]);
    expect(d.warnings.some((w) => /-E1: voltage drop 3\.6 %.*accepted: Lamps accept 5 %/.test(w))).toBe(true);
  });
});

describe('each check fails when it should', () => {
  const run = (change) => { const x = plant(); change(x); return deriveSld(x.p, null).errors.join('\n'); };
  it.each([
    ['undersized breaker', (x) => { x.m9.breaker.In = 50; }, /-M9: load current 54\.7 A is above the breaker rating 50 A/],
    ['setting range too high', (x) => { x.m4.breaker.min = 16; }, /-M4: .*below the breaker's setting range 16-18/],
    ['undersized cable', (x) => { x.m9.cable.ratingA = 60; }, /-M9: breaker rating 80 A is above the cable rating 60\.0 A/],
    ['derating', (x) => { x.m9.cable.derate = 0.7; }, /cable rating 70\.0 A after derating/],
    ['long run', (x) => { x.m9.cable.lengthM = 250; }, /-M9: voltage drop 5\.\d % is over the limit of 5 %/],
    ['lighting limit not accepted', (x) => { x.e1.accept = ' '; }, /-E1: voltage drop 3\.6 % is over the limit of 3 %/],
    ['overloaded generator', (x) => { x.G.kVA = 100; }, /-G1: overloaded: \+MDB needs 192\.2 A/],
    ['generator kW', (x) => { x.G.kVA = 140; x.G.pf = 0.8; }, /-G1: overloaded: 114\.4 kW on a 112\.0 kW generator/],
    ['overloaded transformer', (x) => { x.T.kVA = 100; }, /-T1: overloaded/],
    ['two sources without changeover', (x) => { x.mdb.changeover.mode = 'none'; }, /\+MDB: has 2 supplies but no changeover/],
    ['changeover too small', (x) => { x.mdb.changeover.In = 160; }, /above the changeover rating 160 A/],
    ['main switch too small', (x) => { x.mcc.mainSwitch.In = 160; }, /\+MCC1: running load 182\.7 A is above the main switch rating/],
    ['breaking capacity', (x) => { x.m9.breaker.Icu = 10; }, /-M9: breaking capacity 10 kA is below the fault level 18\.0 kA/],
    ['main switch breaking capacity', (x) => { Object.assign(x.mdb.mainSwitch, { type: 'MCCB', In: 400, Icu: 16 }); }, /main switch: breaking capacity 16 kA/],
    ['missing power factor', (x) => { x.m9.pf = null; }, /-M9: no power factor/],
    ['missing efficiency', (x) => { x.m9.effPct = null; }, /-M9: no efficiency/],
    ['no breaker', (x) => { x.m9.breaker.In = null; }, /-M9: no breaker rating/],
    ['board not fed', (x) => { x.toDb.refId = ''; }, /\+DB1: is not fed/],
    ['boards in a loop', (x) => { x.k.way(x.db, { kind: 'board', refId: x.mdb.id, breaker: { In: 63 } }); }, /loop/],
    ['tag twice', (x) => { x.m[1].tag = '-M1'; }, /Load tag -M1 is used twice/],
    ['drive input too low', (x) => { x.m[0].inputA = 50; }, /input current 50 A is too low/],
  ])('%s', (_, change, expected) => expect(run(change)).toMatch(expected));

  it('an accepted check does not cover a different failure that comes later', () => {
    expect(run((x) => { x.e1.breaker.In = 6; })).toMatch(/-E1: load current 9\.2 A is above the breaker rating 6 A/);
  });
  it('a cable with no rating is "not checked", never passed', () => {
    const x = plant(); x.m9.cable.ratingA = null;
    const d = deriveSld(x.p, null);
    expect(wayOf(d, '-M9').findings.map((f) => f.message)).toContain('cable rating not checked (no rating entered)');
  });
  it('a parallel solar inverter needs no changeover and its breaker sees the board fault level', () => {
    const x = plant(); x.mdb.changeover.mode = 'none'; x.p.sld.sources.splice(1, 1);
    const s = x.k.source('solar', x.mdb, { kVA: 50, parallel: true, breaker: { In: 100, Icu: 36 }, cable: { mm2: 35, lengthM: 60, ratingA: 120 } });
    expect(deriveSld(x.p, null).errors).toEqual([]);
    s.breaker.Icu = 10;
    expect(deriveSld(x.p, null).errors.join()).toMatch(/-PV1: breaking capacity 10 kA/);
    s.parallel = false;
    expect(deriveSld(x.p, null).errors.join()).toMatch(/2 supplies but no changeover/);
  });
  it('never changes the entries', () => {
    const x = plant(), before = JSON.stringify(x.p);
    buildSldSheets(x.p, deriveSld(x.p, null), {});
    expect(JSON.stringify(x.p)).toBe(before);
  });
});

describe('sheets', () => {
  const texts = (s) => s.prims.filter((q) => q.type === 'text').map((q) => q.text);
  const big = () => {
    const p = createProject({ number: 'T-2', name: 'Big' }); p.sld = createSld();
    const k = kit(p), b = k.board({ name: 'Main' });
    k.source('transformer', b, { kVA: 1000, ukPct: 5, breaker: { In: 1600 }, cable: { mm2: 300, runs: 4, lengthM: 20 } });
    for (let i = 1; i <= 40; i++) k.way(b, { kind: 'motor', tag: `-M${100 + i}`, description: `Pump ${i}`, load: 4, pf: 0.8, effPct: 88, starter: 'DOL', breaker: { In: 16 }, cable: { mm2: 2.5, lengthM: 50 } });
    return { p, k, b };
  };
  it.each(['A3', 'A4'])('a 40-way board on %s goes over more sheets with nothing lost', (size) => {
    const { p } = big(), set = buildSldSheets(p, deriveSld(p, null), { size });
    const boards = set.sheets.filter((s) => s.kind === 'board');
    expect(boards.length).toBe(size === 'A3' ? 4 : 6);
    const all = boards.flatMap(texts);
    for (let i = 1; i <= 40; i++) { expect(all.filter((t) => t === `-M${100 + i}`)).toHaveLength(1); expect(all.filter((t) => t === `-Q${i}`)).toHaveLength(1); expect(all.filter((t) => t === `-W${i}`)).toHaveLength(1); }
    expect(set.sheets.filter((s) => s.kind === 'cables').flatMap(texts).filter((t) => /^-W\d+$/.test(t))).toHaveLength(40);
  });
  it.each(['A3', 'A4'])('every text and line stays on the %s sheet', (size) => {
    const { p, k, b } = big();
    for (let i = 0; i < 14; i++) { const c = k.board({ name: `Area ${i + 1} distribution board` }); k.way(b, { kind: 'board', refId: c.id, breaker: { In: 63 } }); }
    const set = buildSldSheets(p, deriveSld(p, null), { size }), F = frameOf(size);
    expect(set.sheets.filter((s) => s.kind === 'overall').length).toBeGreaterThan(1);
    const over = set.sheets.filter((s) => s.kind === 'overall').flatMap(texts);
    for (const n of deriveSld(p, null).boards.slice(1)) expect(over.filter((t) => t === n.tag)).toHaveLength(1);
    for (const s of set.sheets) for (const q of s.prims) {
      if (q.type === 'text') {
        const w = Math.min(q.maxW ?? Infinity, textWidth(q.text, q.size)), x0 = q.anchor === 'middle' ? q.x - w / 2 : q.anchor === 'end' ? q.x - w : q.x;
        expect(x0, `${s.title}: ${q.text}`).toBeGreaterThan(F.x0 - 0.5); expect(x0 + w, `${s.title}: ${q.text}`).toBeLessThan(F.x1 + 0.5);
        expect(q.y).toBeLessThan(F.H); expect(q.y).toBeGreaterThan(0);
      }
    }
  });
  it('the fingerprint follows the drawing, not the revision table', () => {
    const x = plant(), fp = (q) => buildSldSheets(q, deriveSld(q, null), {}).fingerprint, a = fp(x.p);
    x.p.sld.issues.push({ code: '0', date: '2026-01-01', by: 'AB', description: 'First' });
    expect(fp(x.p)).toBe(a);
    x.m9.cable.lengthM = 56;
    expect(fp(x.p)).not.toBe(a);
  });
  it('accepted checks are printed with their reason', () => {
    const x = plant(), set = buildSldSheets(x.p, deriveSld(x.p, null), {});
    expect(texts(set.sheets.find((s) => s.kind === 'accepted')).join('|')).toMatch(/voltage drop 3\.6 %.*Lamps accept 5 %/);
  });
  it.each([['A3', 1190.55, 841.89], ['A4', 841.89, 595.28]])('PDF on %s has the right page size, numbers and revision', async (size, w, h) => {
    const x = plant(), party = x.p.parties[0];
    const set = buildSldSheets(x.p, deriveSld(x.p, null), { size, party, pending: { code: 'B', date: '2026-01-02', by: 'AB', description: 'Second' } });
    const font = (n) => fs.readFileSync(new URL(`../../public/static/${n}`, import.meta.url));
    const bytes = await buildPanelPdf({ sheets: set.sheets, party, assets: { regularFont: font('DejaVuSansCondensed.ttf'), boldFont: font('DejaVuSansCondensed-Bold.ttf'), builtin: async (n) => font(n) }, title: 't' });
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
    expect(doc.numPages).toBe(set.sheets.length);
    const pg = await doc.getPage(2);
    expect(pg.view[2]).toBeCloseTo(w, 0); expect(pg.view[3]).toBeCloseTo(h, 0);
    const t = (await pg.getTextContent()).items.map((i) => i.str).join(' ');
    for (const s of ['T-1-SLD', '+MDB', '54.7 A', '4x25 mm² Cu', '1.4 %', '18.0 kA', 'Second']) expect(t).toContain(s);
  });
});

describe('feeder list import', () => {
  const text = 'Load Tag\tDescription\tkW\tPF\tEff %\tStarter\tDuty\tBreaker\tCable size\tLength (m)\n-M1\tPump 1\t7,5\t0.83\t89\tDOL\tD\tMPCB 13-18\t4x4\t60\n-M2\tPump 2\t45\t0.85\t0.939\tVSD\tstandby\t100A\t2x(4x35)\t80\nSpare\t\t\t\t\t\t\t63\t\t\n-M3\tBad\tabc\t\t\t\t\t\t\t\n-M1\tAgain\t1\t\t\t\t\t\t\t';
  it('reads a pasted list, reports bad rows and applies', () => {
    const x = plant(), b = x.k.board({ tag: '+MCC2' });
    const st = parseWaysText(text), pv = previewWays([], st.rows, st);
    expect(pv.new.map((n) => n.label)).toEqual(['-M1', '-M2', 'Spare']);
    expect(pv.errors.map((e) => e.row)).toEqual([5, 6]);
    expect(applyWays(x.p, b.id, pv, new Set([2, 3, 4]))).toEqual({ added: 3, changed: 0 });
    const [a, c, s] = waysOf(x.p, b.id);
    expect(a).toMatchObject({ load: 7.5, unit: 'kW', pf: 0.83, effPct: 89, starter: 'DOL', duty: 'duty', kind: 'motor', breaker: { type: 'MPCB', min: 13, In: 18, tag: '-Q1' }, cable: { cores: 4, mm2: 4, lengthM: 60, tag: '-W1' } });
    expect(c).toMatchObject({ effPct: 93.9, starter: 'VFD', duty: 'standby', cable: { runs: 2, cores: 4, mm2: 35 } });
    expect(s).toMatchObject({ kind: 'spare', breaker: { In: 63 } });
    // the same list again: nothing to change except the spare, which has no tag to match
    const again = previewWays(waysOf(x.p, b.id), st.rows, st);
    expect(again.unchanged).toHaveLength(2); expect(again.changed).toHaveLength(0);
    // without a header the columns are read in a fixed order
    expect(readWays(st.rows.slice(1, 3)).headerRow).toBe(false);
  });
  it('reads ratings, cable sizes and decimal commas', () => {
    expect(['7,5', '0,855', '1,250', '1,250.5', '7.5', '-0,5', 'x'].map((t) => parseAmount(t))).toEqual([7.5, 0.855, 1250, 1250.5, 7.5, -0.5, NaN]);
    expect(parseRating('13 - 18 A')).toEqual({ min: 13, In: 18 }); expect(parseRating('100')).toEqual({ In: 100, min: null }); expect(parseRating('18-13')).toBeNull(); expect(parseRating('x')).toBeNull();
    expect(parseCableSize('4C x 35mm²')).toEqual({ runs: 1, cores: 4, mm2: 35 }); expect(parseCableSize('35')).toBeNull();
    expect(cableSize(parseCableSize('3 x 2,5'))).toBe('3x2.5'); expect(cableSize(parseCableSize('2x(4x120)'))).toBe('2x(4x120)');
  });
});

describe('BOQ and project file', () => {
  it('counts every breaker, starter and cable metre once', () => {
    const x = plant(), d = deriveSld(x.p, null), boq = d.boq(x.mcc.id);
    const q = (re) => boq.lines.filter((l) => re.test(l.description)).reduce((s, l) => s + l.qty, 0);
    expect(q(/^MCCB 100 A/)).toBe(3); expect(q(/Variable frequency drive/)).toBe(3); expect(q(/DOL starter/)).toBe(1);
    expect(q(/^Cable/)).toBe(85 + 90 + 95 + 60 + 40);
    // three parallel runs are three times the length
    expect(d.boq(x.mdb.id).lines.find((l) => /-WS1/.test(l.description)).qty).toBe(60);
    const all = d.boards.flatMap((n) => d.boq(n.board.id).lines).filter((l) => /^Cable/.test(l.description));
    expect(all).toHaveLength(d.cables.length);
  });
  it('a version 4 project opens unchanged apart from the empty SLD', () => {
    const old = createProject({ number: 'OLD' }); old.schemaVersion = 4; delete old.sld;
    const copy = structuredClone(old), q = migrateProject(old);
    expect(q).toEqual({ ...copy, schemaVersion: 6, sld: null, advisor: null });
  });
  it('a plant with an unfinished way still makes a valid project file', () => {
    const x = plant(); x.p.feeders.push(newFeeder(x.p, x.mcc.id), newFeeder(x.p, x.mcc.id));
    const v = validateProject(x.p);
    expect(v.errors ?? v.filter?.((m) => m.level === 'error')).toEqual([]);
  });
  it('deleting a board leaves its supplies unconnected, not dangling', () => {
    const x = plant(); removeBoard(x.p, x.db.id);
    expect(x.p.feeders.some((f) => f.boardId === x.db.id || f.refId === x.db.id)).toBe(false);
    expect(deriveSld(x.p, null).errors.join()).toMatch(/no board chosen/);
  });
});
