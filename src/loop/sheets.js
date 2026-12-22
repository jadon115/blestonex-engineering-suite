// Loop drawing set: index, one sheet per loop (field, junction box, panel, PLC from left to right), junction
// box terminal plans and the field cable schedule. Same millimetre primitives, title block and PDF writer as
// Panel Designer. A loop sheet is laid out on A4; on A3 the same layout is enlarged.
import { frameOf, frameAndTitle, tablePage, rowsPerTablePage, chunk, symbol, line, rect, text, ring } from '../panel/sheets.js';
import { circlePath } from '../core/geometry.js';
import { transformPath } from '../core/symbols.js';
import { isNum } from '../panel/model.js';
import { loopDocNumber } from './derive.js';

const G = '#666', LIGHT = '#bbb', MID = '#999';

function grid(o, x, y, ws, rows, h = 5.2, s = 2.1) {
  const W = ws.reduce((a, b) => a + b, 0), y0 = y;
  rows.forEach((row, i) => {
    if (!i) o.push(rect(x, y, W, h, { fill: '#e8efe9' }));
    let cx = x;
    row.forEach((c, k) => { o.push(text(cx + 1, y + h - 1.7, c, s, { bold: !i, maxW: ws[k] - 2 })); cx += ws[k]; });
    o.push(line([[x, y + h], [x + W, y + h]], 0.15, { stroke: LIGHT }));
    y += h;
  });
  let cx = x;
  for (const w of [0, ...ws]) { cx += w; o.push(line([[cx, y0], [cx, y]], 0.15, { stroke: MID })); }
  return y;
}

/** Instrument letters and number for the bubble: LIT-101 -> LIT / 101. */
function bubble(tag) {
  const m = /^([A-Za-z]+)[-_ ]?(\d.*)$/.exec(tag);
  return m ? [m[1], m[2]] : [tag, ''];
}

