// The corrected drawing alone (no side panel), and client pages that are stored rotated or cropped.
// Made-up drawings only, so this runs everywhere.
import { describe, it, expect } from 'vitest';
import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { buildIssuePdf, layoutFor, projectAtRevision } from '../../src/export/issue.js';
import { createProject, createSet, createSheet } from '../../src/core/model.js';
import { sheetPrimitives } from '../../src/core/marks.js';
import { assets, openPdf } from '../helpers/sample.js';

const REV = { code: '0', date: '2026-12-26', by: 'NO', description: 'As-built update' };

async function client({ rotate = 0, crop = false } = {}) {
  const src = await PDFDocument.create();
  const page = src.addPage([600, 800]);
  page.drawText('KEEP', { x: 150, y: 650, size: 10 });
  if (rotate) page.setRotation(degrees(rotate));
  if (crop) page.setCropBox(100, 50, 400, 700);
  const bytes = await src.save();
  const [vw, vh] = crop ? [400, 700] : [600, 800];
  const [w, h] = rotate % 180 ? [vh, vw] : [vw, vh];
  const project = createProject({ number: 'T', client: 'CLIENT' });
  project.files.push({ id: 'f', name: 'f.pdf', kind: 'pdf' });
  const set = createSet({ fileId: 'f', name: 'f' });
  project.sets.push(set);
  const sheet = createSheet({ setId: set.id, fileId: 'f', pageIndex: 0, kind: 'vector', widthPt: w, heightPt: h });
  project.sheets.push(sheet);
  project.changes.push({ id: 'c1', number: 1, sheetId: sheet.id, description: 'x', revisionId: null });
  project.marks.push(
    { id: 'm1', sheetId: sheet.id, changeId: 'c1', tool: 'cloud', treatment: 'note', geom: { x: 180, y: 180, w: 90, h: 40 } },
    { id: 'm2', sheetId: sheet.id, changeId: 'c1', tool: 'text', treatment: 'add', geom: { at: { x: 200, y: 200 } }, text: 'FIXED', size: 8 },
  );
  return { bytes, project, sheet };
}
const build = ({ project, sheet, bytes }, kind) => buildIssuePdf({ project, sheetIds: [sheet.id], kind, revision: REV, assets: assets({ f: bytes }) });
async function read(bytes) {
  const page = await (await openPdf(bytes)).getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const items = (await page.getTextContent()).items.filter((i) => i.str.trim());
  // position as seen on screen, and text direction
  const at = (str) => { const i = items.find((x) => x.str === str); const t = i.transform; const [x, y] = vp.convertToViewportPoint(t[4], t[5]); const [x2, y2] = vp.convertToViewportPoint(t[4] + t[0], t[5] + t[1]); return { x, y, dx: x2 - x, dy: y2 - y }; };
  return { w: vp.width, h: vp.height, text: items.map((i) => i.str), at };
}

describe('corrected drawing alone', () => {
  it('is the drawing at its original size with the correction and nothing else', async () => {
    const c = await client();
    c.project.settings.keepCloudsOnAsBuilt = true;
    const out = await read(await build(c, 'corrected'));
    expect([out.w, out.h]).toEqual([600, 800]);
    expect(out.text.sort()).toEqual(['FIXED', 'KEEP']); // no panel text, no revision triangle
    expect(out.at('KEEP').x).toBeCloseTo(150, 2);
    expect(out.at('KEEP').y).toBeCloseTo(150, 2);
    expect(out.at('FIXED').x).toBeCloseTo(200, 2);
    expect(out.at('FIXED').y).toBeCloseTo(200, 2);
    const tools = sheetPrimitives(c.project, c.sheet, 'asbuilt', { pendingRevisionCode: '0', showDeltas: false });
    expect(tools.map((p) => p.type)).toEqual(['text']);
  });

  it('leaves the as-built with its panel', async () => {
    const out = await read(await build(await client(), 'asbuilt'));
    expect(out.text).toContain('AS-BUILT');
    expect(layoutFor({ widthPt: 600, heightPt: 800 }, 'original').s).toBeLessThan(1);
  });

  it('fills A3 and stays centred', () => {
    const L = layoutFor({ widthPt: 836.22, heightPt: 589.6 }, 'A3', false);
    expect(Math.max(L.ow / L.W, L.oh / L.H)).toBeCloseTo(1, 6);
    expect(L.ox * 2 + L.ow).toBeCloseTo(L.W, 6);
    expect(L.oy * 2 + L.oh).toBeCloseTo(L.H, 6);
  });

  it('refuses when the sheets were removed from the project', async () => {
    const c = await client();
    c.sheet.id = 'gone';
    await expect(buildIssuePdf({ project: c.project, sheetIds: ['x'], kind: 'corrected', revision: REV, assets: assets({ f: c.bytes }) })).rejects.toThrow(/None of these sheets/);
  });

  it('remakes an older revision without later corrections', () => {
    const project = {
      revisions: [{ id: 'r0' }, { id: 'r1' }],
      changes: [{ id: 'a', revisionId: 'r0' }, { id: 'b', revisionId: 'r1' }, { id: 'c', revisionId: null }],
      marks: [{ id: 1, changeId: 'a' }, { id: 2, changeId: 'b' }, { id: 3, changeId: 'c' }, { id: 4, changeId: null }],
    };
    expect(projectAtRevision(project, 'r0').marks.map((m) => m.id)).toEqual([1]);
    expect(projectAtRevision(project, 'r1').marks.map((m) => m.id)).toEqual([1, 2]);
  });
});

describe('client pages stored rotated or cropped', () => {
  for (const rotate of [0, 90, 180, 270]) for (const crop of [false, true]) {
    it(`rotate ${rotate}${crop ? ', cropped' : ''}: issued exactly as the client's viewer shows it`, async () => {
      const c = await client({ rotate, crop });
      const src = await read(c.bytes), out = await read(await build(c, 'corrected'));
      expect(out.w).toBeCloseTo(src.w, 3);
      expect(out.h).toBeCloseTo(src.h, 3);
      for (const k of ['x', 'y', 'dx', 'dy']) expect(out.at('KEEP')[k]).toBeCloseTo(src.at('KEEP')[k], 2);
      expect(out.at('FIXED').x).toBeCloseTo(200, 2);
      expect(out.at('FIXED').y).toBeCloseTo(200, 2);
    });
  }
});
