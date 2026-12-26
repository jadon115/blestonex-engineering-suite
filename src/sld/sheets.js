// SLD drawing set: overall diagram, one or more diagrams per board, power cable schedule and the load and
// supply check. Laid out on A3 in millimetres with the same primitives, title block and PDF writer as the
// other modules; on A4 the same layout is made smaller.
import { frameOf, frameAndTitle, tablePage, rowsPerTablePage, chunk, symbol, line, rect, text, dot, ring, textWidth, fitToFrame, scalePrims } from '../panel/sheets.js';
import { circlePath } from '../core/geometry.js';
import { isNum } from '../panel/model.js';
import { cableSize, ratingText } from './model.js';

const G = '#666', LIGHT = '#bbb', INK = '#111';
export const WAYS_PER_SHEET = { A3: 10, A4: 7 };
const BIG = { A3: 1, A4: 1.25 }; // letters are made larger before an A3 layout is reduced to A4, so they stay readable
const enlargeText = (prims, k) => (k === 1 ? prims : prims.map((p) => (p.type === 'text' ? { ...p, size: p.size * k } : p)));
const STARTER_NAME = { DOL: 'DOL', SD: 'Star-delta', SS: 'Soft starter', VFD: 'VFD' };
const amps = (v) => (isNum(v) ? `${v.toFixed(1)} A` : '?');
const mid = { anchor: 'middle' };

export const sldDocNumber = (project) => project.sld.docNumber || [project.meta.number, 'SLD'].filter(Boolean).join('-');
export const sldSize = (project) => project.sld.sheetSize || 'A3';
const supplyText = (sld, phases) => (phases === 1 ? `${sld.voltage1} V, single-phase, ${sld.hz} Hz` : `${sld.voltage} / ${sld.voltage1} V, 3-phase + N + PE, ${sld.hz} Hz`);
const brkText = (b) => (isNum(b.In) ? `${b.type} ${ratingText(b)} A` : `${b.type} ?`);
export const cableText = (c) => (cableSize(c) ? `${cableSize(c)} mm² ${c.material}` : '');

/** Symbol centred on x,y with leads reaching y - 9 and y + 9. */
function switchgear(o, type, x, y, std, s = 0.9) {
  const v = (a, b) => o.push(line([[x, a], [x, b]]));
  if (type === 'Fuse') { o.push(...symbol('fuse', std, { x, y }, s).prims); v(y - 9, y - 8.1); v(y + 8.1, y + 9); return; }
  if (type === 'Switch') { o.push(...symbol('contactNO', std, { x, y }, s).prims); if (std === 'iec') o.push(line([[x - 1.5, y - 3.6], [x + 1.5, y - 3.6]])); v(y - 9, y - 7); v(y + 7, y + 9); return; }
  o.push(...symbol('mcb1', std, { x, y }, s).prims);
}

/** A starter between y - 12 and y + 12. */
function starter(o, kind, x, y, std) {
  const v = (a, b) => o.push(line([[x, a], [x, b]]));
  if (kind === 'DOL') {
    o.push(...symbol('contactNO', std, { x, y }, 0.9).prims);
    if (std === 'iec') o.push({ type: 'path', d: `M ${x} ${y - 3.6} C ${x - 2.4} ${y - 3.6} ${x - 2.4} ${y - 6.6} ${x} ${y - 6.6}`, stroke: INK, width: 0.25 });
    v(y - 12, y - 7); v(y + 7, y + 12);
    return;
  }
  const h = 6.3;
  o.push(rect(x - 7.2, y - h, 14.4, 2 * h));
  v(y - 12, y - h); v(y + h, y + 12);
  // the box and its own leads are drawn above, so only the inside of the drive symbols is taken
  if (kind === 'VFD') o.push(...symbol('vfd', std, { x, y }, 0.9).prims.slice(1, 4));
  else if (kind === 'SS') o.push(...symbol('softStarter', std, { x, y }, 0.9).prims.slice(1, 2));
  else o.push(text(x, y + 1.2, 'Y / Δ', 3.2, { ...mid, bold: true }));
}

