// Loops: junction boxes, panels by others, direct 4-20 mA loops, loop sheets and their issue data. Made-up data only.
import { describe, it, expect } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createProject, migrateProject, validateProject, SCHEMA_VERSION } from '../../src/core/model.js';
import { createPanel, createReceiver, createIoRow, jbsOf, newJunctionBox, removeJunctionBox, setJunctionBox } from '../../src/panel/model.js';
import { allocatePanel, setLocked } from '../../src/panel/allocate.js';
import { derivePanel, fingerprint } from '../../src/panel/derive.js';
import { previewIoImport, applyIoImport, parsePasted } from '../../src/panel/ioimport.js';
import { buildPanelSheets } from '../../src/panel/sheets.js';
import { buildPanelPdf } from '../../src/panel/pdf.js';
import { deriveLoops, checkValues, alarmProblems } from '../../src/loop/derive.js';
import { buildLoopSheets } from '../../src/loop/sheets.js';
import { BUILTIN_TYPICALS } from '../../src/library/typicals.js';
import { assets } from '../helpers/sample.js';

const lib = () => ({ items: new Map(), typicals: new Map(BUILTIN_TYPICALS.map((t) => [t.id, structuredClone(t)])) });
const RN = 'typ_rn221n_loop', CARD = 'typ_ai2w_card', V24 = 'typ_ai2w_24v';

/** Eight loops of all three kinds; the first five through a junction box. */
function setup({ byOthers = false } = {}) {
  const p = createProject({ number: 'T-200', name: 'Test plant', client: 'Test client' });
  const panel = createPanel({ tag: '+CP1', name: 'Test panel', byOthers });
  panel.receivers.push(createReceiver({ tag: '-A1', name: 'AI card', channels: 16 }));
  p.assemblies.push(panel);
  const jb = newJunctionBox(p, panel.id, { location: 'Basin A' });
  p.assemblies.push(jb);
  const kinds = [RN, V24, CARD, RN, RN, V24, CARD, RN];
  kinds.forEach((typicalId, i) => p.ioPoints.push(createIoRow({ assemblyId: panel.id, tag: `LIT-${101 + i}`, description: `Level ${i + 1}`, range: { low: 0, high: 5 + i, unit: 'm' }, fieldLocation: i < 5 ? 'Basin A' : i < 7 ? 'Basin B' : '', typicalId, jbId: i < 5 ? jb.id : '' })));
  return { p, panel, jb };
}
const run = (p, panel) => { const rep = allocatePanel(p, panel.id, lib()); const d = derivePanel(p, panel.id, lib()); return { rep, d, loops: deriveLoops(p, panel, d) }; };
const texts = (sheet) => sheet.prims.filter((x) => x.type === 'text').map((x) => String(x.text));

