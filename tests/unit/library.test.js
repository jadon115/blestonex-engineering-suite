// Library acceptance tests (Library workflow doc, "How it will be tested").
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { computePrice, roundUpTo, parseAmount, staleReasons, markupFromMargin, marginFromMarkup } from '../../src/library/pricing.js';
import { emptyLibrary, LibraryStore, createItem, previewRateChange, rateChange, searchItems, bulkChanges, itemKey, DEFAULT_CATEGORIES, DEFAULT_SETTINGS, libraryToJSON, libraryFromJSON } from '../../src/library/model.js';
import { parseCSV, toCSV, readXLSX, readTableFile } from '../../src/library/tables.js';
import { previewImport, importChanges, guessMapping, normaliseDate } from '../../src/library/priceImport.js';
import { BUILTIN_SYMBOLS, checkSymbol, builtinSymbol, symbolsFor, pathEnds } from '../../src/library/symbols.js';
import { svgToSymbol, nearestEnd } from '../../src/library/svgImport.js';
import { RN221N_LOOP, expandTypical, validateTypical, drawTypical, fill } from '../../src/library/typicals.js';
import { seedItems, SEED_COUNT } from '../../src/library/seed.js';
import { packBeslib, unpackBeslib, previewMerge, mergeChanges } from '../../src/library/beslib.js';
import { addPartLine, partsTotals, refreshDiff, applyRefresh } from '../../src/library/projectUse.js';
import { createProject, migrateProject, validateProject } from '../../src/core/model.js';
import { markPrimitives } from '../../src/core/marks.js';

const TABLE = JSON.parse(readFileSync(new URL('./price-table.json', import.meta.url), 'utf8'));

function libWith(items = [], rates = { USD: 1550.5, EUR: 1690.25 }) {
  const lib = emptyLibrary();
  for (const c of DEFAULT_CATEGORIES) lib.categories.set(c.id, c);
  for (const [k, v] of Object.entries(rates)) lib.rates.set(k, { currency: k, ngnPerUnit: v, date: '2026-12-01', source: 'test' });
  for (const it of items) lib.items.set(it.id, it);
  return lib;
}
const item = (pn, cost, currency = 'NGN', extra = {}) => createItem({ manufacturer: 'Test', partNumber: pn, description: `Part ${pn}`, price: { cost, currency, rateOverride: null, landedFactor: null, markupPct: null }, ...extra });

describe('price formula: 30 cases against an independent Decimal table', () => {
  expect(TABLE.length).toBe(30);
  for (const c of TABLE) {
    it(c.name, () => {
      const rates = new Map(Object.entries(c.rates).map(([k, v]) => [k, { currency: k, ngnPerUnit: v, date: '2026-12-01' }]));
      const p = computePrice(c.item, { rates, settings: c.settings });
      const e = c.expect;
      expect(p.fx).toBe(e.fx);
      expect(p.fxSource).toBe(e.fxSource);
      expect(p.landedFactor).toBe(e.landedFactor);
      expect(p.markupPct).toBe(e.markupPct);
      expect(p.landed).toBe(e.landed);
      expect(p.sell).toBe(e.sell);
      if (e.margin === null) expect(p.margin).toBeNull(); else expect(p.margin).toBeCloseTo(e.margin, 10);
    });
  }
  it('no price without a rate, cost or markup (never guessed)', () => {
    const s = { ...DEFAULT_SETTINGS };
    expect(computePrice({ price: { cost: 10, currency: 'ZAR' } }, { rates: new Map(), settings: s }).sell).toBeNull();
    expect(computePrice({ price: { cost: null, currency: 'NGN' } }, { rates: new Map(), settings: s }).problems).toContain('No cost');
    expect(computePrice({ price: { cost: 10, currency: 'NGN' } }, { rates: new Map(), settings: { rounding: 0 } }).sell).toBeNull();
  });
  it('helpers', () => {
    expect(roundUpTo(1000, 1000)).toBe(1000);
    expect(roundUpTo(1000.0001, 1000)).toBe(2000);
    expect(roundUpTo(0.1 + 0.2, 0)).toBe(0.3);
    expect(parseAmount('1,234.50')).toBe(1234.5);
    expect(parseAmount('1.234,50', ',')).toBe(1234.5);
    expect(parseAmount('₦ 2 500')).toBe(2500);
    expect(Number.isNaN(parseAmount('abc'))).toBe(true);
    expect(markupFromMargin(20)).toBeCloseTo(25, 10);
    expect(marginFromMarkup(25)).toBeCloseTo(20, 10);
  });
  it('stale price and stale rate', () => {
    const lib = libWith([], { USD: 1500 });
    lib.rates.get('USD').date = '2026-10-01';
    const it1 = item('S1', 10, 'USD', { supply: { supplier: '', quoteRef: '', datePriced: '2026-08-01' } });
    const r = staleReasons(it1, lib, '2026-12-19');
    expect(r.length).toBe(2);
    const it2 = item('S2', 10, 'NGN', { supply: { supplier: '', quoteRef: '', datePriced: '2026-12-01' } });
    expect(staleReasons(it2, lib, '2026-12-19')).toEqual([]);
  });
});

