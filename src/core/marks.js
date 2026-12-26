// Turns marks into drawing primitives, used by both the on-screen SVG and the PDF exporter,
// so the issued PDF draws exactly what the screen shows.
// Primitive shapes:
//   {type:'path', d, stroke?, fill?, width, dash?}
//   {type:'mask', d}                       white, opaque, drawn before everything else
//   {type:'text', x, y, text, size, color, anchor:'start'|'middle'|'end', bold?}
import { cloudPath, polylinePath, rectPath, deltaPath, dist, mid, circlePath, segmentIntersection, rectContains } from './geometry.js';
import { SYMBOLS, transformPath } from './symbols.js';

export const RED = '#D40000';
export const INK = '#000000';
export const DEFAULT_TEXT_SIZE = 5;

const LW_RED = 0.7;
const LW_INK = 0.5;

/** Default treatment for a tool. */
export { TREATMENTS } from './model.js';

function lines(text) {
  return String(text ?? '').split('\n');
}

function textPrims(x, y, text, size, color, anchor = 'start', bold = false) {
  return lines(text).map((t, i) => ({ type: 'text', x, y: y + i * size * 1.2, text: t, size, color, anchor, bold }));
}

/** Rotated rectangle around segment p1-p2 with half-height h (for masking struck-out text). */
function bandPath(p1, p2, h, ext = 0.8) {
  const L = dist(p1, p2) || 1;
  const ux = (p2.x - p1.x) / L, uy = (p2.y - p1.y) / L;
  const nx = -uy, ny = ux;
  const a = { x: p1.x - ux * ext, y: p1.y - uy * ext }, b = { x: p2.x + ux * ext, y: p2.y + uy * ext };
  const pts = [
    { x: a.x + nx * h, y: a.y + ny * h }, { x: b.x + nx * h, y: b.y + ny * h },
    { x: b.x - nx * h, y: b.y - ny * h }, { x: a.x - nx * h, y: a.y - ny * h },
  ];
  return polylinePath(pts) + ' Z';
}

function wireLabelPos(points) {
  let best = 0, bi = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const d = dist(points[i], points[i + 1]);
    if (d > best) { best = d; bi = i; }
  }
  const a = points[bi], b = points[bi + 1];
  const m = mid(a, b);
  const vertical = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
  return vertical ? { x: m.x + 1.5, y: m.y, anchor: 'start' } : { x: m.x, y: m.y - 1.4, anchor: 'middle' };
}

function dimensionPrims(g, text, size, color, lw) {
  const L = dist(g.p1, g.p2) || 1;
  const ux = (g.p2.x - g.p1.x) / L, uy = (g.p2.y - g.p1.y) / L;
  const nx = -uy, ny = ux;
  const off = g.offset ?? -6;
  const a = { x: g.p1.x + nx * off, y: g.p1.y + ny * off };
  const b = { x: g.p2.x + nx * off, y: g.p2.y + ny * off };
  const s = Math.sign(off) || 1;
  const ext = (p, q) => `M ${p.x} ${p.y} L ${q.x + nx * 1.5 * s} ${q.y + ny * 1.5 * s}`;
  const tick = (p) => `M ${p.x - (ux + nx) * 1.2} ${p.y - (uy + ny) * 1.2} L ${p.x + (ux + nx) * 1.2} ${p.y + (uy + ny) * 1.2}`;
  const m = mid(a, b);
  return [
    { type: 'path', d: `${ext(g.p1, a)} ${ext(g.p2, b)} M ${a.x} ${a.y} L ${b.x} ${b.y} ${tick(a)} ${tick(b)}`, stroke: color, width: lw },
    ...textPrims(m.x + nx * 1.2 * Math.sign(off || -1), m.y + ny * 1.2 * Math.sign(off || -1) - 0.6, text, size, color, 'middle'),
  ];
}

