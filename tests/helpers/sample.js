// Builds a realistic test project on a real client drawing set.
// The set and what to expect from it are described in tests/fixtures/sample.local.json, which is
// never committed (client drawings are confidential). Without it these tests are skipped.
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createProject, createSet, createSheet, newId } from '../../src/core/model.js';
import { toSheetItems, guessPage, detectGrid, readFields } from '../../src/core/titleblock.js';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE_FILE = process.env.BES_SAMPLE_FIXTURE || path.join(ROOT, 'tests/fixtures/sample.local.json');
export const SAMPLE = fs.existsSync(FIXTURE_FILE) ? JSON.parse(fs.readFileSync(FIXTURE_FILE, 'utf8')) : null;
export const SAMPLE_PDF = process.env.BES_SAMPLE_PDF || SAMPLE?.pdf || '';
export const hasSample = !!SAMPLE && fs.existsSync(SAMPLE_PDF);

export function assets(fileBytes) {
  return {
    regularFont: fs.readFileSync(path.join(ROOT, 'public/assets/DejaVuSansCondensed.ttf')),
    boldFont: fs.readFileSync(path.join(ROOT, 'public/assets/DejaVuSansCondensed-Bold.ttf')),
    builtin: async (name) => fs.readFileSync(path.join(ROOT, 'public/assets', name)),
    file: async (id) => fileBytes[id],
  };
}

export async function openPdf(bytes) {
  return pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, enableScripting: false, verbosity: 0 }).promise;
}

/** Title-block template measured on the sample sheet (sheet points, y down). */
export const SAMPLE_TEMPLATE = SAMPLE?.template;

export async function sampleProject() {
  const bytes = fs.readFileSync(SAMPLE_PDF);
  const doc = await openPdf(bytes);
  const project = createProject({ number: 'BGS-TEST-001', name: 'Plant upgrade (test)', client: 'CONTRACTOR (test)', site: 'Test site' });
  project.meta.markedBy = 'NO';
  const fileId = 'file_sample';
  project.files.push({ id: fileId, name: path.basename(SAMPLE_PDF), mime: 'application/pdf', size: bytes.length, kind: 'pdf' });
  const set = createSet({ fileId, name: SAMPLE.docNumber });
  Object.assign(set, { docNumber: SAMPLE.docNumber, originalBy: SAMPLE.maker, originalRev: SAMPLE.makerRev, originalRevDate: SAMPLE.makerRevDate, template: SAMPLE_TEMPLATE });
  project.sets.push(set);
  for (let i = 0; i < 3; i++) {
    const page = await doc.getPage(i + 1);
    const [x0, y0, x1, y1] = page.view;
    const sh = createSheet({ setId: set.id, fileId, pageIndex: i, kind: 'vector', widthPt: x1 - x0, heightPt: y1 - y0 });
    const items = toSheetItems((await page.getTextContent()).items, y1 - y0, x0, y0);
    const f = readFields(items, SAMPLE_TEMPLATE);
    Object.assign(sh, { docNumber: f.docNumber || '', title: f.title || '', structure: f.structure || '', page: f.page || guessPage(items) });
    sh.grid = detectGrid(items, x1 - x0, y1 - y0);
    project.sheets.push(sh);
  }
  const sh = project.sheets[0];
  const ch1 = { id: newId('chg'), number: 1, sheetId: sh.id, description: '-W2 core colours corrected as found (WH/BN swapped at -X5:4/5).', status: 'verified', by: 'NO', date: '2026-12-19', revisionId: null };
  const ch2 = { id: newId('chg'), number: 2, sheetId: sh.id, description: 'Terminal -X5:12 added for spare 4-20 mA signal; -X5:11 RD core removed.', status: 'marked', by: 'NO', date: '2026-12-19', revisionId: null };
  project.changes.push(ch1, ch2);
  const mk = (tool, treatment, geom, extra = {}) => ({ id: newId('mk'), sheetId: sh.id, changeId: extra.changeId, tool, treatment, geom, ...extra });
  project.marks.push(
    mk('cloud', 'note', { x: 220, y: 300, w: 60, h: 40 }, { changeId: ch1.id }),
    mk('strike', 'delete', { p1: { x: 228, y: 316.5 }, p2: { x: 252, y: 316.5 } }, { changeId: ch1.id, maskHeight: 5 }),
    mk('text', 'add', { at: { x: 228, y: 312 } }, { changeId: ch1.id, text: 'BN       WH', size: 4.4 }),
    mk('cloud', 'note', { x: 560, y: 270, w: 70, h: 55 }, { changeId: ch2.id }),
    mk('crossout', 'delete', { x: 594, y: 311, w: 10, h: 10 }, { changeId: ch2.id }),
    mk('symbol', 'add', { symbolId: 'terminal', at: { x: 620, y: 290 }, scale: 1, rot: 0 }, { changeId: ch2.id, text: '12' }),
    mk('wire', 'add', { points: [{ x: 620, y: 296 }, { x: 620, y: 318 }] }, { changeId: ch2.id, text: 'SPARE' }),
    mk('callout', 'note', { anchor: { x: 622, y: 300 }, at: { x: 640, y: 262 } }, { changeId: ch2.id, text: 'Verify at next shutdown' }),
  );
  return { project, bytes, fileId, doc };
}
