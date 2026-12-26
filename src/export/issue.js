// Builds the redline PDF and the as-built reissue with pdf-lib.
// Runs in the browser and in Node (tests), so it takes bytes in and gives bytes out.
import { PDFDocument, rgb, degrees } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { sheetPrimitives, RED } from '../core/marks.js';
import { formatDate, sheetRevisionRows, locationOf } from '../core/model.js';
import { markCentre } from '../core/marks.js';

const A3 = [1190.55, 841.89];

export function hexToRgb(hex) {
  const h = (hex || '#000000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const GREY = rgb(0.42, 0.42, 0.42);
const LIGHT = rgb(0.8, 0.8, 0.8);
const INKC = rgb(0.1, 0.1, 0.1);
const WHITE = rgb(1, 1, 1);
const REDC = hexToRgb(RED);

/** Output page size and placement of the original for a sheet. Without the side panel the drawing fills the page. */
export function layoutFor(sheet, outputSize, withPanel = true) {
  const landscape = sheet.widthPt >= sheet.heightPt;
  const [W, H] = outputSize === 'A3' ? (landscape ? A3 : [A3[1], A3[0]]) : [sheet.widthPt, sheet.heightPt];
  if (!withPanel) {
    const s = Math.min(W / sheet.widthPt, H / sheet.heightPt);
    const ow = sheet.widthPt * s, oh = sheet.heightPt * s;
    return { W, H, s, ox: (W - ow) / 2, oy: (H - oh) / 2, ow, oh, panel: null, k: 1 };
  }
  const k = W / 836.22; // design scale: the layout was tuned on a 295 mm wide sheet
  const m = 6 * Math.min(k, 1.6);
  const panelW = Math.max(96, W * 0.12);
  const s = Math.min((W - panelW - 3 * m) / sheet.widthPt, (H - 2 * m) / sheet.heightPt);
  const ow = sheet.widthPt * s, oh = sheet.heightPt * s;
  return { W, H, s, ox: m, oy: (H - oh) / 2, ow, oh, panel: { x0: m + ow + m, x1: W - m, y0: m, y1: H - m }, k: Math.min(panelW / 100, 1.7) };
}

function wrap(text, font, size, maxW) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  const push = (w) => {
    // hard-break a single word that is wider than the box
    let rest = w;
    while (font.widthOfTextAtSize(rest, size) > maxW && rest.length > 1) {
      let n = rest.length - 1;
      while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > maxW) n--;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    return rest;
  };
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) <= maxW) cur = t;
    else { if (cur) lines.push(cur); cur = push(w); }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

export async function loadLogo(out, party, assets) {
  const logo = party?.logo;
  if (!logo) return null;
  try {
    if (logo.kind === 'builtin-pdf' || logo.kind === 'pdf') {
      const bytes = logo.kind === 'builtin-pdf' ? await assets.builtin(logo.asset) : await assets.file(logo.fileId);
      const doc = await PDFDocument.load(bytes);
      const [emb] = await out.embedPages([doc.getPage(0)], logo.crop ? [logo.crop] : undefined);
      return { kind: 'page', obj: emb, width: emb.width, height: emb.height };
    }
    if (logo.kind === 'png' || logo.kind === 'jpg') {
      const img = logo.kind === 'png' ? await out.embedPng(await assets.file(logo.fileId)) : await out.embedJpg(await assets.file(logo.fileId));
      return { kind: 'image', obj: img, width: img.width, height: img.height };
    }
  } catch (e) {
    console.warn('Logo could not be embedded', e);
  }
  return null;
}

export function placeVisual(page, v, box) {
  if (v.kind === 'page') page.drawPage(v.obj, box);
  else page.drawImage(v.obj, box);
}