describe('rates and undo', () => {
  it('an EUR rate change re-prices only EUR items, one undo restores them', () => {
    const items = [item('E1', 100, 'EUR'), item('E2', 250.5, 'EUR'), item('U1', 100, 'USD'), item('N1', 5000, 'NGN'),
      item('E3', 100, 'EUR', { price: { cost: 100, currency: 'EUR', rateOverride: { rate: 1600, date: '2026-11-01' }, landedFactor: null, markupPct: null } })];
    const lib = libWith(items);
    lib.settings = { ...DEFAULT_SETTINGS };
    const store = new LibraryStore(lib);
    const sell = () => Object.fromEntries([...lib.items.values()].map((i) => [i.partNumber, computePrice(i, lib).sell]));
    const before = sell();
    const pv = previewRateChange(lib, 'EUR', 1800, '2026-12-19', 'bank');
    expect(pv.count).toBe(2);
    expect(pv.overrides).toBe(1);
    store.commit('EUR rate', rateChange('EUR', 1800, '2026-12-19', 'bank'));
    const after = sell();
    expect(after.E1).not.toBe(before.E1);
    expect(after.E2).not.toBe(before.E2);
    for (const k of ['U1', 'N1', 'E3']) expect(after[k]).toBe(before[k]);
    store.undo();
    expect(sell()).toEqual(before);
    expect(lib.rates.get('EUR').ngnPerUnit).toBe(1690.25);
    store.redo();
    expect(sell()).toEqual(after);
  });
  it('bulk +5% cost keeps price history', () => {
    const a = item('B1', 1000);
    const lib = libWith([a]);
    const ch = bulkChanges(lib, [a.id], { kind: 'costPct', value: 5 }, { by: 'NN' });
    expect(ch[0].value.price.cost).toBe(1050);
    expect(ch[0].value.history.map((h) => h.cost)).toEqual([1050, 1000]);
  });
});

