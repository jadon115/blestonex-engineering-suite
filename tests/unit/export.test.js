import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { sampleProject, assets, hasSample, openPdf, SAMPLE } from '../helpers/sample.js';
import { buildIssuePdf } from '../../src/export/issue.js';
import { validateProject, issueBlockers } from '../../src/core/model.js';
import { buildSnapIndex, snapPoint, segmentsFromOperatorList } from '../../src/core/snap.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const OUT = '/tmp/bes-out';
const run = hasSample ? describe : describe.skip;

run('client sample set (tests/fixtures/sample.local.json)', () => {
  let S;
  beforeAll(async () => { S = await sampleProject(); fs.mkdirSync(OUT, { recursive: true }); });

  it('reads title-block fields and the column grid', () => {
    const [p1, p2] = S.project.sheets;
    expect(p1.structure).toBe(SAMPLE.structure1);
    expect(p1.page).toBe(SAMPLE.page1);
    expect(p1.docNumber).toBe(SAMPLE.docNumber);
    expect(p1.title).toBe(SAMPLE.title);
    expect(p2.structure).toBe(SAMPLE.structure2);
    expect(p1.grid.labels.length).toBe(10);
  });

  it('project validates and has no blockers', () => {
    expect(validateProject(S.project).filter((e) => e.level === 'error')).toEqual([]);
    expect(issueBlockers(S.project, [S.project.sheets[0].id])).toEqual([]);
  });

  it('snaps exactly to line ends of the vector drawing', async () => {
    const page = await S.doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const segs = segmentsFromOperatorList(await page.getOperatorList(), pdfjs.OPS, undefined, vp.transform);
    expect(segs.length).toBeGreaterThan(500);
    const idx = buildSnapIndex(segs);
    // Every endpoint must be found again from a point 1.5 pt away.
    let checked = 0;
    for (const s of segs.slice(0, 400)) {
      const r = snapPoint(idx, { x: s.a.x + 1.0, y: s.a.y + 1.0 }, 3);
      expect(r.kind).toBe('end');
      // the snapped point must be a real endpoint (maybe of a neighbour), within the tolerance
      expect(Math.hypot(r.x - s.a.x, r.y - s.a.y)).toBeLessThanOrEqual(3);
      checked++;
    }
    expect(checked).toBe(400);
    // The bottom border line of the title block from the operator list probe: y = 589.606 - 7.9408
    const hit = snapPoint(idx, { x: 834, y: 581 }, 3);
    expect(hit.kind).toBe('end');
    expect(hit.x).toBeCloseTo(834.787, 2);
    expect(hit.y).toBeCloseTo(589.606 - 7.94083, 2);
  });

  for (const kind of ['redline', 'asbuilt']) {
    it(`builds the ${kind} PDF`, async () => {
      const ids = S.project.sheets.map((s) => s.id);
      const bytes = await buildIssuePdf({
        project: S.project, sheetIds: ids, kind,
        revision: { code: '0', date: '2026-12-19', by: 'NO', description: 'As-built after site survey.' },
        assets: assets({ [S.fileId]: S.bytes }),
      });
      const file = `${OUT}/${kind}.pdf`;
      fs.writeFileSync(file, bytes);
      const doc = await openPdf(bytes);
      expect(doc.numPages).toBe(3);
      const pg = await doc.getPage(1);
      expect(pg.view[2]).toBeCloseTo(836.22, 1);
      const text = execFileSync('pdftotext', ['-f', '1', '-l', '1', file, '-']).toString();
      expect(text).toContain(SAMPLE.keptText); // original vector text survives
      expect(text).toContain(kind === 'asbuilt' ? 'AS-BUILT' : 'REDLINE');
      expect(text).toContain('www.blestonex.com');
      expect(text).toContain(`${SAMPLE.structure1} / page ${SAMPLE.page1}`);
      if (kind === 'redline') expect(text).toContain('#1');
      expect(bytes.length).toBeLessThan(4_000_000);
      const raw = Buffer.from(bytes).toString('latin1');
      expect(raw).not.toMatch(/\/JavaScript|\/JS\s/);
    });
  }

  it('builds the corrected drawing alone', async () => {
    const ids = S.project.sheets.map((s) => s.id);
    const bytes = await buildIssuePdf({ project: S.project, sheetIds: ids, kind: 'corrected', revision: { code: '0', date: '2026-12-19', by: 'NO', description: 'x' }, assets: assets({ [S.fileId]: S.bytes }) });
    fs.writeFileSync(`${OUT}/corrected.pdf`, bytes);
    const pg = await (await openPdf(bytes)).getPage(1);
    expect(pg.view[2]).toBeCloseTo(836.22, 1);
    expect(pg.view[3]).toBeCloseTo(589.606, 1);
    const text = execFileSync('pdftotext', ['-f', '1', '-l', '1', `${OUT}/corrected.pdf`, '-']).toString();
    expect(text).toContain(SAMPLE.keptText);
    expect(text).toContain('SPARE');
    expect(text).not.toMatch(/AS-BUILT|www\.blestonex\.com|REVISIONS/);
    expect(Buffer.from(bytes).toString('latin1')).not.toMatch(/\/JavaScript|\/JS\s/);
  });

  it('A3 output scales up and keeps everything on the page', async () => {
    S.project.settings.outputSize = 'A3';
    const bytes = await buildIssuePdf({ project: S.project, sheetIds: [S.project.sheets[0].id], kind: 'asbuilt', revision: { code: '0', date: '2026-12-19', by: 'NO', description: 'x' }, assets: assets({ [S.fileId]: S.bytes }) });
    S.project.settings.outputSize = 'original';
    fs.writeFileSync(`${OUT}/asbuilt-A3.pdf`, bytes);
    const doc = await openPdf(bytes);
    const pg = await doc.getPage(1);
    expect(pg.view[2]).toBeCloseTo(1190.55, 1);
    expect(pg.view[3]).toBeCloseTo(841.89, 1);
  });

  it('survives a panel overflow (many changes, long text)', async () => {
    const P = structuredClone(S.project);
    const sh = P.sheets[0];
    for (let i = 3; i < 60; i++) P.changes.push({ id: `c${i}`, number: i, sheetId: sh.id, description: 'Long description '.repeat(8), revisionId: null });
    P.parties[0].name = 'A VERY LONG COMPANY NAME THAT WILL NOT FIT ON ONE LINE OF THE PANEL AT ALL';
    for (const kind of ['redline', 'asbuilt']) {
      const bytes = await buildIssuePdf({ project: P, sheetIds: [sh.id], kind, revision: { code: '0', date: '2026-12-19', by: 'NO', description: 'Ω µ ² ° ± – special characters' }, assets: assets({ [S.fileId]: S.bytes }) });
      fs.writeFileSync(`${OUT}/overflow-${kind}.pdf`, bytes);
      const text = execFileSync('pdftotext', [`${OUT}/overflow-${kind}.pdf`, '-']).toString();
      if (kind === 'redline') expect(text).toMatch(/more, see change register/);
      else expect(text).toContain('Ω µ ² ° ±');
    }
  });
});