describe('junction boxes', () => {
  it('each loop gets its own short cable, box terminals and a pair in the shared cable, nothing twice', () => {
    const { p, panel, jb } = setup();
    const { rep, d } = run(p, panel);
    expect(rep.errors).toEqual([]);
    expect(d.errors).toEqual([]);
    const box = d.boxes[0];
    const used = box.terminals.filter((t) => t.rowId);
    expect(used).toHaveLength(15); // 5 loops x (+, -, screen)
    expect(new Set(used.map((t) => t.number)).size).toBe(15);
    const pairs = d.cables.filter((c) => !c.cable.spurFor).flatMap((c) => c.pairs.map((x) => `${c.cable.tag} ${x.colours.join('/')}`));
    expect(new Set(pairs).size).toBe(8);
    const trunks = d.cables.filter((c) => c.cable.jbId === jb.id);
    expect(trunks.map((c) => c.cable.to)).toEqual(['-JB1', '-JB1']); // five pairs need two 8-core cables
    expect(d.cables.filter((c) => c.cable.spurFor).map((c) => c.cable.tag)).toEqual(['-W101', '-W102', '-W103', '-W104', '-W105']);
  });
  it('moving a loop to another box leaves no double use and does not move locked rows', () => {
    const { p, panel } = setup();
    run(p, panel);
    const [r1, r2, r3] = p.ioPoints;
    setLocked(r1, 'jb', { jt1: 7 });
    setLocked(r3, 'terminals', { strip: r3.alloc.strip, t1: 40 });
    const jb2 = newJunctionBox(p, panel.id); p.assemblies.push(jb2);
    expect([jb2.tag, jb2.strip]).toEqual(['-JB2', '-XJ2']);
    setJunctionBox(r2, jb2.id);
    const { rep, d } = run(p, panel);
    expect(rep.errors).toEqual([]);
    expect(d.errors).toEqual([]);
    expect(r1.alloc.jt1).toBe(7);
    expect(r3.alloc.t1).toBe(40);
    for (const b of d.boxes) { const n = b.terminals.map((t) => t.number); expect(new Set(n).size).toBe(n.length); }
    const strip = d.terminals.filter((t) => t.rowId).map((t) => `${t.strip}:${t.number}`);
    expect(new Set(strip).size).toBe(strip.length);
    expect(d.boxes[1].terminals.filter((t) => t.rowId === r2.id)).toHaveLength(3);
    expect(d.cables.find((c) => c.cable.spurFor === r2.id).cable.from).toBe('-JB2');
  });
  it('allocating twice changes nothing but the ids of the automatic cables', () => {
    const { p, panel } = setup();
    const a = fingerprint(run(p, panel).d);
    expect(fingerprint(run(p, panel).d)).toBe(a);
  });
  it('two loops on the same box terminal, and a full box, are errors', () => {
    const { p, panel, jb } = setup();
    run(p, panel);
    setLocked(p.ioPoints[0], 'jb', { jt1: 1 }); setLocked(p.ioPoints[1], 'jb', { jt1: 2 });
    expect(run(p, panel).rep.errors.join()).toMatch(/-XJ1:2 is used by both/);
    jb.maxTerminals = 6;
    expect(derivePanel(p, panel.id, lib()).errors.join()).toMatch(/-JB1/);
  });
  it('a renamed box or instrument shows its new tag on the cables at once', () => {
    const { p, panel, jb } = setup();
    run(p, panel);
    jb.tag = '-JB9'; p.ioPoints[0].tag = 'LIT-900';
    const d = derivePanel(p, panel.id, lib());
    expect(d.cables.find((c) => c.cable.tag === '-W1').cable.to).toBe('-JB9');
    expect(d.cables.find((c) => c.cable.tag === '-W101').cable).toMatchObject({ from: '-JB9', to: 'LIT-900' });
  });
  it('removing a box sends its loops straight to the panel, with none of its cables left', () => {
    const { p, panel, jb } = setup();
    run(p, panel);
    p.cables.forEach((c) => { c.auto = false; });
    removeJunctionBox(p, jb.id);
    expect(jbsOf(p, panel.id)).toEqual([]);
    expect(p.cables.some((c) => c.jbId || c.spurFor)).toBe(false);
    const { d, rep } = run(p, panel);
    expect([...rep.errors, ...d.errors]).toEqual([]);
    expect(d.loops.every((L) => !L.via)).toBe(true);
  });
  it('Ex i loops never share a cable with other loops', () => {
    const { p, panel } = setup();
    p.ioPoints[3].ex = true;
    const { d } = run(p, panel);
    expect(d.errors).toEqual([]);
    for (const c of d.cables) expect(new Set(c.pairs.map((x) => x.ex)).size).toBeLessThan(2);
    const other = p.ioPoints[0].alloc;
    setLocked(p.ioPoints[3], 'cable', { cableId: other.cableId, pair: 3 });
    expect(derivePanel(p, panel.id, lib()).errors.join()).toMatch(/both Ex i and other loops/);
  });
  it('an Ex i loop on the plain 24 V typical is refused', () => {
    const { p, panel } = setup();
    p.ioPoints[1].ex = true;
    expect(run(p, panel).loops[1].status).toBe('problems');
  });
});