describe('CSV and xlsx price-list import', () => {
  const header = ['Part number', 'Manufacturer', 'Description', 'Price', 'Currency', 'Date'];
  function bigRows() {
    const rows = [header];
    for (let i = 1; i <= 2000; i++) rows.push([`PN-${i}`, 'Acme', `Item ${i}`, (i * 1.5).toFixed(2), 'USD', '2026-12-01']);
    rows[11][3] = 'call us'; // row 12: bad price
    rows[21][0] = ''; // row 22: no part number
    rows[31][4] = 'DOLLARS'; // row 32: bad currency
    rows[41][0] = 'PN-1'; // row 42: duplicate of row 2
    rows[51][3] = '-4'; // row 52: negative price
    return rows;
  }
  function libFor() {
    const lib = libWith();
    // 300 already in library at the same price (unchanged), 200 at another price (changed)
    for (let i = 101; i <= 400; i++) { const it = item(`PN-${i}`, i * 1.5, 'USD', { manufacturer: 'Acme', description: `Item ${i}`, supply: { supplier: '', quoteRef: '', datePriced: '2026-12-01' } }); lib.items.set(it.id, it); }
    for (let i = 401; i <= 600; i++) { const it = item(`PN-${i}`, i, 'USD', { manufacturer: 'Acme', description: `Item ${i}`, supply: { supplier: '', quoteRef: '', datePriced: '2026-12-01' } }); lib.items.set(it.id, it); }
    return lib;
  }
  const check = (pv) => {
    expect(pv.errors.map((e) => e.row)).toEqual([12, 22, 32, 42, 52]);
    expect(pv.unchanged.length).toBe(300);
    expect(pv.changed.length).toBe(200);
    expect(pv.new.length).toBe(2000 - 5 - 300 - 200);
  };
  it('2,000-row CSV: correct new / changed / unchanged counts, bad rows by row number', () => {
    const csv = toCSV(bigRows());
    const rows = parseCSV(csv.replace(/^\uFEFF/, ''));
    const mapping = guessMapping(rows[0]);
    expect(mapping).toMatchObject({ partNumber: 0, manufacturer: 1, description: 2, cost: 3, currency: 4, datePriced: 5 });
    const lib = libFor();
    const pv = previewImport(lib, rows, { mapping, headerRow: true });
    check(pv);
    const store = new LibraryStore(lib);
    const sel = new Set([...pv.new, ...pv.changed].map((r) => r.row));
    store.commit('import', importChanges(lib, pv, sel, { by: 'T', fileName: 'x.csv' }));
    expect(lib.items.size).toBe(500 + 1495);
    const again = previewImport(lib, rows, { mapping, headerRow: true });
    expect(again.new.length).toBe(0);
    expect(again.unchanged.length).toBe(1995);
    store.undo();
    expect(lib.items.size).toBe(500);
  });
  it('2,000-row xlsx (shared strings, numbers, date style) gives the same result', () => {
    const rows = bigRows();
    const strings = [];
    const si = (s) => { let i = strings.indexOf(s); if (i < 0) { strings.push(s); i = strings.length - 1; } return i; };
    const col = (i) => String.fromCharCode(65 + i);
    let sheet = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    rows.forEach((r, ri) => {
      sheet += `<row r="${ri + 1}">`;
      r.forEach((v, ci) => {
        const ref = `${col(ci)}${ri + 1}`;
        if (v === '') return;
        if (ri > 0 && ci === 3 && /^-?[\d.]+$/.test(v)) sheet += `<c r="${ref}"><v>${v}</v></c>`;
        else if (ri > 0 && ci === 5) sheet += `<c r="${ref}" s="1"><v>${46357}</v></c>`; // 2026-12-01 as an Excel serial
        else sheet += `<c r="${ref}" t="s"><v>${si(v)}</v></c>`;
      });
      sheet += '</row>';
    });
    sheet += '</sheetData></worksheet>';
    const sst = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${strings.map((s) => `<si><t>${s.replace(/&/g, '&amp;')}</t></si>`).join('')}</sst>`;
    const files = {
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
      'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8(sheet),
      'xl/sharedStrings.xml': strToU8(sst),
      'xl/styles.xml': strToU8('<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
    };
    const bytes = zipSync(files);
    const t = readTableFile('prices.xlsx', bytes);
    expect(t.sheets[0].name).toBe('Prices');
    const xr = t.sheets[0].rows;
    expect(xr[1][5]).toBe('2026-12-01');
    expect(xr[1][3]).toBe(1.5);
    const pv = previewImport(libFor(), xr, { mapping: guessMapping(xr[0]), headerRow: true });
    // row 22 has no part number but other cells, so it is still reported
    check(pv);
  });
  it('rejects old .xls with a clear message, reads dates in several forms', () => {
    expect(() => readTableFile('a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/\.xls/);
    expect(normaliseDate('01.12.2026')).toBe('2026-12-01');
    expect(normaliseDate('1/12/2026')).toBe('2026-12-01');
    expect(normaliseDate(46357)).toBe('2026-12-01');
    expect(() => readXLSX(new Uint8Array([1, 2, 3]))).toThrow();
  });
  it('CSV quoting round trip', () => {
    const rows = [['a', 'b,c', 'say "hi"', 'line1\nline2']];
    expect(parseCSV(toCSV(rows).replace(/^\uFEFF/, ''))).toEqual(rows);
    expect(parseCSV('x;y\n1;2')).toEqual([['x', 'y'], ['1', '2']]);
  });
});

describe('search speed', () => {
  it('searches 20,000 items in under 0.2 s', () => {
    const lib = libWith();
    const words = ['contactor', 'relay', 'terminal', 'breaker', 'cable', 'barrier', 'PLC', 'module', 'power', 'supply'];
    for (let i = 0; i < 20000; i++) { const it = item(`X${i}-${(i * 7919) % 100000}`, i, 'NGN', { description: `${words[i % 10]} ${words[(i * 3) % 10]} size ${i % 97}` }); lib.items.set(it.id, it); }
    searchItems(lib, { q: 'warm up' });
    const t0 = performance.now();
    const r1 = searchItems(lib, { q: 'relay size 5' });
    const r2 = searchItems(lib, { q: 'X1999' });
    const r3 = searchItems(lib, { q: '' });
    const ms = performance.now() - t0;
    expect(r1.length).toBeGreaterThan(0);
    expect(r2.some((i) => i.partNumber.startsWith('X1999-'))).toBe(true);
    expect(r3.length).toBe(20000);
    expect(ms / 3).toBeLessThan(200);
  });
});

describe('symbols', () => {
  it('both standards have the same symbol ids and connection-point names', () => {
    const iec = BUILTIN_SYMBOLS.iec, ansi = BUILTIN_SYMBOLS.ansi;
    expect(iec.length).toBe(ansi.length);
    expect(iec.length).toBeGreaterThanOrEqual(60);
    for (const s of iec) {
      const a = ansi.find((x) => x.id === s.id);
      expect(a, s.id).toBeTruthy();
      expect((a.conns || []).map((c) => c.name).sort(), s.id).toEqual((s.conns || []).map((c) => c.name).sort());
    }
  });
  it('every connection point sits on a line end (checked by coordinates)', () => {
    for (const std of ['iec', 'ansi']) for (const s of BUILTIN_SYMBOLS[std]) expect(checkSymbol(s), `${std} ${s.id}`).toEqual([]);
  });
  it('the ten Redline MVP 1 symbols keep their IEC drawing', async () => {
    const { SYMBOLS } = await import('../../src/core/symbols.js');
    for (const id of Object.keys(SYMBOLS)) expect(builtinSymbol(id, 'iec').paths.map((p) => p.d), id).toEqual(SYMBOLS[id].paths.map((p) => p.d));
  });
  it('imports an SVG symbol; it stamps as a mark and draws as PDF primitives', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 40"><g transform="translate(10 0)"><line x1="0" y1="0" x2="0" y2="12"/><rect x="-5" y="12" width="10" height="16" fill="none" stroke="#000"/><path d="M0 28 V 40"/><circle cx="0" cy="20" r="2" fill="#000" stroke="none"/><path d="M -4 20 A 4 4 0 0 1 4 20"/><text x="0" y="0">K</text></g></svg>`;
    const r = svgToSymbol(svg, { height: 20 });
    expect(r.paths.length).toBeGreaterThanOrEqual(5);
    expect(r.paths.some((p) => p.fill)).toBe(true);
    expect(r.notes.join(' ')).toMatch(/Text/);
    for (const p of r.paths) expect(p.d).toMatch(/^[MLCZ0-9.\-\se]+$/);
    expect(Math.round(r.bbox.h * 100) / 100).toBe(20);
    const top = nearestEnd(r.paths, 0, -10, 2);
    expect(top).toBeTruthy();
    const sym = { id: 'sym_x', name: 'Mine', paths: r.paths, conns: [{ name: '1', x: top.x, y: top.y }], label: { x: 6, y: 1.5 } };
    expect(checkSymbol(sym)).toEqual([]);
    const mark = { id: 'm1', tool: 'symbol', treatment: 'add', geom: { symbolId: sym.id, sym: { paths: sym.paths, label: sym.label }, at: { x: 100, y: 100 }, scale: 1, rot: 0 }, text: '-K9', size: 4.4 };
    const prims = markPrimitives(mark);
    expect(prims.filter((p) => p.type === 'path').length).toBe(r.paths.length);
    expect(prims.some((p) => p.type === 'text' && p.text === '-K9')).toBe(true);
    expect(symbolsFor('ansi', [{ ...sym, standard: 'iec' }]).some((s) => s.id === 'sym_x')).toBe(false);
    expect(symbolsFor('iec', [{ ...sym, standard: 'iec' }]).some((s) => s.id === 'sym_x')).toBe(true);
  });
  it('pathEnds finds line ends of M/L/C paths', () => {
    expect(pathEnds('M 0 0 L 10 0 C 10 5 5 10 0 10')).toEqual(expect.arrayContaining([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]));
  });
});

