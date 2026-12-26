import { useEffect, useRef, useState } from 'preact/hooks';
import { render } from 'preact';

export function Modal({ title, children, onClose, wide = false, actions }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div class={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div class="modal-head"><h3>{title}</h3>{onClose && <button class="icon" onClick={onClose} aria-label="Close">×</button>}</div>
        <div class="modal-body">{children}</div>
        {actions && <div class="modal-actions">{actions}</div>}
      </div>
    </div>
  );
}

/** Promise-based text prompt (multi-line optional) with quick phrases. */
export function askText({ title, label, value = '', multiline = false, phrases = [], extra }) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = (v) => { render(null, host); host.remove(); resolve(v); };
    function Ask() {
      const [v, setV] = useState(value);
      const ref = useRef();
      useEffect(() => { ref.current?.focus(); ref.current?.select?.(); }, []);
      const ok = () => done(v);
      const onKey = (e) => {
        if (e.key === 'Enter' && (!multiline || e.ctrlKey)) { e.preventDefault(); ok(); }
      };
      return (
        <Modal title={title} onClose={() => done(null)} actions={<><button onClick={() => done(null)}>Cancel</button><button class="primary" onClick={ok}>OK</button></>}>
          <label class="field"><span>{label}</span>
            {multiline
              ? <textarea ref={ref} rows={3} value={v} onInput={(e) => setV(e.currentTarget.value)} onKeyDown={onKey} />
              : <input ref={ref} value={v} onInput={(e) => setV(e.currentTarget.value)} onKeyDown={onKey} />}
          </label>
          {multiline && <p class="hint">Ctrl+Enter to confirm. Enter starts a new line.</p>}
          {phrases.length > 0 && <div class="phrases">{phrases.map((p) => <button class="chip" onClick={() => setV(v ? `${v} ${p}` : p)}>{p}</button>)}</div>}
          {extra}
        </Modal>
      );
    }
    render(<Ask />, host);
  });
}

export function confirmBox({ title, message, okLabel = 'OK', danger = false }) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = (v) => { render(null, host); host.remove(); resolve(v); };
    render(
      <Modal title={title} onClose={() => done(false)} actions={<><button onClick={() => done(false)}>Cancel</button><button class={danger ? 'danger' : 'primary'} onClick={() => done(true)}>{okLabel}</button></>}>
        <p style="white-space: pre-line">{message}</p>
      </Modal>, host);
  });
}

export function choiceBox({ title, message, choices }) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = (v) => { render(null, host); host.remove(); resolve(v); };
    render(
      <Modal title={title} onClose={() => done(null)} actions={<>{choices.map((c) => <button class={c.primary ? 'primary' : ''} onClick={() => done(c.value)}>{c.label}</button>)}</>}>
        <p style="white-space: pre-line">{message}</p>
      </Modal>, host);
  });
}

/** Render drawing primitives as SVG (sheet coordinates). */
export function Prims({ prims }) {
  return (
    <g>
      {prims.map((p, i) => {
        if (p.type === 'mask') return <path key={i} d={p.d} fill="#fff" stroke="none" />;
        if (p.type === 'path') return <path key={i} d={p.d} fill={p.fill || 'none'} stroke={p.stroke || 'none'} stroke-width={p.width || 0} stroke-dasharray={p.dash ? p.dash.join(' ') : undefined} stroke-linecap="round" stroke-linejoin="round" />;
        if (p.type === 'text') return <text key={i} x={p.x} y={p.y} font-size={p.size} fill={p.color} text-anchor={p.anchor === 'middle' ? 'middle' : p.anchor === 'end' ? 'end' : 'start'} font-weight={p.bold ? 700 : 400} class="mk-text">{p.text}</text>;
        return null;
      })}
    </g>
  );
}

export function Field({ label, children, hint }) {
  return <label class="field"><span>{label}</span>{children}{hint && <small class="hint">{hint}</small>}</label>;
}

/** Text input that commits on blur/Enter. An onCommit that returns false refuses the text and puts the old one back. */
export function TextInput({ value, onCommit, placeholder, ...rest }) {
  const [v, setV] = useState(value ?? '');
  useEffect(() => setV(value ?? ''), [value]);
  return <input value={v} placeholder={placeholder} onInput={(e) => setV(e.currentTarget.value)} onBlur={() => { if (v !== (value ?? '') && onCommit(v) === false) setV(value ?? ''); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} {...rest} />;
}