function sourceSymbol(o, kind, x, y, std, k = 0.9) {
  // drawn between y - 11 and y + 11 at k = 0.9
  const s = k / 0.9, v = (a, b) => o.push(line([[x, y + a * s], [x, y + b * s]]));
  if (kind === 'transformer') o.push(...symbol('transformer', std, { x, y }, k).prims);
  else if (kind === 'generator') { o.push(...symbol('generator', std, { x, y }, k).prims.slice(0, std === 'iec' ? 3 : 2)); v(5.4, 10.8); } else if (kind === 'solar') {
    o.push(rect(x - 6 * s, y - 5.4 * s, 12 * s, 10.8 * s), line([[x - 6 * s, y + 5.4 * s], [x + 6 * s, y - 5.4 * s]]), text(x - 2.8 * s, y - 1 * s, '=', 3.4 * s, mid), text(x + 2.8 * s, y + 4 * s, '~', 3.4 * s, mid));
    v(5.4, 10.8);
  } else { o.push({ type: 'path', d: `M ${x - 2.6 * s} ${y - 4 * s} L ${x + 2.6 * s} ${y - 4 * s} L ${x} ${y} Z`, stroke: INK, width: 0.25 }); v(-10.8, -4); v(0, 10.8); }
}

export function sourceLines(x) {
  const { s } = x;
  const kv = isNum(s.kVA) ? `${s.kVA} kVA` : '';
  const main = s.kind === 'transformer' ? [kv, `${s.hvKV ?? '?'} kV supply`, isNum(s.ukPct) ? `uk ${s.ukPct} %` : ''] : s.kind === 'generator' ? [kv, isNum(s.pf) ? `pf ${s.pf}` : ''] : [kv];
  const sub = [x.In ? amps(x.In) : '', isNum(x.faultKA) ? `fault level about ${x.faultKA.toFixed(1)} kA` : ''];
  return [`${x.tag}  ${main.filter(Boolean).join(', ')}`.trim(), sub.filter(Boolean).join(', ')];
}
const sourceName = (x) => x.s.name || { transformer: `Utility supply ${x.s.hvKV ?? '?'} kV`, utility: 'Utility supply', generator: 'Generator', solar: 'Solar inverter' }[x.s.kind];

const slash = (o, x, y, label, w = 60) => { o.push(line([[x - 2, y + 1], [x + 2, y - 1]])); if (label) o.push(text(x + 3, y + 1.2, label, 2.1, { maxW: w })); };

// ---------- one board ----------

