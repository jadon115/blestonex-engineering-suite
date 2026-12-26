// Small shared pieces for the Library screens.
import { useEffect, useRef, useState } from 'preact/hooks';
import { symbolBBox } from '../../library/symbols.js';
import { isNum, formatNGN, parseAmount } from '../../library/pricing.js';

/** A symbol drawn as SVG, fitted in a box. showConns: red dots on connection points. */
export function SymbolIcon({ sym, size = 56, showConns = false, onClickPoint, highlight }) {
  const b = symbolBBox(sym);
  const pad = 3;
  const vb = `${b.x - pad} ${b.y - pad} ${b.w + 2 * pad} ${b.h + 2 * pad}`;
  const ref = useRef();
  const click = (e) => {
    if (!onClickPoint) return;
    const svg = ref.current, pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    onClickPoint(p.x, p.y);
  };
  return (
    <svg ref={ref} viewBox={vb} width={size} height={size} class="symicon" onClick={click} style={onClickPoint ? 'cursor:crosshair' : ''}>
      {sym.paths.map((p) => <path d={p.d} fill={p.fill ? '#111' : 'none'} stroke={p.fill ? 'none' : '#111'} stroke-width={Math.max(0.3, (b.h + 2 * pad) / 120)} stroke-dasharray={p.dash ? p.dash.join(' ') : undefined} stroke-linecap="round" stroke-linejoin="round" />)}
      {showConns && (sym.conns || []).map((c) => (
        <g><circle cx={c.x} cy={c.y} r={Math.max(0.6, b.h / 40)} fill={highlight === c.name ? '#d4af37' : '#c00'} />
          <text x={c.x + 1} y={c.y - 1} font-size={Math.max(1.6, b.h / 14)} fill="#c00">{c.name}</text></g>
      ))}
    </svg>
  );
}

export function Money({ v, unpriced = 'unpriced' }) {
  return isNum(v) ? <span class="num">{formatNGN(v)}</span> : <span class="muted small">{unpriced}</span>;
}

/** Number input that commits on blur/Enter; empty = null. */
export function NumInput({ value, onCommit, step = 'any', placeholder, min, disabled, ...rest }) {
  const [v, setV] = useState(isNum(value) ? String(value) : '');
  useEffect(() => setV(isNum(value) ? String(value) : ''), [value]);
  const commit = () => {
    const t = v.trim();
    if (t === '') { if (value !== null && value !== undefined) onCommit(null); return; }
    const n = parseAmount(t); // also reads a decimal comma: 7,5
    if (!Number.isFinite(n)) { setV(isNum(value) ? String(value) : ''); return; }
    if (n !== value) onCommit(n);
  };
  return <input inputMode="decimal" value={v} placeholder={placeholder} disabled={disabled} step={step} min={min} onInput={(e) => setV(e.currentTarget.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} {...rest} />;
}

export function Problems({ list }) {
  if (!list?.length) return null;
  const errs = list.filter((p) => (p.level || 'error') === 'error');
  return <div class={errs.length ? 'errorbox' : 'warnbox'}><ul>{list.map((p) => <li>{p.message || p}</li>)}</ul></div>;
}
