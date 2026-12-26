// Drawing sheets for a panel: index, I/O list, schematics (loops side by side), terminal plan, cable
// schedule and wire list. Every sheet is a list of primitives in millimetres (origin top-left, y down),
// the same primitives the screen draws as SVG and the PDF exporter draws as vectors, so they always match.
import { builtinSymbol } from '../library/symbols.js';
import { transformPath } from '../core/symbols.js';
import { circlePath } from '../core/geometry.js';
import { formatDate } from '../core/model.js';
import { needsOf } from './allocate.js';
import { isNum } from './model.js';
import { wireMarking } from './derive.js';

export const SIZES = { A4: [297, 210], A3: [420, 297] };
const INK = '#111', GREY = '#666', LIGHT = '#bbb';
const MARGIN = 5, GRID_H = 5, TB_H = 27, COL_MIN = 64;

/** Average glyph width of DejaVu Sans Condensed (em). Used to fit text; the PDF writer measures exactly. */
const EM = 0.56;
export const textWidth = (t, size) => String(t ?? '').length * size * EM;
/** Cut text to a width, ending with … when cut. */
export function fitText(t, size, maxW) {
  const s = String(t ?? '');
  if (textWidth(s, size) <= maxW) return s;
  const n = Math.max(1, Math.floor(maxW / (size * EM)) - 1);
  return `${s.slice(0, n)}…`;
}

export const line = (pts, w = 0.25, extra = {}) => ({ type: 'path', d: `M ${pts.map((p) => `${r(p[0])} ${r(p[1])}`).join(' L ')}`, stroke: INK, width: w, ...extra });
export const rect = (x, y, w, h, extra = {}) => ({ type: 'path', d: `M ${r(x)} ${r(y)} L ${r(x + w)} ${r(y)} L ${r(x + w)} ${r(y + h)} L ${r(x)} ${r(y + h)} Z`, stroke: INK, width: 0.25, ...extra });
export const text = (x, y, t, size = 2.5, extra = {}) => ({ type: 'text', x: r(x), y: r(y), text: String(t ?? ''), size, color: INK, anchor: 'start', bold: false, ...extra });
export const dot = (x, y, rad = 0.55) => ({ type: 'path', d: circlePath(x, y, rad), fill: INK, stroke: 'none', width: 0 });
export const ring = (x, y, rad = 0.9) => ({ type: 'path', d: circlePath(x, y, rad), stroke: INK, width: 0.25, fill: '#ffffff' });
function r(v) { return Math.round(v * 1000) / 1000; }

const MARK = 1.5;
/**
 * Wire mark written along a vertical wire (reads bottom to top), centred between y0 and y1 (y0 < y1).
 * side 'left' puts it just left of the wire, 'right' just right of it. Shrinks to fit the gap.
 */
function wireMark(out, mark, wx, y0, y1, side = 'left') {
  if (!mark && mark !== 0) return;
  const bx = side === 'left' ? wx - 0.7 : wx + 0.7 + MARK * 0.78;
  out.push(text(bx, (y0 + y1) / 2, mark, MARK, { anchor: 'middle', rot: 90, maxW: Math.max(2, y1 - y0) }));
}

/** Geometry of a sheet of the given size. */
export function frameOf(size = 'A4') {
  const [W, H] = SIZES[size] || SIZES.A4;
  const x0 = MARGIN, x1 = W - MARGIN, y0 = MARGIN, y1 = H - MARGIN;
  return { size, W, H, x0, x1, y0, y1, top: y0 + GRID_H, bottom: y1 - TB_H, colW: (x1 - x0) / 10 };
}

/** Move and scale primitives. */
export function scalePrims(prims, k, at) {
  return prims.map((p) => (p.type === 'text'
    ? { ...p, x: p.x * k + at.x, y: p.y * k + at.y, size: p.size * k, ...(p.maxW ? { maxW: p.maxW * k } : {}) }
    : { ...p, d: transformPath(p.d, at, k, 0), width: (p.width || 0) * k, ...(p.dash ? { dash: p.dash.map((q) => q * k) } : {}) }));
}

/** A drawing laid out for one sheet size, scaled to fill the drawing area of another frame. */
export function fitToFrame(prims, from, F) {
  if (F.size === from) return prims;
  const A = frameOf(from);
  const k = Math.min((F.x1 - F.x0) / (A.x1 - A.x0), (F.bottom - F.top) / (A.bottom - A.top));
  return scalePrims(prims, k, { x: F.x0 - A.x0 * k, y: F.top - A.top * k });
}

/** Grid column (0-9) of an x position. */
export const gridCol = (F, x) => Math.max(0, Math.min(9, Math.floor((x - F.x0) / F.colW)));

// ---------- schematic: one loop column ----------

