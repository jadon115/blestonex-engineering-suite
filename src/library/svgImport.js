// Import a symbol drawn elsewhere (SVG). Shapes are converted to the BES path form (M, L, C, Z only),
// group and element transforms are applied, and the drawing is centred and scaled to a chosen height.
// Text in the SVG is not imported (BES symbols carry their label separately); the import reports it.

const NUM = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;
const r3 = (v) => Math.round(v * 1000) / 1000;

// ---- 2D affine matrices [a b c d e f] ----
const I = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export function parseTransform(s) {
  let m = I;
  if (!s) return m;
  for (const t of s.matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const a = (t[2].match(NUM) || []).map(Number);
    let n = I;
    switch (t[1]) {
      case 'matrix': if (a.length === 6) n = a; break;
      case 'translate': n = [1, 0, 0, 1, a[0] || 0, a[1] || 0]; break;
      case 'scale': n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break;
      case 'rotate': {
        const r = ((a[0] || 0) * Math.PI) / 180, c = Math.cos(r), s2 = Math.sin(r);
        n = [c, s2, -s2, c, 0, 0];
        if (a.length === 3) n = mul(mul([1, 0, 0, 1, a[1], a[2]], n), [1, 0, 0, 1, -a[1], -a[2]]);
        break;
      }
      case 'skewX': n = [1, 0, Math.tan(((a[0] || 0) * Math.PI) / 180), 1, 0, 0]; break;
      case 'skewY': n = [1, Math.tan(((a[0] || 0) * Math.PI) / 180), 0, 1, 0, 0]; break;
      default: break;
    }
    m = mul(m, n);
  }
  return m;
}

// ---- path data to absolute segments ----
/** Convert SVG path data into a list of subpaths of absolute segments: {M:[x,y]} {L:[x,y]} {C:[x1,y1,x2,y2,x,y]} {Z} */
export function normalisePath(d) {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const out = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lcx = null, lcy = null, lqx = null, lqy = null;
  const num = () => Number(toks[i++]);
  const more = () => i < toks.length && !/^[a-zA-Z]$/.test(toks[i]);
  while (i < toks.length) {
    if (/^[a-zA-Z]$/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'Z') { out.push({ Z: true }); x = sx; y = sy; lcx = lqx = null; if (more()) cmd = 'L'; continue; }
    if (!more()) { if (C !== 'Z') i++; continue; }
    switch (C) {
      case 'M': { const nx = num() + (rel ? x : 0), ny = num() + (rel ? y : 0); x = sx = nx; y = sy = ny; out.push({ M: [x, y] }); cmd = rel ? 'l' : 'L'; lcx = lqx = null; break; }
      case 'L': { x = num() + (rel ? x : 0); y = num() + (rel ? y : 0); out.push({ L: [x, y] }); lcx = lqx = null; break; }
      case 'H': { x = num() + (rel ? x : 0); out.push({ L: [x, y] }); lcx = lqx = null; break; }
      case 'V': { y = num() + (rel ? y : 0); out.push({ L: [x, y] }); lcx = lqx = null; break; }
      case 'C': { const a = [num(), num(), num(), num(), num(), num()]; if (rel) for (let k = 0; k < 6; k += 2) { a[k] += x; a[k + 1] += y; } out.push({ C: a }); lcx = a[2]; lcy = a[3]; x = a[4]; y = a[5]; lqx = null; break; }
      case 'S': { const a = [num(), num(), num(), num()]; if (rel) { a[0] += x; a[1] += y; a[2] += x; a[3] += y; } const c1x = lcx === null ? x : 2 * x - lcx, c1y = lcy === null ? y : 2 * y - lcy; out.push({ C: [c1x, c1y, a[0], a[1], a[2], a[3]] }); lcx = a[0]; lcy = a[1]; x = a[2]; y = a[3]; lqx = null; break; }
      case 'Q': { const a = [num(), num(), num(), num()]; if (rel) { a[0] += x; a[1] += y; a[2] += x; a[3] += y; } out.push({ C: q2c(x, y, a[0], a[1], a[2], a[3]) }); lqx = a[0]; lqy = a[1]; x = a[2]; y = a[3]; lcx = null; break; }
      case 'T': { const a = [num(), num()]; if (rel) { a[0] += x; a[1] += y; } const qx = lqx === null ? x : 2 * x - lqx, qy = lqy === null ? y : 2 * y - lqy; out.push({ C: q2c(x, y, qx, qy, a[0], a[1]) }); lqx = qx; lqy = qy; x = a[0]; y = a[1]; lcx = null; break; }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = num(), sweep = num();
        let ex = num(), ey = num(); if (rel) { ex += x; ey += y; }
        for (const c of arcToCubics(x, y, rx, ry, rot, large, sweep, ex, ey)) out.push({ C: c });
        x = ex; y = ey; lcx = lqx = null; break;
      }
      default: i++; break;
    }
  }
  return out;
}

