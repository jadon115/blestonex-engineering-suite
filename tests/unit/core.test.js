import { describe, it, expect } from 'vitest';
import { createProject, validateProject, migrateProject, nextRevisionCode, gridColumn, locationOf, changeKind, issueBlockers, fileName, formatDate, SCHEMA_VERSION } from '../../src/core/model.js';
import { cloudPath, homography, applyH, segmentIntersection, normRect, ortho, distToSegment } from '../../src/core/geometry.js';
import { buildSnapIndex, snapPoint } from '../../src/core/snap.js';
import { textInRect, detectGrid, guessPage } from '../../src/core/titleblock.js';
import { markPrimitives, sheetPrimitives, translateMark, markBBox } from '../../src/core/marks.js';
import { transformPath } from '../../src/core/symbols.js';

describe('model', () => {
  it('creates a valid empty project', () => {
    const p = createProject({ number: 'P1' });
    expect(validateProject(p).filter((e) => e.level === 'error')).toEqual([]);
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
  });
  it('rejects broken references and bad geometry', () => {
    const p = createProject({ number: 'P1' });
    p.marks.push({ id: 'm1', sheetId: 'nope', tool: 'line', treatment: 'add', geom: { points: [{ x: 0, y: 0 }] } });
    const errs = validateProject(p).map((e) => e.message).join(' | ');
    expect(errs).toMatch(/missing sheet/);
    expect(errs).toMatch(/Invalid geometry/);
  });
  it('rejects a treatment a tool cannot carry', () => {
    const p = createProject({ number: 'P1' });
    p.sets.push({ id: 's', fileId: null }); p.sheets.push({ id: 'sh', setId: 's', kind: 'blank', widthPt: 100, heightPt: 100 });
    p.marks.push({ id: 'm1', sheetId: 'sh', tool: 'strike', treatment: 'add', geom: { p1: { x: 0, y: 0 }, p2: { x: 1, y: 1 } } });
    expect(validateProject(p).some((e) => /not allowed/.test(e.message))).toBe(true);
  });
  it('refuses files from a newer schema and duplicate tags or bad ranges', () => {
    const p = createProject({ number: 'P1' });
    p.schemaVersion = SCHEMA_VERSION + 1;
    expect(validateProject(p).some((e) => /newer BES/.test(e.message))).toBe(true);
    const q = createProject({ number: 'P1' });
    q.devices.push({ id: 'd1', tag: 'FIT-101' }, { id: 'd2', tag: 'FIT-101' });
    q.ioPoints.push({ id: 'i1', tag: 'FIT-101.PV', range: { low: 20, high: 4 } });
    const msgs = validateProject(q).map((e) => e.message).join(' | ');
    expect(msgs).toMatch(/Duplicate tag FIT-101/);
    expect(msgs).toMatch(/low must be below high/);
  });
  it('validate never throws on junk', () => {
    expect(validateProject(null)[0].level).toBe('error');
    expect(validateProject({ schema: 'x' }).length).toBeGreaterThan(0);
  });
  it('migrates missing collections and settings', () => {
    const p = createProject(); delete p.devices; delete p.settings.deltaLabel;
    const q = migrateProject(p);
    expect(q.devices).toEqual([]);
    expect(q.settings.deltaLabel).toBe('revision');
  });
  it('revision codes: letters before issue, numbers after', () => {
    expect(nextRevisionCode([])).toBe('0');
    expect(nextRevisionCode(['A'])).toBe('0');
    expect(nextRevisionCode(['A', '0'])).toBe('1');
    expect(nextRevisionCode(['A', '0', '9'])).toBe('10');
  });
  it('locations in EPLAN style', () => {
    const grid = { edges: [0, 83, 166, 250], labels: ['0', '1', '2'] };
    expect(gridColumn(grid, 100)).toBe('1');
    expect(gridColumn(grid, 400)).toBe('');
    expect(locationOf({ structure: '= PLANT1', page: '40', grid }, 170)).toBe('=PLANT1/40.2');
    expect(locationOf({ structure: '', page: '', grid: null }, 10)).toBe('/?');
  });
  it('change kind and issue blockers', () => {
    const p = createProject();
    p.changes.push({ id: 'c1', number: 1, sheetId: 'sh', description: '' });
    p.marks.push({ id: 'a', sheetId: 'sh', changeId: 'c1', tool: 'line', treatment: 'add' }, { id: 'b', sheetId: 'sh', changeId: 'c1', tool: 'strike', treatment: 'delete' });
    p.marks.push({ id: 'c', sheetId: 'sh', tool: 'text', treatment: 'add' });
    expect(changeKind(p, 'c1')).toBe('replace');
    const b = issueBlockers(p, ['sh']);
    expect(b.join(' ')).toMatch(/Change 1 has no description/);
    expect(b.join(' ')).toMatch(/1 mark\(s\) are not inside/);
  });
  it('file names are safe', () => {
    expect(fileName('{doc}_{rev}_{kind}', { doc: 'A/B:C', rev: '0', kind: 'AS-BUILT' })).toBe('A-B-C_0_AS-BUILT.pdf');
    expect(formatDate('2026-12-19')).toBe('19.12.2026');
  });
});