export function symbol(id, std, at, s = 0.7) {
  const sy = builtinSymbol(id, std);
  return {
    prims: sy.paths.map((p) => ({ type: 'path', d: transformPath(p.d, at, s, 0), stroke: p.fill ? 'none' : INK, fill: p.fill ? INK : undefined, width: 0.25, dash: p.dash })),
    conn: (name) => { const c = sy.conns.find((k) => k.name === name); return c ? { x: at.x + c.x * s, y: at.y + c.y * s } : at; },
  };
}

/** Rails are drawn once per sheet; each loop gets a column of width w starting at x. */
function drawLoop(out, L, x, w, Y, std, panel, opts) {
  const v = L.values;
  const exp = L.exp;
  const wireOf = (from, to) => { const k = exp.wires.find((x) => x.from === from && x.to === to); return k ? { ...k, mark: wireMarking(k) } : {}; };
  const size = (mm2) => (isNum(mm2) ? mm2.toFixed(mm2 < 1 ? 2 : 1) : '');
  const cx = x + w / 2;
  const bw = 44, bx = cx - bw / 2;
  const xs = { sp: bx + 6, sn: bx + 14, op: bx + 28, on: bx + 36, ip: bx + 6, inn: bx + 14 };
  drawReceiver(out, v, xs, bx + 20, Y, opts);
  // barrier box
  out.push(rect(bx, Y.bTop, bw, Y.bH, { dash: [1.5, 0.9] }));
  out.push(text(bx - 1.5, Y.bTop + 4, v.barrier, 2.8, { bold: true, anchor: 'end' }));
  out.push(text(cx, Y.bTop + Y.bH / 2 + 1, v.model, 2.0, { anchor: 'middle', maxW: bw - 4 }));
  if (L.row.ex) out.push(text(bx + 1, Y.bTop + Y.bH - 1.2, 'Ex i side below', 1.6, { color: GREY }));
  const termTop = (xx, label, sign) => { out.push(ring(xx, Y.bTop)); out.push(text(xx + 1.1, Y.bTop - 1.2, label, 1.7)); out.push(text(xx, Y.bTop + 2.8, sign, 1.8, { anchor: 'middle' })); };
  const termBot = (xx, label, sign) => { out.push(ring(xx, Y.bBot)); out.push(text(xx + 1.1, Y.bBot + 2.6, label, 1.7)); out.push(text(xx, Y.bBot - 1.2, sign, 1.8, { anchor: 'middle' })); };
  termTop(xs.sp, v.supPlus, '+'); termTop(xs.sn, v.supMinus, '-'); termTop(xs.op, v.outPlus, '+'); termTop(xs.on, v.outMinus, '-');
  termBot(xs.ip, v.inPlus, '+'); termBot(xs.inn, v.inMinus, '-');
  // supply drops to the rails, marked with their potential
  out.push(line([[xs.sp, Y.bTop - 0.9], [xs.sp, Y.rail24]]), dot(xs.sp, Y.rail24));
  out.push(line([[xs.sn, Y.bTop - 0.9], [xs.sn, Y.rail0]]), dot(xs.sn, Y.rail0));
  const ws = wireOf(`${v.barrier}:${v.supPlus}`, v.pos24), wn = wireOf(`${v.barrier}:${v.supMinus}`, v.pos0);
  out.push(text(xs.sp - 0.6, Y.bTop - 4, `${ws.colour || ''} ${size(ws.mm2)}`.trim(), 1.6, { anchor: 'end' }));
  out.push(text(xs.sn + 0.6, Y.bTop - 4, `${wn.colour || ''} ${size(wn.mm2)}`.trim(), 1.6));
  const mTop = Y.rail0 + 2, mBot = Y.bTop - 6.5;
  wireMark(out, ws.mark, xs.sp, mTop, mBot, 'left');
  wireMark(out, wn.mark, xs.sn, mTop, mBot, 'right');
  // outputs up to the receiver (crossing the rails without a connection)
  out.push(line([[xs.op, Y.bTop - 0.9], [xs.op, Y.rxTop + Y.rxH]]), line([[xs.on, Y.bTop - 0.9], [xs.on, Y.rxTop + Y.rxH]]));
  const wo1 = wireOf(`${v.barrier}:${v.outPlus}`, `${v.receiver}:${v.rxPlus}`), wo2 = wireOf(`${v.barrier}:${v.outMinus}`, `${v.receiver}:${v.rxMinus}`);
  out.push(text(xs.op - 0.6, Y.bTop - 4, `${wo1.colour || ''} ${size(wo1.mm2)}`.trim(), 1.6, { anchor: 'end' }));
  out.push(text(xs.on + 0.6, Y.bTop - 4, `${wo2.colour || ''} ${size(wo2.mm2)}`.trim(), 1.6));
  wireMark(out, wo1.mark, xs.op, mTop, mBot, 'left');
  wireMark(out, wo2.mark, xs.on, mTop, mBot, 'right');
  if (wo1.cable) out.push(text(xs.on + 1.2, Y.rxTop + Y.rxH + 3.6, wo1.cable.toUpperCase(), 1.5, { color: GREY }));
  // inputs down to the terminal strip
  const tY = Y.strip;
  const t1 = Number(v.t1), t2 = Number.isFinite(t1) ? t1 + 1 : '?';
  out.push(line([[xs.ip, Y.bBot + 0.9], [xs.ip, tY - 0.9]]), line([[xs.inn, Y.bBot + 0.9], [xs.inn, tY - 0.9]]));
  const wi1 = wireOf(`${v.strip}:${v.t1}`, `${v.barrier}:${v.inPlus}`), wi2 = wireOf(`${v.strip}:${t2}`, `${v.barrier}:${v.inMinus}`);
  out.push(text(xs.ip - 0.6, Y.bBot + 6.5, `${wi1.colour || ''} ${size(wi1.mm2)}`.trim(), 1.6, { anchor: 'end' }));
  out.push(text(xs.inn + 0.6, Y.bBot + 6.5, `${wi2.colour || ''} ${size(wi2.mm2)}`.trim(), 1.6));
  wireMark(out, wi1.mark, xs.ip, Y.bBot + 8.5, tY - 2.5, 'left');
  wireMark(out, wi2.mark, xs.inn, Y.bBot + 8.5, tY - 2.5, 'right');
  drawFieldSide(out, L, xs, cx, w, Y, std, opts, wireOf);
  return { x: cx };
}

