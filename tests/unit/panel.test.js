// Panel Designer engine: allocation, derived terminal plan / wire list / cables / BOQ, import, sheets, PDF.
// Made-up data only (the private vendor-sheet rebuild lives in tests/unit/panel.sample.test.js).
import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { createProject, validateProject, migrateProject, SCHEMA_VERSION } from '../../src/core/model.js';
import { createPanel, createReceiver, createIoRow, nextInSeries, pinName, coreColoursFor, DIN47100, typicalFor } from '../../src/panel/model.js';
import { allocatePanel, setLocked, unlock, needsOf } from '../../src/panel/allocate.js';
import { derivePanel, wireMarking, fingerprint, itemsToCopy } from '../../src/panel/derive.js';
import { previewIoImport, applyIoImport, parsePasted, guessIoMapping, splitRange } from '../../src/panel/ioimport.js';
import { buildPanelSheets, frameOf, gridCol } from '../../src/panel/sheets.js';
import { buildPanelPdf, buildBoqPdf, boqTable } from '../../src/panel/pdf.js';
import { readTableFile, parseCSV } from '../../src/library/tables.js';
import { RN221N_LOOP } from '../../src/library/typicals.js';
import { createItem } from '../../src/library/model.js';
import { snapshotItem } from '../../src/library/projectUse.js';
import { assets } from '../helpers/sample.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

function lib(items = []) {
  const l = { items: new Map(), typicals: new Map([[RN221N_LOOP.id, structuredClone(RN221N_LOOP)]]), rates: new Map([['EUR', { currency: 'EUR', ngnPerUnit: 1700, date: '2026-12-01' }]]), settings: { rounding: 1000, defaultLandedFactor: 1.35, defaultMarkupPct: 25, landedByCategory: { cable: 1.0 } } };
  for (const it of items) l.items.set(it.id, it);
  return l;
}

/** A panel with four made-up measurement loops going to one field location, and one PLC AI card. */
function setup({ loops = 4, channels = 8, location = 'Basin A' } = {}) {
  const p = createProject({ number: 'T-100', name: 'Test plant', client: 'Test client' });
  const panel = createPanel({ tag: '+CP1', name: 'Control panel 1', strips: { AI: { tag: '-X3', start: 1 }, AO: { tag: '-X4', start: 1 }, DI: { tag: '-X1', start: 1 }, DO: { tag: '-X2', start: 1 } } });
  panel.receivers.push(createReceiver({ tag: '-A11', name: 'AI card', channels, firstChannel: 0, plusPin: 'CH{n}+', minusPin: 'CH{n}-' }));
  p.assemblies.push(panel);
  const svc = ['pH', 'Redox', 'Dissolved oxygen', 'Turbidity', 'Level', 'Flow'];
  for (let i = 0; i < loops; i++) p.ioPoints.push(createIoRow({ assemblyId: panel.id, tag: `QIT-${101 + i}`, description: svc[i % svc.length], range: { low: 0, high: 14 + i, unit: 'x' }, fieldLocation: location }));
  return { p, panel };
}

describe('model helpers', () => {
  it('fill-series, pin patterns and DIN 47100 colours', () => {
    expect(nextInSeries('QIT-101')).toBe('QIT-102');
    expect(nextInSeries('FT009A')).toBe('FT010A');
    expect(nextInSeries('PUMP')).toBe('');
    expect(pinName('AI{n}+', 3)).toBe('AI3+');
    expect(pinName('{n+1}', 0)).toBe('1');
    expect(coreColoursFor(8)).toEqual(['WH', 'BN', 'GN', 'YE', 'GY', 'PK', 'BU', 'RD']);
    expect(DIN47100.length).toBe(12);
  });
  it('the RN221N typical needs a barrier, 2 terminals, a receiver and one cable pair', () => {
    expect(needsOf(RN221N_LOOP)).toEqual({ barrier: true, terminals: 2, receiver: true, cable: true, pairs: 1 });
  });
  it('typical rules: row choice, then first matching rule; "none" opts out', () => {
    const { panel } = setup();
    expect(typicalFor(panel, { signal: 'AI' }).typicalId).toBe(RN221N_LOOP.id);
    expect(typicalFor(panel, { signal: 'DI' }).typicalId).toBe('');
    expect(typicalFor(panel, { signal: 'AI', typicalId: 'none' }).typicalId).toBe('');
    panel.rules = [{ signal: 'AI', ex: 'yes', typicalId: RN221N_LOOP.id }];
    expect(typicalFor(panel, { signal: 'AI', ex: false }).typicalId).toBe('');
    expect(typicalFor(panel, { signal: 'AI', ex: true }).typicalId).toBe(RN221N_LOOP.id);
  });
  it('schema 6: new projects carry typicals and a sheet size; older files migrate', () => {
    const p = createProject();
    expect(p.schemaVersion).toBe(6);
    expect(SCHEMA_VERSION).toBe(6);
    expect(p.settings.sheetSize).toBe('A4');
    const old = structuredClone(p); old.schemaVersion = 2; delete old.typicals; delete old.settings.sheetSize;
    const q = migrateProject(old);
    expect(q.schemaVersion).toBe(6);
    expect(q.typicals).toEqual([]);
    expect(q.settings.sheetSize).toBe('A4');
  });
});

