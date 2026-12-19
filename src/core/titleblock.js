// Reading title-block fields and the column grid from a page's text.
// Text items are in sheet coordinates: {str, x, y (baseline), w, h}, origin top-left, y down.
import { rectContains } from './geometry.js';

export const FIELD_KEYS = ['docNumber', 'page', 'structure', 'title'];
export const FIELD_LABELS = { docNumber: 'Drawing number', page: 'Page', structure: 'Structure (=…)', title: 'Title', titleBlock: 'Whole title block' };

/** Convert pdf.js text items (PDF user space, y up) into sheet items (y down). */
export function toSheetItems(items, pageHeight, viewX = 0, viewY = 0) {
  return items
    .filter((it) => it.str && it.str.trim())
    .map((it) => {
      const [a, b, , d, e, f] = it.transform;
      const h = Math.hypot(b, d) || Math.abs(a) || 1;
      return { str: it.str, x: e - viewX, y: pageHeight - (f - viewY), w: it.width, h };
    });
}

/** Text inside a rectangle, in reading order. */
export function textInRect(items, r) {
  const inside = items.filter((it) => rectContains(r, { x: it.x + it.w / 2, y: it.y - it.h * 0.35 }));
  inside.sort((p, q) => (Math.abs(p.y - q.y) > Math.max(p.h, q.h) * 0.5 ? p.y - q.y : p.x - q.x));
  const lines = [];
  for (const it of inside) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= Math.max(last.h, it.h) * 0.5) { last.parts.push(it.str); }
    else lines.push({ y: it.y, h: it.h, parts: [it.str] });
  }
  return lines.map((l) => l.parts.join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
}

/** Apply a template {fields:{key: rect}} to a page's items. */
export function readFields(items, template) {
  const out = {};
  if (!template?.fields) return out;
  for (const k of FIELD_KEYS) {
    const r = template.fields[k];
    if (r) out[k] = textInRect(items, r);
  }
  if (out.page) {
    const m = out.page.match(/\d+[a-z]?/i);
    out.page = m ? m[0] : out.page;
  }
  if (out.structure) out.structure = out.structure.replace(/\s+/g, '');
  return out;
}

/**
 * Heuristic page number: the number to the right of a "CURRENT PAGE" (or "PAGE", "SHEET") label
 * on the same baseline. Returns '' when not found.
 */
export function guessPage(items) {
  const labels = items.filter((it) => /^(CURRENT\s+PAGE|SHEET(\s+NO\.?)?|BLATT)$/i.test(it.str.trim()));
  for (const lab of labels) {
    const sameLine = items
      .filter((it) => it !== lab && Math.abs(it.y - lab.y) <= lab.h * 0.6 && it.x > lab.x + lab.w - 0.5 && /^\d+[a-z]?$/i.test(it.str.trim()))
      .sort((p, q) => p.x - q.x);
    if (sameLine[0]) return sameLine[0].str.trim();
  }
  return '';
}

/**
 * Column grid: a run of consecutive single numbers (0,1,2… or 1,2,3…) printed along the top edge.
 * Returns {edges, labels} or null. Edges sit halfway between label centres, extended to the page edges.
 */
export function detectGrid(items, pageWidth, pageHeight) {
  const band = Math.max(25, pageHeight * 0.05);
  const cands = items
    .filter((it) => it.y < band && /^\d{1,2}$/.test(it.str.trim()))
    .map((it) => ({ n: Number(it.str.trim()), cx: it.x + it.w / 2 }))
    .sort((a, b) => a.cx - b.cx);
  // longest run of consecutive numbers, left to right
  let best = [];
  for (let i = 0; i < cands.length; i++) {
    const run = [cands[i]];
    for (let j = i + 1; j < cands.length; j++) {
      if (cands[j].n === run[run.length - 1].n + 1) run.push(cands[j]);
    }
    if (run.length > best.length) best = run;
  }
  if (best.length < 4) return null;
  const xs = best.map((b) => b.cx);
  const steps = xs.slice(1).map((x, i) => x - xs[i]);
  const avg = steps.reduce((s, v) => s + v, 0) / steps.length;
  if (steps.some((s) => Math.abs(s - avg) > avg * 0.25)) return null; // not evenly spaced
  const edges = [Math.max(0, xs[0] - avg / 2)];
  for (let i = 0; i < xs.length - 1; i++) edges.push((xs[i] + xs[i + 1]) / 2);
  edges.push(Math.min(pageWidth, xs[xs.length - 1] + avg / 2));
  return { edges, labels: best.map((b) => String(b.n)) };
}