function drawReceiver(out, v, xs, rx0, Y, opts) {
  const rw = 24;
  out.push(rect(rx0, Y.rxTop, rw, Y.rxH, { dash: [1.5, 0.9] }));
  out.push(text(rx0 + rw / 2, Y.rxTop + 4.2, v.receiver, 2.6, { anchor: 'middle', bold: true, maxW: rw - 2 }));
  out.push(text(rx0 + rw / 2, Y.rxTop + 7.6, opts.receiverName || '', 1.8, { anchor: 'middle', color: GREY, maxW: rw - 2 }));
  out.push(text(xs.op - 0.6, Y.rxTop + Y.rxH - 1.2, v.rxPlus, 1.8, { anchor: 'end', maxW: 10 }));
  out.push(text(xs.on + 0.6, Y.rxTop + Y.rxH - 1.2, v.rxMinus, 1.8, { maxW: 10 }));
}

/** A 2-wire loop with no barrier: strip straight to the PLC card, powered by the card or from the 24 V rail. */
function drawDirect(out, L, x, w, Y, std, panel, opts) {
  const v = L.values;
  const from24 = L.typ.drawing === 'ai-24v';
  const wireOf = (from, to) => { const k = L.exp.wires.find((q) => q.from === from && q.to === to); return k ? { ...k, mark: wireMarking(k) } : {}; };
  const label = (k) => `${k.colour || ''} ${isNum(k.mm2) ? k.mm2.toFixed(k.mm2 < 1 ? 2 : 1) : ''}`.trim();
  const cx = x + w / 2, bx = cx - 22;
  const op = bx + 28, on = bx + 36;
  const xs = { op, on, ip: from24 ? bx + 14 : op, inn: from24 ? op : on };
  drawReceiver(out, v, xs, bx + 20, Y, opts);
  const t1 = Number(v.t1), t2 = Number.isFinite(t1) ? t1 + 1 : '?';
  const rxB = Y.rxTop + Y.rxH, tTop = Y.strip - 0.9, mTop = Y.rail0 + 8, mBot = Y.strip - 6;
  const run = (wx, y0, k, side) => {
    out.push(line([[wx, tTop], [wx, y0]]));
    out.push(text(wx + (side === 'left' ? -0.6 : 0.6), Y.strip - 4, label(k), 1.6, side === 'left' ? { anchor: 'end' } : {}));
    wireMark(out, k.mark, wx, mTop, mBot, side);
  };
  if (from24) {
    run(xs.ip, Y.rail24, wireOf(`${v.strip}:${v.t1}`, v.pos24), 'left');
    out.push(dot(xs.ip, Y.rail24), text(xs.ip - 0.6, Y.strip - 6.4, 'fused', 1.6, { anchor: 'end', color: GREY }));
    run(xs.inn, rxB, wireOf(`${v.strip}:${t2}`, `${v.receiver}:${v.rxPlus}`), 'right');
    const k0 = wireOf(`${v.receiver}:${v.rxMinus}`, v.pos0);
    out.push(line([[on, rxB], [on, Y.rail0]]), dot(on, Y.rail0), text(on + 0.8, rxB + 3.4, `${label(k0)}  ${k0.mark || ''}`.trim(), 1.6));
  } else {
    run(xs.ip, rxB, wireOf(`${v.strip}:${v.t1}`, `${v.receiver}:${v.rxPlus}`), 'left');
    run(xs.inn, rxB, wireOf(`${v.strip}:${t2}`, `${v.receiver}:${v.rxMinus}`), 'right');
  }
  drawFieldSide(out, L, xs, cx, w, Y, std, opts, wireOf);
  return { x: cx };
}