/** Draws primitives (sheet coordinates) onto a page at placement L. */
export function drawPrims(page, prims, L, fonts) {
  const s = L.s, baseX = L.ox, baseY = L.oy + L.oh;
  for (const p of prims) {
    if (p.type === 'mask') {
      page.drawSvgPath(p.d, { x: baseX, y: baseY, scale: s, color: WHITE, borderWidth: 0 });
    } else if (p.type === 'path') {
      const opts = { x: baseX, y: baseY, scale: s };
      if (p.fill) opts.color = hexToRgb(p.fill);
      if (p.stroke && p.width) { opts.borderColor = hexToRgb(p.stroke); opts.borderWidth = p.width * s; }
      else opts.borderWidth = 0;
      if (p.dash) opts.borderDashArray = p.dash.map((v) => v * s);
      if (!p.fill && !(p.stroke && p.width)) continue;
      page.drawSvgPath(p.d, opts);
    } else if (p.type === 'text') {
      if (!p.text) continue;
      const font = p.bold ? fonts.bold : fonts.regular;
      let size = p.size * s;
      let w = font.widthOfTextAtSize(p.text, size);
      if (p.maxW && w > p.maxW * s) { size *= (p.maxW * s) / w; w = p.maxW * s; } // shrink to fit its box
      let x = baseX + p.x * s, y = baseY - p.y * s;
      const shift = p.anchor === 'middle' ? w / 2 : p.anchor === 'end' ? w : 0;
      if (p.rot === 90) { // reads bottom to top, rotated about its anchor point
        page.drawText(p.text, { x, y: y - shift, size, font, color: hexToRgb(p.color), rotate: degrees(90) });
        continue;
      }
      x -= shift;
      page.drawText(p.text, { x, y, size, font, color: hexToRgb(p.color) });
    }
  }
}

/** A vertical side panel with a text cursor. */
class Panel {
  constructor(page, box, fonts, k) {
    Object.assign(this, { page, box, fonts, k });
    this.pad = 4 * k;
    this.tw = box.x1 - box.x0 - 2 * this.pad;
    this.y = box.y1;
    this.pw = box.x1 - box.x0;
  }
  text(t, size, { bold = false, color = INKC, align = 'left' } = {}) {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    size *= this.k;
    for (const line of wrap(t, font, size, this.tw)) {
      const w = font.widthOfTextAtSize(line, size);
      const x = align === 'center' ? this.box.x0 + (this.pw - w) / 2 : this.box.x0 + this.pad;
      this.y -= size * 1.25;
      this.page.drawText(line, { x, y: this.y, size, font, color });
    }
  }
  heightOf(t, size, bold = false) {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    return wrap(t, font, size * this.k, this.tw).length * size * this.k * 1.25;
  }
  gap(v) { this.y -= v * this.k; }
  rule(color, w = 0.6) {
    this.y -= 3 * this.k;
    this.page.drawLine({ start: { x: this.box.x0, y: this.y }, end: { x: this.box.x1, y: this.y }, thickness: w, color });
  }
  band(label, fill, color) {
    const h = 13 * this.k, size = 7 * this.k;
    this.page.drawRectangle({ x: this.box.x0, y: this.y - h, width: this.pw, height: h, color: fill });
    const w = this.fonts.bold.widthOfTextAtSize(label, size);
    const fitted = w > this.pw - 4 ? size * (this.pw - 4) / w : size;
    const w2 = this.fonts.bold.widthOfTextAtSize(label, fitted);
    this.page.drawText(label, { x: this.box.x0 + (this.pw - w2) / 2, y: this.y - h + (h - fitted * 0.7) / 2, size: fitted, font: this.fonts.bold, color });
    this.y -= h;
  }
  field(label, value, size = 5.6) {
    if (!value) return;
    this.gap(2);
    this.text(label, 4.2, { color: GREY });
    this.text(value, size, { bold: true });
  }
}

function drawHeader(P, party, logo, primary) {
  P.page.drawRectangle({ x: P.box.x0, y: P.box.y0, width: P.pw, height: P.box.y1 - P.box.y0, borderColor: primary, borderWidth: 0.9 });
  P.gap(6);
  if (logo) {
    const ratio = logo.height / logo.width;
    const lw = Math.min(44 * P.k, P.pw - 2 * P.pad), lh = lw * ratio;
    const x = P.box.x0 + (P.pw - lw) / 2;
    placeVisual(P.page, logo, { x, y: P.y - lh, width: lw, height: lh });
    P.y -= lh + 2 * P.k;
  }
  P.text(party?.name || '', 5.4, { bold: true, color: primary, align: 'center' });
  if (party?.regLine) P.text(party.regLine, 4.6, { color: GREY, align: 'center' });
  if (party?.website) P.text(party.website, 4.6, { color: GREY, align: 'center' });
  P.gap(4);
}