/** The supplies of a board, down to its busbar at y = 97. */
function drawIncomers(o, n, std, refs) {
  const b = n.board;
  const main = [...n.feeds.map((w) => ({ w })), ...n.sources.filter((x) => !x.s.parallel).map((x) => ({ x }))];
  const par = n.sources.filter((x) => x.s.parallel).map((x) => ({ x, par: true }));
  const all = [...main, ...par];
  const m = main.length, xm = 215;
  const slot = all.length <= 1 ? [xm] : all.length === 2 && !par.length ? [140, 280] : all.map((_, i) => 40 + (370 * (i + 0.5)) / all.length);
  const labelW = all.length <= 1 ? 120 : all.length === 2 && !par.length ? 100 : 370 / all.length - 16;
  const co = m > 1 && b.changeover.mode !== 'none';
  const v = (x, a, c, w = 0.25) => o.push(line([[x, a], [x, c]], w));
  const label = (x, y, t, size = 2.4, extra = {}) => o.push(text(x + 7.5, y, t, size, { maxW: labelW, ...extra }));
  all.forEach((c, i) => {
    const x = slot[i];
    if (c.w) {
      const { w } = c, up = w.board;
      o.push(rect(x - 12, 22, 24, 10), text(x, 28.2, up.tag, 2.8, { ...mid, bold: true, maxW: 22 }));
      v(x, 32, 67);
      label(x + 6, 26, `From ${up.tag} ${up.board.name || ''}`.trim(), 2.4, { bold: true });
      label(x + 6, 29.8, `breaker ${w.f.breaker.tag} ${brkText(w.f.breaker)}${refs.has(up) ? `, ${refs.get(up)}` : ''}`, 2.1, { color: G });
      slash(o, x, 46, [w.f.cable.tag, cableText(w.f.cable), isNum(w.f.cable.lengthM) ? `${w.f.cable.lengthM} m` : ''].filter(Boolean).join('  '), labelW);
    } else {
      const { x: src } = c;
      const [l1, l2] = sourceLines(src);
      sourceSymbol(o, src.s.kind, x, 31, std);
      label(x, 25, sourceName(src), 2.6, { bold: true });
      label(x, 29.2, l1); label(x, 32.8, l2, 2.1, { color: G });
      if (c.par) label(x, 36.4, 'runs in parallel with the main supply', 2.1, { color: G });
      v(x, 41.8, 49);
      slash(o, x, 45.4, [src.s.cable.tag, cableText(src.s.cable), isNum(src.s.cable.lengthM) ? `${src.s.cable.lengthM} m` : ''].filter(Boolean).join('  '), labelW);
      switchgear(o, src.s.breaker.type, x, 58, std);
      label(x, 59, `${src.s.breaker.tag}  ${brkText(src.s.breaker)}`);
    }
    if (co && !c.par) {
      const cx = xm + (i - (m - 1) / 2) * 14;
      o.push(line([[x, 67], [x, 72], [cx, 72], [cx, 75]])); o.push(ring(cx, 75.9));
    } else v(x, 67, x === xm && !co ? 82 : 97);
  });
  if (co) {
    const cx0 = xm - ((m - 1) / 2) * 14;
    o.push(line([[xm, 84], [cx0 + 0.6, 76.9]], 0.4), dot(xm, 84));
    const c = b.changeover, tx = xm + ((m - 1) / 2) * 14 + 7;
    o.push(text(tx, 79, `${c.tag}  ${c.mode === 'auto' ? 'Automatic' : 'Manual'} changeover${isNum(c.In) ? ` ${c.In} A` : ''}`, 2.4), text(tx, 82.6, 'interlocked: one supply at a time', 2.1, { color: G }));
  }
  const single = co || slot.some((x, i) => x === xm && !all[i].par);
  if (single) {
    const y0 = co ? 84 : 82;
    if (isNum(b.mainSwitch.In)) {
      const k = 0.62;
      const part = []; switchgear(part, b.mainSwitch.type, 0, 0, std);
      o.push(...scalePrims(part, k, { x: xm, y: 89.6 }));
      v(xm, y0, 84.1); v(xm, 95.1, 97);
      o.push(text(xm + 6, 90.6, `${b.mainSwitch.tag}  ${brkText(b.mainSwitch)}${b.meter ? ', with energy meter' : ''}`, 2.4));
    } else {
      v(xm, y0, 97);
      if (b.meter) o.push({ type: 'path', d: circlePath(xm, 90, 1.5), stroke: INK, width: 0.25 }, line([[xm + 1.5, 90], [xm + 5, 90]]), text(xm + 6, 90.8, 'energy meter', 2.1));
    }
  }
}

function drawWay(o, w, x, std) {
  const { f } = w;
  const v = (a, b) => o.push(line([[x, a], [x, b]]));
  v(97, 101); o.push(dot(x, 97, 0.8));
  switchgear(o, f.breaker.type, x, 110, std);
  o.push(text(x + 4, 111, f.breaker.tag, 2.1, { maxW: 14 }));
  if (f.kind === 'spare') return;
  if (f.starter) { v(119, 121); starter(o, f.starter, x, 133, std); v(145, 158); } else v(119, 158);
  o.push(line([[x - 2, 152], [x + 2, 150]]), text(x + 3, 152.4, f.cable.tag, 2.1, { maxW: 14 }));
  const box = (t, size = 2.6) => o.push(rect(x - 9, 158, 18, 12), text(x, 165, t, size, { ...mid, bold: true, maxW: 16.5 }));
  if (f.kind === 'motor') o.push({ type: 'path', d: circlePath(x, 165, 7), stroke: INK, width: 0.35 }, text(x, 165, 'M', 3.4, { ...mid, bold: true }), text(x, 168.8, f.phases === 1 ? '1~' : '3~', 2.2, mid));
  else if (f.kind === 'lighting') o.push({ type: 'path', d: circlePath(x, 164, 6), stroke: INK, width: 0.35 }, line([[x - 4.24, 159.76], [x + 4.24, 168.24]]), line([[x - 4.24, 168.24], [x + 4.24, 159.76]]));
  else if (f.kind === 'sockets') box('Sockets');
  else if (f.kind === 'board' || f.kind === 'panel') box(w.tag || '?');
  else box('Load');
}