/** Terminal strip, field cable (through a junction box when there is one) and the instrument. */
function drawFieldSide(out, L, xs, cx, w, Y, std, opts, wireOf) {
  const v = L.values, tY = Y.strip;
  const t1 = Number(v.t1), t2 = Number.isFinite(t1) ? t1 + 1 : '?';
  // strip terminals: IEC terminal circles with the number beside
  out.push(ring(xs.ip, tY), ring(xs.inn, tY));
  out.push(text(xs.ip - 1.3, tY + 0.8, v.t1, 2.0, { anchor: 'end' }), text(xs.inn + 1.3, tY + 0.8, t2, 2.0));
  if (opts.stripLabel) out.push(text(xs.ip - 5, tY + 0.9, v.strip, 2.6, { anchor: 'end', bold: true }));
  // field cable
  const cTop = tY + 0.9, fy = Y.field;
  const tx = symbol('transmitter', std, { x: (xs.ip + xs.inn) / 2, y: fy }, 0.7);
  const cp = tx.conn('+'), cn = tx.conn('-');
  out.push(line([[xs.ip, cTop], [xs.ip, fy - 11], [cp.x, fy - 11], [cp.x, cp.y]]));
  out.push(line([[xs.inn, cTop], [xs.inn, fy - 11], [cn.x, fy - 11], [cn.x, cn.y]]));
  const via = L.via;
  const cy = via ? tY + 7 : Y.cable;
  const ellipse = (y) => out.push({ type: 'path', d: `M ${r(xs.ip - 2.5)} ${r(y)} C ${r(xs.ip - 2.5)} ${r(y - 2)} ${r(xs.inn + 2.5)} ${r(y - 2)} ${r(xs.inn + 2.5)} ${r(y)} C ${r(xs.inn + 2.5)} ${r(y + 2)} ${r(xs.ip - 2.5)} ${r(y + 2)} ${r(xs.ip - 2.5)} ${r(y)} Z`, stroke: INK, width: 0.25 });
  ellipse(cy);
  const farP = via ? `${via.jb.strip}:${via.terminals[0].number}` : `${v.loop}:+`, farN = via ? `${via.jb.strip}:${via.terminals[1].number}` : `${v.loop}:-`;
  const wf1 = wireOf(farP, `${v.strip}:${v.t1}`), wf2 = wireOf(farN, `${v.strip}:${t2}`);
  out.push(text(xs.ip - 0.6, cy - 3, wf1.colour, 1.7, { anchor: 'end' }), text(xs.inn + 0.6, cy - 3, wf2.colour, 1.7));
  out.push(text(xs.inn + 4, cy + 0.8, v.cable, 2.4, { bold: true }));
  if (opts.cableText) out.push(text(xs.inn + 4, cy + 3.8, opts.cableText, 1.7, { maxW: w / 2 - 6 }));
  if (via) {
    const jy = tY + 13, sy = tY + 18.4;
    out.push(ring(xs.ip, jy), ring(xs.inn, jy));
    out.push(text(xs.ip - 1.3, jy + 0.8, via.terminals[0].number, 1.8, { anchor: 'end' }), text(xs.inn + 1.3, jy + 0.8, via.terminals[1].number, 1.8));
    out.push(text(xs.inn + 5, jy + 0.8, `${via.jb.tag} ${via.jb.strip}`, 2.0, { bold: true, maxW: w / 2 - 8 }));
    ellipse(sy);
    out.push(text(xs.ip - 3, sy + 0.6, via.terminals[0].field.colour, 1.6, { anchor: 'end' }), text(xs.inn + 3, sy + 0.6, via.terminals[1].field.colour, 1.6));
    out.push(text(xs.inn + 7, sy + 0.6, via.spur.tag, 2.0, { maxW: w / 2 - 10 }));
  }
  out.push(...tx.prims);
  out.push(text(cx, Y.field + 8, v.loop, 2.8, { anchor: 'middle', bold: true, maxW: w - 4 }));
  out.push(text(cx, Y.field + 11.4, `${v.service || ''}`, 2.0, { anchor: 'middle', maxW: w - 4 }));
  const range = v.low !== '' && v.high !== '' ? `${v.low} ... ${v.high} ${v.unit || ''}`.trim() : '';
  out.push(text(cx, Y.field + 14.4, [range, '4-20 mA'].filter(Boolean).join(', '), 1.8, { anchor: 'middle', color: GREY, maxW: w - 4 }));
  if (L.row.fieldLocation) out.push(text(cx, Y.field + 17.2, L.row.fieldLocation, 1.7, { anchor: 'middle', color: GREY, maxW: w - 4 }));
}

