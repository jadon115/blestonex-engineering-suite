// Typicals: reusable circuits with parameters, the parts they use, and the terminals and wires they create.
// A typical's drawing is built in code for now (hand drawing needs the free-form editor, which comes last);
// everything else is edited in a form and stored in the library.
import { builtinSymbol, strokeText } from './symbols.js';
import { itemKey } from './model.js';
import { transformPath } from '../core/symbols.js';

export const PARAM_TYPES = ['text', 'number', 'select'];

/** Replace {param} in a template string. Unknown names stay visible so mistakes show up. {param+1} adds to a number. */
export function fill(template, values) {
  return String(template ?? '').replace(/\{([a-zA-Z0-9_]+)(?:\+(\d+))?\}/g, (m, k, add) => {
    if (!(k in values)) return m;
    const v = values[k];
    if (add !== undefined) { const n = Number(v); return Number.isFinite(n) ? String(n + Number(add)) : m; }
    return String(v ?? '');
  });
}

export function defaultValues(typ) {
  const v = {};
  for (const p of typ.params) v[p.key] = p.default ?? '';
  return v;
}

/** Problems with parameter values (blocking errors). */
export function checkValues(typ, values) {
  const out = [];
  for (const p of typ.params) {
    const v = values[p.key];
    if (p.required && (v === undefined || v === null || String(v).trim() === '')) out.push(`${p.label} is required`);
    if (p.type === 'number' && String(v ?? '').trim() !== '' && !Number.isFinite(Number(v))) out.push(`${p.label} must be a number`);
  }
  for (const rule of typ.rules || []) {
    if (rule.kind === 'lessThan') {
      const a = Number(values[rule.a]), b = Number(values[rule.b]);
      if (Number.isFinite(a) && Number.isFinite(b) && !(a < b)) out.push(rule.message || `${rule.a} must be below ${rule.b}`);
    }
  }
  return out;
}

/** Resolve a typical with values into concrete terminals, wires and parts. */
export function expandTypical(typ, values, lib) {
  const v = { ...defaultValues(typ), ...values };
  const problems = checkValues(typ, v);
  const terminals = (typ.terminals || []).map((t) => ({ strip: fill(t.strip, v), number: fill(t.number, v), purpose: fill(t.purpose, v) }));
  const wires = (typ.wires || []).map((w) => ({ from: fill(w.from, v), to: fill(w.to, v), colour: fill(w.colour, v), mm2: w.mm2 ?? null, cable: fill(w.cable || '', v), potential: fill(w.potential || '', v) }));
  const seen = new Set();
  for (const t of terminals) { const k = `${t.strip}:${t.number}`; if (seen.has(k)) problems.push(`Terminal ${k} is used twice`); seen.add(k); }
  const parts = (typ.parts || []).map((p) => {
    const key = itemKey(p.manufacturer, p.partNumber);
    let item = null;
    if (lib) for (const it of lib.items.values()) if (itemKey(it.manufacturer, it.partNumber) === key) { item = it; break; }
    return { ...p, qty: Number(fill(p.qty, v)) || 0, tag: fill(p.tag || '', v), itemId: item?.id || null, inCatalogue: !!item };
  });
  return { values: v, terminals, wires, parts, problems };
}

export function validateTypical(typ) {
  const out = [];
  if (!typ.name?.trim()) out.push('Name is required');
  const keys = new Set();
  for (const p of typ.params || []) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(p.key || '')) out.push(`Parameter key "${p.key}" must start with a letter and use letters, digits or _`);
    if (keys.has(p.key)) out.push(`Parameter key "${p.key}" is used twice`);
    keys.add(p.key);
  }
  const used = JSON.stringify([typ.terminals, typ.wires, typ.parts]).match(/\{([a-zA-Z0-9_]+)(?:\+\d+)?\}/g) || [];
  for (const u of used) { const k = u.replace(/[{}]/g, '').replace(/\+\d+$/, ''); if (!keys.has(k)) out.push(`{${k}} is used but is not a parameter`); }
  return [...new Set(out)];
}