function drawAsBuiltPanel(P, ctx) {
  const { project, sheet, set, party, logo, rows } = ctx;
  const primary = hexToRgb(party?.colours?.primary || '#006633');
  const accent = party?.colours?.accent ? hexToRgb(party.colours.accent) : null;
  drawHeader(P, party, logo, primary);
  if (accent) P.band('AS-BUILT', accent, primary); else P.band('AS-BUILT', primary, WHITE);
  P.field('UPDATED FOR', project.meta.client);
  P.field('PROJECT', project.meta.name);
  P.rule(accent || primary);
  P.field('ORIGINAL DRAWING', (set?.docNumber || sheet.docNumber || '').replace(/_/g, '_ '), 5);
  P.field('ORIGINAL BY', set?.originalBy, 5);
  P.field('SHEET', sheetLabel(sheet));
  P.gap(4);
  P.band('REVISIONS', primary, WHITE);
  const footerH = 16 * P.k;
  const list = [...rows].reverse(); // newest first
  let shown = 0;
  for (const r of list) {
    const need = 3 * P.k + 5.4 * P.k * 1.25 + P.heightOf(r.description, 4.8) + 4 * P.k;
    if (P.y - need < P.box.y0 + footerH + 8 * P.k) break;
    P.gap(3);
    const size = 5.4 * P.k;
    P.y -= size * 1.25;
    P.page.drawText(String(r.code), { x: P.box.x0 + P.pad, y: P.y, size, font: P.fonts.bold, color: INKC });
    P.page.drawText(formatDate(r.date), { x: P.box.x0 + P.pad + 12 * P.k, y: P.y, size, font: P.fonts.regular, color: INKC });
    const by = String(r.by || '');
    const byFit = wrap(by, P.fonts.bold, size, P.tw * 0.4)[0];
    P.page.drawText(byFit, { x: P.box.x1 - P.pad - P.fonts.bold.widthOfTextAtSize(byFit, size), y: P.y, size, font: P.fonts.bold, color: INKC });
    P.text(r.description, 4.8, { color: GREY });
    P.rule(LIGHT, 0.4);
    shown++;
  }
  if (shown < list.length) P.text(`${list.length - shown} earlier revision(s) not shown`, 4.4, { color: GREY });
  P.y = P.box.y0 + footerH;
  P.page.drawLine({ start: { x: P.box.x0, y: P.y }, end: { x: P.box.x1, y: P.y }, thickness: 0.6, color: accent || primary });
  P.text('Changes are marked with revision delta symbols.', 4.2, { color: GREY });
}

function drawRedlinePanel(P, ctx) {
  const { project, sheet, set, party, logo, changes, revision } = ctx;
  const primary = hexToRgb(party?.colours?.primary || '#006633');
  drawHeader(P, party, logo, primary);
  P.band('REDLINE \u2013 FOR AS-BUILT', REDC, WHITE);
  P.field('MARKED BY', revision.by);
  P.field('DATE', formatDate(revision.date));
  P.field('PROJECT', project.meta.name);
  P.rule(REDC);
  P.field('ORIGINAL DRAWING', (set?.docNumber || sheet.docNumber || '').replace(/_/g, '_ '), 5);
  P.field('SHEET', sheetLabel(sheet));
  P.gap(4);
  P.band('CHANGES ON THIS SHEET', REDC, WHITE);
  const legendH = 44 * P.k;
  let shown = 0;
  for (const c of changes) {
    const head = `#${c.number}  ${c.location}`;
    const need = 3 * P.k + P.heightOf(head, 5.2, true) + P.heightOf(c.description || '', 4.8) + 4 * P.k;
    if (P.y - need < P.box.y0 + legendH + 8 * P.k) break;
    P.gap(3);
    P.text(head, 5.2, { bold: true, color: REDC });
    P.text(c.description || '(no description)', 4.8, { color: INKC });
    P.rule(LIGHT, 0.4);
    shown++;
  }
  if (shown < changes.length) P.text(`+${changes.length - shown} more, see change register`, 4.4, { color: GREY });
  P.y = P.box.y0 + legendH;
  P.page.drawLine({ start: { x: P.box.x0, y: P.y }, end: { x: P.box.x1, y: P.y }, thickness: 0.6, color: REDC });
  P.text('LEGEND', 4.4, { bold: true, color: GREY });
  P.text('Red cloud: area changed', 4.2, { color: INKC });
  P.text('Red line, text, symbol: add', 4.2, { color: INKC });
  P.text('Red strike or cross: remove', 4.2, { color: INKC });
  P.text('Triangle: revision delta', 4.2, { color: INKC });
}

export function sheetLabel(sheet) {
  const st = (sheet.structure || '').replace(/\s+/g, '');
  if (st && sheet.page) return `${st} / page ${sheet.page}`;
  if (sheet.page) return `Page ${sheet.page}`;
  return st || `PDF page ${sheet.pageIndex + 1}`;
}