const loadText = (w) => (w.child ? `${w.child.total.P.toFixed(1)} kW running` : isNum(w.f.load) ? `${w.f.load} ${w.f.unit}` : '');
/** Rows of the table under the ways. Also used by the feeder CSV. */
export const WAY_ROWS = [
  ['Tag', (w) => (w.f.kind === 'spare' ? 'Spare' : w.tag)],
  ['Load', (w) => w.f.description || w.child?.board.name || w.panelName || ''],
  ['Rating', (w) => (w.f.kind === 'spare' ? '' : loadText(w))],
  ['Supply', (w) => (w.f.kind === 'spare' ? '' : w.f.phases === 1 ? `1-phase ${w.f.line || ''}`.trim() : '3-phase')],
  ['Starter', (w) => STARTER_NAME[w.f.starter] || ''],
  ['Duty', (w) => (w.f.kind === 'spare' ? '' : `${w.f.duty}${w.f.duty === 'duty' && isNum(w.f.demand) && w.f.demand !== 1 ? `, demand ${w.f.demand}` : ''}`)],
  ['Current Ib', (w) => (w.f.kind === 'spare' ? '' : w.load.missing.length ? '?' : amps(w.load.amps))],
  ['Protection In', (w) => brkText(w.f.breaker)],
  ['Cable', (w) => (w.f.kind === 'spare' ? '' : cableText(w.f.cable))],
  ['Cable type', (w) => (w.f.kind === 'spare' ? '' : w.f.cable.type)],
  ['Length', (w) => (w.f.kind !== 'spare' && isNum(w.f.cable.lengthM) ? `${w.f.cable.lengthM} m` : '')],
  ['Voltage drop', (w) => (w.f.kind === 'spare' ? '' : isNum(w.vd) ? `${w.vd.toFixed(1)} %` : w.drop ? `${w.drop.pct.toFixed(1)} % (cable)` : '')],
];

/** Split a text that is too wide at the space nearest its middle. */
function twoLines(t, w, big = 1) {
  if (textWidth(t, 2.3 * big) <= w) return [t];
  const at = [...t].map((c, i) => (c === ' ' ? i : -1)).filter((i) => i > 0).sort((a, b) => Math.abs(a - t.length / 2) - Math.abs(b - t.length / 2))[0];
  return at ? [t.slice(0, at), t.slice(at + 1)] : [t];
}

function boardPage(n, ways, part, parts, std, refs, sld, big) {
  const o = [];
  if (part === 0) drawIncomers(o, n, std, refs);
  else o.push(text(41, 88, `Continued from the previous sheet (${n.tag}, part ${part + 1} of ${parts})`, 2.6, { color: G }));
  const x0 = 42, x1 = 410;
  o.push(line([[40, 97], [x1, 97]], 1.1), text(41, 94.2, `${n.tag}   ${supplyText(sld, n.phases)}`, 2.8, { bold: true, maxW: part === 0 ? 90 : 200 }));
  if (part > 0) o.push({ type: 'path', d: 'M 36 97 L 40 95 L 40 99 Z', fill: INK, stroke: 'none', width: 0 });
  if (part < parts - 1) o.push({ type: 'path', d: 'M 414 97 L 410 95 L 410 99 Z', fill: INK, stroke: 'none', width: 0 });
  const w = (x1 - x0) / Math.max(8, ways.length);
  ways.forEach((q, i) => drawWay(o, q, x0 + w * (i + 0.5), std));
  let y = 175;
  const h = 5.7, xe = x0 + w * ways.length, y0 = y;
  if (ways.length) {
    o.push(rect(7, y, xe - 7, h, { fill: '#e8efe9' }));
    WAY_ROWS.forEach(([lab, get], k) => {
      o.push(text(8, y + 4, lab, 2.3, { bold: true }));
      if (lab === 'Load') { // long names go on two lines
        const cells = ways.map((q) => twoLines(get(q), w - 2, big));
        cells.forEach((c, i) => c.forEach((t, j) => o.push(text(x0 + w * (i + 0.5), y + 4 + j * 3.4, t, 2.3, { ...mid, maxW: w - 2 }))));
        if (cells.some((c) => c.length > 1)) y += 3.4;
      } else ways.forEach((q, i) => { const bad = lab === 'Voltage drop' && isNum(q.vd) && q.vd > q.limit; o.push(text(x0 + w * (i + 0.5), y + 4, get(q), 2.3, { ...mid, bold: k === 0 || bad, maxW: w - 2 })); });
      o.push(line([[7, y + h], [xe, y + h]], 0.15, { stroke: LIGHT }));
      y += h;
    });
    for (let i = 0; i <= ways.length; i++) o.push(line([[x0 + w * i, y0], [x0 + w * i, y]], 0.15, { stroke: LIGHT }));
  }
  const t = n.total;
  const load = n.phases === 1 ? amps(t.amps) : t.noPhase || Math.max(...t.mags) - Math.min(...t.mags) < 0.05 ? amps(t.amps) : `L1 ${amps(t.mags[0])}, L2 ${amps(t.mags[1])}, L3 ${amps(t.mags[2])}`;
  const loaded = n.sources.filter((x) => isNum(x.loading)).map((x) => `${x.tag} loaded to ${x.loading.toFixed(0)} %`);
  o.push(text(8, 250.6, `Running load (standby not counted): ${t.P.toFixed(1)} kW, ${t.S.toFixed(1)} kVA, ${load}${t.incomplete ? ' (not complete)' : ''}.   ${loaded.join(', ')}${loaded.length ? '.' : ''}`, 2.5, { bold: true, maxW: 400 }));
  const notes = boardNotes(n, ways);
  const lines = []; // wrapped to the sheet width
  for (const s of notes) { let cur = ''; for (const word of s.split(' ')) { if (textWidth(`${cur} ${word}`, 2.1 * big) > 395) { lines.push(cur); cur = word; } else cur = cur ? `${cur} ${word}` : word; } lines.push(cur); }
  lines.slice(0, 3).forEach((s, i) => o.push(text(8, 254.6 + i * 3.1, s, 2.1, { color: G })));
  return o;
}