const q2c = (x0, y0, qx, qy, x, y) => [x0 + (2 / 3) * (qx - x0), y0 + (2 / 3) * (qy - y0), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y];

/** SVG elliptical arc (endpoint form) to cubic Béziers. */
export function arcToCubics(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return x1 === x2 && y1 === y2 ? [] : [[x1, y1, x2, y2, x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (phiDeg * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  let lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let co = Math.sqrt(Math.max(0, num / den));
  if (fa === fs) co = -co;
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
  const segs = Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9);
  const out = [];
  const step = dt / segs, k = (4 / 3) * Math.tan(step / 4);
  let t = t1;
  const pt = (tt) => [cx + rx * Math.cos(tt) * cp - ry * Math.sin(tt) * sp, cy + rx * Math.cos(tt) * sp + ry * Math.sin(tt) * cp];
  const dpt = (tt) => [-rx * Math.sin(tt) * cp - ry * Math.cos(tt) * sp, -rx * Math.sin(tt) * sp + ry * Math.cos(tt) * cp];
  for (let s = 0; s < segs; s++) {
    const a = t, b = t + step;
    const p0 = pt(a), p3 = pt(b), d0 = dpt(a), d3 = dpt(b);
    out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p3[0] - k * d3[0], p3[1] - k * d3[1], s === segs - 1 ? x2 : p3[0], s === segs - 1 ? y2 : p3[1]]);
    t = b;
  }
  return out;
}

// ---- tiny XML walk ----
function attrs(tag) {
  const o = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-\w:.]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) o[m[1]] = m[3] ?? m[4];
  if (o.style) for (const kv of o.style.split(';')) { const [k, v] = kv.split(':').map((s) => s && s.trim()); if (k && v && !(k in o)) o[k] = v; }
  return o;
}

const ellipseD = (cx, cy, rx, ry) => `M ${cx + rx} ${cy} A ${rx} ${ry} 0 0 1 ${cx} ${cy + ry} A ${rx} ${ry} 0 0 1 ${cx - rx} ${cy} A ${rx} ${ry} 0 0 1 ${cx} ${cy - ry} A ${rx} ${ry} 0 0 1 ${cx + rx} ${cy} Z`;