/** Party title block for re-branded or new pages, drawn inside rect r (sheet coordinates). */
function drawPartyTitleBlock(page, L, r, ctx, fonts) {
  const { party, logo, sheet, set, revision } = ctx;
  const primary = hexToRgb(party?.colours?.primary || '#006633');
  const X = (x) => L.ox + x * L.s, Y = (y) => L.oy + L.oh - y * L.s;
  const x0 = X(r.x), y0 = Y(r.y + r.h), w = r.w * L.s, h = r.h * L.s;
  page.drawRectangle({ x: x0, y: y0, width: w, height: h, color: WHITE, borderColor: primary, borderWidth: 0.8 });
  const pad = Math.min(4, h * 0.08);
  let lx = x0 + pad;
  if (logo) {
    const lh = h - 2 * pad, lw = lh * (logo.width / logo.height);
    placeVisual(page, logo, { x: lx, y: y0 + pad, width: lw, height: lh });
    lx += lw + pad * 2;
  }
  const size = Math.max(3.5, Math.min(7, h / 6));
  const colW = (x0 + w - lx - pad) / 2;
  const lines1 = [party?.name || '', [party?.regLine, party?.website].filter(Boolean).join('  ')];
  const lines2 = [sheet.title || '', `DWG ${set?.docNumber || sheet.docNumber || ''}`, `${sheetLabel(sheet)}   REV ${revision.code}`];
  let y = y0 + h - pad - size;
  for (const [i, t] of lines1.entries()) {
    const f = i === 0 ? fonts.bold : fonts.regular;
    const line = wrap(t, f, size, colW)[0];
    page.drawText(line, { x: lx, y, size, font: f, color: i === 0 ? primary : GREY });
    y -= size * 1.3;
  }
  y = y0 + h - pad - size;
  for (const [i, t] of lines2.entries()) {
    const f = i === 0 ? fonts.bold : fonts.regular;
    const line = wrap(t, f, size, colW)[0];
    page.drawText(line, { x: lx + colW + pad, y, size, font: f, color: INKC });
    y -= size * 1.3;
  }
}

/**
 * What a viewer shows of a source page: its visible (crop) box, and the matrix that turns it upright.
 * The matrix keeps the box's own width and height, so the caller can stretch it to the sheet size as usual.
 */
export function shownArea(page) {
  const m = page.getMediaBox(), c = page.getCropBox();
  let left = Math.max(m.x, c.x), bottom = Math.max(m.y, c.y);
  let right = Math.min(m.x + m.width, c.x + c.width), top = Math.min(m.y + m.height, c.y + c.height);
  if (right <= left || top <= bottom) { left = m.x; bottom = m.y; right = m.x + m.width; top = m.y + m.height; }
  const w = right - left, h = top - bottom;
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const matrix = {
    90: [0, -h / w, w / h, 0, (-bottom * w) / h, h + (left * h) / w],
    180: [-1, 0, 0, -1, right, top],
    270: [0, h / w, -w / h, 0, (top * w) / h, (-left * h) / w],
  }[angle] || [1, 0, 0, 1, -left, -bottom];
  return { box: { left, bottom, right, top }, matrix };
}

/** The project as it stood when revision revId was issued: later changes and their marks left out. */
export function projectAtRevision(project, revId) {
  const upTo = new Set(project.revisions.slice(0, project.revisions.findIndex((r) => r.id === revId) + 1).map((r) => r.id));
  const changes = project.changes.filter((c) => upTo.has(c.revisionId));
  const ids = new Set(changes.map((c) => c.id));
  return { ...project, changes, marks: project.marks.filter((m) => ids.has(m.changeId)) };
}

/**
 * Issue a set of sheets.
 * kind 'corrected' is the as-built drawing alone, full size: no side panel, revision deltas or clouds.
 * opts: {project, sheetIds, kind:'redline'|'asbuilt'|'corrected', revision:{code,date,by,description}, assets}
 * assets: {regularFont, boldFont: bytes; builtin(name)->bytes; file(fileId)->bytes}
 */