// ---------- built-in typical: RN221N active barrier, 4-20 mA measurement loop ----------
// Terminal numbers follow the reference vendor drawing (RN221N-8L1B: 1.1 + / 1.2 - supply, 3.1 + / 3.2 - output,
// 4.1 + / 4.2 - input) and the E+H RN22 Technical Information TI01515K (03.25), "active output: + to 3.1".
// The RN22 Operating Instructions BA02004K (02.24) print the opposite polarity, so the numbers are parameters:
// check them against the label on the device you buy.

export const RN221N_LOOP = Object.freeze({
  id: 'typ_rn221n_loop',
  builtin: true,
  name: 'RN221N active barrier, 4-20 mA measurement loop',
  version: 3, // 2: field cable core colours are parameters (Panel Designer fills them from the cable); 3: order code accepted
  drawing: 'rn221n-loop',
  description: 'A 2-wire transmitter powered through an E+H RN221N active barrier; the barrier output feeds a PLC or analyser current input through a terminal strip.',
  sources: [
    'Reference vendor drawing (measurement sheet with four RN221N-8L1B barriers)',
    'Endress+Hauser TI01515K/09/EN/03.25 (RN22 Technical Information)',
    'Endress+Hauser BA02004K/09/EN/02.24 (RN22 Operating Instructions)',
  ],
  params: [
    { key: 'loop', label: 'Loop / instrument tag', type: 'text', default: 'QIT-101', required: true },
    { key: 'service', label: 'Service (what is measured)', type: 'text', default: 'pH' },
    { key: 'low', label: 'Range low', type: 'number', default: 0 },
    { key: 'high', label: 'Range high', type: 'number', default: 14 },
    { key: 'unit', label: 'Range unit', type: 'text', default: 'pH' },
    { key: 'barrier', label: 'Barrier tag', type: 'text', default: '-T1', required: true },
    { key: 'model', label: 'Barrier order code', type: 'text', default: 'RN221N-8L1B' },
    { key: 'supPlus', label: 'Barrier supply + terminal', type: 'text', default: '1.1' },
    { key: 'supMinus', label: 'Barrier supply - terminal', type: 'text', default: '1.2' },
    { key: 'inPlus', label: 'Barrier input + (transmitter side)', type: 'text', default: '4.1' },
    { key: 'inMinus', label: 'Barrier input - (transmitter side)', type: 'text', default: '4.2' },
    { key: 'outPlus', label: 'Barrier output + (receiver side)', type: 'text', default: '3.1' },
    { key: 'outMinus', label: 'Barrier output - (receiver side)', type: 'text', default: '3.2' },
    { key: 'pos24', label: 'Supply potential +', type: 'text', default: '/24V' },
    { key: 'pos0', label: 'Supply potential -', type: 'text', default: '/0V' },
    { key: 'strip', label: 'Terminal strip', type: 'text', default: '-X5', required: true },
    { key: 't1', label: 'First terminal number', type: 'number', default: 4, required: true },
    { key: 'cable', label: 'Field cable tag', type: 'text', default: '-W2' },
    { key: 'coreP', label: 'Field cable core +', type: 'text', default: 'WH' },
    { key: 'coreN', label: 'Field cable core -', type: 'text', default: 'BN' },
    { key: 'receiver', label: 'Receiver tag (PLC card or analyser)', type: 'text', default: '-A1' },
    { key: 'rxPlus', label: 'Receiver input +', type: 'text', default: 'AI0+' },
    { key: 'rxMinus', label: 'Receiver input -', type: 'text', default: 'AI0-' },
  ],
  rules: [{ kind: 'lessThan', a: 'low', b: 'high', message: 'Range low must be below range high' }],
  parts: [
    { manufacturer: 'Endress+Hauser', partNumber: 'RN221N-8L1B', description: 'Active barrier RN221N, 1 channel, 24 V DC. Order code as on the reference drawing (accepted as the working assumption)', qty: '1', tag: '{barrier}' },
    { manufacturer: '', partNumber: '', description: 'Feed-through terminal block (choose from catalogue)', qty: '2', tag: '{strip}' },
  ],
  terminals: [
    { strip: '{strip}', number: '{t1}', purpose: '{loop} 4-20 mA +' },
    { strip: '{strip}', number: '{t1+1}', purpose: '{loop} 4-20 mA -' },
  ],
  wires: [
    { from: '{barrier}:{supPlus}', to: '{pos24}', colour: 'RD', mm2: 0.75, potential: '{pos24}' },
    { from: '{barrier}:{supMinus}', to: '{pos0}', colour: 'BU', mm2: 0.75, potential: '{pos0}' },
    { from: '{strip}:{t1}', to: '{barrier}:{inPlus}', colour: 'BN', mm2: 1.0, cable: '' },
    { from: '{strip}:{t1+1}', to: '{barrier}:{inMinus}', colour: 'WH', mm2: 1.0, cable: '' },
    { from: '{loop}:+', to: '{strip}:{t1}', colour: '{coreP}', mm2: 1.0, cable: '{cable}' },
    { from: '{loop}:-', to: '{strip}:{t1+1}', colour: '{coreN}', mm2: 1.0, cable: '{cable}' },
    { from: '{barrier}:{outPlus}', to: '{receiver}:{rxPlus}', colour: 'WH', mm2: 1.0, cable: 'twisted pair' },
    { from: '{barrier}:{outMinus}', to: '{receiver}:{rxMinus}', colour: 'BN', mm2: 1.0, cable: 'twisted pair' },
  ],
});