describe('allocation', () => {
  it('allocates barriers, contiguous terminals, channels and shared cable pairs in DIN 47100 order', () => {
    const { p, panel } = setup();
    const rep = allocatePanel(p, panel.id, lib());
    expect(rep.errors).toEqual([]);
    const rows = p.ioPoints;
    expect(rows.map((r) => r.alloc.barrier)).toEqual(['-T1', '-T2', '-T3', '-T4']);
    expect(rows.map((r) => `${r.alloc.strip}:${r.alloc.t1}`)).toEqual(['-X3:1', '-X3:3', '-X3:5', '-X3:7']);
    expect(rows.map((r) => r.alloc.channel)).toEqual([0, 1, 2, 3]);
    const cables = p.cables.filter((c) => c.assemblyId === panel.id);
    expect(cables).toHaveLength(1); // four pairs share one 8-core cable to Basin A
    expect(cables[0]).toMatchObject({ tag: '-W1', type: 'Li2YCYv', cores: 8, to: 'Basin A', from: '+CP1', auto: true });
    expect(rows.map((r) => r.alloc.pair)).toEqual([0, 1, 2, 3]);
    expect(p.typicals.map((t) => t.id)).toEqual([RN221N_LOOP.id]); // snapshot on use
    const d = derivePanel(p, panel.id, lib());
    expect(d.errors).toEqual([]);
    // terminal plan: + on the odd terminal with the first core of its pair
    const t = d.terminals.filter((x) => !x.spare).map((x) => [`${x.strip}:${x.number}`, x.external[0]?.colour, x.internal[0]?.to]);
    expect(t).toEqual([
      ['-X3:1', 'WH', '-T1:4.1'], ['-X3:2', 'BN', '-T1:4.2'], ['-X3:3', 'GN', '-T2:4.1'], ['-X3:4', 'YE', '-T2:4.2'],
      ['-X3:5', 'GY', '-T3:4.1'], ['-X3:6', 'PK', '-T3:4.2'], ['-X3:7', 'BU', '-T4:4.1'], ['-X3:8', 'RD', '-T4:4.2'],
    ]);
    // 10% spare of 8 terminals = 1 spare, numbered after the last
    expect(d.terminals.filter((x) => x.spare).map((x) => x.number)).toEqual([9]);
    expect(d.cables[0].pairs.map((x) => `${x.colours.join('/')} ${x.rowTag}`)).toEqual(['WH/BN QIT-101', 'GN/YE QIT-102', 'GY/PK QIT-103', 'BU/RD QIT-104']);
    expect(d.cables[0].spareCores).toBe(0);
  });

  it('a fifth loop to the same place gets a new cable; loops with no location get their own 2-core cable', () => {
    const { p, panel } = setup({ loops: 5 });
    p.ioPoints[4].fieldLocation = '';
    p.ioPoints.push(createIoRow({ assemblyId: panel.id, tag: 'QIT-200', fieldLocation: 'Basin A' }));
    allocatePanel(p, panel.id, lib());
    const byTag = Object.fromEntries(p.ioPoints.map((r) => [r.tag, r]));
    const cab = (r) => p.cables.find((c) => c.id === r.alloc.cableId);
    expect(cab(byTag['QIT-105'])).toMatchObject({ tag: '-W2', cores: 2, type: 'LiYCY', to: 'QIT-105' });
    expect(cab(byTag['QIT-200'])).toMatchObject({ tag: '-W3', cores: 8, to: 'Basin A' });
    expect(byTag['QIT-200'].alloc.pair).toBe(0);
  });

  it('locked fields survive re-allocation; other rows compact around them', () => {
    const { p, panel } = setup();
    allocatePanel(p, panel.id, lib());
    setLocked(p.ioPoints[2], 'terminals', { strip: '-X3', t1: 21 });
    setLocked(p.ioPoints[2], 'barrier', { barrier: '-T9' });
    p.ioPoints.splice(0, 1); // delete the first loop
    allocatePanel(p, panel.id, lib());
    const r = p.ioPoints;
    expect(r.map((x) => x.tag)).toEqual(['QIT-102', 'QIT-103', 'QIT-104']);
    expect(r.map((x) => x.alloc.barrier)).toEqual(['-T1', '-T9', '-T2']);
    expect(r.map((x) => x.alloc.t1)).toEqual([1, 21, 3]);
    unlock(r[1]);
    allocatePanel(p, panel.id, lib());
    expect(r.map((x) => x.alloc.t1)).toEqual([1, 3, 5]);
    expect(r.map((x) => x.alloc.barrier)).toEqual(['-T1', '-T2', '-T3']);
  });

  it('clashing locks and missing channels are errors, never silently fixed', () => {
    const { p, panel } = setup({ channels: 2 });
    setLocked(p.ioPoints[0], 'terminals', { strip: '-X3', t1: 5 });
    setLocked(p.ioPoints[1], 'terminals', { strip: '-X3', t1: 6 });
    const rep = allocatePanel(p, panel.id, lib());
    expect(rep.errors.join('\n')).toMatch(/Terminal -X3:6 is used by both QIT-101 and QIT-102/);
    expect(rep.errors.join('\n')).toMatch(/Not enough AI channels: 2 more needed on a PLC card/);
    const d = derivePanel(p, panel.id, lib());
    expect(d.errors.some((e) => /No receiver channel/.test(e))).toBe(true);
  });

  it('loops can land on an analyser instead of the PLC, chosen per row', () => {
    const { p, panel } = setup({ loops: 2 });
    panel.receivers.push(createReceiver({ kind: 'analyser', tag: '-A2', name: 'Analyser', channels: 2, plusPin: '{n+1}1', minusPin: '{n+1}2' }));
    p.ioPoints[1].receiverKind = 'analyser';
    allocatePanel(p, panel.id, lib());
    const d = derivePanel(p, panel.id, lib());
    expect(d.loops[0].values).toMatchObject({ receiver: '-A11', rxPlus: 'CH0+', rxMinus: 'CH0-' });
    expect(d.loops[1].values).toMatchObject({ receiver: '-A2', rxPlus: '11', rxMinus: '12' });
  });

  it('range low not below high blocks; a DI row cannot use the 4-20 mA typical', () => {
    const { p, panel } = setup({ loops: 2 });
    p.ioPoints[0].range = { low: 10, high: 10, unit: 'bar' };
    p.ioPoints[1].signal = 'DI'; p.ioPoints[1].typicalId = RN221N_LOOP.id;
    allocatePanel(p, panel.id, lib());
    const d = derivePanel(p, panel.id, lib());
    expect(d.errors.join('\n')).toMatch(/QIT-101: Range low must be below range high/);
    expect(d.errors.join('\n')).toMatch(/QIT-102: Typical .* is for AI signals, this row is DI/);
  });
});

