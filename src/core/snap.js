// Snapping to the original drawing's vector geometry and to the user's own marks.
import { dist, mid, segmentIntersection, distToSegment } from './geometry.js';

const CELL = 12; // spatial hash cell size in points

/** Build a spatial index of segments [{a:{x,y}, b:{x,y}}] in sheet coordinates. */
export function buildSnapIndex(segments) {
  const cells = new Map();
  const key = (cx, cy) => `${cx},${cy}`;
  const add = (cx, cy, i) => {
    const k = key(cx, cy);
    let arr = cells.get(k);
    if (!arr) cells.set(k, (arr = []));
    arr.push(i);
  };
  segments.forEach((s, i) => {
    const x0 = Math.floor(Math.min(s.a.x, s.b.x) / CELL), x1 = Math.floor(Math.max(s.a.x, s.b.x) / CELL);
    const y0 = Math.floor(Math.min(s.a.y, s.b.y) / CELL), y1 = Math.floor(Math.max(s.a.y, s.b.y) / CELL);
    // Long segments: only register cells the segment actually passes near.
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        if (x1 - x0 > 1 && y1 - y0 > 1) {
          const c = { x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL };
          if (distToSegment(c, s.a, s.b) > CELL) continue;
        }
        add(cx, cy, i);
      }
    }
  });
  return { segments, cells };
}

function nearbySegments(index, p, r) {
  const out = new Set();
  const x0 = Math.floor((p.x - r) / CELL), x1 = Math.floor((p.x + r) / CELL);
  const y0 = Math.floor((p.y - r) / CELL), y1 = Math.floor((p.y + r) / CELL);
  for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
    const arr = index.cells.get(`${cx},${cy}`);
    if (arr) arr.forEach((i) => out.add(i));
  }
  return [...out].map((i) => index.segments[i]);
}

/**
 * Best snap for p within tolerance tol (points).
 * Priority: endpoint > intersection > midpoint > on-segment (nearest point) > grid.
 * Returns {x, y, kind} where kind is 'end'|'intersection'|'mid'|'on'|'grid'|'free'.
 */
export function snapPoint(index, p, tol, { grid = 0, extraPoints = [] } = {}) {
  let best = null;
  const consider = (q, kind, rank) => {
    const d = dist(p, q);
    if (d > tol) return;
    if (!best || rank < best.rank || (rank === best.rank && d < best.d)) best = { x: q.x, y: q.y, kind, rank, d };
  };
  for (const q of extraPoints) consider(q, 'end', 0);
  if (index) {
    const segs = nearbySegments(index, p, tol);
    for (const s of segs) { consider(s.a, 'end', 0); consider(s.b, 'end', 0); }
    if (!best) {
      const close = segs.filter((s) => distToSegment(p, s.a, s.b) <= tol).slice(0, 60);
      for (let i = 0; i < close.length; i++) for (let j = i + 1; j < close.length; j++) {
        const x = segmentIntersection(close[i].a, close[i].b, close[j].a, close[j].b);
        if (x) consider(x, 'intersection', 1);
      }
      for (const s of close) consider(mid(s.a, s.b), 'mid', 2);
      if (!best) {
        for (const s of close) {
          const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = dx * dx + dy * dy;
          if (!L) continue;
          const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / L));
          consider({ x: s.a.x + t * dx, y: s.a.y + t * dy }, 'on', 3);
        }
      }
    }
  }
  if (best) return { x: best.x, y: best.y, kind: best.kind };
  if (grid > 0) return { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid, kind: 'grid' };
  return { x: p.x, y: p.y, kind: 'free' };
}

/**
 * Convert a pdf.js operator list into segments in sheet coordinates.
 * OPS / DrawOPS come from pdf.js; vt is the viewport transform [a,b,c,d,e,f] mapping PDF user space
 * to sheet points (y down) at scale 1.
 */
// pdf.js path op codes (DrawOPS in pdf.js src/shared/util.js, not exported by the package).
export const PDFJS_DRAW_OPS = Object.freeze({ moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 });

export function segmentsFromOperatorList(opList, OPS, DrawOPS = PDFJS_DRAW_OPS, vt = [1, 0, 0, 1, 0, 0]) {
  DrawOPS = DrawOPS || PDFJS_DRAW_OPS;
  const segs = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const ap = (m, x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const { fnArray, argsArray } = opList;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, argsArray[i]);
    else if (fn === OPS.constructPath) {
      const args = argsArray[i];
      const data = Array.isArray(args[1]) ? args[1][0] : null;
      if (!data) continue;
      const full = mul(vt, ctm);
      let cur = null, start = null;
      for (let k = 0; k < data.length;) {
        const op = data[k];
        if (op === DrawOPS.moveTo) { cur = ap(full, data[k + 1], data[k + 2]); start = cur; k += 3; }
        else if (op === DrawOPS.lineTo) {
          const p = ap(full, data[k + 1], data[k + 2]);
          if (cur && dist(cur, p) > 0.2) segs.push({ a: cur, b: p });
          cur = p; k += 3;
        } else if (op === DrawOPS.curveTo) {
          const p = ap(full, data[k + 5], data[k + 6]);
          if (cur && dist(cur, p) > 0.2) segs.push({ a: cur, b: p }); // chord: endpoints are what matter for snapping
          cur = p; k += 7;
        } else if (op === DrawOPS.quadraticCurveTo) {
          const p = ap(full, data[k + 3], data[k + 4]);
          if (cur && dist(cur, p) > 0.2) segs.push({ a: cur, b: p });
          cur = p; k += 5;
        } else if (op === DrawOPS.closePath) {
          if (cur && start && dist(cur, start) > 0.2) segs.push({ a: cur, b: start });
          cur = start; k += 1;
        } else break; // unknown op: stop reading this path rather than guess
      }
    }
  }
  return segs;
}