/** Drawings built in code, by a typical's drawing id. */
const DRAWINGS = { 'rn221n-loop': drawLoop, 'ai-card': drawDirect, 'ai-24v': drawDirect };
export const isDrawn = (typ) => !!DRAWINGS[typ?.drawing];

function schematicPage(F, loops, ctx) {
  const out = [];
  const n = loops.length;
  const per = ctx.perSheet;
  const w = (F.x1 - F.x0 - 14) / per;
  const Y = { rxTop: F.top + 4, rxH: 13, rail24: F.top + 25, rail0: F.top + 31, bTop: F.top + 56, bH: 22 };
  Y.bBot = Y.bTop + Y.bH; Y.strip = Y.bBot + 26; Y.cable = Y.strip + 12; Y.field = Y.strip + 33;
  const { panel } = ctx;
  // rails across the sheet with their potential names
  out.push(line([[F.x0 + 2, Y.rail24], [F.x1 - 2, Y.rail24]], 0.35), line([[F.x0 + 2, Y.rail0], [F.x1 - 2, Y.rail0]], 0.35));
  out.push(text(F.x0 + 2, Y.rail24 - 1, panel.pos24, 2.4, { bold: true }), text(F.x0 + 2, Y.rail0 - 1, panel.pos0, 2.4, { bold: true }));
  out.push(text(F.x1 - 2, Y.rail24 - 1, ctx.supplyNote || '', 1.7, { anchor: 'end', color: GREY }));
  const placed = [];
  const seenCable = new Set(), seenStrip = new Set();
  for (let i = 0; i < n; i++) {
    const L = loops[i];
    const x = F.x0 + 14 + i * w;
    const rx = (panel.receivers || []).find((k) => k.id === L.row.alloc?.receiverId);
    const cable = ctx.cables.find((c) => c.id === L.row.alloc?.cableId);
    const firstCable = cable && !seenCable.has(cable.id); if (cable) seenCable.add(cable.id);
    const firstStrip = !seenStrip.has(L.values.strip); seenStrip.add(L.values.strip);
    const res = DRAWINGS[L.typ.drawing](out, L, x, w, Y, ctx.std, panel, {
      receiverName: rx ? (rx.name || (rx.kind === 'analyser' ? 'analyser' : 'PLC card')) : '',
      cableText: firstCable ? `${cable.type} ${cable.cores}x${isNum(cable.mm2) ? cable.mm2.toFixed(1) : '?'}` : '',
      stripLabel: firstStrip,
    });
    placed.push({ rowId: L.row.id, col: gridCol(F, res.x) });
  }
  // notes for this sheet
  const notes = [];
  if (loops.some((L) => L.typ.drawing === 'rn221n-loop')) notes.push('Check barrier terminal numbers against the label of the device supplied.');
  if (loops.some((L) => L.typ.drawing !== 'rn221n-loop')) notes.push('Check input pins against the manual of the PLC card supplied.');
  if (loops.some((L) => L.row.ex)) notes.push('Ex i circuits: keep intrinsically safe wiring separate (IEC 60079-14).');
  const ny = F.bottom - 2 - (notes.length - 1) * 3;
  out.push(text(F.x0 + 2, ny - 3.2, 'NOTES', 1.8, { bold: true, color: GREY }));
  notes.forEach((t, i) => out.push(text(F.x0 + 2, ny + i * 3, `${i + 1}. ${t}`, 1.8, { color: GREY })));
  return { prims: out, placed };
}

// ---------- tables ----------

export function tablePage(F, title, cols, rows, opts = {}) {
  const out = [];
  const x0 = F.x0 + 4, width = F.x1 - F.x0 - 8;
  const total = cols.reduce((s, c) => s + c.w, 0);
  const ws = cols.map((c) => (c.w / total) * width);
  let y = F.top + 7;
  out.push(text(x0, y, title, 3.4, { bold: true }));
  if (opts.subtitle) out.push(text(x0 + textWidth(title, 3.4) + 4, y, opts.subtitle, 2.2, { color: GREY }));
  y += 3;
  const rowH = 5;
  const drawRow = (cells, header) => {
    let x = x0;
    if (header) out.push(rect(x0, y, width, rowH, { fill: '#e8efe9', stroke: INK }));
    cells.forEach((c, i) => {
      const cw = ws[i];
      const s = header ? 2.1 : 2.2;
      const t = fitText(c, s, cw - 1.6);
      const al = cols[i].align === 'right' ? { anchor: 'end' } : {};
      out.push(text(al.anchor ? x + cw - 0.8 : x + 0.8, y + rowH - 1.5, t, s, { bold: header, ...al, color: header ? INK : (opts.greyRow?.(cells) ? GREY : INK) }));
      x += cw;
    });
    out.push(line([[x0, y + rowH], [x0 + width, y + rowH]], header ? 0.35 : 0.15, header ? {} : { stroke: LIGHT }));
    y += rowH;
  };
  drawRow(cols.map((c) => c.label), true);
  for (const row of rows) drawRow(row, false);
  // vertical column lines
  let x = x0;
  const yb = y;
  out.push(line([[x0, F.top + 10], [x0, yb]], 0.25));
  for (const cw of ws) { x += cw; out.push(line([[x, F.top + 10], [x, yb]], 0.15, { stroke: LIGHT })); }
  out.push(line([[x0 + width, F.top + 10], [x0 + width, yb]], 0.25));
  return out;
}

