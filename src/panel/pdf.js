// Panel Designer PDF output: the drawing set (vector, same primitives as the screen) and the priced BOQ.
// Runs in the browser and in Node tests: bytes in, bytes out.
import { PDFDocument } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { drawPrims, loadLogo, placeVisual } from '../export/issue.js';
import { formatNGN, isNum } from '../library/pricing.js';
import { formatDate } from '../core/model.js';
import { frameOf, fitText, textWidth } from './sheets.js';

const MM = 72 / 25.4;

async function startDoc(assets, party) {
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const fonts = {
    regular: await out.embedFont(assets.regularFont, { subset: true }),
    bold: await out.embedFont(assets.boldFont, { subset: true }),
  };
  const logo = await loadLogo(out, party, assets);
  return { out, fonts, logo };
}

function drawSheet(out, fonts, logo, sheet) {
  const W = sheet.W * MM, H = sheet.H * MM;
  const page = out.addPage([W, H]);
  const L = { s: MM, ox: 0, oy: 0, oh: H };
  drawPrims(page, sheet.prims.filter((p) => p.type !== 'logo'), L, fonts);
  for (const p of sheet.prims.filter((q) => q.type === 'logo')) {
    if (!logo) continue;
    const k = Math.min(p.w / logo.width, p.h / logo.height);
    const w = logo.width * k, h = logo.height * k;
    const x = p.x + (p.w - w) / 2, yTop = p.y + (p.h - h) / 2;
    placeVisual(page, logo, { x: x * MM, y: H - (yTop + h) * MM, width: w * MM, height: h * MM });
  }
  return page;
}

/** The drawing set: every sheet from buildPanelSheets(). */
export async function buildPanelPdf({ sheets, party, assets, title }) {
  const { out, fonts, logo } = await startDoc(assets, party);
  for (const sh of sheets) drawSheet(out, fonts, logo, sh);
  out.setTitle(title || 'Panel drawings');
  out.setProducer('Blestonex Engineering Suite');
  out.setCreator('Blestonex Engineering Suite');
  return out.save();
}

/** BOQ rows as plain cells (also used for CSV). */
export function boqTable(boq) {
  return boq.lines.map((l, i) => [
    String(i + 1), [l.manufacturer, l.partNumber].filter(Boolean).join(' '), l.description || '', isNum(l.qty) ? String(l.qty) : '', l.unit || '',
    isNum(l.unitPrice) ? formatNGN(l.unitPrice) : 'no price', isNum(l.ext) ? formatNGN(l.ext) : '', l.sources.slice(0, 4).join(', ') + (l.sources.length > 4 ? ` +${l.sources.length - 4}` : ''),
  ]);
}

