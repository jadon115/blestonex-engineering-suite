// Importing drawings (PDF, JPG, PNG) into the open project.
import { app, commit, putFile, getFile, toast } from './state.js';
import { loadPdf, analysePage } from '../pdf/pdf.js';
import { createSet, createSheet } from '../core/model.js';
import { guessPage, detectGrid, readFields } from '../core/titleblock.js';

export const PAPER = {
  A4: [841.89, 595.28], A3: [1190.55, 841.89], A2: [1683.78, 1190.55], A1: [2383.94, 1683.78], A0: [3370.39, 2383.94],
};

/** Closest ISO A size name for a sheet (or '' if none within 3%). */
export function paperName(w, h) {
  const L = Math.max(w, h), S = Math.min(w, h);
  for (const [k, [a, b]] of Object.entries(PAPER)) if (Math.abs(L - a) / a < 0.03 && Math.abs(S - b) / b < 0.03) return k;
  return '';
}

function imageSize(bytes, mime) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const img = new Image();
    img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new Error('The image could not be read')); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/** Sheet size for an image: its long side becomes the long side of A3. */
export function imageSheetSize(w, h, paper = 'A3') {
  const [L, S] = PAPER[paper];
  return w >= h ? { widthPt: L, heightPt: (L * h) / w } : { widthPt: (L * w) / h, heightPt: L };
}

const MAX_BYTES = 300 * 1024 * 1024;

export async function importFiles(fileList, onProgress = () => {}) {
  const results = [];
  for (const file of fileList) {
    try {
      if (file.size > MAX_BYTES) throw new Error('File is larger than 300 MB');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
      const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
      if (!isPdf && !isPng && !isJpg) throw new Error('Only PDF, JPG and PNG files can be imported');
      const { id } = await putFile(bytes);
      if (app.project.files.some((f) => f.id === id)) {
        toast(`"${file.name}" is already in this project (same file), skipped.`, 'warn');
        results.push({ name: file.name, skipped: true });
        continue;
      }
      if (isPdf) results.push(await importPdf(file.name, id, bytes, onProgress));
      else results.push(await importImage(file.name, id, bytes, isPng ? 'image/png' : 'image/jpeg'));
    } catch (e) {
      const msg = /password/i.test(e?.message || '') ? 'The PDF is password-protected' : e.message;
      toast(`Could not import "${file.name}": ${msg}`, 'error', 9000);
      results.push({ name: file.name, error: msg });
    }
  }
  return results;
}

async function importPdf(name, fileId, bytes, onProgress) {
  const doc = await loadPdf(fileId, bytes);
  const set = createSet({ fileId, name: name.replace(/\.pdf$/i, '') });
  const sheets = [];
  let firstItems = null;
  for (let i = 0; i < doc.numPages; i++) {
    onProgress(`Reading page ${i + 1} of ${doc.numPages}`);
    const a = await analysePage(doc, i);
    const sh = createSheet({ setId: set.id, fileId, pageIndex: i, kind: a.kind, widthPt: a.widthPt, heightPt: a.heightPt });
    sh.page = guessPage(a.items);
    sh.grid = detectGrid(a.items, a.widthPt, a.heightPt);
    if (a.rotate) sh.rotated = a.rotate;
    if (!firstItems) firstItems = a.items;
    sheets.push(sh);
  }
  commit((p) => {
    p.files.push({ id: fileId, name, mime: 'application/pdf', size: bytes.length, kind: 'pdf' });
    p.sets.push(set);
    p.sheets.push(...sheets);
  });
  if (!app.ui.sheetId && sheets[0]) app.ui = { ...app.ui, sheetId: sheets[0].id };
  const vec = sheets.filter((s) => s.kind === 'vector').length;
  toast(`Imported ${name}: ${sheets.length} page(s), ${vec} vector, ${sheets.length - vec} scanned.`, 'ok');
  return { name, setId: set.id, pages: sheets.length };
}

async function importImage(name, fileId, bytes, mime) {
  const { w, h } = await imageSize(bytes, mime);
  const size = imageSheetSize(w, h);
  const set = createSet({ fileId, name: name.replace(/\.(png|jpe?g)$/i, '') });
  const sh = createSheet({ setId: set.id, fileId, pageIndex: 0, kind: 'raster', ...size });
  sh.pixel = { w, h };
  commit((p) => {
    p.files.push({ id: fileId, name, mime, size: bytes.length, kind: 'image' });
    p.sets.push(set);
    p.sheets.push(sh);
  });
  if (!app.ui.sheetId) app.ui = { ...app.ui, sheetId: sh.id };
  toast(`Imported photo/scan ${name}. Straighten it in Sheets if it was taken at an angle.`, 'ok');
  return { name, setId: set.id, pages: 1 };
}

/** Apply a set's title-block template to all its PDF sheets. */
export async function applyTemplate(setId) {
  const set = app.project.sets.find((s) => s.id === setId);
  if (!set?.template) return;
  const file = app.project.files.find((f) => f.id === set.fileId);
  if (file?.kind !== 'pdf') return;
  const doc = await loadPdf(file.id, await getFile(file.id));
  const sheets = app.project.sheets.filter((s) => s.setId === setId);
  const updates = {};
  for (const sh of sheets) {
    const a = await analysePage(doc, sh.pageIndex);
    const f = readFields(a.items, set.template);
    updates[sh.id] = { ...f, page: f.page || sh.page || guessPage(a.items) };
  }
  commit((p) => {
    for (const sh of p.sheets) if (updates[sh.id]) Object.assign(sh, updates[sh.id]);
    const s = p.sets.find((x) => x.id === setId);
    const first = updates[sheets[0]?.id];
    if (s && first?.docNumber && !s.docNumber) s.docNumber = first.docNumber;
  });
  toast(`Title block read on ${sheets.length} page(s). Check the table for any page that differs.`, 'ok');
}

export function addBlankSheet(paper = 'A3', landscape = true) {
  const [L, S] = PAPER[paper];
  const set = createSet({ fileId: null, name: `New drawing (${paper})` });
  const sh = createSheet({ setId: set.id, fileId: null, pageIndex: 0, kind: 'blank', widthPt: landscape ? L : S, heightPt: landscape ? S : L });
  sh.pageMode = 'new';
  sh.page = '1';
  commit((p) => { p.sets.push(set); p.sheets.push(sh); });
  app.ui = { ...app.ui, sheetId: sh.id };
}