/** The body of one loop sheet in A4 coordinates. */
export function loopBody(f, { std = 'iec', primary = '#006633' } = {}) {
  const F = frameOf('A4'), o = [];
  const v = f.values, via = f.via;
  const xJ0 = via ? 72 : 100, xP0 = via ? 122 : 100, xC0 = 232;
  const yp = 66, yn = 76, ys = 86, bottom = 112;
  const xt = 46, xc1 = via ? 66 : 82, xj = 97, xs = via ? 142 : 126, rx = 246;
  const wireOf = (from, to) => f.wires.find((w) => w.from === from && w.to === to) || { colour: '', size: '', mark: '' };
  const label = (w) => [w.colour, w.size].filter(Boolean).join(' ');

  // zones
  const zones = [['FIELD', f.location, F.x0, xJ0], ...(via ? [['JUNCTION BOX', [via.tag, via.location].filter(Boolean).join(', '), xJ0, xP0]] : []),
    [f.byOthers ? 'PANEL (BY OTHERS)' : 'PANEL', [f.panel.tag, f.panel.location || f.panel.name].filter(Boolean).join(', '), xP0, xC0],
    [f.receiver.analyser ? 'ANALYSER' : 'PLC', [f.receiver.tag, f.receiver.name].filter(Boolean).join(' '), xC0, F.x1]];
  for (const [a, b, x0, x1] of zones) {
    o.push(text((x0 + x1) / 2, F.top + 5, a, 2.8, { anchor: 'middle', bold: true, color: primary }), text((x0 + x1) / 2, F.top + 8.6, b, 2, { anchor: 'middle', color: G, maxW: x1 - x0 - 4 }));
    if (x0 > F.x0) { const st = { stroke: '#aaa', dash: [2, 1.2] }; o.push(line([[x0, F.top], [x0, 32]], 0.2, st), line([[x0, 103], [x0, bottom]], 0.2, st)); }
  }
  o.push(line([[F.x0, F.top + 11], [F.x1, F.top + 11]], 0.15, { stroke: LIGHT }), line([[F.x0, bottom], [F.x1, bottom]], 0.25));

  // instrument
  const [b1, b2] = bubble(f.tag);
  o.push({ type: 'path', d: circlePath(26, 71, 9), stroke: '#111', width: 0.4, fill: '#ffffff' });
  o.push(text(26, b2 ? 70 : 72, b1, 3, { anchor: 'middle', bold: true, maxW: 16 }));
  if (b2) o.push(text(26, 74.4, b2, 3, { anchor: 'middle', bold: true, maxW: 15 }));
  o.push(rect(39, yp - 4, 7, 18), text(41, yp + 0.9, '+', 2.4), text(41, yn + 0.9, '-', 2.4), line([[35, 71], [39, 71]]));
  o.push(text(26, 55, f.service, 2.2, { anchor: 'middle', maxW: 40 }), text(26, 58.6, f.range ? `${f.range} = 4 ... 20 mA` : '4 ... 20 mA', 2, { anchor: 'middle', color: G, maxW: 40 }));

  // screens first, so the terminals sit on top
  const dash = { dash: [1.5, 1] };
  const xm = via ? 122 : xc1; // the cable that runs to the panel
  if (f.screenEarth !== 'none') {
    if (via && via.screen !== null) o.push(line([[xc1, yn + 4], [xc1, ys], [xs, ys]], 0.25, dash), ring(xj, ys), text(xj, ys + 3.6, via.screen, 2, { anchor: 'middle' }));
    else o.push(line([[xm, yn + 4], [xm, ys], [xs, ys]], 0.25, dash));
    const e = symbol('earth', std, { x: xs, y: 96 }, 0.7);
    o.push(line([[xs, ys], [xs, 91.8]]), ...e.prims, text(xs + 5, 97, 'screen earthed at the panel end only', 1.8, { color: G }));
  }

  // field cables
  const ends = [];
  const run = (x0, x1, y, w, mark) => {
    o.push(line([[x0, y], [x1, y]], 0.3));
    if (mark === 'both') o.push(text(x0 + 3, y + 2.6, label(w), 1.6));
    if (mark) o.push(text((x0 + x1) / 2, y - 1, w.mark, 1.7, { anchor: 'middle', maxW: x1 - x0 - 6 }));
    else o.push(text(x0 + 3, y - 1, w.colour, 1.8));
  };
  const cableMark = (x, tag, spec, maxW) => {
    o.push({ type: 'path', d: `M ${x} ${yp - 4} C ${x + 3} ${yp - 4} ${x + 3} ${yn + 4} ${x} ${yn + 4} C ${x - 3} ${yn + 4} ${x - 3} ${yp - 4} ${x} ${yp - 4} Z`, stroke: '#111', width: 0.25 });
    o.push(text(x, yp - 9, tag, 2.5, { anchor: 'middle', bold: true, maxW }), text(x, yp - 6, spec, 1.7, { anchor: 'middle', color: G, maxW }));
  };
  const T = [`${f.strip}:${f.t[0]}`, `${f.strip}:${f.t[1]}`];
  [[yp, '+', 0], [yn, '-', 1]].forEach(([y, sign, k]) => {
    const inst = `${f.tag}:${sign}`;
    if (via) {
      const jt = `${via.strip}:${via.terminals[k].number}`;
      run(xt, xj, y, wireOf(inst, jt)); run(xj, xs, y, wireOf(jt, T[k]));
      ends.push([xj, y, via.terminals[k].number]);
    } else run(xt, xs, y, wireOf(inst, T[k]));
    ends.push([xs, y, f.t[k]]);
    o.push(ring(xt, y));
  });
  if (via) { cableMark(xc1, via.spur.tag, via.spur.text, 36); cableMark(xm, f.cable.tag, f.cable.text, 34); o.push(text(xj, yp - 5, via.strip, 2.6, { anchor: 'middle', bold: true, maxW: 14 })); } else cableMark(xm, f.cable?.tag || '?', f.cable?.text || '', 50);
  o.push(text(xs, yp - 5, f.strip, 2.6, { anchor: 'middle', bold: true, maxW: 14 }));

  // panel and receiver
  const bus = (x, y, name, below) => o.push(line([[x - 6, y], [x + 6, y]], 0.4), text(x, below ? y + 3.4 : y - 1.4, name, 2.4, { anchor: 'middle', bold: true }));
  const RX = [`${v.receiver}:${v.rxPlus}`, `${v.receiver}:${v.rxMinus}`];
  if (f.kind === 'rn221n-loop') {
    const B = (k) => `${v.barrier}:${v[k]}`;
    run(xs, 172, yp, wireOf(T[0], B('inPlus')), 'both'); run(xs, 172, yn, wireOf(T[1], B('inMinus')), 'both');
    run(206, rx, yp, wireOf(B('outPlus'), RX[0]), 'both'); run(206, rx, yn, wireOf(B('outMinus'), RX[1]), 'both');
    o.push(rect(172, 54, 34, 32, { dash: [1.5, 0.9] }), text(189, 63, v.barrier, 3, { anchor: 'middle', bold: true, maxW: 20 }), text(189, 71.5, v.model, 2.1, { anchor: 'middle', maxW: 20 }), text(189, 75, 'active barrier', 1.8, { anchor: 'middle', color: G }));
    for (const [x, y, l, a] of [[172, yp, `${v.inPlus} +`, 1], [172, yn, `${v.inMinus} -`, 1], [206, yp, `${v.outPlus} +`, -1], [206, yn, `${v.outMinus} -`, -1]]) { o.push(text(x + 1.6 * a, y + 0.7, l, 1.8, { anchor: a > 0 ? 'start' : 'end' })); ends.push([x, y, '']); }
    for (const [x, k, sign, pot] of [[182, 'supPlus', '+', v.pos24], [196, 'supMinus', '-', v.pos0]]) {
      o.push(line([[x, 54], [x, 35]]), text(x + 1.4, 52.4, `${v[k]} ${sign}`, 1.7), text(x - 0.8, 44, label(wireOf(B(k), pot)), 1.7, { anchor: 'end' }));
      bus(x, 35, pot); ends.push([x, 54, '']);
    }
  } else if (f.kind === 'ai-24v') {
    const w24 = wireOf(T[0], v.pos24), w0 = wireOf(RX[1], v.pos0);
    o.push(line([[xs, yp], [172, yp], [172, 45]], 0.3), text(171.2, 54, label(w24), 1.7, { anchor: 'end' }), text(xs + 3, yp - 1, 'fused', 1.7, { color: G }));
    bus(172, 45, v.pos24);
    const w1 = wireOf(T[1], RX[0]);
    o.push(line([[xs, yn], [214, yn], [214, yp], [rx, yp]], 0.3), text((xs + 214) / 2, yn - 1, w1.mark, 1.7, { anchor: 'middle', maxW: 60 }), text(xs + 3, yn + 2.6, label(w1), 1.7));
    o.push(line([[rx, yn], [224, yn], [224, 92]], 0.3), text(224.8, 85, label(w0), 1.7));
    bus(224, 92, v.pos0, true);
  } else {
    [[yp, 0], [yn, 1]].forEach(([y, k]) => { const w = wireOf(T[k], RX[k]); run(xs, rx, y, w, true); o.push(text(xs + 3, y - 1, label(w), 1.7)); });
  }
  const r = f.receiver;
  o.push(rect(rx, 54, 40, 32), text(rx + 20, 61, r.tag, 3, { anchor: 'middle', bold: true, maxW: 36 }));
  o.push(text(rx + 22, 70, isNum(r.channel) ? `Channel ${r.channel}` : 'Channel ?', 2.1, { anchor: 'middle', maxW: 24 }));
  if (r.plcTag) o.push(text(rx + 20, 83, r.plcTag, 2.1, { anchor: 'middle', maxW: 37 }));
  ends.push([rx, yp, ''], [rx, yn, '']);
  o.push(text(rx + 1.8, yp + 3.4, r.plus, 1.8, { maxW: 11 }), text(rx + 1.8, yn + 3.4, r.minus, 1.8, { maxW: 11 }));
  for (const [x, y, n] of ends) { o.push(ring(x, y)); if (n !== '') o.push(text(x, y + 3.6, n, 2, { anchor: 'middle' })); }

  // tables
  o.push(text(9, 119, 'Loop data', 2.8, { bold: true }));
  grid(o, 9, 121, [27, 66], [['Item', 'Value'], ...f.data]);
  o.push(text(107, 119, 'Devices on this loop', 2.8, { bold: true }));
  grid(o, 107, 121, [19, 43, 28], [['Tag', 'Device', 'Location'], ...f.devices]);
  if (f.check) {
    o.push(text(202, 119, 'Loop check values (linear)', 2.8, { bold: true }));
    const yb = grid(o, 202, 121, [15, 16, 21, 17, 17], [['Input %', 'mA', f.unit || 'Value', 'As found', 'As left'], ...f.check.map((c) => [c.pct, c.mA, c.value, '', ''])]);
    o.push(text(202, yb + 7, 'Tested by', 2, { color: G }), line([[217, yb + 7.4], [252, yb + 7.4]], 0.15), text(255, yb + 7, 'Date', 2, { color: G }), line([[263, yb + 7.4], [288, yb + 7.4]], 0.15));
  }
  const notes = [f.kind === 'rn221n-loop' ? 'Check barrier terminal numbers against the label of the device supplied.' : 'Check input pins against the manual of the PLC card supplied.'];
  if (f.byOthers) notes.push(`Terminals and channels in ${f.panel.tag} are as given by others.`);
  if (f.ex) notes.push('Ex i circuit: keep intrinsically safe wiring separate (IEC 60079-14).');
  o.push(text(9, F.bottom - 2.5, notes.join('  '), 1.8, { color: G, maxW: 280 }));
  return o;
}