export async function buildIssuePdf({ project, sheetIds, kind, revision, assets }) {
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const fonts = {
    regular: await out.embedFont(assets.regularFont, { subset: true }),
    bold: await out.embedFont(assets.boldFont, { subset: true }),
  };
  const party = project.parties.find((p) => p.id === project.meta.issuingPartyId) || project.parties[0];
  const logo = await loadLogo(out, party, assets);
  const sheets = sheetIds.map((id) => project.sheets.find((s) => s.id === id)).filter(Boolean);
  if (!sheets.length) throw new Error('None of these sheets are in the project any more');
  const corrected = kind === 'corrected';

  // Embed original pages per file in one call, so shared resources are copied once.
  const embedded = new Map(); // sheetId -> embedded page or image
  const byFile = new Map();
  for (const sh of sheets) if (sh.kind !== 'blank') {
    if (!byFile.has(sh.fileId)) byFile.set(sh.fileId, []);
    byFile.get(sh.fileId).push(sh);
  }
  for (const [fileId, list] of byFile) {
    const file = project.files.find((f) => f.id === fileId);
    const bytes = await assets.file(fileId);
    if (file?.kind === 'pdf') {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
      const pages = list.map((sh) => src.getPage(sh.pageIndex));
      const areas = pages.map(shownArea);
      const embs = await out.embedPages(pages, areas.map((a) => a.box), areas.map((a) => a.matrix));
      list.forEach((sh, i) => embedded.set(sh.id, { kind: 'page', obj: embs[i] }));
    } else {
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
      const img = isPng ? await out.embedPng(bytes) : await out.embedJpg(bytes);
      list.forEach((sh) => embedded.set(sh.id, { kind: 'image', obj: img }));
    }
  }

  for (const sh of sheets) {
    const L = layoutFor(sh, project.settings.outputSize, !corrected);
    const page = out.addPage([L.W, L.H]);
    const set = project.sets.find((s) => s.id === sh.setId);
    const emb = embedded.get(sh.id);
    if (emb) placeVisual(page, emb, { x: L.ox, y: L.oy, width: L.ow, height: L.oh });
    // thin frame around the original so the reduced sheet reads as a sheet
    if (!corrected) page.drawRectangle({ x: L.ox, y: L.oy, width: L.ow, height: L.oh, borderColor: LIGHT, borderWidth: 0.4 });

    const mode = kind === 'redline' ? 'redline' : 'asbuilt';
    const prims = sheetPrimitives(project, sh, mode, { pendingRevisionCode: revision.code, keepClouds: !corrected && project.settings.keepCloudsOnAsBuilt, showChangeTags: true, showDeltas: !corrected });
    drawPrims(page, prims, L, fonts);

    const ctx = { project, sheet: sh, set, party, logo, revision };
    if (mode === 'asbuilt') {
      const tb = set?.template?.fields?.titleBlock;
      if (sh.pageMode === 'rebrand' && tb) drawPartyTitleBlock(page, L, tb, ctx, fonts);
      if (sh.pageMode === 'new' || sh.kind === 'blank') {
        const r = { x: sh.widthPt * 0.45, y: sh.heightPt * 0.89, w: sh.widthPt * 0.53, h: sh.heightPt * 0.09 };
        page.drawRectangle({ x: L.ox + 10 * L.s, y: L.oy + 10 * L.s, width: L.ow - 20 * L.s, height: L.oh - 20 * L.s, borderColor: INKC, borderWidth: 0.6 });
        drawPartyTitleBlock(page, L, r, ctx, fonts);
      }
    }

    if (corrected) continue;
    const P = new Panel(page, L.panel, fonts, L.k);
    if (kind === 'asbuilt') {
      const rows = sheetRevisionRows(project, sh);
      if (!project.revisions.some((r) => r.code === revision.code && r.sheetIds.includes(sh.id))) {
        rows.push({ code: revision.code, date: revision.date, by: revision.by, description: revision.sheetDescriptions?.[sh.id] || revision.description });
      }
      drawAsBuiltPanel(P, { ...ctx, rows });
    } else {
      const marks = project.marks;
      const changes = project.changes
        .filter((c) => c.sheetId === sh.id && !c.revisionId)
        .sort((a, b) => a.number - b.number)
        .map((c) => {
          const cloud = marks.find((m) => m.changeId === c.id && m.tool === 'cloud');
          return { ...c, location: cloud ? locationOf(sh, markCentre(cloud).x) : locationOf(sh, 0).replace(/\.\d+$/, '') };
        });
      drawRedlinePanel(P, { ...ctx, changes });
    }
  }
  out.setTitle(`${{ asbuilt: 'As-built', corrected: 'Corrected drawing' }[kind] || 'Redline'} ${revision.code}`);
  out.setProducer('Blestonex Engineering Suite');
  out.setCreator('Blestonex Engineering Suite');
  return out.save();
}