export const rowsPerTablePage = (F) => Math.floor((F.bottom - (F.top + 15)) / 5);
export const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out.length ? out : [[]]; };

// ---------- frame, grid and title block ----------

export function frameAndTitle(F, page, ctx) {
  const out = [];
  const primary = ctx.party?.colours?.primary || '#006633';
  out.push(rect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0, { width: 0.5 }));
  out.push(line([[F.x0, F.top], [F.x1, F.top]], 0.25));
  for (let i = 0; i < 10; i++) {
    const x = F.x0 + i * F.colW;
    if (i) out.push(line([[x, F.y0], [x, F.top]], 0.25));
    out.push(text(x + F.colW / 2, F.y0 + 3.7, String(i), 2.4, { anchor: 'middle' }));
  }
  // title block
  const y0 = F.bottom, y1 = F.y1, h = y1 - y0;
  out.push(line([[F.x0, y0], [F.x1, y0]], 0.5));
  const wRev = 92, wLogo = 26, wParty = 64;
  const xa = F.x0, xb = xa + wRev, xc = xb + wLogo, xd = xc + wParty;
  for (const x of [xb, xc, xd]) out.push(line([[x, y0], [x, y1]], 0.35));
  // revision table: rev, date, description, by (no checked / approved columns, decided 19 Dec 2026)
  const rh = 4.4, cw = [9, 17, 55, 11];
  const cx = [xa, xa + cw[0], xa + cw[0] + cw[1], xa + cw[0] + cw[1] + cw[2], xb];
  out.push(rect(xa, y0, wRev, rh, { fill: primary, stroke: 'none', width: 0 }));
  ['Rev', 'Date', 'Description', 'By'].forEach((t, i) => out.push(text(cx[i] + 0.8, y0 + 3.2, t, 2.0, { bold: true, color: '#ffffff' })));
  const revs = (ctx.revisions || []).slice(-4).reverse();
  const n = 4, rowH = (h - rh) / n;
  for (let i = 0; i < n; i++) {
    const yy = y0 + rh + (i + 1) * rowH;
    if (i < n - 1) out.push(line([[xa, yy], [xb, yy]], 0.15, { stroke: LIGHT }));
    const rv = revs[i];
    if (!rv) continue;
    const by = yy - rowH / 2 + 0.8;
    out.push(text(cx[0] + 0.8, by, rv.code, 2.2, { bold: true }));
    out.push(text(cx[1] + 0.8, by, formatDate(rv.date), 2.0));
    out.push(text(cx[2] + 0.8, by, fitText(rv.description, 1.9, cw[2] - 1.6), 1.9));
    out.push(text(cx[3] + 0.8, by, fitText(rv.by, 1.9, cw[3] - 1.6), 1.9));
  }
  for (let i = 1; i < 4; i++) out.push(line([[cx[i], y0], [cx[i], y1]], 0.15, { stroke: LIGHT }));
  // logo and issuing party
  out.push({ type: 'logo', x: xb + 2, y: y0 + 2, w: wLogo - 4, h: h - 4 });
  const p = ctx.party || {};
  out.push(text(xc + 2, y0 + 5, fitText(p.name || '', 2.6, wParty - 4), 2.6, { bold: true, color: primary }));
  if (p.regLine) out.push(text(xc + 2, y0 + 8.4, p.regLine, 2.0, { color: GREY }));
  if (p.website) out.push(text(xc + 2, y0 + 11.4, p.website, 2.0, { color: GREY }));
  out.push(text(xc + 2, y0 + 17, 'CLIENT', 1.6, { color: GREY }));
  out.push(text(xc + 2, y0 + 20, fitText(ctx.project.meta.client || '', 2.2, wParty - 4), 2.2, { bold: true }));
  out.push(text(xc + 2, y0 + 24, fitText(ctx.project.meta.name || '', 2.0, wParty - 4), 2.0));
  // title and numbers
  const wT = F.x1 - xd;
  out.push(text(xd + 2, y0 + 5.2, fitText(ctx.panelTitle, 3.0, wT - 4), 3.0, { bold: true }));
  out.push(text(xd + 2, y0 + 9.6, fitText(page.title, 2.6, wT - 4), 2.6));
  const yb = y0 + 13;
  out.push(line([[xd, yb], [F.x1, yb]], 0.25));
  const cells = [['DRAWING NO.', ctx.docNumber, 0.42], ['STRUCTURE / PAGE', `${ctx.panel.structure}/${page.number}`, 0.28], ['SHEET', page.sheetText || `${page.number} / ${ctx.total}`, 0.16], ['REV', ctx.currentRev || '-', 0.14]];
  let x = xd;
  for (const [lab, val, frac] of cells) {
    const cwid = wT * frac;
    out.push(text(x + 1.4, yb + 3.4, lab, 1.6, { color: GREY }));
    out.push(text(x + 1.4, yb + 9, fitText(val, 2.6, cwid - 2.4), 2.6, { bold: true }));
    x += cwid;
    if (x < F.x1 - 0.1) out.push(line([[x, yb], [x, y1]], 0.15, { stroke: LIGHT }));
  }
  return out;
}