describe('typicals', () => {
  it('RN221N loop expands with terminal numbers from the reference drawing', () => {
    expect(validateTypical(RN221N_LOOP)).toEqual([]);
    const e = expandTypical(RN221N_LOOP, { loop: 'PIT-201', t1: 7 }, null);
    expect(e.problems).toEqual([]);
    expect(e.terminals.map((t) => `${t.strip}:${t.number}`)).toEqual(['-X5:7', '-X5:8']);
    expect(e.wires).toContainEqual(expect.objectContaining({ from: '-T1:3.1', to: '-A1:AI0+' }));
    expect(e.wires).toContainEqual(expect.objectContaining({ from: '-T1:1.1', to: '/24V' }));
    expect(e.wires).toContainEqual(expect.objectContaining({ from: '-X5:7', to: '-T1:4.1' }));
    expect(e.wires).toContainEqual(expect.objectContaining({ from: 'PIT-201:+', to: '-X5:7', cable: '-W2' }));
  });
  it('checks values and definitions', () => {
    expect(expandTypical(RN221N_LOOP, { low: 20, high: 4 }, null).problems).toContain('Range low must be below range high');
    expect(expandTypical(RN221N_LOOP, { loop: '' }, null).problems.join()).toMatch(/required/);
    expect(validateTypical({ name: 'x', params: [{ key: 'a' }], terminals: [{ strip: '{b}' }], wires: [], parts: [] })).toContain('{b} is used but is not a parameter');
    expect(fill('{t1+1}', { t1: 4 })).toBe('5');
    expect(fill('{nope}', {})).toBe('{nope}');
  });
  it('draws in IEC and ANSI with the values', () => {
    for (const std of ['iec', 'ansi']) {
      const prims = drawTypical(RN221N_LOOP, { barrier: '-T7' }, std);
      expect(prims.length).toBeGreaterThan(30);
      expect(prims.some((p) => p.type === 'text' && p.text === '-T7')).toBe(true);
    }
  });
});