/** Drawing of a mark in redline style (red, shows intent). */
function redPrims(m) {
  const g = m.geom, size = m.size || DEFAULT_TEXT_SIZE, c = RED, lw = LW_RED;
  switch (m.tool) {
    case 'cloud': return [{ type: 'path', d: cloudPath(g, Math.max(5, Math.min(12, Math.min(g.w, g.h) / 4))), stroke: c, width: lw }];
    case 'line': return [{ type: 'path', d: polylinePath(g.points), stroke: c, width: lw }];
    case 'wire': {
      const out = [{ type: 'path', d: polylinePath(g.points), stroke: c, width: lw }];
      if (m.text) { const p = wireLabelPos(g.points); out.push(...textPrims(p.x, p.y, m.text, size, c, p.anchor)); }
      return out;
    }
    case 'symbol': return symbolPrims(m, c, lw);
    case 'text': return textPrims(g.at.x, g.at.y, m.text, size, c);
    case 'dimension': return dimensionPrims(g, m.text, size, c, lw);
    case 'strike': return [{ type: 'path', d: polylinePath([g.p1, g.p2]), stroke: c, width: 0.9 }];
    case 'crossout': return [{ type: 'path', d: `${rectPath(g)} M ${g.x} ${g.y} L ${g.x + g.w} ${g.y + g.h} M ${g.x + g.w} ${g.y} L ${g.x} ${g.y + g.h}`, stroke: c, width: lw }];
    case 'mask': return [{ type: 'path', d: rectPath(g), stroke: c, width: 0.5, dash: [2, 1.5] }];
    case 'callout': return [
      { type: 'path', d: `M ${g.anchor.x} ${g.anchor.y} L ${g.at.x - 0.8} ${g.at.y - size * 0.35}`, stroke: c, width: lw },
      { type: 'path', d: circlePath(g.anchor.x, g.anchor.y, 0.8), fill: c, width: 0 },
      ...textPrims(g.at.x, g.at.y, m.text, size, c),
    ];
    default: return [];
  }
}

function symbolPrims(m, color, lw) {
  // New stamps carry their own copy of the symbol drawing (sym), so a .bes file needs no library to show them.
  const sym = m.geom.sym || SYMBOLS[m.geom.symbolId];
  if (!sym) return [];
  const s = m.geom.scale || 1, at = m.geom.at, rot = m.geom.rot || 0;
  const out = sym.paths.map((p) => (p.fill
    ? { type: 'path', d: transformPath(p.d, at, s, rot), fill: color, stroke: 'none', width: 0 }
    : { type: 'path', d: transformPath(p.d, at, s, rot), stroke: color, width: lw, dash: p.dash }));
  if (m.text) {
    const lp = sym.label || { x: 4, y: 1.5 };
    out.push(...textPrims(at.x + lp.x * s, at.y + lp.y * s, m.text, m.size || DEFAULT_TEXT_SIZE, color, lp.anchor || 'start'));
  }
  return out;
}

/** Drawing of a mark in the clean as-built: adds in black, deletions masked, notes omitted. */
function inkPrims(m, opts = {}) {
  const g = m.geom;
  if (m.tool === 'cloud') {
    return opts.keepClouds ? [{ type: 'path', d: cloudPath(g, Math.max(5, Math.min(12, Math.min(g.w, g.h) / 4))), stroke: INK, width: LW_INK }] : [];
  }
  if (m.treatment === 'note') return [];
  if (m.treatment === 'delete') {
    if (m.tool === 'strike') {
      if (m.maskMode !== 'band' && Array.isArray(m.maskRects) && m.maskRects.length) return m.maskRects.map((r) => ({ type: 'mask', d: rectPath(r) }));
      return [{ type: 'mask', d: bandPath(g.p1, g.p2, (m.maskHeight || 5) / 2) }];
    }
    if (m.tool === 'crossout' || m.tool === 'mask') return [{ type: 'mask', d: rectPath(g) }];
    return [];
  }
  return redPrims(m).map((p) => {
    if (p.type === 'text') return { ...p, color: INK };
    return { ...p, stroke: p.stroke ? INK : p.stroke, fill: p.fill ? INK : p.fill, width: p.width ? LW_INK : p.width };
  });
}