// ---------- built-in typicals: 2-wire 4-20 mA transmitter straight to a PLC analogue input, no barrier ----------
// ex: 'never' blocks Ex i rows, 'card' warns (correct only when the card itself has certified Ex i inputs).

const DIRECT_PARAMS = [
  { key: 'loop', label: 'Loop / instrument tag', type: 'text', default: 'LIT-101', required: true },
  { key: 'service', label: 'Service (what is measured)', type: 'text', default: 'Level' },
  { key: 'low', label: 'Range low', type: 'number', default: 0 },
  { key: 'high', label: 'Range high', type: 'number', default: 6 },
  { key: 'unit', label: 'Range unit', type: 'text', default: 'm' },
  { key: 'strip', label: 'Terminal strip', type: 'text', default: '-X1', required: true },
  { key: 't1', label: 'First terminal number', type: 'number', default: 1, required: true },
  { key: 'cable', label: 'Field cable tag', type: 'text', default: '-W1' },
  { key: 'coreP', label: 'Field cable core +', type: 'text', default: 'WH' },
  { key: 'coreN', label: 'Field cable core -', type: 'text', default: 'BN' },
  { key: 'receiver', label: 'Receiver tag (PLC card or analyser)', type: 'text', default: '-A1' },
  { key: 'rxPlus', label: 'Receiver input +', type: 'text', default: 'AI0+' },
  { key: 'rxMinus', label: 'Receiver input -', type: 'text', default: 'AI0-' },
];
const RANGE_RULE = [{ kind: 'lessThan', a: 'low', b: 'high', message: 'Range low must be below range high' }];
const FIELD_WIRES = [
  { from: '{loop}:+', to: '{strip}:{t1}', colour: '{coreP}', mm2: 1.0, cable: '{cable}' },
  { from: '{loop}:-', to: '{strip}:{t1+1}', colour: '{coreN}', mm2: 1.0, cable: '{cable}' },
];

export const AI_CARD_LOOP = Object.freeze({
  id: 'typ_ai2w_card',
  builtin: true,
  name: '2-wire 4-20 mA loop powered by the PLC card',
  version: 1,
  drawing: 'ai-card',
  signal: 'AI',
  wiring: '2-wire',
  ex: 'card',
  description: 'A 2-wire transmitter wired through the terminal strip to an analogue input that supplies the loop itself. Set the + pin of the receiver to the card terminal that feeds the transmitter, from the card manual.',
  sources: ['Common practice for cards with a built-in 2-wire transmitter supply. Check the wiring diagram in the manual of the card you buy.'],
  params: DIRECT_PARAMS,
  rules: RANGE_RULE,
  parts: [{ manufacturer: '', partNumber: '', description: 'Feed-through terminal block (choose from catalogue)', qty: '2', tag: '{strip}' }],
  terminals: [
    { strip: '{strip}', number: '{t1}', purpose: '{loop} 4-20 mA +' },
    { strip: '{strip}', number: '{t1+1}', purpose: '{loop} 4-20 mA -' },
  ],
  wires: [
    ...FIELD_WIRES,
    { from: '{strip}:{t1}', to: '{receiver}:{rxPlus}', colour: 'WH', mm2: 1.0, cable: '' },
    { from: '{strip}:{t1+1}', to: '{receiver}:{rxMinus}', colour: 'BN', mm2: 1.0, cable: '' },
  ],
});