describe('wires and markings (decided 19 Dec 2026)', () => {
  it('supply wires carry their potential, other wires both ends', () => {
    expect(wireMarking({ from: '-T1:1.1', to: '/24V', potential: '/24V' })).toBe('24V');
    expect(wireMarking({ from: '-T1:1.2', to: '/0V' })).toBe('0V');
    expect(wireMarking({ from: '-T1:3.1', to: '-A11:CH0+' })).toBe('-T1:3.1 / -A11:CH0+');
    const { p, panel } = setup({ loops: 1 });
    allocatePanel(p, panel.id, lib());
    const d = derivePanel(p, panel.id, lib());
    expect(d.wires.map((w) => w.mark)).toEqual(['24V', '0V', '-X3:1 / -T1:4.1', '-X3:2 / -T1:4.2', 'QIT-101:+ / -X3:1', 'QIT-101:- / -X3:2', '-T1:3.1 / -A11:CH0+', '-T1:3.2 / -A11:CH0-']);
    expect(d.wires.find((w) => w.from === 'QIT-101:+')).toMatchObject({ colour: 'WH', cable: '-W1' });
  });
});

describe('BOQ', () => {
  it('derives lines from the typicals, cards and cables, prices only from project copies, flags the rest', () => {
    const terminal = createItem({ manufacturer: 'Acme', partNumber: 'TB-2.5', description: 'Feed-through terminal 2.5 mm²', category: 'terminal', price: { cost: 1000, currency: 'NGN' } });
    const endPlate = createItem({ manufacturer: 'Acme', partNumber: 'EP-2.5', description: 'End plate', category: 'terminal', price: { cost: 500, currency: 'NGN' } });
    terminal.accessories = [{ itemId: endPlate.id, qty: 1, per: 10 }];
    const card = createItem({ manufacturer: 'Acme', partNumber: 'AI-8', description: 'AI card 8 ch', category: 'plc-io', price: { cost: 100, currency: 'EUR' } });
    const cable = createItem({ manufacturer: 'Acme', partNumber: 'C8x1', description: 'Instrument cable 8x1.0', category: 'cable', unit: 'm', price: { cost: 2000, currency: 'NGN' } });
    const L = lib([terminal, endPlate, card, cable]);
    const { p, panel } = setup();
    panel.terminalItemId = terminal.id;
    panel.receivers[0].itemId = card.id;
    panel.multiCable.itemId = cable.id;
    allocatePanel(p, panel.id, L);
    let d = derivePanel(p, panel.id, L);
    const w1 = p.cables[0];
    expect(d.warnings.join('\n')).toMatch(/Cable -W1: no length/);
    w1.lengthM = 120; w1.auto = false;
    d = derivePanel(p, panel.id, L);
    // nothing copied yet: lines exist but carry no project price
    expect(itemsToCopy(d.boq).sort()).toEqual([terminal.id, endPlate.id, card.id, cable.id].sort());
    expect(d.boq.notCopied).toBe(4);
    for (const id of itemsToCopy(d.boq)) p.catalogue.push(snapshotItem(L.items.get(id), L));
    d = derivePanel(p, panel.id, L);
    const by = Object.fromEntries(d.boq.lines.map((l) => [l.partNumber || l.description, l]));
    expect(by['TB-2.5']).toMatchObject({ qty: 8, unitPrice: 2000, ext: 16000 }); // 1000 x 1.35 x 1.25 = 1687.5 -> 2000
    expect(by['EP-2.5']).toMatchObject({ qty: 4 }); // 1 per 10 terminals, per loop of 2 -> rounded up per loop
    expect(by['AI-8']).toMatchObject({ qty: 1, unitPrice: 287000 }); // 100 x 1700 x 1.35 x 1.25 = 286,875 -> 287,000
    expect(by['C8x1']).toMatchObject({ qty: 120, unitPrice: 3000, ext: 360000 }); // 2000 x 1.0 x 1.25 = 2500 -> 3000
    const rn = d.boq.lines.find((l) => l.partNumber === 'RN221N-8L1B');
    expect(rn).toMatchObject({ qty: 4, unresolved: true, unitPrice: null });
    expect(d.boq.unpriced).toBe(1);
    expect(d.boq.total).toBe(16000 + 4 * 1000 + 287000 + 360000);
    expect(d.warnings.join('\n')).not.toMatch(/not confirmed/); // order code accepted as the working assumption
    // manual line needs a reason; price override wins
    panel.manualLines = [{ id: 'm1', description: 'Cable ties', qty: 2, unit: 'pack', price: 1500, reason: '' }];
    d = derivePanel(p, panel.id, L);
    expect(d.boq.lines.at(-1)).toMatchObject({ manual: true, ext: 3000 });
    expect(d.warnings.join('\n')).toMatch(/has no reason/);
    expect(boqTable(d.boq)[0]).toHaveLength(8);
  });
});