describe('panel by others', () => {
  it('terminals and channels are never invented; typed ones draw a loop sheet, outside the BOQ', () => {
    const { p, panel } = setup({ byOthers: true });
    let r = run(p, panel);
    expect(p.ioPoints.every((x) => x.alloc.t1 === undefined && x.alloc.receiverId === undefined && !x.alloc.barrier)).toBe(true);
    expect(r.loops.every((l) => l.status === 'problems')).toBe(true);
    const row = p.ioPoints[2];
    setLocked(row, 'terminals', { strip: '-X77', t1: 31 });
    setLocked(row, 'receiver', { receiverId: panel.receivers[0].id, channel: 5 });
    r = run(p, panel);
    const l = r.loops[2];
    expect([l.status, l.errors]).toEqual(['ready', []]);
    const t = texts(buildLoopSheets(p, r.d, r.loops, { rowIds: new Set([row.id]) }).sheets.find((s) => s.kind === 'loop')).join(' ');
    expect(t).toMatch(/-X77/); expect(t).toMatch(/by others/);
    expect(r.d.boq.lines.every((x) => /cable|junction|terminal|box/i.test(x.description))).toBe(true);
    expect(r.d.boq.lines.some((x) => /RN221N|AI card/.test(x.description))).toBe(false);
  });
});

describe('loop data', () => {
  it('check values at 0 to 100 %, shown exactly', () => {
    expect(checkValues({ low: 0, high: 6 }).map((c) => [c.pct, c.mA, c.value])).toEqual([[0, '4.00', '0.0'], [25, '8.00', '1.5'], [50, '12.00', '3.0'], [75, '16.00', '4.5'], [100, '20.00', '6.0']]);
    expect(checkValues({ low: -1500, high: 1500 }).map((c) => c.value)).toEqual(['-1500', '-750', '0', '750', '1500']);
    expect(checkValues({ low: 0, high: 0.3 }).map((c) => c.value)).toEqual(['0.000', '0.075', '0.150', '0.225', '0.300']);
    expect(checkValues({ low: 5, high: 1 })).toBeNull();
    expect(checkValues({ low: null, high: 1 })).toBeNull();
  });
  it('alarm limits must rise and stay inside the range', () => {
    const row = (alarms) => ({ range: { low: 0, high: 10 }, detail: { alarms } });
    expect(alarmProblems(row({ LL: 1, L: 2, H: 8, HH: 9 }))).toEqual([]);
    expect(alarmProblems(row({ L: 8, H: 2 })).join()).toMatch(/L \(8\) must be below H \(2\)/);
    expect(alarmProblems(row({ HH: 12 })).join()).toMatch(/outside the range/);
    expect(alarmProblems({ range: {}, detail: undefined })).toEqual([]);
  });
  it('import reads boxes, PLC tags, alarms, make and model; importing again finds nothing new', () => {
    const { p, panel } = setup();
    const { rows, mapping, headerRow } = parsePasted('Tag\tService\tSignal\tLow\tHigh\tUnit\tJunction box\tPLC tag\tMake\tModel\tL\tH\nPIT-900\tPressure\tAI\t0\t10\tbar\t-JB7\tPT900_PV\tAcme\tP1\t2\t8');
    const pv = (opts) => previewIoImport(p.ioPoints, rows, { mapping, headerRow, boxes: jbsOf(p, panel.id), ...opts });
    applyIoImport(p, panel.id, pv(), new Set(pv().new.map((x) => x.row)));
    const r = p.ioPoints.find((x) => x.tag === 'PIT-900');
    expect(r.detail).toMatchObject({ plcTag: 'PT900_PV', make: 'Acme', model: 'P1', alarms: { L: 2, H: 8 } });
    expect(jbsOf(p, panel.id).find((j) => j.id === r.jbId).tag).toBe('-JB7');
    expect([pv().new.length, pv().changed.length]).toEqual([0, 0]);
  });
  it('a project saved by the previous version opens with nothing lost and no loop data invented', () => {
    const { p, panel } = setup();
    p.ioPoints.forEach((r) => setJunctionBox(r, '')); p.assemblies = [panel];
    p.ioPoints.forEach((r) => { r.typicalId = ''; });
    allocatePanel(p, panel.id, lib());
    const old = structuredClone(p);
    old.schemaVersion = 3; delete old.settings.loopCheckValues;
    for (const k of ['fuseTerminalItemId', 'byOthers', 'screenEarth', 'spurStart', 'loopDocNumber', 'loopIssues']) delete old.assemblies[0][k];
    for (const r of old.ioPoints) { delete r.jbId; delete r.detail; }
    for (const c of old.cables) { delete c.jbId; delete c.spurFor; }
    const before = fingerprint(derivePanel(old, panel.id, lib()));
    const m = migrateProject(structuredClone(old));
    expect(m.schemaVersion).toBe(SCHEMA_VERSION);
    expect(validateProject(m)).toEqual(validateProject(p));
    expect(fingerprint(derivePanel(m, panel.id, lib()))).toBe(before);
    expect(m.ioPoints.map((r) => r.alloc)).toEqual(old.ioPoints.map((r) => r.alloc));
    const d = derivePanel(m, panel.id, lib());
    expect(deriveLoops(m, m.assemblies[0], d).every((l) => l.status === 'ready' && !l.last)).toBe(true);
  });
});