/**
 * Primitives for one mark.
 * mode: 'redline' – pending marks red, already-issued marks as-built style
 *       'asbuilt' – everything as-built style
 */
export function markPrimitives(m, mode, { issued = false, keepClouds = false } = {}) {
  if (mode === 'asbuilt' || issued) return inkPrims(m, { keepClouds: mode === 'asbuilt' ? keepClouds : false });
  return redPrims(m);
}

/** Where a change's delta sits: just outside the cloud's top-right corner, unless moved. */
export function deltaAnchor(change, cloud) {
  if (change.deltaPos) return change.deltaPos;
  if (!cloud) return null;
  return { x: cloud.geom.x + cloud.geom.w + 5, y: cloud.geom.y - 4 };
}

export function deltaPrims(at, label, color = INK, size = 8) {
  return [
    { type: 'path', d: deltaPath(at.x, at.y, size), stroke: color, width: 0.6, fill: '#FFFFFF' },
    { type: 'text', x: at.x, y: at.y + size * 0.25, text: String(label), size: Math.min(4.6, size * 0.5), color, anchor: 'middle', bold: true },
  ];
}

/** All primitives for a sheet, masks first. */
export function sheetPrimitives(project, sheet, mode, { pendingRevisionCode = '', keepClouds = false, showChangeTags = true, showDeltas = true } = {}) {
  const changes = project.changes.filter((c) => c.sheetId === sheet.id);
  const revById = Object.fromEntries(project.revisions.map((r) => [r.id, r]));
  const issuedChange = new Set(changes.filter((c) => c.revisionId).map((c) => c.id));
  const marks = project.marks.filter((m) => m.sheetId === sheet.id);
  const prims = [];
  for (const m of marks) prims.push(...markPrimitives(m, mode, { issued: m.changeId && issuedChange.has(m.changeId), keepClouds }));
  // Deltas and change tags
  if (showDeltas) for (const c of changes) {
    const cloud = marks.find((m) => m.changeId === c.id && m.tool === 'cloud');
    const at = deltaAnchor(c, cloud);
    if (!at) continue;
    const issued = !!c.revisionId;
    const revCode = issued ? revById[c.revisionId]?.code : pendingRevisionCode;
    const label = project.settings.deltaLabel === 'change' ? c.number : revCode;
    if (mode === 'asbuilt' || issued) {
      if (label !== undefined && label !== '') prims.push(...deltaPrims(at, label, INK));
    } else {
      if (label !== undefined && label !== '') prims.push(...deltaPrims(at, label, RED));
      if (showChangeTags && cloud) prims.push({ type: 'text', x: cloud.geom.x, y: cloud.geom.y - 2.5, text: `#${c.number}`, size: 4, color: RED, anchor: 'start', bold: true });
    }
  }
  const masks = prims.filter((p) => p.type === 'mask');
  const rest = prims.filter((p) => p.type !== 'mask');
  return [...masks, ...rest];
}

/** Approximate bounding box of a mark (for hit testing and selection). */
export function markBBox(m) {
  const g = m.geom;
  const size = m.size || DEFAULT_TEXT_SIZE;
  const est = (t) => Math.max(...lines(t).map((l) => l.length)) * size * 0.52;
  switch (m.tool) {
    case 'cloud': case 'crossout': case 'mask': return { x: g.x, y: g.y, w: g.w, h: g.h };
    case 'line': case 'wire': {
      const xs = g.points.map((p) => p.x), ys = g.points.map((p) => p.y);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    }
    case 'strike': case 'dimension': return { x: Math.min(g.p1.x, g.p2.x), y: Math.min(g.p1.y, g.p2.y), w: Math.abs(g.p1.x - g.p2.x), h: Math.abs(g.p1.y - g.p2.y) };
    case 'text': return { x: g.at.x, y: g.at.y - size, w: est(m.text), h: size * 1.2 * lines(m.text).length };
    case 'callout': {
      const tb = { x: g.at.x, y: g.at.y - size, w: est(m.text), h: size * 1.2 * lines(m.text).length };
      const x0 = Math.min(g.anchor.x, tb.x), y0 = Math.min(g.anchor.y, tb.y);
      return { x: x0, y: y0, w: Math.max(g.anchor.x, tb.x + tb.w) - x0, h: Math.max(g.anchor.y, tb.y + tb.h) - y0 };
    }
    case 'symbol': { const s = (m.geom.scale || 1) * 12; return { x: g.at.x - s, y: g.at.y - s, w: 2 * s, h: 2 * s }; }
    default: return { x: 0, y: 0, w: 0, h: 0 };
  }
}

