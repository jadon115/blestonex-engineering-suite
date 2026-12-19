// Small IEC 60617-style symbol set for MVP 1 redlines.
// Each symbol is drawn in a local box, origin at its connection centre, units = points at scale 1.
// Paths use only M, L, C, Z so the PDF exporter can draw them unchanged.
import { circlePath } from './geometry.js';

const L = (x1, y1, x2, y2) => `M ${x1} ${y1} L ${x2} ${y2}`;

export const SYMBOLS = {
  terminal: {
    name: 'Terminal',
    paths: [{ d: circlePath(0, 0, 1.6) }, { d: L(0, -6, 0, -1.6) }, { d: L(0, 1.6, 0, 6) }],
    label: { x: 3, y: 1.5 },
  },
  fuse: {
    name: 'Fuse',
    paths: [{ d: 'M -2 -5 L 2 -5 L 2 5 L -2 5 Z' }, { d: L(0, -9, 0, 9) }],
    label: { x: 4, y: 1.5 },
  },
  coil: {
    name: 'Contactor / relay coil',
    paths: [{ d: 'M -5 -3 L 5 -3 L 5 3 L -5 3 Z' }, { d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }],
    label: { x: 7, y: 1.5 },
  },
  contactNO: {
    name: 'Contact, normally open',
    paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: L(0, 3, -3.5, -3.5) }],
    label: { x: 3, y: 1.5 },
  },
  contactNC: {
    name: 'Contact, normally closed',
    paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: L(0, 3, 3.5, -3.8) }, { d: L(0, -3, 4, -3) }],
    label: { x: 5, y: 1.5 },
  },
  pushbutton: {
    name: 'Push button, NO',
    paths: [{ d: L(0, -8, 0, -3) }, { d: L(0, 3, 0, 8) }, { d: L(0, 3, -3.5, -3.5) }, { d: L(-1.8, -0.2, -7, -0.2) }, { d: L(-7, -2, -7, 1.6) }],
    label: { x: 3, y: 1.5 },
  },
  lamp: {
    name: 'Indicator lamp',
    paths: [{ d: circlePath(0, 0, 3.5) }, { d: L(-2.5, -2.5, 2.5, 2.5) }, { d: L(-2.5, 2.5, 2.5, -2.5) }, { d: L(0, -8, 0, -3.5) }, { d: L(0, 3.5, 0, 8) }],
    label: { x: 5, y: 1.5 },
  },
  motor: {
    name: 'Motor',
    paths: [{ d: circlePath(0, 0, 6) }, { d: 'M -2.6 2.4 L -2.6 -2.4 L 0 0.6 L 2.6 -2.4 L 2.6 2.4' }, { d: L(0, -11, 0, -6) }],
    label: { x: 8, y: 1.5 },
  },
  earth: {
    name: 'Protective earth',
    paths: [{ d: L(0, -6, 0, 0) }, { d: L(-4, 0, 4, 0) }, { d: L(-2.6, 1.8, 2.6, 1.8) }, { d: L(-1.2, 3.6, 1.2, 3.6) }],
    label: { x: 5, y: 1.5 },
  },
  device: {
    name: 'Device (box with tag)',
    paths: [{ d: 'M -10 -5 L 10 -5 L 10 5 L -10 5 Z', dash: [2, 1.2] }],
    label: { x: 0, y: 1.5, anchor: 'middle' },
  },
};

export const SYMBOL_IDS = Object.keys(SYMBOLS);

/** Symbol path transformed to sheet coordinates (scale s, rotation 0/90/180/270, at position). */
export function transformPath(d, at, s = 1, rot = 0) {
  const r = ((rot % 360) + 360) % 360;
  const tx = (x, y) => {
    let X = x * s, Y = y * s;
    if (r === 90) [X, Y] = [-Y, X];
    else if (r === 180) [X, Y] = [-X, -Y];
    else if (r === 270) [X, Y] = [Y, -X];
    return [X + at.x, Y + at.y];
  };
  const tokens = d.trim().split(/\s+/);
  const out = [];
  for (let i = 0; i < tokens.length;) {
    const t = tokens[i];
    if (/^[MLCZ]$/.test(t)) {
      out.push(t);
      i++;
      continue;
    }
    const [X, Y] = tx(parseFloat(tokens[i]), parseFloat(tokens[i + 1]));
    out.push((Math.round(X * 1000) / 1000).toString(), (Math.round(Y * 1000) / 1000).toString());
    i += 2;
  }
  return out.join(' ');
}