/** The priced BOQ as its own PDF (kept apart from the drawings, which never show prices). */
export async function buildBoqPdf({ project, panel, boq, party, assets, docNumber, revision }) {
  const { out, fonts, logo } = await startDoc(assets, party);
  const F = frameOf('A4');
  const cols = [{ label: '#', w: 4 }, { label: 'Part', w: 22 }, { label: 'Description', w: 44 }, { label: 'Qty', w: 7, r: true }, { label: 'Unit', w: 6 }, { label: 'Unit price', w: 14, r: true }, { label: 'Amount', w: 15, r: true }, { label: 'Used by', w: 20 }];
  const rows = boqTable(boq);
  const per = 26;
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const primary = party?.colours?.primary || '#006633';
  for (let pg = 0; pg < pages; pg++) {
    const prims = [];
    const T = (x, y, t, size, extra = {}) => prims.push({ type: 'text', x, y, text: String(t ?? ''), size, color: '#111', anchor: 'start', bold: false, ...extra });
    const Ln = (x1, y1, x2, y2, w = 0.2, c = '#111') => prims.push({ type: 'path', d: `M ${x1} ${y1} L ${x2} ${y2}`, stroke: c, width: w });
    prims.push({ type: 'logo', x: F.x0 + 2, y: F.y0 + 2, w: 24, h: 18 });
    T(F.x0 + 30, F.y0 + 8, party?.name || '', 3.4, { bold: true, color: primary });
    T(F.x0 + 30, F.y0 + 12.5, [party?.regLine, party?.website].filter(Boolean).join('   '), 2.4, { color: '#666' });
    T(F.x0 + 30, F.y0 + 19, `Bill of quantities: ${panel.type === 'board' ? 'board' : 'panel'} ${panel.tag}${panel.name ? ` ${panel.name}` : ''}`, 3.6, { bold: true });
    T(F.x1 - 2, F.y0 + 8, `${docNumber}-BOQ   Rev ${revision?.code || '-'}`, 2.6, { anchor: 'end', bold: true });
    T(F.x1 - 2, F.y0 + 12.5, `${formatDate(revision?.date || '')}   page ${pg + 1} / ${pages}`, 2.4, { anchor: 'end', color: '#666' });
    T(F.x1 - 2, F.y0 + 17, `Client: ${project.meta.client || ''}   Project: ${project.meta.name || ''}`, 2.2, { anchor: 'end', color: '#666', maxW: 140 });
    Ln(F.x0, F.y0 + 23, F.x1, F.y0 + 23, 0.5, primary);
    const width = F.x1 - F.x0 - 4, tot = cols.reduce((s, c) => s + c.w, 0);
    const ws = cols.map((c) => (c.w / tot) * width);
    let y = F.y0 + 30;
    const row = (cells, head) => {
      let x = F.x0 + 2;
      if (head) prims.push({ type: 'path', d: `M ${x} ${y - 4} L ${x + width} ${y - 4} L ${x + width} ${y + 1.6} L ${x} ${y + 1.6} Z`, fill: '#e8efe9', stroke: 'none', width: 0 });
      cells.forEach((c, i) => {
        const s = head ? 2.2 : 2.3;
        const t = fitText(c, s, ws[i] - 1.6);
        if (cols[i].r) T(x + ws[i] - 0.8, y, t, s, { anchor: 'end', bold: head }); else T(x + 0.8, y, t, s, { bold: head, color: c === 'no price' ? '#b00020' : '#111' });
        x += ws[i];
      });
      Ln(F.x0 + 2, y + 1.6, F.x0 + 2 + width, y + 1.6, head ? 0.3 : 0.1, head ? '#111' : '#bbb');
      y += 6;
    };
    row(cols.map((c) => c.label), true);
    for (const r of rows.slice(pg * per, (pg + 1) * per)) row(r, false);
    if (pg === pages - 1) {
      y += 3;
      const endAmount = F.x0 + 2 + ws.slice(0, 7).reduce((s2, v) => s2 + v, 0) - 0.8;
      T(endAmount - ws[6], y, `TOTAL (${boq.currency})`, 2.8, { anchor: 'end', bold: true });
      T(endAmount, y, formatNGN(boq.total), 3.0, { anchor: 'end', bold: true });
      y += 9;
      const notes = [];
      if (boq.unpriced) notes.push(`${boq.unpriced} line(s) have no price and are NOT in the total.`);
      if (boq.notCopied) notes.push(`${boq.notCopied} line(s) are priced from the live library, not from the project's copy.`);
      notes.push('Prices in NGN from the Blestonex Engineering Suite library; landed cost includes freight, duty and clearing as entered.');
      for (const n of notes) { T(F.x0 + 2, y, n, 2.2, { color: n.includes('NOT') ? '#b00020' : '#666', maxW: width }); y += 4; }
    }
    drawSheet(out, fonts, logo, { W: F.W, H: F.H, prims });
  }
  out.setTitle(`BOQ ${panel.tag}`);
  out.setProducer('Blestonex Engineering Suite');
  out.setCreator('Blestonex Engineering Suite');
  return out.save();
}

export { textWidth };