/** Reference point used to locate a mark (grid column) – its bbox centre. */
export function markCentre(m) {
  const b = markBBox(m);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

/**
 * Text the strike line runs through, as rectangles to hide in the as-built.
 * Hiding the struck words (not a band along the line) keeps the wire under them intact.
 * Items are sheet text items {str, x, y (baseline, y down), w, h}. A long text run is clipped to
 * the strike's own extent (plus 1.5 pt), so striking one word of a run hides only that word.
 */
export function strikeTextRects(items, p1, p2) {
  const horiz = Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y);
  const lo = horiz ? Math.min(p1.x, p2.x) - 1.5 : Math.min(p1.y, p2.y) - 1.5;
  const hi = horiz ? Math.max(p1.x, p2.x) + 1.5 : Math.max(p1.y, p2.y) + 1.5;
  const out = [];
  for (const it of items || []) {
    if (!it.str || !it.str.trim() || !(it.w > 0) || !(it.h > 0)) continue;
    const box = { x: it.x - 0.3, y: it.y - it.h * 0.8, w: it.w + 0.6, h: it.h * 0.8 + 0.1 };
    // hit-test a little below the baseline too: people often strike along the underline or wire
    const hb = { x: box.x, y: box.y - 0.5, w: box.w, h: box.h + 2 };
    const c = [{ x: hb.x, y: hb.y }, { x: hb.x + hb.w, y: hb.y }, { x: hb.x + hb.w, y: hb.y + hb.h }, { x: hb.x, y: hb.y + hb.h }];
    const hit = rectContains(hb, p1, 0) || rectContains(hb, p2, 0) || c.some((a, i) => segmentIntersection(p1, p2, a, c[(i + 1) % 4]));
    if (!hit) continue;
    let r = box;
    if (horiz) { const x0 = Math.max(box.x, lo), x1 = Math.min(box.x + box.w, hi); if (x1 <= x0) continue; r = { ...box, x: x0, w: x1 - x0 }; }
    else { const y0 = Math.max(box.y, lo), y1 = Math.min(box.y + box.h, hi); if (y1 <= y0) continue; r = { ...box, y: y0, h: y1 - y0 }; }
    out.push(r);
  }
  return out;
}

/**
 * Points that decide which cloud (change) a mark belongs to, best first.
 * A callout belongs where its arrow points, not where its text sits; other marks go by their
 * centre, then by any of their own points, so a mark that only overlaps a cloud still joins it.
 */
export function markHomePoints(m) {
  const g = m.geom || {};
  const pts = [];
  if (g.anchor) pts.push(g.anchor);
  pts.push(markCentre(m));
  for (const k of ['p1', 'p2', 'at']) if (g[k]) pts.push(g[k]);
  if (g.points) pts.push(...g.points);
  return pts;
}

/** Move a mark by (dx, dy), returning a new mark. */
export function translateMark(m, dx, dy) {
  const g = structuredClone(m.geom);
  const mv = (p) => { p.x += dx; p.y += dy; };
  if ('x' in g && 'w' in g) { g.x += dx; g.y += dy; }
  if (g.points) g.points.forEach(mv);
  for (const k of ['p1', 'p2', 'at', 'anchor']) if (g[k]) mv(g[k]);
  const out = { ...m, geom: g };
  if (Array.isArray(m.maskRects)) out.maskRects = m.maskRects.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy }));
  return out;
}