describe('I/O list import', () => {
  const csv = [
    'Tag,Service,Type,Range,Unit,Location,Ex',
    'QIT-101,pH,AI,0-14,pH,Basin A,no',
    'QIT-102,Redox,AI,-1500 ... 1500,mV,Basin A,yes',
    ',orphan,AI,,,,',
    'QIT-103,Oxygen,analog in,0 to 20,mg/l,Basin A,',
    'QIT-104,Bad range,AI,10-5,x,Basin A,no',
    'QIT-105,Bad signal,PT100,,,,',
    'QIT-101,Duplicate,AI,0-14,pH,,',
    'QIT-106,Bad ex,AI,0-1,x,,maybe',
  ].join('\n');
  it('guesses columns, splits single-cell ranges, lists bad rows by row number', () => {
    const rows = parseCSV(csv);
    const mapping = guessIoMapping(rows[0]);
    expect(mapping).toMatchObject({ tag: 0, description: 1, signal: 2, low: 3, unit: 4, fieldLocation: 5, ex: 6 });
    const pv = previewIoImport([], rows, { mapping, headerRow: true });
    expect(pv.new.map((n) => n.incoming.tag)).toEqual(['QIT-101', 'QIT-102', 'QIT-103']);
    expect(pv.new[1].incoming).toMatchObject({ range: { low: -1500, high: 1500, unit: 'mV' }, ex: true });
    expect(pv.new[2].incoming).toMatchObject({ signal: 'AI', range: { low: 0, high: 20, unit: 'mg/l' } });
    expect(pv.errors).toEqual([
      { row: 4, message: 'No tag' },
      { row: 6, message: 'Range low 10 is not below range high 5' },
      { row: 7, message: 'Signal "PT100" is not AI, AO, DI or DO' },
      { row: 8, message: 'Tag QIT-101 is also on row 2; only the first is used' },
      { row: 9, message: 'Ex "maybe" is not yes or no' },
    ]);
    expect(splitRange('4 .. 20 mA')).toEqual({ low: 4, high: 20, unit: 'mA' });
  });
  it('re-import shows changed and unchanged rows and keeps allocations', () => {
    const { p, panel } = setup({ loops: 2 });
    allocatePanel(p, panel.id, lib());
    const before = structuredClone(p.ioPoints[0].alloc);
    const rows = parseCSV('Tag,Service,Low,High,Unit\nQIT-101,pH,0,14,x\nQIT-102,Redox changed,0,15,x\nQIT-300,New,0,1,bar');
    const pv = previewIoImport(p.ioPoints, rows, { mapping: guessIoMapping(rows[0]), headerRow: true });
    expect([pv.new.length, pv.changed.length, pv.unchanged.length]).toEqual([1, 1, 1]);
    expect(pv.changed[0].diffs).toEqual(['description']);
    const r = applyIoImport(p, panel.id, pv, new Set([2, 3, 4]));
    expect(r).toEqual({ added: 1, changed: 1 });
    expect(p.ioPoints[0].alloc).toEqual(before);
    expect(p.ioPoints.map((x) => x.tag)).toEqual(['QIT-101', 'QIT-102', 'QIT-300']);
    expect(p.ioPoints[1].description).toBe('Redox changed');
  });
  it('pasted Excel rows: with a header row, or in the table column order without one', () => {
    const a = parsePasted('Tag\tService\tSignal\nFT-1\tFlow\tAI\n');
    expect(a.headerRow).toBe(true);
    const b = parsePasted('FT-1\tFlow\tAI\t0\t50\tm3/h\nFT-2\tFlow 2\tAI\t0\t80\tm3/h');
    expect(b.headerRow).toBe(false);
    const pv = previewIoImport([], b.rows, b);
    expect(pv.new.map((n) => [n.incoming.tag, n.incoming.range.high])).toEqual([['FT-1', 50], ['FT-2', 80]]);
  });
  it('reads the same list from an .xlsx file', () => {
    const rows = parseCSV(csv).slice(0, 3);
    const cell = (v, ref) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
    const cols = 'ABCDEFG';
    const sheet = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cell(v, `${cols[j]}${i + 1}`)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const bytes = zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
      'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="IO" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8(sheet),
    });
    const t = readTableFile('io.xlsx', bytes);
    const pv = previewIoImport([], t.sheets[0].rows, { mapping: guessIoMapping(t.sheets[0].rows[0]), headerRow: true });
    expect(pv.new.map((n) => n.incoming.tag)).toEqual(['QIT-101', 'QIT-102']);
  });
});