describe('seed PLC templates', () => {
  it('48 verified parts, no prices, unique keys, sources recorded', () => {
    const s = seedItems();
    expect(s.length).toBe(SEED_COUNT);
    expect(SEED_COUNT).toBe(48);
    expect(new Set(s.map((i) => itemKey(i.manufacturer, i.partNumber))).size).toBe(48);
    for (const i of s) {
      expect(i.price.cost, i.partNumber).toBeNull();
      expect(i.seed?.source, i.partNumber).toBeTruthy();
    }
    expect(new Set(s.map((i) => i.manufacturer))).toEqual(new Set(['Siemens', 'Rockwell Automation', 'Schneider Electric']));
    expect(s.some((i) => i.partNumber === 'RN221N-8L1B')).toBe(false);
  });
});

describe('.beslib backup', () => {
  it('backup, wipe, restore brings everything back (with logo files)', () => {
    const lib = libWith([item('A1', 100, 'USD'), item('A2', 5)]);
    lib.parties.set('party_x', { id: 'party_x', name: 'X LTD', logo: { kind: 'png', fileId: 'file_abc' }, colours: { primary: '#123456' } });
    lib.symbols.set('sym_1', { id: 'sym_1', name: 'S', paths: [{ d: 'M 0 0 L 1 1' }], conns: [] });
    lib.typicals.set(RN221N_LOOP.id, structuredClone(RN221N_LOOP));
    lib.meta.set('settings', { ...DEFAULT_SETTINGS, rounding: 100 });
    lib.settings = { ...DEFAULT_SETTINGS, rounding: 100 };
    const bytes = packBeslib(lib, { file_abc: new Uint8Array([137, 80, 78, 71]) });
    const r = unpackBeslib(bytes);
    expect(r.problems.filter((p) => p.level === 'error')).toEqual([]);
    expect(JSON.parse(JSON.stringify(libraryToJSON(r.lib).collections))).toEqual(JSON.parse(JSON.stringify(libraryToJSON(lib).collections)));
    expect(r.files.file_abc).toEqual(new Uint8Array([137, 80, 78, 71]));
    expect(r.lib.settings.rounding).toBe(100);
    // wipe and restore into an empty library by merge
    const empty = emptyLibrary();
    const pv = previewMerge(empty, r.lib);
    expect(pv.rows.every((x) => x.status === 'new')).toBe(true);
    const store = new LibraryStore(empty);
    store.commit('restore', mergeChanges(pv, new Set(pv.rows.map((x) => `${x.coll}:${x.id}`))));
    expect(JSON.stringify(libraryToJSON(empty).collections)).toBe(JSON.stringify(libraryToJSON(lib).collections));
  });
  it('merge matches items by part number across laptops, reports changes', () => {
    const a = item('M1', 100); const b = item('M2', 200);
    const mine = libWith([a, b]);
    const theirsA = { ...structuredClone(a), id: 'item_other', price: { ...a.price, cost: 120 } };
    const theirs = libWith([theirsA, structuredClone(b), item('M3', 1)]);
    const pv = previewMerge(mine, theirs);
    const items = pv.rows.filter((r) => r.coll === 'items');
    expect(items.find((r) => r.incoming.partNumber === 'M1')).toMatchObject({ status: 'changed', targetId: a.id });
    expect(items.find((r) => r.incoming.partNumber === 'M2').status).toBe('unchanged');
    expect(items.find((r) => r.incoming.partNumber === 'M3').status).toBe('new');
    const ch = mergeChanges(pv, new Set(items.map((r) => `items:${r.id}`)));
    expect(ch.find((c) => c.value.partNumber === 'M1').id).toBe(a.id);
  });
  it('rejects files that are not library backups', () => {
    expect(() => unpackBeslib(new Uint8Array([1, 2, 3]))).toThrow(/not a BES library/);
    expect(() => libraryFromJSON({ schema: 'other' })).toThrow();
  });
});