/** Enlarge primitives from the A4 drawing area to a bigger frame. */
function enlarge(prims, F) {
  const A = frameOf('A4');
  if (F.size === 'A4') return prims;
  const k = Math.min((F.x1 - F.x0) / (A.x1 - A.x0), (F.bottom - F.top) / (A.bottom - A.top));
  const at = { x: F.x0 - A.x0 * k, y: F.top - A.top * k };
  return prims.map((p) => (p.type === 'text'
    ? { ...p, x: p.x * k + at.x, y: p.y * k + at.y, size: p.size * k, ...(p.maxW ? { maxW: p.maxW * k } : {}) }
    : { ...p, d: transformPath(p.d, at, k, 0), width: (p.width || 0) * k, ...(p.dash ? { dash: p.dash.map((q) => q * k) } : {}) }));
}

/**
 * The loop drawing set of a panel.
 * loops: deriveLoops() result. opts: {size, std, party, pending: {code,date,by,description} | null, rowIds: Set | null}
 * rowIds limits the loop sheets (and the boxes and cables that go with them) to a selection; the index always
 * lists every loop. Sheets are numbered L1, L2 ... (loops), LI (index), LJ (junction boxes), LC (cables).
 */
export function buildLoopSheets(project, d, loops, opts = {}) {
  const F = frameOf(opts.size || 'A4');
  const { panel } = d;
  const rpp = rowsPerTablePage(F);
  const issued = panel.loopIssues || [];
  const rev = ({ code, date, by, description }) => ({ code, date, by, description });
  const drawable = loops.filter((l) => l.facts).sort((a, b) => a.no - b.no);
  const chosen = drawable.filter((l) => !opts.rowIds || opts.rowIds.has(l.row.id));
  const ids = new Set(chosen.map((l) => l.row.id));
  const revsOf = (rowId) => [...issued.filter((i) => i.rowIds.includes(rowId)).map(rev), ...(opts.pending && ids.has(rowId) ? [opts.pending] : [])];
  const setRevs = [...issued.map(rev), ...(opts.pending ? [opts.pending] : [])];
  const primary = opts.party?.colours?.primary || '#006633';
  const ctx = { project, panel, party: opts.party, docNumber: loopDocNumber(project, panel), panelTitle: [panel.tag, panel.name].filter(Boolean).join('  ') };
  const sheets = [];
  const add = (kind, number, title, prims, revisions, extra = {}) => {
    const page = { number, title, sheetText: number };
    const c = { ...ctx, revisions, currentRev: revisions.at(-1)?.code || '', ...(extra.heading ? { panelTitle: extra.heading } : {}) };
    sheets.push({ number, kind, title, rowId: extra.rowId || null, size: F.size, W: F.W, H: F.H, prims: [...prims, ...frameAndTitle(F, page, c)] });
  };

  const idx = [...drawable, ...loops.filter((l) => !l.facts)].map((l) => {
    const last = revsOf(l.row.id).at(-1);
    return [l.no ? `L${l.no}` : '-', l.row.tag, l.row.description || '', l.facts?.range || '', l.facts?.via?.tag || (l.facts ? 'direct' : ''), l.facts ? (last?.code || 'not issued') : 'no loop sheet', last?.date || '', l.facts && opts.rowIds && ids.has(l.row.id) ? 'yes' : l.facts && !opts.rowIds ? 'yes' : ''];
  });
  chunk(idx, rpp).forEach((rows, i, all) => add('index', `LI${i + 1}`, `Loop index${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, tablePage(F, 'Loop index', [
    { label: 'Sheet', w: 7 }, { label: 'Loop', w: 14 }, { label: 'Service', w: 34 }, { label: 'Range', w: 18 }, { label: 'Junction box', w: 11 }, { label: 'Revision', w: 12 }, { label: 'Date', w: 11 }, { label: 'In this set', w: 9 },
  ], rows, { subtitle: ctx.panelTitle }), setRevs));

  for (const l of chosen) add('loop', `L${l.no}`, `Loop diagram ${l.row.tag}`, enlarge(loopBody(l.facts, { std: opts.std, primary }), F), revsOf(l.row.id), { rowId: l.row.id, heading: l.row.description || l.row.tag });

  let nj = 0;
  for (const b of d.boxes) {
    if (!b.terminals.some((t) => ids.has(t.rowId))) continue;
    const name = [b.jb.tag, b.jb.name].filter(Boolean).join(' ');
    const rows = b.terminals.map((t) => [`${b.jb.strip}:${t.number}`, t.purpose, t.field?.to || '', t.field?.cable || '', t.field?.colour || '', t.panel?.cable || '', t.panel?.colour || '', t.panel?.to || '']);
    chunk(rows, rpp).forEach((rr, i, all) => add('box', `LJ${++nj}`, `Terminal plan ${b.jb.tag}${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, tablePage(F, `Terminal plan ${name}`, [
      { label: 'Terminal', w: 11 }, { label: 'Purpose', w: 26 }, { label: 'Instrument', w: 14 }, { label: 'Cable', w: 9 }, { label: 'Core', w: 8 }, { label: 'Cable to panel', w: 12 }, { label: 'Core', w: 8 }, { label: 'To', w: 14 },
    ], rr, { subtitle: b.jb.location || '', greyRow: (c) => c[1] === 'spare' }), setRevs));
  }

  const cabRows = d.cables.filter((cu) => cu.pairs.some((p) => chosen.some((l) => l.row.tag === p.rowTag))).map((cu) => {
    const c = cu.cable;
    return [c.tag, c.type, `${c.cores} x ${isNum(c.mm2) ? c.mm2 : '?'} mm²`, c.from, c.to, isNum(c.lengthM) ? String(c.lengthM) : '', c.gland || '', cu.pairs.map((p) => `${p.colours.join('/')} ${p.rowTag}`).join('; '), String(cu.spareCores)];
  });
  if (cabRows.length) chunk(cabRows, rpp).forEach((rows, i, all) => add('cables', `LC${i + 1}`, `Field cable schedule${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, tablePage(F, 'Field cable schedule', [
    { label: 'Cable', w: 8 }, { label: 'Type', w: 11 }, { label: 'Cores x size', w: 12 }, { label: 'From', w: 10 }, { label: 'To', w: 14 }, { label: 'Length m', w: 8, align: 'right' }, { label: 'Gland', w: 7 }, { label: 'Pairs used (cores, loop)', w: 36 }, { label: 'Spare cores', w: 9, align: 'right' },
  ], rows), setRevs));
  return { sheets, docNumber: ctx.docNumber, loopCount: chosen.length };
}