/** Shapes of an SVG document as absolute segment lists with their transform applied. */
export function svgShapes(svgText) {
  const shapes = [];
  const notes = new Set();
  const stack = [{ m: I, fill: null, stroke: null }];
  const clean = svgText.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  const skip = /^(defs|clipPath|mask|pattern|symbol|marker|style|title|desc|metadata|linearGradient|radialGradient)$/i;
  let skipDepth = 0;
  for (const m of clean.matchAll(/<(\/?)([a-zA-Z][\w:.-]*)([^>]*?)(\/?)>/g)) {
    const [, close, name, rest, self] = m;
    const local = name.replace(/^.*:/, '');
    if (close) { if (skipDepth) { if (skip.test(local)) skipDepth--; continue; } if (local === 'g' || local === 'svg' || local === 'a') stack.pop(); continue; }
    if (skipDepth) { if (skip.test(local) && !self) skipDepth++; continue; }
    if (skip.test(local)) { if (!self) skipDepth++; continue; }
    const a = attrs(rest);
    const parent = stack[stack.length - 1];
    const mm = mul(parent.m, parseTransform(a.transform));
    const fill = a.fill ?? parent.fill, stroke = a.stroke ?? parent.stroke;
    if (local === 'g' || local === 'svg' || local === 'a') { if (!self) stack.push({ m: local === 'svg' && stack.length > 1 ? mul(mm, [1, 0, 0, 1, Number(a.x) || 0, Number(a.y) || 0]) : mm, fill, stroke }); continue; }
    let d = null;
    const n = (k, def = 0) => (a[k] === undefined ? def : parseFloat(a[k]));
    switch (local) {
      case 'path': d = a.d || ''; break;
      case 'line': d = `M ${n('x1')} ${n('y1')} L ${n('x2')} ${n('y2')}`; break;
      case 'polyline': case 'polygon': { const p = (a.points || '').match(NUM) || []; if (p.length >= 4) { d = `M ${p[0]} ${p[1]}`; for (let k = 2; k + 1 < p.length; k += 2) d += ` L ${p[k]} ${p[k + 1]}`; if (local === 'polygon') d += ' Z'; } break; }
      case 'rect': { const x = n('x'), y = n('y'), w = n('width'), h = n('height'); if (w > 0 && h > 0) d = `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`; if (a.rx || a.ry) notes.add('Rounded rectangle corners were drawn square'); break; }
      case 'circle': { const r = n('r'); if (r > 0) d = ellipseD(n('cx'), n('cy'), r, r); break; }
      case 'ellipse': { const rx = n('rx'), ry = n('ry'); if (rx > 0 && ry > 0) d = ellipseD(n('cx'), n('cy'), rx, ry); break; }
      case 'text': case 'tspan': notes.add('Text in the SVG was not imported (give the symbol a label instead)'); break;
      case 'image': notes.add('Embedded pictures in the SVG were not imported'); break;
      case 'use': notes.add('<use> references were not imported; ungroup or expand them in your drawing program'); break;
      default: break;
    }
    if (d) {
      const segs = normalisePath(d).map((s) => {
        if (s.M) return { M: ap(mm, ...s.M) };
        if (s.L) return { L: ap(mm, ...s.L) };
        if (s.C) return { C: [...ap(mm, s.C[0], s.C[1]), ...ap(mm, s.C[2], s.C[3]), ...ap(mm, s.C[4], s.C[5])] };
        return s;
      });
      // Filled only when a fill colour is given and there is no stroke (e.g. a junction dot); lines are never filled.
      const filled = !!fill && fill !== 'none' && (!stroke || stroke === 'none') && !['line', 'polyline'].includes(local);
      shapes.push({ segs, fill: filled });
    }
  }
  return { shapes, notes: [...notes] };
}

/**
 * SVG text -> BES symbol drawing: {paths:[{d, fill?}], bbox, notes}. The drawing is centred on (0,0) and scaled
 * so its height is `height` points (default 20, like the built-in symbols). Coordinates rounded to 0.001.
 */
export function svgToSymbol(svgText, { height = 20 } = {}) {
  const { shapes, notes } = svgShapes(svgText);
  if (!shapes.length) throw new Error('No lines or shapes were found in this SVG.');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of shapes) for (const g of s.segs) {
    const pts = g.M || g.L || g.C || [];
    for (let k = 0; k + 1 < pts.length; k += 2) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]); }
  }
  const h = y1 - y0, w = x1 - x0;
  const scale = h > 0 ? height / h : w > 0 ? height / w : 1;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const T = (x, y) => [r3((x - cx) * scale), r3((y - cy) * scale)];
  const paths = shapes.map((s) => {
    const parts = [];
    for (const g of s.segs) {
      if (g.M) parts.push('M', ...T(...g.M));
      else if (g.L) parts.push('L', ...T(...g.L));
      else if (g.C) parts.push('C', ...T(g.C[0], g.C[1]), ...T(g.C[2], g.C[3]), ...T(g.C[4], g.C[5]));
      else if (g.Z) parts.push('Z');
    }
    return s.fill ? { d: parts.join(' '), fill: true } : { d: parts.join(' ') };
  }).filter((p) => /[LC]/.test(p.d));
  return { paths, bbox: { x: r3((x0 - cx) * scale), y: r3((y0 - cy) * scale), w: r3(w * scale), h: r3(h * scale) }, notes };
}

/** Nearest line end to a clicked point (for placing connection points). */
export function nearestEnd(paths, x, y, maxDist = 3) {
  let best = null, bd = maxDist;
  for (const p of paths) {
    const t = p.d.split(/\s+/);
    let cmd = '';
    for (let i = 0; i < t.length;) {
      if (/^[MLCZ]$/.test(t[i])) { cmd = t[i++]; continue; }
      let px, py;
      if (cmd === 'C') { px = Number(t[i + 4]); py = Number(t[i + 5]); i += 6; } else { px = Number(t[i]); py = Number(t[i + 1]); i += 2; }
      const dd = Math.hypot(px - x, py - y);
      if (dd <= bd) { bd = dd; best = { x: px, y: py }; }
    }
  }
  return best;
}