describe('geometry', () => {
  it('cloud path is closed and uses only PDF-safe commands', () => {
    const d = cloudPath({ x: 0, y: 0, w: 50, h: 20 }, 8);
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(/[AQSTHV]/.test(d)).toBe(false);
  });
  it('homography maps corners exactly', () => {
    const src = [{ x: 10, y: 12 }, { x: 410, y: 30 }, { x: 400, y: 300 }, { x: 5, y: 280 }];
    const dst = [{ x: 0, y: 0 }, { x: 420, y: 0 }, { x: 420, y: 297 }, { x: 0, y: 297 }];
    const H = homography(src, dst);
    src.forEach((p, i) => { const q = applyH(H, p); expect(q.x).toBeCloseTo(dst[i].x, 6); expect(q.y).toBeCloseTo(dst[i].y, 6); });
  });
  it('segment intersection, ortho, rect, distance', () => {
    expect(segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toEqual({ x: 5, y: 5 });
    expect(segmentIntersection({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBeNull();
    expect(ortho({ x: 0, y: 0 }, { x: 10, y: 3 })).toEqual({ x: 10, y: 0 });
    expect(normRect({ x: 5, y: 5 }, { x: 1, y: 2 })).toEqual({ x: 1, y: 2, w: 4, h: 3 });
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
  });
});

describe('snapping', () => {
  const segs = [{ a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }, { a: { x: 50, y: -50 }, b: { x: 50, y: 50 } }];
  const idx = buildSnapIndex(segs);
  it('prefers endpoints', () => expect(snapPoint(idx, { x: 98, y: 1 }, 4)).toMatchObject({ x: 100, y: 0, kind: 'end' }));
  it('finds intersections', () => expect(snapPoint(idx, { x: 51, y: 1 }, 4)).toMatchObject({ x: 50, y: 0, kind: 'intersection' }));
  it('falls back to on-segment then grid then free', () => {
    expect(snapPoint(idx, { x: 20, y: 1 }, 4)).toMatchObject({ x: 20, y: 0, kind: 'on' });
    expect(snapPoint(idx, { x: 200, y: 203 }, 4, { grid: 5 })).toMatchObject({ x: 200, y: 205, kind: 'grid' });
    expect(snapPoint(null, { x: 1.3, y: 2 }, 4)).toMatchObject({ x: 1.3, y: 2, kind: 'free' });
  });
});

describe('title block', () => {
  const items = [
    { str: 'CURRENT PAGE', x: 743.5, y: 571.7, w: 38.7, h: 4.9 },
    { str: '40', x: 826.5, y: 571.7, w: 6.3, h: 4.9 },
    { str: '=', x: 638.3, y: 579.7, w: 3.6, h: 4.9 },
    { str: 'PLANT1', x: 644.2, y: 579.5, w: 21.3, h: 4.4 },
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ str: String(n), x: 41.7 + n * 83.4, y: 7.2, w: 2, h: 3.7 })),
  ];
  it('reads text in a rectangle in reading order', () => {
    expect(textInRect(items, { x: 636, y: 574, w: 60, h: 8 })).toBe('= PLANT1');
  });
  it('guesses the page number beside CURRENT PAGE', () => expect(guessPage(items)).toBe('40'));
  it('detects an evenly spaced column grid', () => {
    const g = detectGrid(items, 836.22, 589.6);
    expect(g.labels).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(gridColumn(g, 470)).toBe('5');
  });
});

describe('marks', () => {
  const base = { id: 'm', sheetId: 's', changeId: 'c' };
  it('redline draws red; as-built masks deletions and drops notes', () => {
    const strike = { ...base, tool: 'strike', treatment: 'delete', geom: { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 } } };
    expect(markPrimitives(strike, 'redline')[0]).toMatchObject({ type: 'path', stroke: '#D40000' });
    expect(markPrimitives(strike, 'asbuilt')[0].type).toBe('mask');
    const note = { ...base, tool: 'callout', treatment: 'note', text: 'x', geom: { anchor: { x: 0, y: 0 }, at: { x: 5, y: 5 } } };
    expect(markPrimitives(note, 'asbuilt')).toEqual([]);
    const add = { ...base, tool: 'text', treatment: 'add', text: 'BN', geom: { at: { x: 0, y: 0 } } };
    expect(markPrimitives(add, 'asbuilt')[0]).toMatchObject({ type: 'text', color: '#000000' });
  });
  it('masks are ordered first so additions draw on top', () => {
    const p = createProject();
    p.changes.push({ id: 'c', number: 1, sheetId: 's', description: 'x' });
    p.marks.push({ ...base, tool: 'text', treatment: 'add', text: 'A', geom: { at: { x: 0, y: 0 } } });
    p.marks.push({ ...base, id: 'm2', tool: 'crossout', treatment: 'delete', geom: { x: 0, y: 0, w: 5, h: 5 } });
    const prims = sheetPrimitives(p, { id: 's' }, 'asbuilt', { pendingRevisionCode: '0' });
    expect(prims[0].type).toBe('mask');
  });
  it('translate and bbox', () => {
    const m = { ...base, tool: 'wire', treatment: 'add', geom: { points: [{ x: 0, y: 0 }, { x: 10, y: 5 }] } };
    const t = translateMark(m, 2, 3);
    expect(t.geom.points[1]).toEqual({ x: 12, y: 8 });
    expect(m.geom.points[1]).toEqual({ x: 10, y: 5 });
    expect(markBBox(t)).toEqual({ x: 2, y: 3, w: 10, h: 5 });
  });
  it('symbol transform rotates about the insertion point', () => {
    expect(transformPath('M 0 -5 L 0 5', { x: 100, y: 100 }, 1, 90)).toBe('M 105 100 L 95 100');
  });
});

