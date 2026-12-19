// Built-in symbol sets: IEC 60617-style and ANSI/NEMA (IEEE 315-style), drawn for BES.
// Every symbol exists in both standards with the SAME connection-point names, so a typical or a catalogue
// item drawn in one standard draws in the other without rework. Where the two standards draw a symbol the
// same way (boxes, meters, batteries...), both entries share one drawing and are marked same: true.
//
// Units: points at scale 1, origin at the symbol's centre, y down. Paths use only M, L, C, Z so the PDF
// exporter draws them unchanged. A path with fill: true is filled (e.g. a junction dot).
// Connection points must sit on a line end of the drawing; a unit test checks every one.
import { circlePath } from '../core/geometry.js';

const r3 = (v) => Math.round(v * 1000) / 1000;
const L = (x1, y1, x2, y2) => `M ${r3(x1)} ${r3(y1)} L ${r3(x2)} ${r3(y2)}`;
const P = (...pts) => `M ${pts.map(([x, y], i) => `${i ? 'L ' : ''}${r3(x)} ${r3(y)}`).join(' ')}`;
const RECT = (x, y, w, h) => `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
const C = (cx, cy, r) => circlePath(cx, cy, r);

/** Arc as cubic Béziers (angles in degrees, 0 = +x, clockwise on screen because y is down). */
export function arcPath(cx, cy, r, a0, a1, move = true) {
  const segs = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 90));
  const da = ((a1 - a0) / segs) * (Math.PI / 180);
  const k = (4 / 3) * Math.tan(da / 4);
  let a = a0 * (Math.PI / 180);
  let d = move ? `M ${r3(cx + r * Math.cos(a))} ${r3(cy + r * Math.sin(a))}` : '';
  for (let i = 0; i < segs; i++) {
    const b = a + da;
    const p1 = [cx + r * (Math.cos(a) - k * Math.sin(a)), cy + r * (Math.sin(a) + k * Math.cos(a))];
    const p2 = [cx + r * (Math.cos(b) + k * Math.sin(b)), cy + r * (Math.sin(b) - k * Math.cos(b))];
    d += ` C ${r3(p1[0])} ${r3(p1[1])} ${r3(p2[0])} ${r3(p2[1])} ${r3(cx + r * Math.cos(b))} ${r3(cy + r * Math.sin(b))}`;
    a = b;
  }
  return d.trim();
}

// ---- a tiny stroke font for letters inside symbols (box 4 wide x 6 high) ----
const GLYPHS = {
  A: 'M 0 6 L 2 0 L 4 6 M 0.8 3.6 L 3.2 3.6', V: 'M 0 0 L 2 6 L 4 0', M: 'M 0 6 L 0 0 L 2 3 L 4 0 L 4 6',
  G: 'M 4 1 L 3 0 L 1 0 L 0 1 L 0 5 L 1 6 L 3 6 L 4 5 L 4 3 L 2 3', T: 'M 0 0 L 4 0 M 2 0 L 2 6',
  D: 'M 0 0 L 0 6 L 2.5 6 L 4 4.5 L 4 1.5 L 2.5 0 Z', H: 'M 0 0 L 0 6 M 4 0 L 4 6 M 0 3 L 4 3',
  k: 'M 0 0 L 0 6 M 3.5 2.5 L 0 4.5 M 1.5 3.6 L 3.5 6', W: 'M 0 0 L 1 6 L 2 2.5 L 3 6 L 4 0',
  h: 'M 0 0 L 0 6 M 0 3.5 L 1 2.8 L 3 2.8 L 4 3.5 L 4 6', '~': 'M 0 3.5 C 1 1.8 1.6 1.8 2 3 C 2.4 4.2 3 4.2 4 2.5',
  3: 'M 0 0.5 L 1 0 L 3 0 L 4 1 L 4 2 L 3 3 L 1.5 3 M 3 3 L 4 4 L 4 5 L 3 6 L 1 6 L 0 5.5', 1: 'M 1 1 L 2 0 L 2 6',
  '+': 'M 0 3 L 4 3 M 2 1 L 2 5', '-': 'M 0.5 3 L 3.5 3', '=': 'M 0 2 L 4 2 M 0 4 L 4 4',
  R: 'M 0 6 L 0 0 L 3 0 L 4 1 L 4 2 L 3 3 L 0 3 M 2 3 L 4 6', P: 'M 0 6 L 0 0 L 3 0 L 4 1 L 4 2 L 3 3 L 0 3',
  L: 'M 0 0 L 0 6 L 4 6', C: 'M 4 1 L 3 0 L 1 0 L 0 1 L 0 5 L 1 6 L 3 6 L 4 5', I: 'M 2 0 L 2 6 M 1 0 L 3 0 M 1 6 L 3 6',
  O: 'M 1 0 L 3 0 L 4 1 L 4 5 L 3 6 L 1 6 L 0 5 L 0 1 Z', U: 'M 0 0 L 0 5 L 1 6 L 3 6 L 4 5 L 4 0', F: 'M 4 0 L 0 0 L 0 6 M 0 3 L 3 3',
  S: 'M 4 1 L 3 0 L 1 0 L 0 1 L 0 2 L 1 3 L 3 3 L 4 4 L 4 5 L 3 6 L 1 6 L 0 5', N: 'M 0 6 L 0 0 L 4 6 L 4 0',
  E: 'M 4 0 L 0 0 L 0 6 L 4 6 M 0 3 L 3 3', Q: 'M 1 0 L 3 0 L 4 1 L 4 5 L 3 6 L 1 6 L 0 5 L 0 1 Z M 2.5 4.5 L 4 6.5',
  θ: 'M 1 0 L 3 0 L 4 1 L 4 5 L 3 6 L 1 6 L 0 5 L 0 1 Z M 0 3 L 4 3', p: 'M 0 6.5 L 0 2 L 3 2 L 4 3 L 4 4 L 3 5 L 0 5',
  X: 'M 0 0 L 4 6 M 4 0 L 0 6', Z: 'M 0 0 L 4 0 L 0 6 L 4 6',
};

/** Text drawn as strokes, centred at (cx, cy), height h. Returns one path string. */
export function strokeText(text, cx, cy, h = 4) {
  const s = h / 6, adv = 5.4 * s;
  const w = text.length * adv - 1.4 * s;
  let x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const parts = [];
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (g) {
      const toks = g.split(/\s+/);
      const out = [];
      for (let i = 0; i < toks.length;) {
        if (/^[MLCZ]$/.test(toks[i])) { out.push(toks[i]); i++; continue; }
        out.push(r3(x0 + Number(toks[i]) * s), r3(y0 + Number(toks[i + 1]) * s)); i += 2;
      }
      parts.push(out.join(' '));
    }
    x0 += adv;
  }
  return parts.join(' ');
}

// ---- shared building blocks ----
const LEADS = (top = -10, bot = 10, gapTop = -4, gapBot = 4) => [{ d: L(0, top, 0, gapTop) }, { d: L(0, gapBot, 0, bot) }];
const two = (a = 10) => [{ name: '1', x: 0, y: -a }, { name: '2', x: 0, y: a }];
const BOX = (w, h) => ({ d: RECT(-w / 2, -h / 2, w, h) });
const dashLink = (x1, y1, x2, y2) => ({ d: L(x1, y1, x2, y2), dash: [1.5, 1.2] });

// IEC contact blades (vertical, moving contact pivots at the bottom fixed end).
const iecNO = (dx = 0) => [{ d: L(dx, -10, dx, -4) }, { d: L(dx, 4, dx, 10) }, { d: L(dx, 4, dx - 4, -4.5) }];
const iecNC = (dx = 0) => [{ d: L(dx, -10, dx, -4) }, { d: L(dx, 4, dx, 10) }, { d: L(dx, 4, dx + 3.6, -5) }, { d: L(dx, -4, dx + 4.4, -4) }];
// ANSI contacts: two plates across the conductor; NC adds a slash.
const ansiNO = (dx = 0) => [{ d: L(dx, -10, dx, -2) }, { d: L(dx, 2, dx, 10) }, { d: L(dx - 4, -2, dx + 4, -2) }, { d: L(dx - 4, 2, dx + 4, 2) }];
const ansiNC = (dx = 0) => [...ansiNO(dx), { d: L(dx - 4.5, 4.5, dx + 4.5, -4.5) }];

const iecBreaker = (dx = 0) => [...iecNO(dx), { d: L(dx - 1.3, -5.3, dx + 1.3, -2.7) }, { d: L(dx - 1.3, -2.7, dx + 1.3, -5.3) }];
const ansiBreaker = (dx = 0) => [{ d: L(dx, -10, dx, -3) }, { d: L(dx, 3, dx, 10) }, { d: C(dx, -3, 0.9) }, { d: C(dx, 3, 0.9) }, { d: arcPath(dx + 1.2, 0, 3.4, -125, 125) }];

const iecFuse = (dx = 0) => [{ d: RECT(dx - 2, -5, 4, 10) }, { d: L(dx, -10, dx, 10) }];
const ansiFuse = (dx = 0) => [{ d: L(dx, -10, dx, -5) }, { d: L(dx, 5, dx, 10) }, { d: `M ${dx} -5 C ${dx + 4} -3.5 ${dx + 4} -0.8 ${dx} 0 C ${dx - 4} 0.8 ${dx - 4} 3.5 ${dx} 5` }];

const heaterZig = (dx = 0) => P([dx, -4], [dx + 2, -3], [dx - 2, -1], [dx + 2, 1], [dx - 2, 3], [dx, 4]);
const iecThermal = (dx = 0) => P([dx, -10], [dx, -3], [dx + 2.5, -3], [dx + 2.5, 3], [dx, 3], [dx, 10]);

const pole3 = (fn, gap = 8) => [-gap, 0, gap].flatMap((dx) => fn(dx));
const conn3 = (gap = 8, a = 10) => [
  { name: '1', x: -gap, y: -a }, { name: '3', x: 0, y: -a }, { name: '5', x: gap, y: -a },
  { name: '2', x: -gap, y: a }, { name: '4', x: 0, y: a }, { name: '6', x: gap, y: a },
];

// Actuators drawn to the left of a contact (x < -5), joined to the blade by a dashed link.
const actuatorLink = (x = -2.3) => dashLink(x, 0, -7, 0);
const pushHead = [{ d: P([-7, -2.5], [-9, -2.5], [-9, 2.5], [-7, 2.5]) }];
const mushroom = [{ d: arcPath(-9, 0, 3, 90, 270) }];
const rollerHead = [{ d: P([-7, 0], [-9, -2.5]) }, { d: C(-10, -3.5, 1.3) }];
const pressureHead = [{ d: arcPath(-10, 0, 2.5, -90, 90) }, { d: L(-10, -2.5, -10, 2.5) }];
const floatHead = [{ d: L(-7, 0, -9, 0) }, { d: C(-11, 0, 2) }];
const tempHead = [{ d: RECT(-11.5, -2.5, 4.5, 5) }, { d: strokeText('θ', -9.25, 0, 3.2) }];
const timerParachuteOn = [{ d: arcPath(-9, 0, 3, 90, 270) }, { d: L(-9, -3, -9, 3) }];
const timerParachuteOff = [{ d: arcPath(-12, 0, 3, -90, 90) }, { d: L(-12, -3, -12, 3) }];

/** Base list. Each entry: id, name, group, ref (IEC 81346-2 letter), ansiRef (NFPA 79-style label), iec, ansi (or same). */
const DEFS = [
  // ---------- terminals and connections ----------
  { id: 'terminal', name: 'Terminal', group: 'Terminals and connections', ref: '-X', ansiRef: 'TB',
    iec: { paths: [{ d: C(0, 0, 1.6) }, { d: L(0, -6, 0, -1.6) }, { d: L(0, 1.6, 0, 6) }], conns: two(6), label: { x: 3, y: 1.5 } }, same: true },
  { id: 'terminalDisconnect', name: 'Disconnect terminal', group: 'Terminals and connections', ref: '-X', ansiRef: 'TB',
    iec: { paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(-1.5, 1.4, 1.5, -1.4) }], conns: two(8), label: { x: 3, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(1.2, -3, 3.2, 3) }], conns: two(8), label: { x: 4, y: 1.5 } } },
  { id: 'junction', name: 'Junction (T-connection)', group: 'Terminals and connections', ref: '', ansiRef: '',
    iec: { paths: [{ d: L(0, -6, 0, 6) }, { d: L(0, 0, 6, 0) }, { d: C(0, 0, 0.9), fill: true }], conns: [{ name: '1', x: 0, y: -6 }, { name: '2', x: 0, y: 6 }, { name: '3', x: 6, y: 0 }], label: { x: 2, y: -1.5 } }, same: true },
  { id: 'plug', name: 'Plug and socket', group: 'Terminals and connections', ref: '-X', ansiRef: 'PL',
    iec: { paths: [{ d: L(0, -10, 0, -2.5) }, { d: RECT(-1, -2.5, 2, 3) }, { d: arcPath(0, 3, 2.6, 180, 360) }, { d: L(0, 5.6, 0, 10) }], conns: two(), label: { x: 4, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -1) }, { d: P([-3, -4], [0, -1], [3, -4]) }, { d: P([-3, 1], [0, 4], [3, 1]) }, { d: L(0, 4, 0, 10) }], conns: two(), label: { x: 4, y: 1.5 } } },
  { id: 'earth', name: 'Protective earth', group: 'Terminals and connections', ref: '', ansiRef: 'GND',
    iec: { paths: [{ d: L(0, -6, 0, 0) }, { d: L(-4, 0, 4, 0) }, { d: L(-2.6, 1.8, 2.6, 1.8) }, { d: L(-1.2, 3.6, 1.2, 3.6) }], conns: [{ name: 'PE', x: 0, y: -6 }], label: { x: 5, y: 1.5 } }, same: true },
  { id: 'chassis', name: 'Frame / chassis earth', group: 'Terminals and connections', ref: '', ansiRef: 'GND',
    iec: { paths: [{ d: L(0, -6, 0, 0) }, { d: L(-4, 0, 4, 0) }, { d: L(-4, 0, -5.5, 2.5) }, { d: L(0, 0, -1.5, 2.5) }, { d: L(4, 0, 2.5, 2.5) }], conns: [{ name: 'PE', x: 0, y: -6 }], label: { x: 5, y: 1.5 } }, same: true },

  // ---------- switches and contacts ----------
  { id: 'contactNO', name: 'Contact, normally open', group: 'Switches and contacts', ref: '-K', ansiRef: 'CR',
    iec: { paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: L(0, 3, -3.5, -3.5) }], conns: two(8), label: { x: 3, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -8, 0, -2) }, { d: L(0, 2, 0, 8) }, { d: L(-4, -2, 4, -2) }, { d: L(-4, 2, 4, 2) }], conns: two(8), label: { x: 5, y: 1.5 } } },
  { id: 'contactNC', name: 'Contact, normally closed', group: 'Switches and contacts', ref: '-K', ansiRef: 'CR',
    iec: { paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: L(0, 3, 3.5, -3.8) }, { d: L(0, -3, 4, -3) }], conns: two(8), label: { x: 5, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -8, 0, -2) }, { d: L(0, 2, 0, 8) }, { d: L(-4, -2, 4, -2) }, { d: L(-4, 2, 4, 2) }, { d: L(-4.5, 4.5, 4.5, -4.5) }], conns: two(8), label: { x: 5.5, y: 1.5 } } },
  { id: 'changeover', name: 'Changeover contact', group: 'Switches and contacts', ref: '-K', ansiRef: 'CR',
    iec: { paths: [{ d: L(0, 4, 0, 10) }, { d: L(0, 4, -3.6, -4.5) }, { d: L(-5, -10, -5, -4) }, { d: L(4, -10, 4, -4) }, { d: L(0.4, -4, 4, -4) }], conns: [{ name: '11', x: 0, y: 10 }, { name: '12', x: 4, y: -10 }, { name: '14', x: -5, y: -10 }], label: { x: 6, y: 1.5 } },
    ansi: { paths: [{ d: L(0, 2, 0, 10) }, { d: L(-6, 2, 6, 2) }, { d: L(-5, -10, -5, -2) }, { d: L(-8, -2, -2, -2) }, { d: L(5, -10, 5, 2) }, { d: L(3.5, 4.5, 6.5, -0.5) }], conns: [{ name: '11', x: 0, y: 10 }, { name: '12', x: 5, y: -10 }, { name: '14', x: -5, y: -10 }], label: { x: 7, y: 6 } } },
  { id: 'pushbutton', name: 'Push button, NO', group: 'Switches and contacts', ref: '-S', ansiRef: 'PB',
    iec: { paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: L(0, 3, -3.5, -3.5) }, { d: L(-1.8, -0.2, -7, -0.2) }, { d: L(-7, -2, -7, 1.6) }], conns: two(8), label: { x: 3, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -8, 0, -4.2) }, { d: L(0, 4.2, 0, 8) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(-2.5, -5, -2.5, 5) }, { d: L(-2.5, 0, -7, 0) }, { d: L(-7, -2, -7, 2) }], conns: two(8), label: { x: 3, y: 1.5 } } },
  { id: 'pushbuttonNC', name: 'Push button, NC', group: 'Switches and contacts', ref: '-S', ansiRef: 'PB',
    iec: { paths: [...iecNC(), actuatorLink(1.6), ...pushHead], conns: two(), label: { x: 6, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4.2) }, { d: L(0, 4.2, 0, 10) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(1.6, -5, 1.6, 5) }, { d: L(1.6, 0, -7, 0) }, { d: L(-7, -2, -7, 2) }], conns: two(), label: { x: 4, y: 1.5 } } },
  { id: 'emergencyStop', name: 'Emergency stop (mushroom, NC latching)', group: 'Switches and contacts', ref: '-S', ansiRef: 'PB',
    iec: { paths: [...iecNC(), actuatorLink(1.6), { d: L(-7, 0, -9, 0) }, ...mushroom], conns: two(), label: { x: 6, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4.2) }, { d: L(0, 4.2, 0, 10) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(1.6, -5, 1.6, 5) }, { d: L(1.6, 0, -6, 0) }, { d: arcPath(-6, 0, 3, 90, 270) }], conns: two(), label: { x: 4, y: 1.5 } } },
  { id: 'selector2', name: 'Selector switch, 2 positions', group: 'Switches and contacts', ref: '-S', ansiRef: 'SS',
    iec: { paths: [...iecNO(), actuatorLink(), { d: P([-7, -2.5], [-9, -2.5], [-9, 2.5], [-11, 2.5]) }], conns: two(), label: { x: 3, y: 1.5 } },
    ansi: { paths: [...ansiNO(), { d: L(-4, 0, -9, 0), dash: [1.5, 1.2] }, { d: P([-9, -2.5], [-9, 2.5]) }, { d: L(-11, -2.5, -7, -2.5) }], conns: two(), label: { x: 5, y: 1.5 } } },
  { id: 'limitNO', name: 'Limit switch, NO', group: 'Switches and contacts', ref: '-B', ansiRef: 'LS',
    iec: { paths: [...iecNO(), actuatorLink(), ...rollerHead], conns: two(), label: { x: 3, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4.2) }, { d: L(0, 4.2, 0, 10) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(1.2, 3, -3.5, -5) }, { d: P([-3.5, -5], [-5.5, -3]) }], conns: two(), label: { x: 3, y: 1.5 } } },
  { id: 'limitNC', name: 'Limit switch, NC', group: 'Switches and contacts', ref: '-B', ansiRef: 'LS',
    iec: { paths: [...iecNC(), actuatorLink(1.6), ...rollerHead], conns: two(), label: { x: 6, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4.2) }, { d: L(0, 4.2, 0, 10) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(-1.2, 3, 2.5, -3.6) }, { d: P([2.5, -3.6], [4.5, -1.8]) }], conns: two(), label: { x: 5, y: 1.5 } } },
  { id: 'pressureNO', name: 'Pressure switch, NO', group: 'Switches and contacts', ref: '-B', ansiRef: 'PS',
    iec: { paths: [...iecNO(), actuatorLink(), ...pressureHead], conns: two(), label: { x: 3, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4.2) }, { d: L(0, 4.2, 0, 10) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(1.2, 3, -3.5, -5) }, { d: L(-1.2, -1, -4.5, -1) }, { d: arcPath(-6.5, -1, 2, 90, 270) }, { d: L(-6.5, -3, -6.5, 1) }], conns: two(), label: { x: 3, y: 1.5 } } },
  { id: 'floatNO', name: 'Float / level switch, NO', group: 'Switches and contacts', ref: '-B', ansiRef: 'FS',
    iec: { paths: [...iecNO(), actuatorLink(), ...floatHead], conns: two(), label: { x: 3, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4.2) }, { d: L(0, 4.2, 0, 10) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(1.2, 3, -3.5, -5) }, { d: L(-1.2, -1, -5, -1) }, { d: C(-7, -1, 2) }], conns: two(), label: { x: 3, y: 1.5 } } },
  { id: 'tempNO', name: 'Temperature switch, NO', group: 'Switches and contacts', ref: '-B', ansiRef: 'TAS',
    iec: { paths: [...iecNO(), actuatorLink(), ...tempHead], conns: two(), label: { x: 3, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4.2) }, { d: L(0, 4.2, 0, 10) }, { d: C(0, -3, 1.2) }, { d: C(0, 3, 1.2) }, { d: L(1.2, 3, -3.5, -5) }, { d: L(-1.2, -1, -5, -1) }, { d: P([-5, -1], [-6, -3], [-7, 1], [-8, -3], [-9, -1]) }], conns: two(), label: { x: 3, y: 1.5 } } },
  { id: 'tonNO', name: 'Timer contact, on-delay, NO', group: 'Switches and contacts', ref: '-K', ansiRef: 'TR',
    iec: { paths: [...iecNO(), actuatorLink(), ...timerParachuteOn], conns: two(), label: { x: 3, y: 1.5 } },
    ansi: { paths: [...ansiNO(), { d: L(0, -2, 0, -5) }, { d: arcPath(0, -1, 4.5, 200, 340) }], conns: two(), label: { x: 5, y: 1.5 } } },
  { id: 'tofNO', name: 'Timer contact, off-delay, NO', group: 'Switches and contacts', ref: '-K', ansiRef: 'TR',
    iec: { paths: [...iecNO(), actuatorLink(), { d: L(-7, 0, -9, 0) }, ...timerParachuteOff], conns: two(), label: { x: 3, y: 1.5 } },
    ansi: { paths: [...ansiNO(), { d: L(0, 2, 0, 5) }, { d: arcPath(0, 1, 4.5, 20, 160) }], conns: two(), label: { x: 5, y: 1.5 } } },

  // ---------- protection ----------
  { id: 'fuse', name: 'Fuse', group: 'Protection', ref: '-F', ansiRef: 'FU',
    iec: { paths: [{ d: 'M -2 -5 L 2 -5 L 2 5 L -2 5 Z' }, { d: L(0, -9, 0, 9) }], conns: two(9), label: { x: 4, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -9, 0, -5) }, { d: L(0, 5, 0, 9) }, { d: 'M 0 -5 C 4 -3.5 4 -0.8 0 0 C -4 0.8 -4 3.5 0 5' }], conns: two(9), label: { x: 4, y: 1.5 } } },
  { id: 'mcb1', name: 'Circuit breaker (MCB), 1-pole', group: 'Protection', ref: '-F', ansiRef: 'CB',
    iec: { paths: iecBreaker(), conns: two(), label: { x: 3, y: 1.5 } }, ansi: { paths: ansiBreaker(), conns: two(), label: { x: 7, y: 1.5 } } },
  { id: 'mcb3', name: 'Circuit breaker (MCB/MCCB), 3-pole', group: 'Protection', ref: '-Q', ansiRef: 'CB',
    iec: { paths: [...pole3(iecBreaker), dashLink(-10, -0.5, 6, -0.5)], conns: conn3(), label: { x: 11, y: 1.5 } },
    ansi: { paths: [...pole3(ansiBreaker, 10), dashLink(-5.4, 0, 14.6, 0)], conns: conn3(10), label: { x: 16, y: 6 } } },
  { id: 'rcd2', name: 'Residual current device (RCD), 2-pole', group: 'Protection', ref: '-F', ansiRef: 'GFCI',
    iec: { paths: [...iecBreaker(-4), ...iecBreaker(4), dashLink(-6, -0.5, 2, -0.5), { d: 'M -8 6.5 C -8 4.5 8 4.5 8 6.5 C 8 8.5 -8 8.5 -8 6.5 Z' }], conns: [{ name: '1', x: -4, y: -10 }, { name: 'N', x: 4, y: -10 }, { name: '2', x: -4, y: 10 }, { name: 'N\'', x: 4, y: 10 }], label: { x: 9, y: 1.5 } },
    ansi: { paths: [...ansiBreaker(-5), ...ansiBreaker(5), dashLink(-0.4, 0, 9.6, 0), { d: RECT(-11, 5, 4, 3) }, { d: strokeText('G', -9, 6.5, 2.2) }], conns: [{ name: '1', x: -5, y: -10 }, { name: 'N', x: 5, y: -10 }, { name: '2', x: -5, y: 10 }, { name: 'N\'', x: 5, y: 10 }], label: { x: 11, y: 1.5 } } },
  { id: 'mpcb3', name: 'Motor protection breaker, 3-pole', group: 'Protection', ref: '-Q', ansiRef: 'MCP',
    iec: { paths: [...pole3(iecBreaker), dashLink(-10, -0.5, 6, -0.5), { d: RECT(-12, 5, 24, 3) }, { d: P([-10, 7.5], [-10, 6], [-8.5, 6], [-8.5, 7.5]) }, { d: L(-6, 6.5, -2, 6.5) }], conns: conn3(), label: { x: 13, y: 1.5 } },
    ansi: { paths: [...pole3(ansiBreaker, 10), dashLink(-5.4, 0, 14.6, 0), ...[-10, 0, 10].map((dx) => ({ d: P([dx - 2.5, 7], [dx - 1.5, 6], [dx - 0.5, 8], [dx + 0.5, 6], [dx + 1.5, 8], [dx + 2.5, 7]) }))], conns: conn3(10), label: { x: 16, y: 6 } } },
  { id: 'overload3', name: 'Thermal overload relay, 3-pole', group: 'Protection', ref: '-F', ansiRef: 'OL',
    iec: { paths: [...[-8, 0, 8].map((dx) => ({ d: iecThermal(dx) })), { d: RECT(-12, -5, 24, 10), dash: [1.5, 1.2] }], conns: conn3(), label: { x: 13, y: 1.5 } },
    ansi: { paths: [...[-8, 0, 8].flatMap((dx) => [{ d: L(dx, -10, dx, -4) }, { d: heaterZig(dx) }, { d: L(dx, 4, dx, 10) }]), dashLink(-12, 6, 12, 6)], conns: conn3(), label: { x: 13, y: 1.5 } } },
  { id: 'olContactNC', name: 'Overload contact, NC', group: 'Protection', ref: '-F', ansiRef: 'OL',
    iec: { paths: [...iecNC(), actuatorLink(1.6), { d: P([-7, 0], [-8, 0], [-8, -2], [-10, -2], [-10, 2], [-11, 2]) }], conns: two(), label: { x: 6, y: 1.5 } },
    ansi: { paths: [...ansiNC(), { d: strokeText('OL', -10, 0, 3.4) }], conns: two(), label: { x: 6, y: 1.5 } } },
  { id: 'disconnector3', name: 'Isolator / switch-disconnector, 3-pole', group: 'Protection', ref: '-Q', ansiRef: 'DS',
    iec: { paths: [...pole3((dx) => [...iecNO(dx), { d: L(dx - 1.2, -4, dx + 1.2, -4) }]), dashLink(-10, -0.5, 6, -0.5)], conns: conn3(), label: { x: 11, y: 1.5 } },
    ansi: { paths: [...pole3((dx) => [{ d: L(dx, -10, dx, -4.2) }, { d: L(dx, 4.2, dx, 10) }, { d: C(dx, -3, 1.2) }, { d: C(dx, 3, 1.2) }, { d: L(dx, 4.2, dx - 4, -4) }]), dashLink(-10, 0, 6, 0)], conns: conn3(), label: { x: 11, y: 1.5 } } },
  { id: 'spd', name: 'Surge protective device', group: 'Protection', ref: '-F', ansiRef: 'SPD',
    iec: { paths: [{ d: L(0, -10, 0, -5) }, { d: RECT(-3, -5, 6, 10) }, { d: P([0, -3], [0, 3]) }, { d: P([-1.5, 1.5], [0, 3], [1.5, 1.5]) }, { d: L(0, 5, 0, 10) }], conns: two(), label: { x: 5, y: 1.5 } }, same: true },

  // ---------- coils and relays ----------
  { id: 'coil', name: 'Contactor / relay coil', group: 'Coils and relays', ref: '-K', ansiRef: 'CR',
    iec: { paths: [{ d: 'M -5 -3 L 5 -3 L 5 3 L -5 3 Z' }, { d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }], conns: [{ name: 'A1', x: 0, y: -8 }, { name: 'A2', x: 0, y: 8 }], label: { x: 7, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 4) }, { d: L(0, -8, 0, -4) }, { d: L(0, 4, 0, 8) }], conns: [{ name: 'A1', x: 0, y: -8 }, { name: 'A2', x: 0, y: 8 }], label: { x: 6, y: 1.5 } } },
  { id: 'coilOnDelay', name: 'Timer coil, on-delay', group: 'Coils and relays', ref: '-K', ansiRef: 'TR',
    iec: { paths: [{ d: RECT(-5, -3, 10, 6) }, { d: RECT(-9, -3, 4, 6) }, { d: L(-9, -3, -5, 3) }, { d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }], conns: [{ name: 'A1', x: 0, y: -8 }, { name: 'A2', x: 0, y: 8 }], label: { x: 7, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 4) }, { d: strokeText('TR', 0, 0, 3) }, { d: L(0, -8, 0, -4) }, { d: L(0, 4, 0, 8) }], conns: [{ name: 'A1', x: 0, y: -8 }, { name: 'A2', x: 0, y: 8 }], label: { x: 6, y: 1.5 } } },
  { id: 'coilOffDelay', name: 'Timer coil, off-delay', group: 'Coils and relays', ref: '-K', ansiRef: 'TR',
    iec: { paths: [{ d: RECT(-5, -3, 10, 6) }, { d: RECT(-9, -3, 4, 6) }, { d: RECT(-8.2, -2.2, 2.4, 4.4), fill: true }, { d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }], conns: [{ name: 'A1', x: 0, y: -8 }, { name: 'A2', x: 0, y: 8 }], label: { x: 7, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 4) }, { d: strokeText('TD', 0, 0, 3) }, { d: L(0, -8, 0, -4) }, { d: L(0, 4, 0, 8) }], conns: [{ name: 'A1', x: 0, y: -8 }, { name: 'A2', x: 0, y: 8 }], label: { x: 6, y: 1.5 } } },
  { id: 'contactor3', name: 'Contactor main contacts, 3-pole', group: 'Coils and relays', ref: '-Q', ansiRef: 'M',
    iec: { paths: [...pole3((dx) => [...iecNO(dx), { d: arcPath(dx, -5.2, 1.2, 270, 450) }]), dashLink(-10, -0.5, 6, -0.5)], conns: conn3(), label: { x: 11, y: 1.5 } },
    ansi: { paths: [...pole3(ansiNO), dashLink(-12, 0, 12, 0)], conns: conn3(), label: { x: 13, y: 1.5 } } },

  // ---------- motors, drives and power ----------
  { id: 'motor', name: 'Motor', group: 'Motors, drives and power', ref: '-M', ansiRef: 'MTR',
    iec: { paths: [{ d: C(0, 0, 6) }, { d: 'M -2.6 2.4 L -2.6 -2.4 L 0 0.6 L 2.6 -2.4 L 2.6 2.4' }, { d: L(0, -11, 0, -6) }], conns: [{ name: '1', x: 0, y: -11 }], label: { x: 8, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 6) }, { d: strokeText('MTR', 0, 0, 3) }, { d: L(0, -11, 0, -6) }], conns: [{ name: '1', x: 0, y: -11 }], label: { x: 8, y: 1.5 } } },
  { id: 'motor3', name: 'Motor, 3-phase', group: 'Motors, drives and power', ref: '-M', ansiRef: 'MTR',
    iec: { paths: [{ d: C(0, 4, 7) }, { d: strokeText('M', 0, 2, 4) }, { d: strokeText('3~', 0, 7.5, 2.6) }, { d: P([-4, -12], [-4, -1.6]) }, { d: L(0, -12, 0, -3) }, { d: P([4, -12], [4, -1.6]) }, { d: L(6.3, 7, 10, 7) }], conns: [{ name: 'U', x: -4, y: -12 }, { name: 'V', x: 0, y: -12 }, { name: 'W', x: 4, y: -12 }, { name: 'PE', x: 10, y: 7 }], label: { x: 9, y: 0 } },
    ansi: { paths: [{ d: C(0, 4, 7) }, { d: strokeText('MTR', 0, 4, 3) }, { d: P([-4, -12], [-4, -1.6]) }, { d: L(0, -12, 0, -3) }, { d: P([4, -12], [4, -1.6]) }, { d: L(6.3, 7, 10, 7) }], conns: [{ name: 'U', x: -4, y: -12 }, { name: 'V', x: 0, y: -12 }, { name: 'W', x: 4, y: -12 }, { name: 'PE', x: 10, y: 7 }], label: { x: 9, y: 0 } } },
  { id: 'motor1', name: 'Motor, single-phase', group: 'Motors, drives and power', ref: '-M', ansiRef: 'MTR',
    iec: { paths: [{ d: C(0, 0, 6) }, { d: strokeText('M', 0, -1.2, 3.6) }, { d: strokeText('1~', 0, 3, 2.2) }, { d: L(0, -11, 0, -6) }, { d: L(0, 6, 0, 11) }], conns: [{ name: 'L', x: 0, y: -11 }, { name: 'N', x: 0, y: 11 }], label: { x: 8, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 6) }, { d: strokeText('MTR', 0, 0, 3) }, { d: L(0, -11, 0, -6) }, { d: L(0, 6, 0, 11) }], conns: [{ name: 'L', x: 0, y: -11 }, { name: 'N', x: 0, y: 11 }], label: { x: 8, y: 1.5 } } },
  { id: 'transformer', name: 'Transformer, 2 windings', group: 'Motors, drives and power', ref: '-T', ansiRef: 'XFMR',
    iec: { paths: [{ d: C(0, -3, 4.5) }, { d: C(0, 3, 4.5) }, { d: L(0, -12, 0, -7.5) }, { d: L(0, 7.5, 0, 12) }], conns: [{ name: '1', x: 0, y: -12 }, { name: '2', x: 0, y: 12 }], label: { x: 6, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -12, 0, -10) }, { d: arcPath(0, -8, 2, 270, 450) }, { d: arcPath(0, -4, 2, 270, 450) }, { d: L(-3, -1, 3, -1) }, { d: L(-3, 1, 3, 1) }, { d: arcPath(0, 4, 2, 270, 90) }, { d: arcPath(0, 8, 2, 270, 90) }, { d: L(0, 10, 0, 12) }], conns: [{ name: '1', x: 0, y: -12 }, { name: '2', x: 0, y: 12 }], label: { x: 5, y: 1.5 } } },
  { id: 'currentTransformer', name: 'Current transformer', group: 'Motors, drives and power', ref: '-T', ansiRef: 'CT',
    iec: { paths: [{ d: L(0, -10, 0, 10) }, { d: C(0, 0, 3) }, { d: L(3, 0, 8, 0) }], conns: [{ name: 'P1', x: 0, y: -10 }, { name: 'P2', x: 0, y: 10 }, { name: 'S1', x: 8, y: 0 }], label: { x: 9, y: -2 } },
    ansi: { paths: [{ d: L(0, -10, 0, 10) }, { d: arcPath(2.5, -1.5, 1.5, 270, 450) }, { d: arcPath(2.5, 1.5, 1.5, 270, 450) }, { d: L(2.5, 3, 2.5, 4) }, { d: L(2.5, 4, 8, 4) }, { d: L(2.5, -3, 2.5, -4) }], conns: [{ name: 'P1', x: 0, y: -10 }, { name: 'P2', x: 0, y: 10 }, { name: 'S1', x: 8, y: 4 }], label: { x: 9, y: -2 } } },
  { id: 'vfd', name: 'Variable frequency drive', group: 'Motors, drives and power', ref: '-T', ansiRef: 'VFD',
    iec: { paths: [BOX(16, 14), { d: L(-8, 7, 8, -7) }, { d: strokeText('~', -3.5, -3, 3) }, { d: strokeText('~', 3.5, 3.5, 3) }, { d: L(-4, -12, -4, -7) }, { d: L(4, -12, 4, -7) }, { d: L(0, 7, 0, 12) }], conns: [{ name: 'L1', x: -4, y: -12 }, { name: 'L2', x: 4, y: -12 }, { name: 'U', x: 0, y: 12 }], label: { x: 10, y: 1.5 } }, same: true },
  { id: 'softStarter', name: 'Soft starter', group: 'Motors, drives and power', ref: '-T', ansiRef: 'SS',
    iec: { paths: [BOX(16, 14), { d: P([-4, 4], [-4, -4], [4, 4], [4, -4]) }, { d: L(-4, -12, -4, -7) }, { d: L(4, -12, 4, -7) }, { d: L(0, 7, 0, 12) }], conns: [{ name: 'L1', x: -4, y: -12 }, { name: 'L2', x: 4, y: -12 }, { name: 'T1', x: 0, y: 12 }], label: { x: 10, y: 1.5 } }, same: true },
  { id: 'psu', name: 'Power supply AC/DC', group: 'Motors, drives and power', ref: '-T', ansiRef: 'PS',
    iec: { paths: [BOX(16, 14), { d: L(-8, 7, 8, -7) }, { d: strokeText('~', -3.5, -3, 3) }, { d: strokeText('=', 3.5, 3.5, 3) }, { d: L(-4, -12, -4, -7) }, { d: L(4, -12, 4, -7) }, { d: L(-4, 7, -4, 12) }, { d: L(4, 7, 4, 12) }], conns: [{ name: 'L', x: -4, y: -12 }, { name: 'N', x: 4, y: -12 }, { name: 'L+', x: -4, y: 12 }, { name: 'M', x: 4, y: 12 }], label: { x: 10, y: 1.5 } }, same: true },
  { id: 'battery', name: 'Battery', group: 'Motors, drives and power', ref: '-G', ansiRef: 'BAT',
    iec: { paths: [{ d: L(0, -10, 0, -1.5) }, { d: L(-5, -1.5, 5, -1.5) }, { d: L(-2.5, 1.5, 2.5, 1.5) }, { d: L(0, 1.5, 0, 10) }, { d: strokeText('+', 5, -4.5, 2.4) }], conns: [{ name: '+', x: 0, y: -10 }, { name: '-', x: 0, y: 10 }], label: { x: 7, y: 2 } }, same: true },
  { id: 'generator', name: 'Generator', group: 'Motors, drives and power', ref: '-G', ansiRef: 'GEN',
    iec: { paths: [{ d: C(0, 0, 6) }, { d: strokeText('G', 0, -1, 3.6) }, { d: strokeText('~', 0, 3.2, 2.2) }, { d: L(0, -11, 0, -6) }], conns: [{ name: '1', x: 0, y: -11 }], label: { x: 8, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 6) }, { d: strokeText('GEN', 0, 0, 3) }, { d: L(0, -11, 0, -6) }], conns: [{ name: '1', x: 0, y: -11 }], label: { x: 8, y: 1.5 } } },
  { id: 'heater', name: 'Heating element', group: 'Motors, drives and power', ref: '-E', ansiRef: 'HTR',
    iec: { paths: [{ d: L(0, -10, 0, -5) }, { d: RECT(-3, -5, 6, 10) }, { d: L(-3, -1.7, 3, -1.7) }, { d: L(-3, 1.7, 3, 1.7) }, { d: L(0, 5, 0, 10) }], conns: two(), label: { x: 5, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -5) }, { d: P([0, -5], [2.5, -4], [-2.5, -2], [2.5, 0], [-2.5, 2], [2.5, 4], [0, 5]) }, { d: L(0, 5, 0, 10) }, { d: strokeText('H', 6, 0, 3) }], conns: two(), label: { x: 9, y: 1.5 } } },

  // ---------- indication and measurement ----------
  { id: 'lamp', name: 'Indicator lamp', group: 'Indication and measurement', ref: '-P', ansiRef: 'PL',
    iec: { paths: [{ d: C(0, 0, 3.5) }, { d: L(-2.5, -2.5, 2.5, 2.5) }, { d: L(-2.5, 2.5, 2.5, -2.5) }, { d: L(0, -8, 0, -3.5) }, { d: L(0, 3.5, 0, 8) }], conns: two(8), label: { x: 5, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 3.5) }, { d: L(-4.5, -4.5, -3.2, -3.2) }, { d: L(4.5, -4.5, 3.2, -3.2) }, { d: L(-4.5, 4.5, -3.2, 3.2) }, { d: L(4.5, 4.5, 3.2, 3.2) }, { d: L(0, -8, 0, -3.5) }, { d: L(0, 3.5, 0, 8) }], conns: two(8), label: { x: 6, y: 1.5 } } },
  { id: 'horn', name: 'Horn / sounder', group: 'Indication and measurement', ref: '-P', ansiRef: 'HN',
    iec: { paths: [{ d: L(0, -10, 0, -4) }, { d: P([-3, -4], [3, -4], [6, 3], [-6, 3], [-3, -4]) }, { d: L(0, 3, 0, 10) }], conns: two(), label: { x: 7, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -3) }, { d: RECT(-2, -3, 4, 2) }, { d: P([-2, -1], [-6, 4], [6, 4], [2, -1]) }, { d: L(0, 4, 0, 10) }], conns: two(), label: { x: 7, y: 1.5 } } },
  { id: 'ammeter', name: 'Ammeter', group: 'Indication and measurement', ref: '-P', ansiRef: 'AM',
    iec: { paths: [{ d: C(0, 0, 4.5) }, { d: strokeText('A', 0, 0, 4) }, { d: L(0, -10, 0, -4.5) }, { d: L(0, 4.5, 0, 10) }], conns: two(), label: { x: 6, y: 1.5 } }, same: true },
  { id: 'voltmeter', name: 'Voltmeter', group: 'Indication and measurement', ref: '-P', ansiRef: 'VM',
    iec: { paths: [{ d: C(0, 0, 4.5) }, { d: strokeText('V', 0, 0, 4) }, { d: L(0, -10, 0, -4.5) }, { d: L(0, 4.5, 0, 10) }], conns: two(), label: { x: 6, y: 1.5 } }, same: true },
  { id: 'kwhMeter', name: 'Energy meter (kWh)', group: 'Indication and measurement', ref: '-P', ansiRef: 'WHM',
    iec: { paths: [BOX(14, 9), { d: strokeText('kWh', 0, 0, 3.4) }, { d: L(0, -10, 0, -4.5) }, { d: L(0, 4.5, 0, 10) }], conns: two(), label: { x: 9, y: 1.5 } }, same: true },
  { id: 'transmitter', name: 'Transmitter, 2-wire 4-20 mA', group: 'Indication and measurement', ref: '-B', ansiRef: 'TT',
    iec: { paths: [BOX(14, 10), { d: P([-4, 2], [-1, -2], [1, 2], [4, -2]) }, { d: L(-3, -10, -3, -5) }, { d: L(3, -10, 3, -5) }, { d: strokeText('+', -5.5, -8, 2) }, { d: strokeText('-', 5.5, -8, 2) }], conns: [{ name: '+', x: -3, y: -10 }, { name: '-', x: 3, y: -10 }], label: { x: 9, y: 1.5 } },
    ansi: { paths: [{ d: C(0, 0, 6) }, { d: L(-6, 0, 6, 0) }, { d: L(-3, -10, -3, -5.2) }, { d: L(3, -10, 3, -5.2) }, { d: strokeText('+', -5.5, -8, 2) }, { d: strokeText('-', 5.5, -8, 2) }], conns: [{ name: '+', x: -3, y: -10 }, { name: '-', x: 3, y: -10 }], label: { x: 8, y: 1.5 } } },
  { id: 'barrier', name: 'Isolator / active barrier, 1 channel', group: 'Indication and measurement', ref: '-T', ansiRef: 'IB',
    iec: { paths: [BOX(20, 14), { d: L(0, -7, 0, 7), dash: [1.2, 1] }, { d: L(-6, -12, -6, -7) }, { d: L(-2, -12, -2, -7) }, { d: L(2, -12, 2, -7) }, { d: L(6, -12, 6, -7) }, { d: L(-6, 7, -6, 12) }, { d: L(-2, 7, -2, 12) }, { d: L(2, 7, 2, 12) }, { d: L(6, 7, 6, 12) }],
      conns: [{ name: 'S+', x: -6, y: -12 }, { name: 'S-', x: -2, y: -12 }, { name: 'O+', x: 2, y: -12 }, { name: 'O-', x: 6, y: -12 }, { name: 'I+', x: -6, y: 12 }, { name: 'I-', x: -2, y: 12 }, { name: 'X1', x: 2, y: 12 }, { name: 'X2', x: 6, y: 12 }], label: { x: 12, y: 1.5 } }, same: true },

  // ---------- PLC ----------
  ...[['plcDI', 'PLC digital input channel', 'DI'], ['plcDO', 'PLC digital output channel', 'DO'], ['plcAI', 'PLC analogue input channel', 'AI'], ['plcAO', 'PLC analogue output channel', 'AO']].map(([id, name, t]) => ({
    id, name, group: 'PLC', ref: '-K', ansiRef: 'PLC',
    iec: { paths: [BOX(16, 8), { d: strokeText(t, 0, 0, 3.6) }, { d: L(-4, -10, -4, -4) }, { d: L(4, -10, 4, -4) }], conns: [{ name: t === 'DI' || t === 'DO' ? 'CH' : '+', x: -4, y: -10 }, { name: t === 'DI' || t === 'DO' ? 'COM' : '-', x: 4, y: -10 }], label: { x: 10, y: 1.5 } }, same: true,
  })),
  { id: 'device', name: 'Device (box with tag)', group: 'PLC', ref: '-A', ansiRef: '',
    iec: { paths: [{ d: 'M -10 -5 L 10 -5 L 10 5 L -10 5 Z', dash: [2, 1.2] }], conns: [], label: { x: 0, y: 1.5, anchor: 'middle' } }, same: true },

  // ---------- passive ----------
  { id: 'resistor', name: 'Resistor', group: 'Passive components', ref: '-R', ansiRef: 'R',
    iec: { paths: [{ d: L(0, -10, 0, -5) }, { d: RECT(-2, -5, 4, 10) }, { d: L(0, 5, 0, 10) }], conns: two(), label: { x: 4, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -5) }, { d: P([0, -5], [2.5, -4], [-2.5, -2], [2.5, 0], [-2.5, 2], [2.5, 4], [0, 5]) }, { d: L(0, 5, 0, 10) }], conns: two(), label: { x: 4, y: 1.5 } } },
  { id: 'capacitor', name: 'Capacitor', group: 'Passive components', ref: '-C', ansiRef: 'C',
    iec: { paths: [{ d: L(0, -10, 0, -1.2) }, { d: L(-4, -1.2, 4, -1.2) }, { d: L(-4, 1.2, 4, 1.2) }, { d: L(0, 1.2, 0, 10) }], conns: two(), label: { x: 6, y: 1.5 } }, same: true },
  { id: 'diode', name: 'Diode', group: 'Passive components', ref: '-R', ansiRef: 'D',
    iec: { paths: [{ d: L(0, -10, 0, -3) }, { d: P([-3, -3], [3, -3], [0, 2.5], [-3, -3]) }, { d: L(-3, 2.5, 3, 2.5) }, { d: L(0, 2.5, 0, 10) }], conns: [{ name: 'A', x: 0, y: -10 }, { name: 'K', x: 0, y: 10 }], label: { x: 5, y: 1.5 } }, same: true },
  { id: 'socketOutlet', name: 'Socket outlet', group: 'Passive components', ref: '-X', ansiRef: 'REC',
    iec: { paths: [{ d: L(0, -10, 0, -3) }, { d: arcPath(0, 1, 4, 180, 360) }, { d: L(-4, 1, 4, 1) }], conns: [{ name: 'L', x: 0, y: -10 }], label: { x: 6, y: 1.5 } },
    ansi: { paths: [{ d: L(0, -10, 0, -4) }, { d: C(0, 0, 4) }, { d: L(-1.5, -1.8, -1.5, 1.8) }, { d: L(1.5, -1.8, 1.5, 1.8) }], conns: [{ name: 'L', x: 0, y: -10 }], label: { x: 6, y: 1.5 } } },
];

function build(def, std) {
  const src = std === 'ansi' && !def.same ? def.ansi : def.iec;
  return {
    id: def.id, name: def.name, group: def.group, standard: std, builtin: true, same: !!def.same,
    ref: std === 'ansi' ? def.ansiRef : def.ref,
    paths: src.paths.map((p) => ({ ...p })), conns: src.conns.map((c) => ({ ...c })), label: { ...src.label },
  };
}

export const STANDARDS = [{ id: 'iec', name: 'IEC 60617' }, { id: 'ansi', name: 'ANSI / NEMA' }];
export const BUILTIN_SYMBOLS = { iec: DEFS.map((d) => build(d, 'iec')), ansi: DEFS.map((d) => build(d, 'ansi')) };
export const SYMBOL_GROUPS = [...new Set(DEFS.map((d) => d.group))];

/** Built-in symbol by id and standard (falls back to IEC). */
export function builtinSymbol(id, standard = 'iec') {
  return (BUILTIN_SYMBOLS[standard] || BUILTIN_SYMBOLS.iec).find((s) => s.id === id) || BUILTIN_SYMBOLS.iec.find((s) => s.id === id) || null;
}

/** All symbols for a standard: built-in first, then the person's own (from the library). */
export function symbolsFor(standard, customList = []) {
  return [...(BUILTIN_SYMBOLS[standard] || BUILTIN_SYMBOLS.iec), ...customList.filter((s) => !s.standard || s.standard === standard || s.standard === 'both')];
}

/** Line-end points of a path (M/L ends and C end points), for checking connection points. */
export function pathEnds(d) {
  const t = d.trim().split(/\s+/);
  const pts = [];
  let i = 0, start = null, prev = null, cmd = null;
  while (i < t.length) {
    if (/^[MLCZ]$/.test(t[i])) { cmd = t[i]; i++; if (cmd === 'Z') { if (start) pts.push(start); } continue; }
    if (cmd === 'M' || cmd === 'L') {
      const p = { x: Number(t[i]), y: Number(t[i + 1]) }; i += 2;
      if (cmd === 'M') { if (prev && prev !== start) pts.push(prev); start = p; pts.push(p); } else pts.push(p);
      prev = p;
    } else if (cmd === 'C') {
      const p = { x: Number(t[i + 4]), y: Number(t[i + 5]) }; i += 6; pts.push(p); prev = p;
    } else i++;
  }
  return pts;
}

/** Check a symbol: every connection point must sit on a drawn line end. Returns problem strings. */
export function checkSymbol(sym, tol = 0.01) {
  const out = [];
  if (!sym.paths?.length) out.push('Symbol has no drawing');
  const ends = sym.paths.flatMap((p) => pathEnds(p.d));
  const names = new Set();
  for (const c of sym.conns || []) {
    if (names.has(c.name)) out.push(`Connection point name "${c.name}" is used twice`);
    names.add(c.name);
    if (!ends.some((e) => Math.abs(e.x - c.x) <= tol && Math.abs(e.y - c.y) <= tol)) out.push(`Connection point "${c.name}" at (${c.x}, ${c.y}) is not on a line end`);
  }
  for (const p of sym.paths) if (/[^MLCZ0-9.\-\se]/.test(p.d)) out.push('Path uses commands other than M, L, C, Z');
  return out;
}

/** Bounding box of a symbol's drawing (used by the gallery). */
export function symbolBBox(sym) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of sym.paths) {
    const n = p.d.trim().split(/\s+/).filter((t) => !/^[MLCZ]$/.test(t)).map(Number);
    for (let i = 0; i + 1 < n.length; i += 2) { x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]); y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]); }
  }
  for (const c of sym.conns || []) { x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); }
  if (!Number.isFinite(x0)) return { x: -10, y: -10, w: 20, h: 20 };
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}