describe('loop sheets', () => {
  for (const size of ['A4', 'A3']) {
    it(`${size}: terminals, cores, marks and pins equal the panel's wires, terminal plan and cables`, () => {
      const { p, panel } = setup();
      const { d } = run(p, panel);
      const loops = deriveLoops(p, panel, d, { size });
      const set = buildLoopSheets(p, d, loops, { size });
      const schem = buildPanelSheets(p, d, { size });
      const byNo = new Map(set.sheets.map((s) => [s.rowId, s]));
      for (const l of loops) {
        const tx = texts(byNo.get(l.row.id));
        const has = (s) => expect(tx.some((t) => t.split(/[\s,]+/).includes(String(s)) || t === String(s)), `${l.row.tag}: ${s}`).toBe(true);
        // terminal plan
        const terms = d.terminals.filter((t) => t.rowId === l.row.id);
        expect(terms).toHaveLength(2);
        terms.forEach((t) => { has(t.number); has(t.strip); });
        // cable schedule: tags and core colours
        const cabs = d.cables.filter((c) => c.pairs.some((x) => x.rowTag === l.row.tag));
        expect(cabs).toHaveLength(l.row.jbId ? 2 : 1);
        for (const c of cabs) { has(c.cable.tag); c.pairs.find((x) => x.rowTag === l.row.tag).colours.forEach(has); }
        // marks and pins, both on the wire list and the loop sheet
        const v = l.L.values;
        [v.receiver, v.rxPlus, v.rxMinus].forEach(has);
        for (const w of d.wires.filter((x) => x.rowId === l.row.id && x.mark && / \/ /.test(x.mark))) if (!w.cable || w.cable === 'twisted pair') has(w.mark);
        if (l.facts.kind === 'rn221n-loop') has(v.barrier);
        if (l.facts.via) d.boxes[0].terminals.filter((t) => t.rowId === l.row.id).forEach((t) => has(t.number));
        // the schematic page it names really holds the loop
        const ref = l.facts.data.find(([k]) => k === 'Panel schematic')[1];
        const page = Number(/\/(\d+)\./.exec(ref)[1]);
        expect(texts(schem.sheets.find((s) => s.number === page))).toContain(l.row.tag);
        const tref = Number(/\/(\d+)$/.exec(l.facts.data.find(([k]) => k === 'Terminal plan')[1])[1]);
        const plan = texts(schem.sheets.find((s) => s.number === tref));
        expect(plan.some((t) => t.includes(l.row.tag))).toBe(true);
      }
    });
  }
  it('nothing is drawn outside the sheet', () => {
    const { p, panel } = setup();
    const { d, loops } = run(p, panel);
    for (const size of ['A4', 'A3']) for (const s of buildLoopSheets(p, d, loops, { size }).sheets) for (const t of s.prims.filter((x) => x.type === 'text')) {
      expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x).toBeLessThanOrEqual(s.W); expect(t.y).toBeGreaterThan(0); expect(t.y).toBeLessThan(s.H);
    }
  });
  it('issue: numbers stay, only the issued loops carry the revision, a change is noticed', () => {
    const { p, panel } = setup();
    let { d, loops } = run(p, panel);
    const issue = (code, ls) => { panel.loopIssues.push({ code, date: '2026-12-22', by: 'NO', description: `Issue ${code}`, rowIds: ls.map((l) => l.row.id), fingerprints: Object.fromEntries(ls.map((l) => [l.row.id, l.fingerprint])) }); for (const l of loops) l.row.detail = { ...l.row.detail, sheetNo: l.no }; };
    issue('0', loops);
    p.ioPoints[1].range.high = 9;
    p.ioPoints.splice(0, 1); // first loop deleted
    p.ioPoints.unshift(createIoRow({ assemblyId: panel.id, tag: 'LIT-099', range: { low: 0, high: 1, unit: 'm' } }));
    d = derivePanel(p, panel.id, lib()); loops = deriveLoops(p, panel, d);
    const by = Object.fromEntries(loops.map((l) => [l.row.tag, l]));
    expect(by['LIT-102'].no).toBe(2);
    expect(by['LIT-108'].no).toBe(8);
    expect(by['LIT-099'].no).toBe(9);
    expect(by['LIT-102'].changed).toBe(true);
    const rowIds = new Set([by['LIT-102'].row.id]);
    const set = buildLoopSheets(p, d, loops, { rowIds, pending: { code: '1', date: '2026-12-23', by: 'NO', description: 'Range changed' } });
    expect(set.sheets.filter((s) => s.kind === 'loop').map((s) => s.number)).toEqual(['L2']);
    expect(texts(set.sheets.find((s) => s.kind === 'loop'))).toEqual(expect.arrayContaining(['Issue 0', 'Range changed']));
    const all = buildLoopSheets(p, d, loops, {});
    expect(texts(all.sheets.find((s) => s.number === 'L3'))).not.toContain('Range changed');
  });
  it('check values can be switched off, and a loop without a range has none', () => {
    const { p, panel } = setup();
    p.ioPoints[0].range = { low: null, high: null, unit: '' };
    let r = run(p, panel);
    expect(r.loops[0].facts.check).toBeNull();
    expect(r.loops[1].facts.check).toHaveLength(5);
    p.settings.loopCheckValues = false;
    r = run(p, panel);
    expect(r.loops.every((l) => l.facts.check === null)).toBe(true);
    expect(buildLoopSheets(p, r.d, r.loops, {}).sheets.flatMap(texts).some((t) => /Loop check values/.test(t))).toBe(false);
  });
  it('PDF pages have the A4 and A3 size and readable text', async () => {
    const { p, panel } = setup();
    const { d, loops } = run(p, panel);
    for (const [size, w, h] of [['A4', 842, 595], ['A3', 1191, 842]]) {
      const set = buildLoopSheets(p, d, loops, { size, party: p.parties[0], pending: { code: '0', date: '2026-12-22', by: 'NO', description: 'First issue' } });
      const bytes = await buildPanelPdf({ sheets: set.sheets, party: p.parties[0], assets: assets(), title: 'x' });
      const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise;
      expect(doc.numPages).toBe(set.sheets.length);
      const pg = await doc.getPage(2);
      const vp = pg.getViewport({ scale: 1 });
      expect([Math.round(vp.width), Math.round(vp.height)]).toEqual([w, h]);
      const t = (await pg.getTextContent()).items.map((i) => i.str).join(' ');
      expect(t).toMatch(/Loop diagram LIT-101/); expect(t).toMatch(/First issue/); expect(t).toMatch(/BLESTONEX/);
    }
  });
});