describe('projects use library prices', () => {
  it('a project keeps its prices on a second profile with an empty library; refresh shows old and new', () => {
    const e1 = item('P1', 100, 'EUR');
    const n1 = item('P2', 15000);
    const lib = libWith([e1, n1]);
    lib.settings = { ...DEFAULT_SETTINGS };
    const p = createProject({ number: 'T1' });
    addPartLine(p, e1, lib, 3);
    addPartLine(p, n1, lib, 2);
    const t = partsTotals(p);
    const s1 = computePrice(e1, lib).sell, s2 = computePrice(n1, lib).sell;
    expect(t.total).toBe(s1 * 3 + s2 * 2);
    // the .bes JSON on another laptop: no library at all
    const copy = migrateProject(JSON.parse(JSON.stringify(p)));
    expect(validateProject(copy).filter((x) => x.level === 'error')).toEqual([]);
    expect(partsTotals(copy).total).toBe(t.total);
    expect(refreshDiff(copy, libWith([], {}))).toEqual([
      expect.objectContaining({ partNumber: 'P1', status: 'missing' }),
      expect.objectContaining({ partNumber: 'P2', status: 'missing' }),
    ]);
    // back home the EUR rate moved
    lib.rates.set('EUR', { currency: 'EUR', ngnPerUnit: 1800, date: '2026-12-19', source: 'bank' });
    const d = refreshDiff(copy, lib);
    expect(d.length).toBe(1);
    expect(d[0]).toMatchObject({ partNumber: 'P1', status: 'changed', before: s1, after: computePrice(e1, lib).sell, beforeFx: 1690.25, afterFx: 1800 });
    applyRefresh(copy, lib, [d[0].id]);
    expect(partsTotals(copy).total).toBe(computePrice(e1, lib).sell * 3 + s2 * 2);
    expect(refreshDiff(copy, lib)).toEqual([]);
  });
  it('migrates a version 1 project without changing its marks', () => {
    const p = createProject({ number: 'OLD' });
    delete p.catalogue; delete p.boqLines; delete p.settings.symbolStandard;
    p.schemaVersion = 1;
    p.marks = [{ id: 'm', tool: 'symbol', geom: { symbolId: 'fuse', at: { x: 1, y: 2 }, scale: 1, rot: 0 }, text: 'F1' }];
    const q = migrateProject(p);
    expect(q.schemaVersion).toBe(3);
    expect(q.catalogue).toEqual([]);
    expect(q.boqLines).toEqual([]);
    expect(q.settings.symbolStandard).toBe('iec');
    expect(q.marks).toEqual(p.marks);
    expect(markPrimitives(q.marks[0]).length).toBeGreaterThan(1);
  });
});