export const AI_24V_LOOP = Object.freeze({
  id: 'typ_ai2w_24v',
  builtin: true,
  name: '2-wire 4-20 mA loop powered from the panel 24 V',
  version: 1,
  drawing: 'ai-24v',
  signal: 'AI',
  wiring: '2-wire',
  ex: 'never',
  description: 'A 2-wire transmitter fed from the panel 24 V DC through a fused terminal; its return goes into the current input of the PLC card, and the input minus goes to 0 V. For cards that do not supply the loop.',
  sources: ['Common practice for passive current inputs. Check the wiring diagram in the manual of the card you buy.'],
  params: [...DIRECT_PARAMS,
    { key: 'pos24', label: 'Supply potential +', type: 'text', default: '/24V' },
    { key: 'pos0', label: 'Supply potential -', type: 'text', default: '/0V' }],
  rules: RANGE_RULE,
  parts: [
    { manufacturer: '', partNumber: '', description: 'Fused terminal block (choose from catalogue)', qty: '1', tag: '{strip}' },
    { manufacturer: '', partNumber: '', description: 'Feed-through terminal block (choose from catalogue)', qty: '1', tag: '{strip}' },
  ],
  terminals: [
    { strip: '{strip}', number: '{t1}', purpose: '{loop} +24 V, fused' },
    { strip: '{strip}', number: '{t1+1}', purpose: '{loop} 4-20 mA return' },
  ],
  wires: [
    { from: '{strip}:{t1}', to: '{pos24}', colour: 'RD', mm2: 0.75, potential: '{pos24}' },
    ...FIELD_WIRES,
    { from: '{strip}:{t1+1}', to: '{receiver}:{rxPlus}', colour: 'WH', mm2: 1.0, cable: '' },
    { from: '{receiver}:{rxMinus}', to: '{pos0}', colour: 'BU', mm2: 0.75, potential: '{pos0}' },
  ],
});

export const BUILTIN_TYPICALS = [RN221N_LOOP, AI_CARD_LOOP, AI_24V_LOOP];

// ---------- drawing ----------

/** Drawing primitives (same shape as mark primitives: path / text) for a typical, in its own coordinates. */
export function drawTypical(typ, values, standard = 'iec') {
  const v = { ...defaultValues(typ), ...values };
  if (typ.drawing === 'rn221n-loop') return drawRN221N(v, standard);
  if (typ.drawing === 'ai-card' || typ.drawing === 'ai-24v') return drawDirectLoop(v, standard, typ.drawing === 'ai-24v');
  return [{ type: 'text', x: 0, y: 0, text: 'No drawing for this typical yet', size: 4, color: '#666' }];
}

const INK = '#111';
const line = (pts, w = 0.35, dash) => ({ type: 'path', d: `M ${pts.map((p) => `${p[0]} ${p[1]}`).join(' L ')}`, stroke: INK, width: w, dash });
const text = (x, y, t, size = 3, anchor = 'start', bold = false) => ({ type: 'text', x, y, text: String(t), size, color: INK, anchor, bold });
function sym(id, standard, at, rot = 0) {
  const s = builtinSymbol(id, standard);
  return s.paths.map((p) => ({ type: 'path', d: transformPath(p.d, at, 1, rot), stroke: p.fill ? 'none' : INK, fill: p.fill ? INK : undefined, width: 0.35, dash: p.dash }));
}
const dot = (x, y) => ({ type: 'path', d: `M ${x + 0.8} ${y} C ${x + 0.8} ${y + 0.44} ${x + 0.44} ${y + 0.8} ${x} ${y + 0.8} C ${x - 0.44} ${y + 0.8} ${x - 0.8} ${y + 0.44} ${x - 0.8} ${y} C ${x - 0.8} ${y - 0.44} ${x - 0.44} ${y - 0.8} ${x} ${y - 0.8} C ${x + 0.44} ${y - 0.8} ${x + 0.8} ${y - 0.44} ${x + 0.8} ${y} Z`, fill: INK, stroke: 'none', width: 0 });