/** Notes printed under a board: what BES did not check, and what the engineer accepted. */
function boardNotes(n, ways) {
  const out = [];
  const all = [...ways, ...n.sources];
  const un = all.filter((w) => w.findings.some((x) => x.what === 'rating')).map((w) => w.tag);
  const icu = all.filter((w) => w.findings.some((x) => x.what === 'icu' && x.level === 'warning')).length;
  const gen = [];
  if (un.length) gen.push(un.length === all.filter((w) => w.f?.kind !== 'spare').length ? 'Cable ratings not checked.' : `Cable rating not checked: ${un.join(', ')}.`);
  if (icu) gen.push('Some breaking capacities not checked.');
  gen.push(`Voltage drop is added up from the source.${n.fault ? ' Fault level is an estimate, not a short-circuit study.' : ''}`);
  const acc = all.filter((w) => w.findings.some((x) => x.accepted)).map((w) => w.tag);
  if (acc.length) gen.push(`Checks accepted by the engineer: ${acc.join(', ')} (see the list of accepted checks).`);
  out.push(gen.join(' '));
  return out;
}

// ---------- overall diagram ----------

const F3 = frameOf('A3'), AVAIL_W = F3.x1 - F3.x0 - 10, AVAIL_H = F3.bottom - F3.top - 24;
const WIDEST = AVAIL_W / 0.8; // a wider diagram would get too small to read, so it goes on more sheets

/** Sources and boards as trees, spread over as many sheets as needed: [[tree, ...], ...]. */
function overallPages(sldD) {
  const seen = new Set();
  const build = (n) => {
    seen.add(n);
    const kids = n.ways.filter((w) => w.child && !seen.has(w.child)).map((w) => ({ w, t: seen.has(w.child) ? null : build(w.child) })).filter((k) => k.t);
    return tree(n, kids);
  };
  const tree = (n, kids, more = false) => {
    const own = Math.max(66, (more ? 0 : n.sources.length * 50) + (n.feeds.length ? 24 : 0));
    return { n, kids, more, w: Math.max(own, kids.reduce((s, k) => s + k.t.w, 0)), depth: 1 + Math.max(0, ...kids.map((k) => k.t.depth)) };
  };
  const roots = sldD.boards.filter((n) => !n.feeds.length).map(build);
  for (const n of sldD.boards) if (!seen.has(n)) roots.push(build(n));
  // a root with too many boards below it is repeated on the next sheet with the rest of them
  const parts = roots.flatMap((r) => {
    if (r.w <= WIDEST || r.kids.length < 2) return [r];
    const groups = [[]]; let w = 0;
    for (const k of r.kids) { if (w + k.t.w > WIDEST && groups.at(-1).length) { groups.push([]); w = 0; } groups.at(-1).push(k); w += k.t.w; }
    return groups.map((g, i) => tree(r.n, g, i > 0));
  });
  const pages = [[]]; let w = 0;
  for (const p of parts) { if (pages.at(-1).length && w + p.w > WIDEST) { pages.push([]); w = 0; } pages.at(-1).push(p); w += p.w; }
  return pages;
}