describe('mark home points', () => {
  it('a callout belongs where its arrow points', async () => {
    const { markHomePoints } = await import('../../src/core/marks.js');
    const m = { tool: 'callout', geom: { anchor: { x: 620, y: 296 }, at: { x: 640, y: 264 } }, text: 'Verify' };
    expect(markHomePoints(m)[0]).toEqual({ x: 620, y: 296 });
  });
  it('a line falls back to its own points', async () => {
    const { markHomePoints } = await import('../../src/core/marks.js');
    const pts = markHomePoints({ tool: 'line', geom: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] } });
    expect(pts).toContainEqual({ x: 0, y: 0 });
    expect(pts).toContainEqual({ x: 100, y: 0 });
  });
});

describe('strike hides the struck text, not the wire', () => {
  const items = [
    { str: '8x1,0', x: 202.069, y: 317.544, w: 10.81, h: 4.44 },
    { str: '-W2', x: 204.843, y: 306.824, w: 8.04, h: 4.44 },
    { str: 'BN', x: 242.203, y: 318.625, w: 6.19, h: 4.93 },
    { str: 'WH', x: 226.321, y: 318.625, w: 7.78, h: 4.93 },
  ];
  it('finds exactly the words the line runs through (real sheet: -W2 cores)', async () => {
    const { strikeTextRects } = await import('../../src/core/marks.js');
    const r = strikeTextRects(items, { x: 224, y: 316.5 }, { x: 251, y: 316.5 });
    expect(r.length).toBe(2);
    for (const b of r) expect(b.y + b.h).toBeLessThanOrEqual(318.625 + 0.11); // stops at the baseline
  });
  it('a strike along the underline still finds the word', async () => {
    const { strikeTextRects } = await import('../../src/core/marks.js');
    expect(strikeTextRects(items, { x: 225, y: 319.6 }, { x: 235, y: 319.6 }).map((b) => Math.round(b.x))).toEqual([226]);
  });
  it('clips a long run to the struck part', async () => {
    const { strikeTextRects } = await import('../../src/core/marks.js');
    const r = strikeTextRects([{ str: 'CABLE FIXATION RAIL', x: 100, y: 50, w: 60, h: 5 }], { x: 120, y: 48 }, { x: 140, y: 48 });
    expect(r[0].x).toBeCloseTo(118.5); expect(r[0].w).toBeCloseTo(23);
  });
  it('as-built uses the text rects, band when asked or nothing found', async () => {
    const { strikeTextRects, markPrimitives } = await import('../../src/core/marks.js');
    const m = { id: 'm', tool: 'strike', treatment: 'delete', geom: { p1: { x: 224, y: 316.5 }, p2: { x: 251, y: 316.5 } }, maskHeight: 5 };
    m.maskRects = strikeTextRects(items, m.geom.p1, m.geom.p2);
    expect(markPrimitives(m, 'asbuilt').filter((p) => p.type === 'mask').length).toBe(2);
    expect(markPrimitives({ ...m, maskMode: 'band' }, 'asbuilt').filter((p) => p.type === 'mask').length).toBe(1);
    expect(markPrimitives({ ...m, maskRects: [] }, 'asbuilt').filter((p) => p.type === 'mask').length).toBe(1);
  });
});