// ---------- the whole set ----------

/**
 * Build every sheet of a panel's drawing set.
 * d: derivePanel() result. opts: {size:'A4'|'A3', std:'iec'|'ansi', party, revisions:[{code,date,by,description}], currentRev}
 * Returns {sheets:[{number, kind, title, size, W, H, prims}], loopsAt: Map(rowId -> "=S/3.2")}
 */
export function buildPanelSheets(project, d, opts = {}) {
  const F = frameOf(opts.size || 'A4');
  const per = Math.max(1, Math.floor((F.x1 - F.x0 - 14) / COL_MIN));
  const panel = d.panel;
  const drawable = d.loops.filter((L) => isDrawn(L.typ) && L.exp);
  const noDrawing = d.loops.filter((L) => !(isDrawn(L.typ) && L.exp));
  const rpp = rowsPerTablePage(F);
  const rxTag = (id) => (panel.receivers || []).find((x) => x.id === id)?.tag || '';
  const cab = (id) => d.cables.find((c) => c.cable.id === id)?.cable;

  const ioRows = d.loops.map((L) => {
    const a = L.row.alloc || {};
    const c = cab(a.cableId);
    const need = L.typ ? needsOf(L.typ) : {};
    const rg = L.row.range || {};
    return [L.row.tag, L.row.description, L.row.signal, isNum(rg.low) && isNum(rg.high) ? `${rg.low} ... ${rg.high} ${rg.unit || ''}`.trim() : '', L.typ?.name || '(none)', a.barrier || '', need.terminals && a.t1 ? `${a.strip}:${a.t1}-${Number(a.t1) + need.terminals - 1}` : '', a.receiverId ? `${rxTag(a.receiverId)} ch ${a.channel}` : '', c ? `${c.tag} pair ${Number(a.pair) + 1}` : ''];
  });
  const termRows = (locOf) => d.terminals.map((t) => {
    const i = t.internal[0], e = t.external[0];
    return [t.strip, String(t.number), t.spare ? 'spare' : t.purpose, i ? i.to : '', i ? `${i.colour || ''} ${isNum(i.mm2) ? i.mm2 : ''}`.trim() : '', e ? e.cable : '', e ? e.colour : '', e ? e.to : '', t.rowId ? locOf(t.rowId) : ''];
  });
  const cableRows = d.cables.map((cu) => {
    const c = cu.cable;
    return [c.tag, c.type, `${c.cores} x ${isNum(c.mm2) ? c.mm2 : '?'} mm²`, c.from, c.to, isNum(c.lengthM) ? String(c.lengthM) : '', c.gland || '', cu.pairs.map((p) => `${p.colours.join('/')} ${p.rowTag}`).join('; '), String(cu.spareCores)];
  });
  const wireRows = d.wires.map((w) => [w.from, w.to, w.colour, isNum(w.mm2) ? String(w.mm2) : '', w.cable || '', w.mark, w.rowTag]);

  // page counts first, so cross references can name page numbers
  const nIo = Math.max(1, Math.ceil(ioRows.length / rpp));
  const nSch = Math.ceil(drawable.length / per);
  const nTerm = Math.max(1, Math.ceil(d.terminals.length / rpp));
  const nCab = Math.max(1, Math.ceil(cableRows.length / rpp));
  const nWire = Math.max(1, Math.ceil(wireRows.length / rpp));
  const other = nIo + nSch + nTerm + nCab + nWire;
  let nIdx = 1;
  while (Math.ceil((other + nIdx) / rpp) > nIdx) nIdx++;
  const total = nIdx + other;
  const schStart = nIdx + nIo + 1;
  const loopsAt = new Map();
  drawable.forEach((L, i) => {
    const pg = schStart + Math.floor(i / per);
    const w = (F.x1 - F.x0 - 14) / per;
    const col = gridCol(F, F.x0 + 14 + (i % per) * w + w / 2);
    loopsAt.set(L.row.id, `${panel.structure}/${pg}.${col}`);
  });
  const locOf = (rowId) => loopsAt.get(rowId) || '';

  // where a loop's first strip terminal is listed
  const termStart = schStart + nSch;
  const termAt = new Map();
  d.terminals.forEach((t, i) => { if (t.rowId && !termAt.has(t.rowId)) termAt.set(t.rowId, `${panel.structure}/${termStart + Math.floor(i / rpp)}`); });

  const pages = [];
  const add = (kind, title, prims) => pages.push({ kind, title, prims });
  chunk(ioRows, rpp).forEach((rows, i, all) => add('io', `I/O list${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, tablePage(F, 'I/O list', [
    { label: 'Tag', w: 14 }, { label: 'Service', w: 22 }, { label: 'Signal', w: 7 }, { label: 'Range', w: 15 }, { label: 'Typical', w: 30 }, { label: 'Barrier', w: 8 }, { label: 'Terminals', w: 12 }, { label: 'Receiver', w: 13 }, { label: 'Cable', w: 13 },
  ], rows, { subtitle: `${panel.tag} ${panel.name || ''}`.trim() })));
  chunk(drawable, per).forEach((group, i) => {
    if (!group.length) return;
    const first = group[0].row.tag, last = group[group.length - 1].row.tag;
    const { prims } = schematicPage(F, group, { perSheet: per, std: opts.std || 'iec', panel, cables: d.cables.map((c) => c.cable) });
    add('schematic', `4-20 mA measurement loops ${first}${group.length > 1 ? ` to ${last}` : ''}`, prims);
  });
  chunk(termRows(locOf), rpp).forEach((rows, i, all) => add('terminals', `Terminal plan${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, tablePage(F, 'Terminal plan', [
    { label: 'Strip', w: 7 }, { label: 'Term.', w: 6 }, { label: 'Signal / purpose', w: 24 }, { label: 'Internal: to', w: 16 }, { label: 'Wire', w: 9 }, { label: 'Cable', w: 8 }, { label: 'Core', w: 7 }, { label: 'External: to', w: 13 }, { label: 'Drawn on', w: 12 },
  ], rows, { subtitle: 'internal = panel wiring, external = field cable', greyRow: (c) => c[2] === 'spare' })));
  chunk(cableRows, rpp).forEach((rows, i, all) => add('cables', `Cable schedule${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, tablePage(F, 'Cable schedule', [
    { label: 'Cable', w: 7 }, { label: 'Type', w: 11 }, { label: 'Cores x size', w: 11 }, { label: 'From', w: 10 }, { label: 'To', w: 14 }, { label: 'Length m', w: 7, align: 'right' }, { label: 'Gland', w: 7 }, { label: 'Pairs used (cores, loop)', w: 36 }, { label: 'Spare cores', w: 7, align: 'right' },
  ], rows)));
  chunk(wireRows, rpp).forEach((rows, i, all) => add('wires', `Wire list${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, tablePage(F, 'Wire list', [
    { label: 'From', w: 14 }, { label: 'To', w: 14 }, { label: 'Colour', w: 7 }, { label: 'mm²', w: 6, align: 'right' }, { label: 'Cable', w: 9 }, { label: 'Wire marking (both ends)', w: 30 }, { label: 'Loop', w: 11 },
  ], rows, { subtitle: 'supply wires: potential; other wires: source / destination' })));

  // index first
  const idxRows = [];
  for (let k = 1; k <= nIdx; k++) idxRows.push([String(k), 'Sheet index', `${panel.structure}/${k}`]);
  pages.forEach((p, i) => idxRows.push([String(nIdx + 1 + i), p.title, `${panel.structure}/${nIdx + 1 + i}`]));
  const idxPages = chunk(idxRows, rpp).map((rows) => tablePage(F, 'Sheet index', [{ label: 'Sheet', w: 8 }, { label: 'Title', w: 60 }, { label: 'Structure / page', w: 20 }], rows, {
    subtitle: noDrawing.length ? `${noDrawing.length} I/O row(s) have no drawable typical and appear only in the lists` : '',
  }));
  const all = [...idxPages.map((prims) => ({ kind: 'index', title: 'Sheet index', prims })), ...pages];
  const ctx = {
    project, panel, party: opts.party, revisions: opts.revisions || [], currentRev: opts.currentRev || (opts.revisions || []).slice(-1)[0]?.code || '',
    docNumber: panel.docNumber || [project.meta.number, panel.tag.replace(/^\+/, ''), 'E'].filter(Boolean).join('-'),
    panelTitle: [panel.tag, panel.name].filter(Boolean).join('  '), total: all.length,
  };
  const sheets = all.map((p, i) => {
    const page = { ...p, number: i + 1 };
    return { number: i + 1, kind: p.kind, title: p.title, size: F.size, W: F.W, H: F.H, prims: [...p.prims, ...frameAndTitle(F, page, ctx)] };
  });
  return { sheets, loopsAt, termAt, docNumber: ctx.docNumber, perSheet: per };
}