/** One sheet of the overall diagram: {prims in A3 coordinates, scale}. */
function overall(sldD, roots, refs, std, big) {
  const W = roots.reduce((s, r) => s + r.w, 0), depth = Math.max(0, ...roots.map((r) => r.depth));
  const TOP = 62, LEVEL = 62;
  const o = [];
  const place = (t, x, level, viaX) => {
    const { n } = t, y = TOP + level * LEVEL, xc = x + t.w / 2;
    const half = t.w / 2 - 5;
    o.push(line([[xc - half, y], [xc + half, y]], 1.1));
    // the name stays left of the first way down, the count right of the last
    const kidsW = t.kids.reduce((q, k) => q + k.t.w, 0), kx0 = x + (t.w - kidsW) / 2;
    const drop = (k, at) => at + k.t.w / 2 - (k.t.n.sources.length ? 12 : 0);
    const nameW = t.kids.length ? drop(t.kids[0], kx0) - (xc - half) - 2 : half * 1.4;
    o.push(text(xc - half, y + 4.8, `${n.tag}${t.more ? ' (continued)' : ''}`, 2.8, { bold: true, maxW: nameW }), text(xc - half, y + 8.4, n.board.name || '', 2.3, { maxW: nameW }), text(xc - half, y + 11.8, [`${n.total.P.toFixed(0)} kW`, amps(n.total.amps), refs.get(n)].filter(Boolean).join(', '), 2.2, { color: G, maxW: nameW }));
    // own sources above the bar
    const room = viaX === null ? t.w : t.w / 2 - 6;
    const sx0 = viaX === null ? x : xc + 6;
    if (!t.more) n.sources.forEach((s, i) => {
      const sx = sx0 + (room * (i + 0.5)) / n.sources.length - (viaX === null ? 14 : 8);
      const ys = y - 38;
      sourceSymbol(o, s.s.kind, sx, ys, std, 0.7);
      const part = []; switchgear(part, s.s.breaker.type, 0, 0, std);
      o.push(...scalePrims(part, 0.7, { x: sx, y: y - 17 }), line([[sx, ys + 8.4], [sx, y - 23.3]]), line([[sx, y - 10.7], [sx, y]]), dot(sx, y));
      const mw = room / n.sources.length - 10;
      o.push(text(sx + 6, ys - 2, sourceName(s), 2.2, { bold: true, maxW: mw }), text(sx + 6, ys + 1.4, sourceLines(s)[0], 2.1, { maxW: mw }), text(sx + 6, ys + 4.8, isNum(s.loading) ? `loaded to ${s.loading.toFixed(0)} %` : s.s.parallel ? 'in parallel' : '', 2.1, { color: G, maxW: mw }), text(sx + 4, y - 16, `${s.s.breaker.tag} ${brkText(s.s.breaker)}`, 2.1, { maxW: mw }));
    });
    if (n.incomers > 1 && !t.more) {
      // the interlock between the main supplies; the solar inverter is not part of it
      const none = n.board.changeover.mode === 'none';
      const at = n.sources.flatMap((c, i) => (c.s.parallel ? [] : [sx0 + (room * (i + 0.5)) / n.sources.length - (viaX === null ? 14 : 8)]));
      if (viaX !== null) at.unshift(viaX);
      if (!none) for (const px of at) o.push(line([[px - 1.6, y - 6], [px + 1.6, y - 6]], 0.35));
      if (!none) o.push(line([[at[0], y - 6], [at.at(-1), y - 6]], 0.2, { dash: [1.6, 1] }));
      o.push(text(at[0] + 3, y - 3, none ? 'NO CHANGEOVER' : `${n.board.changeover.tag} ${n.board.changeover.mode === 'auto' ? 'automatic' : 'manual'} changeover`, 2.1, { bold: none, maxW: Math.max(20, at.at(-1) - at[0] - 5) }));
    }
    const other = n.feeds.slice(1).map((w) => `${w.board.tag} ${w.f.breaker.tag}`);
    if (other.length) o.push(text(xc - half, y + 15.2, `also fed from ${other.join(', ')}`, 2.1, { color: G, maxW: nameW }));
    const plain = n.ways.filter((w) => !w.child && w.f.kind !== 'spare').length;
    if (plain) o.push(text(xc + half, y + 4.8, `${plain}${t.kids.length ? ' other' : ''} way(s)`, 2.1, { anchor: 'end', color: G, maxW: half * 0.6 }));
    let kx = kx0;
    for (const k of t.kids) {
      const cx = drop(k, kx), yb = y + LEVEL;
      const part = []; switchgear(part, k.w.f.breaker.type, 0, 0, std);
      o.push(dot(cx, y), line([[cx, y], [cx, y + 15.7]]), ...scalePrims(part, 0.7, { x: cx, y: y + 22 }), line([[cx, y + 28.3], [cx, yb]]), dot(cx, yb));
      const mw = 34;
      o.push(text(cx + 4, y + 21, k.w.f.breaker.tag, 2.1, { maxW: mw }), text(cx + 4, y + 24.4, brkText(k.w.f.breaker), 2.1, { maxW: mw }));
      if (k.t.n.sources.length) o.push(text(cx - 3, y + 38, k.w.f.cable.tag, 2.1, { anchor: 'end', maxW: 20 }), line([[cx - 2, y + 38], [cx + 2, y + 36]]));
      else slash(o, cx, y + 36, [k.w.f.cable.tag, cableText(k.w.f.cable)].filter(Boolean).join(' '), mw);
      place(k.t, kx, level + 1, cx);
      kx += k.t.w;
    }
  };
  let x = 0;
  for (const r of roots) { place(r, x, 0, null); x += r.w; }
  // fit into the drawing area
  const H = TOP + (depth - 1) * LEVEL + 16;
  const k = W ? Math.min(1.15, AVAIL_W / W, AVAIL_H / H) : 1;
  const prims = scalePrims(enlargeText(o, big), k, { x: F3.x0 + 5 + (AVAIL_W - W * k) / 2, y: F3.top + 12 });
  prims.push(...enlargeText([text(F3.x0 + 4, F3.top + 7, `Overall single-line diagram   ${supplyText(sldD.sld, 3)}`, 3.2, { bold: true }),
    text(F3.x0 + 4, F3.bottom - 4, 'Currents are running loads: duty ways with their demand factors, standby not counted. Fault level is an estimate at the transformer, not a short-circuit study.', 2.1, { color: G })], big));
  return { prims, scale: k };
}