/** Preview of a loop with no barrier: transmitter at the bottom, strip in the middle, PLC card on top. */
function drawDirectLoop(v, std, from24) {
  const out = [];
  const xp = from24 ? 50 : 76, xn = from24 ? 76 : 90, xm = 90;
  if (from24) {
    out.push(line([[0, 34], [150, 34]], 0.5), text(1, 32.6, v.pos24, 3), line([[0, 42], [150, 42]], 0.5), text(1, 40.6, v.pos0, 3));
    out.push(line([[xp, 34], [xp, 56]]), dot(xp, 34), text(xp - 2, 50, 'RD', 2.2, 'end'), text(xp - 3, 58, 'fused', 2.2, 'end'));
    out.push(line([[xn, 20], [xn, 56]]), line([[xm, 20], [xm, 42]]), dot(xm, 42), text(xm + 1.5, 28, 'BU', 2.2));
  } else out.push(line([[xp, 20], [xp, 56]]), line([[xn, 20], [xn, 56]]));
  out.push({ type: 'path', d: 'M 68 4 L 98 4 L 98 20 L 68 20 Z', stroke: INK, width: 0.35, dash: [2, 1.2] });
  out.push(text(83, 10, v.receiver, 3.2, 'middle', true), text(83, 16.5, `${v.rxPlus} / ${v.rxMinus}`, 2.4, 'middle'));
  const t1 = Number(v.t1), t2 = Number.isFinite(t1) ? t1 + 1 : `${v.t1}+1`;
  out.push(...sym('terminal', std, { x: xp, y: 62 }), ...sym('terminal', std, { x: xn, y: 62 }));
  out.push(text(xp - 8, 63, v.strip, 3, 'end', true), text(xp + 2.4, 60.5, t1, 2.4), text(xn + 2.4, 60.5, t2, 2.4));
  const cx = (xp + xn) / 2;
  out.push(line([[xp, 68], [xp, 88], [cx - 3, 88], [cx - 3, 96]]), line([[xn, 68], [xn, 88], [cx + 3, 88], [cx + 3, 96]]));
  out.push({ type: 'path', d: `M ${xp - 3} 78 C ${xp - 3} 76 ${xn + 3} 76 ${xn + 3} 78 C ${xn + 3} 80 ${xp - 3} 80 ${xp - 3} 78 Z`, stroke: INK, width: 0.3 });
  out.push(text(xn + 5, 79, v.cable, 2.8), text(xp - 1.5, 74, v.coreP, 2.2, 'end'), text(xn + 1.5, 74, v.coreN, 2.2));
  out.push(...sym('transmitter', std, { x: cx, y: 106 }), text(cx + 11, 105, v.loop, 3.2, 'start', true), text(cx + 11, 109.5, `${v.service} ${v.low}-${v.high} ${v.unit}, 4-20 mA`, 2.4));
  out.push(text(0, 122, 'No barrier: not for Ex i loops. Check the pins against the manual of the PLC card.', 2.4));
  return out;
}