describe('sheets and PDF', () => {
  it('A4 takes 4 loops per schematic sheet, A3 takes 6; cross references point at the right sheet and column', () => {
    const { p, panel } = setup({ loops: 9, channels: 16, location: '' });
    allocatePanel(p, panel.id, lib());
    const d = derivePanel(p, panel.id, lib());
    const a4 = buildPanelSheets(p, d, { size: 'A4' });
    expect(a4.perSheet).toBe(4);
    expect(a4.sheets.filter((s) => s.kind === 'schematic')).toHaveLength(3);
    expect(a4.sheets.map((s) => s.kind)).toEqual(['index', 'io', 'schematic', 'schematic', 'schematic', 'terminals', 'cables', 'wires', 'wires', 'wires']);
    const F = frameOf('A4');
    expect(gridCol(F, F.x0 + 1)).toBe(0);
    expect(gridCol(F, F.x1 - 1)).toBe(9);
    const loc = a4.loopsAt.get(p.ioPoints[4].id); // 5th loop: first column of the second schematic sheet (sheet 4)
    expect(loc).toMatch(/^=CP1\/4\.\d$/);
    const a3 = buildPanelSheets(p, d, { size: 'A3' });
    expect(a3.perSheet).toBe(6);
    expect(a3.sheets.filter((s) => s.kind === 'schematic')).toHaveLength(2);
    // every sheet: within the page, numbered n / N in its title block
    for (const sh of a4.sheets) {
      const texts = sh.prims.filter((x) => x.type === 'text');
      expect(texts.some((x) => x.text === `${sh.number} / ${a4.sheets.length}`)).toBe(true);
      for (const t of texts) { expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x).toBeLessThanOrEqual(sh.W); expect(t.y).toBeLessThanOrEqual(sh.H); }
    }
    // wire marks drawn along the panel wires on the schematic (decided 20 Dec 2026), same text as the wire list
    const sch = a4.sheets.find((s) => s.kind === 'schematic');
    const marks = sch.prims.filter((x) => x.type === 'text' && x.rot === 90).map((x) => x.text);
    const panelWires = d.wires.filter((w) => w.rowId === p.ioPoints[0].id && !/^QIT/.test(w.from)).map((w) => w.mark);
    expect(panelWires).toHaveLength(6);
    for (const m of panelWires) expect(marks).toContain(m);
    // the index lists every sheet with its page
    const idx = a4.sheets[0].prims.filter((x) => x.type === 'text').map((x) => x.text);
    expect(idx).toContain('Wire list (3/3)');
  });

  it('writes a vector PDF whose text matches the drawings, and a BOQ PDF', async () => {
    const { p, panel } = setup({ loops: 4 });
    allocatePanel(p, panel.id, lib());
    const d = derivePanel(p, panel.id, lib());
    const party = p.parties[0];
    const set = buildPanelSheets(p, d, { size: 'A4', party, revisions: [{ code: '0', date: '2026-12-19', by: 'NO', description: 'First issue' }] });
    const bytes = await buildPanelPdf({ sheets: set.sheets, party, assets: assets({}) });
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise;
    expect(doc.numPages).toBe(set.sheets.length);
    const page = await doc.getPage(3); // first schematic sheet
    const vp = page.getViewport({ scale: 1 });
    expect(Math.round(vp.width)).toBe(842); // A4 landscape in points
    const txt = (await page.getTextContent()).items.map((i) => i.str).join(' ');
    for (const s of ['-T1', '-T4', 'QIT-101', 'QIT-104', '-X3', '-W1', 'Li2YCYv 8x1.0', 'RN221N-8L1B', 'CH0+', '/24V', 'BLESTONEX', '3 / 7', 'First issue']) expect(txt).toContain(s);
    const boq = await buildBoqPdf({ project: p, panel, boq: d.boq, party, assets: assets({}), docNumber: set.docNumber, revision: { code: '0', date: '2026-12-19' } });
    const b = await pdfjs.getDocument({ data: new Uint8Array(boq), isEvalSupported: false, verbosity: 0 }).promise;
    const btxt = (await (await b.getPage(1)).getTextContent()).items.map((i) => i.str).join(' ');
    expect(btxt).toContain('RN221N-8L1B');
    expect(btxt).toContain('TOTAL (NGN)');
    expect(btxt).toMatch(/NOT in the total/);
  });

  it('fingerprint changes when something on the drawings changes', () => {
    const { p, panel } = setup({ loops: 2 });
    allocatePanel(p, panel.id, lib());
    const f1 = fingerprint(derivePanel(p, panel.id, lib()));
    expect(fingerprint(derivePanel(p, panel.id, lib()))).toBe(f1);
    p.ioPoints[0].description = 'changed';
    expect(fingerprint(derivePanel(p, panel.id, lib()))).not.toBe(f1);
  });

  it('a project opens and derives with an empty library (uses its own typical copy)', () => {
    const { p, panel } = setup({ loops: 2 });
    allocatePanel(p, panel.id, lib());
    const q = migrateProject(JSON.parse(JSON.stringify(p)));
    expect(validateProject(q).filter((e) => e.level === 'error')).toEqual([]);
    const d = derivePanel(q, panel.id, null);
    expect(d.errors).toEqual([]);
    expect(d.loops[0].typ.name).toMatch(/RN221N/);
  });
});