// ---------- the whole set ----------

export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * d: deriveSld() result. opts: {size, std, party, pending: {code,date,by,description} | null}
 * Returns {sheets, docNumber, fingerprint (of the drawing itself, without title block)}
 */
export function buildSldSheets(project, d, opts = {}) {
  const size = opts.size || sldSize(project), F = frameOf(size), std = opts.std || 'iec', { sld } = d;
  const rpp = rowsPerTablePage(F);
  const big = BIG[size] || 1;
  const trees = overallPages(d);
  const parts = d.boards.map((n) => ({ n, groups: chunk(n.ways, WAYS_PER_SHEET[size] || 10) }));
  const refs = new Map();
  let no = trees.length + 1;
  for (const p of parts) { refs.set(p.n, `sheet ${no}`); no += p.groups.length; }
  const pages = [];
  trees.forEach((t, i) => pages.push({ kind: 'overall', title: `Overall single-line diagram${trees.length > 1 ? ` (${i + 1}/${trees.length})` : ''}`, heading: '', prims: fitToFrame(overall(d, t, refs, std, big).prims, 'A3', F) }));
  for (const { n, groups } of parts) groups.forEach((g, i) => pages.push({ kind: 'board', boardId: n.board.id, title: `Single-line diagram ${n.tag}${groups.length > 1 ? ` (${i + 1}/${groups.length})` : ''}`, heading: [n.tag, n.board.name].filter(Boolean).join('  '), prims: fitToFrame(enlargeText(boardPage(n, g, i, groups.length, std, refs, sld, big), big), 'A3', F) }));

  const cab = d.cables.map(({ c, from, to, load, amps: a, drop }) => [c.tag, from, to, load, c.type, cableText(c), isNum(c.lengthM) ? String(c.lengthM) : '', isNum(a) ? a.toFixed(1) : '?', isNum(c.ratingA) ? String(Math.round(c.ratingA * (isNum(c.derate) ? c.derate : 1) * Math.max(1, c.runs || 1) * 10) / 10) : 'not checked', isNum(drop) ? drop.toFixed(2) : '']);
  chunk(cab, rpp).forEach((rows, i, all) => pages.push({ kind: 'cables', title: `Power cable schedule${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, prims: tablePage(F, 'Power cable schedule', [
    { label: 'Cable', w: 8 }, { label: 'From', w: 9 }, { label: 'To', w: 11 }, { label: 'Load', w: 20 }, { label: 'Type', w: 13 }, { label: 'Size', w: 16 }, { label: 'Length m', w: 9, align: 'right' }, { label: 'Load A', w: 8, align: 'right' }, { label: 'Rating A', w: 10, align: 'right' }, { label: 'Drop %', w: 8, align: 'right' },
  ], rows) }));

  const sum = [
    ...d.sources.map((x) => [x.tag, sourceName(x), x.board?.tag || 'nothing', isNum(x.s.kVA) ? `${x.s.kVA} kVA` : '', amps(x.In ?? undefined).replace('?', ''), x.s.parallel ? 'in parallel' : x.board ? amps(x.board.total.amps) : '', isNum(x.loading) ? `${x.loading.toFixed(0)} %` : '', isNum(x.faultKA) ? `${x.faultKA.toFixed(1)} kA` : '', isNum(x.drop?.pct) ? `${x.drop.pct.toFixed(1)} %` : '']),
    ...d.boards.map((n) => [n.tag, n.board.name || 'Board', n.vd.paths.map((p) => p.from).join(', ') || 'nothing', `${n.total.P.toFixed(1)} kW, ${n.total.S.toFixed(1)} kVA`, '', amps(n.total.amps), '', n.fault ? `${n.fault.exact ? '' : 'below '}${n.fault.kA.toFixed(1)} kA` : '', isNum(n.vd.pct) ? `${n.vd.pct.toFixed(1)} %` : '']),
  ];
  chunk(sum, rpp).forEach((rows, i, all) => pages.push({ kind: 'summary', title: `Load and supply summary${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, prims: tablePage(F, 'Load and supply summary', [
    { label: 'Tag', w: 9 }, { label: 'Name', w: 20 }, { label: 'Feeds / fed from', w: 15 }, { label: 'Rating or running load', w: 20 }, { label: 'Rated current', w: 11 }, { label: 'Running current', w: 12 }, { label: 'Loading', w: 8 }, { label: 'Fault level', w: 11 }, { label: 'Voltage drop', w: 10 },
  ], rows, { subtitle: 'worst drop up to each board' }) }));

  const acc = [...d.sources, ...d.boards.flatMap((n) => n.ways)].flatMap((w) => w.findings.filter((x) => x.accepted).map((x) => [w.label || w.tag, x.message, String((w.f || w.s).accept).trim()]));
  if (acc.length) chunk(acc, rpp).forEach((rows, i, all) => pages.push({ kind: 'accepted', title: `Accepted checks${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, prims: tablePage(F, 'Accepted checks', [
    { label: 'Tag', w: 14 }, { label: 'What the check found', w: 46 }, { label: 'Why the engineer accepts it', w: 40 },
  ], rows) }));

  const revisions = [...(sld.issues || []).map(({ code, date, by, description }) => ({ code, date, by, description })), ...(opts.pending ? [opts.pending] : [])];
  const fingerprint = hash(JSON.stringify([size, pages.map((p) => [p.title, p.heading, p.prims])]));
  const base = { project, panel: { structure: '=SLD' }, party: opts.party, docNumber: sldDocNumber(project), revisions, currentRev: revisions.at(-1)?.code || '', total: pages.length };
  const sheets = pages.map((p, i) => ({ number: i + 1, kind: p.kind, title: p.title, boardId: p.boardId || null, size: F.size, W: F.W, H: F.H, prims: [...p.prims, ...frameAndTitle(F, { number: i + 1, title: p.title }, { ...base, panelTitle: p.heading || sld.title || project.meta.name || 'Power supply' })] }));
  return { sheets, docNumber: base.docNumber, fingerprint };
}