function drawRN221N(v, std) {
  const out = [];
  // supply rails
  out.push(line([[0, 6], [150, 6]], 0.5), text(1, 4.6, v.pos24, 3));
  out.push(line([[0, 14], [150, 14]], 0.5), text(1, 12.6, v.pos0, 3));
  // barrier box (dashed device outline like the reference drawing)
  const bx = 40, by = 26, bw = 58, bh = 30;
  out.push({ type: 'path', d: `M ${bx} ${by} L ${bx + bw} ${by} L ${bx + bw} ${by + bh} L ${bx} ${by + bh} Z`, stroke: INK, width: 0.35, dash: [2, 1.2] });
  out.push(text(bx - 1, by - 1.5, v.barrier, 3.6, 'end', true), text(bx + 3, by + bh / 2 + 1.2, v.model, 3.2));
  const term = (x, y, label, below) => { out.push(...sym('terminal', std, { x, y })); out.push(text(x, below ? y + 9 : y - 7.5, label, 2.4, 'middle')); };
  // supply terminals (top left) -> rails
  const s1 = bx + 8, s2 = bx + 18;
  term(s1, by, v.supPlus); term(s2, by, v.supMinus);
  out.push(line([[s1, by - 6], [s1, 6]]), dot(s1, 6), line([[s2, by - 6], [s2, 14]]), dot(s2, 14));
  out.push(text(s1 + 1.2, by - 10, '+', 2.4), text(s2 + 1.2, by - 10, '-', 2.4));
  // output terminals (top right) -> receiver
  const o1 = bx + 40, o2 = bx + 50;
  term(o1, by, v.outPlus); term(o2, by, v.outMinus);
  out.push(line([[o1, by - 6], [o1, 20], [128, 20], [128, 26]]), line([[o2, by - 6], [o2, 23], [136, 23], [136, 26]]));
  out.push(text(o1 + 1.2, by - 10, '+', 2.4), text(o2 + 1.2, by - 10, '-', 2.4), text(110, 18.8, 'twisted pair', 2.4));
  // receiver
  out.push({ type: 'path', d: 'M 120 26 L 144 26 L 144 40 L 120 40 Z', stroke: INK, width: 0.35, dash: [2, 1.2] });
  out.push(text(132, 32, v.receiver, 3.2, 'middle', true), text(132, 37, `${v.rxPlus} / ${v.rxMinus}`, 2.4, 'middle'));
  // input terminals (bottom) -> terminal strip -> field transmitter
  const i1 = bx + 18, i2 = bx + 28, ty = by + bh;
  term(i1, ty, v.inPlus, true); term(i2, ty, v.inMinus, true);
  const xt = 92; // terminal strip column
  const t1 = Number(v.t1), t2 = Number.isFinite(t1) ? t1 + 1 : `${v.t1}+1`;
  out.push(line([[i1, ty + 6], [i1, 72], [xt, 72]]), line([[i2, ty + 6], [i2, 66], [xt + 10, 66], [xt + 10, 72]]));
  out.push(...sym('terminal', std, { x: xt, y: 78 }), ...sym('terminal', std, { x: xt + 10, y: 78 }));
  out.push(line([[xt, 72], [xt, 72]]), text(xt - 3, 79, v.strip, 3, 'end', true), text(xt + 2.4, 76.5, t1, 2.4), text(xt + 12.4, 76.5, t2, 2.4));
  out.push(text(i1 - 1.5, 70, 'BN', 2.2, 'end'), text(i2 + 8, 65, 'WH', 2.2));
  // field cable and transmitter
  out.push(line([[xt, 84], [xt, 96]]), line([[xt + 10, 84], [xt + 10, 96]]));
  out.push({ type: 'path', d: `M ${xt - 3} 88 C ${xt - 3} 86 ${xt + 13} 86 ${xt + 13} 88 C ${xt + 13} 90 ${xt - 3} 90 ${xt - 3} 88 Z`, stroke: INK, width: 0.3 });
  out.push(text(xt + 15, 89, `${v.cable}`, 2.8));
  const tx = sym('transmitter', std, { x: xt + 5, y: 106 });
  out.push(line([[xt, 96], [xt + 2, 96]]), line([[xt + 10, 96], [xt + 8, 96]]), ...tx);
  out.push(text(xt + 15, 105, v.loop, 3.2, 'start', true), text(xt + 15, 109.5, `${v.service} ${v.low}-${v.high} ${v.unit}, 4-20 mA`, 2.4));
  out.push(text(0, 120, 'Ex i side: barrier input and field cable. Check terminal numbers against the device label.', 2.4));
  return out;
}
