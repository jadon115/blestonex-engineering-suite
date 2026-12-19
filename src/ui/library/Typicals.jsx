// Typicals: reusable circuits. First cut: a form editor (parameters, parts, terminals, wires) and a preview.
// Drawings of typicals are built in code until the free-form editor exists.
import { useState } from 'preact/hooks';
import { libCommit } from '../libstate.js';
import { newLibId } from '../../library/model.js';
import { expandTypical, validateTypical, drawTypical, defaultValues, PARAM_TYPES } from '../../library/typicals.js';
import { STANDARDS } from '../../library/symbols.js';
import { Prims, confirmBox } from '../common.jsx';
import { Problems } from './bits.jsx';
import { toast } from '../state.js';

const blankTypical = () => ({ id: newLibId('typ'), name: 'New typical', version: 1, description: '', drawing: '', sources: [], params: [{ key: 'tag', label: 'Tag', type: 'text', default: '', required: true }], rules: [], parts: [], terminals: [], wires: [] });

export function Typicals({ store }) {
  const lib = store.lib;
  const list = [...lib.typicals.values()].sort((a, b) => a.name.localeCompare(b.name));
  const [selId, setSelId] = useState(list[0]?.id || null);
  const sel = selId ? lib.typicals.get(selId) : null;
  const add = () => { const t = blankTypical(); libCommit('New typical', [{ coll: 'typicals', id: t.id, value: t }]); setSelId(t.id); };
  const dup = () => {
    const t = { ...structuredClone(sel), id: newLibId('typ'), builtin: false, name: `${sel.name} (copy)`, version: 1 };
    libCommit('Duplicate typical', [{ coll: 'typicals', id: t.id, value: t }]);
    setSelId(t.id);
  };
  return (
    <div class="lib-split wide-editor">
      <section class="lib-list">
        <div class="row"><h3 class="grow">Typicals</h3><button class="primary" onClick={add}>New typical</button></div>
        <p class="small muted">A typical is a circuit you use again and again: its parameters, parts, terminals and wires. Panel Designer will place them; here you define them.</p>
        <ul class="plainlist" data-testid="typical-list">
          {list.map((t) => <li><button class={`listbtn ${t.id === selId ? 'on' : ''}`} onClick={() => setSelId(t.id)}><b>{t.name}</b><small class="muted">{t.builtin ? 'built in' : `v${t.version}`} · {t.params.length} parameter(s) · {t.parts.length} part(s)</small></button></li>)}
        </ul>
      </section>
      <section class="lib-editor">
        {sel ? <TypicalEditor key={sel.id} typ={sel} lib={lib} onDuplicate={dup} onDeleted={() => setSelId(null)} /> : <p class="muted">Pick a typical, or make a new one.</p>}
      </section>
    </div>
  );
}

function TypicalEditor({ typ, lib, onDuplicate, onDeleted }) {
  const ro = !!typ.builtin;
  const [values, setValues] = useState(defaultValues(typ));
  const [std, setStd] = useState('iec');
  const save = (label, patch) => libCommit(label, [{ coll: 'typicals', id: typ.id, value: { ...structuredClone(typ), ...patch, version: (typ.version || 1) + (patch.params || patch.parts || patch.terminals || patch.wires ? 1 : 0) } }]);
  const exp = expandTypical(typ, values, lib);
  const defProblems = validateTypical(typ);
  const prims = drawTypical(typ, values, std);
  const del = async () => {
    if (!(await confirmBox({ title: 'Delete typical', message: `Delete "${typ.name}" from the library? Projects that used it keep their own copy.`, okLabel: 'Delete', danger: true }))) return;
    libCommit('Delete typical', [{ coll: 'typicals', id: typ.id, value: null }]);
    onDeleted(); toast('Typical deleted (Ctrl+Z to undo)', 'ok');
  };
  return (
    <div data-testid="typical-editor">
      <div class="row">
        <h3 class="grow">{typ.name}</h3>
        <button onClick={onDuplicate}>Duplicate</button>
        {!ro && <button class="danger ghost" onClick={del}>Delete</button>}
      </div>
      {ro && <p class="hint">Built-in typical: read only. Duplicate it to change it.</p>}
      <div class="grid2">
        <label class="field span2"><span>Name</span><input disabled={ro} value={typ.name} onBlur={(e) => { if (e.currentTarget.value !== typ.name) save('Rename typical', { name: e.currentTarget.value }); }} /></label>
        <label class="field span2"><span>Description</span><textarea disabled={ro} rows={2} value={typ.description} onBlur={(e) => { if (e.currentTarget.value !== typ.description) save('Typical description', { description: e.currentTarget.value }); }} /></label>
      </div>
      {typ.sources?.length > 0 && <details><summary class="small">Sources ({typ.sources.length})</summary><ul class="small">{typ.sources.map((s) => <li>{s}</li>)}</ul></details>}
      <Problems list={defProblems} />

      <h4>Parameters</h4>
      <RowTable ro={ro} rows={typ.params} cols={[['key', 'Key'], ['label', 'Label'], ['type', 'Type', PARAM_TYPES], ['default', 'Default'], ['required', 'Required', 'bool']]}
        blank={{ key: `p${typ.params.length + 1}`, label: '', type: 'text', default: '', required: false }} onChange={(rows) => save('Typical parameters', { params: rows })} />

      <h4>Try values</h4>
      <div class="grid3">
        {typ.params.map((p) => <label class="field"><span>{p.label || p.key}</span><input value={values[p.key] ?? ''} onInput={(e) => setValues({ ...values, [p.key]: e.currentTarget.value })} /></label>)}
      </div>
      <Problems list={exp.problems} />

      <h4>Parts</h4>
      <p class="small muted">Use {'{key}'} for a parameter, {'{key+1}'} to add to a number.</p>
      <RowTable ro={ro} rows={typ.parts} cols={[['manufacturer', 'Manufacturer'], ['partNumber', 'Part number'], ['description', 'Description'], ['qty', 'Qty'], ['tag', 'Tag']]}
        blank={{ manufacturer: '', partNumber: '', description: '', qty: '1', tag: '' }} onChange={(rows) => save('Typical parts', { parts: rows })} />
      <table class="small"><thead><tr><th>Part</th><th>Qty</th><th>Tag</th><th>In catalogue</th></tr></thead>
        <tbody>{exp.parts.map((p) => <tr><td>{p.manufacturer} {p.partNumber || <i class="muted">{p.description}</i>}</td><td>{p.qty}</td><td>{p.tag}</td><td>{!p.partNumber ? <span class="muted">choose in project</span> : p.inCatalogue ? '✓' : <span class="warn">not in catalogue</span>}</td></tr>)}</tbody></table>

      <h4>Terminals</h4>
      <RowTable ro={ro} rows={typ.terminals} cols={[['strip', 'Strip'], ['number', 'Number'], ['purpose', 'Purpose']]} blank={{ strip: '', number: '', purpose: '' }} onChange={(rows) => save('Typical terminals', { terminals: rows })} />
      <h4>Wires</h4>
      <RowTable ro={ro} rows={typ.wires} cols={[['from', 'From'], ['to', 'To'], ['colour', 'Colour'], ['mm2', 'mm²', 'num'], ['cable', 'Cable'], ['potential', 'Potential']]} blank={{ from: '', to: '', colour: '', mm2: 1, cable: '', potential: '' }} onChange={(rows) => save('Typical wires', { wires: rows })} />
      <details open><summary>Result with these values: {exp.terminals.length} terminal(s), {exp.wires.length} wire(s)</summary>
        <table class="small" data-testid="typical-wires"><thead><tr><th>From</th><th>To</th><th>Colour</th><th>mm²</th><th>Cable</th></tr></thead>
          <tbody>{exp.wires.map((w) => <tr><td>{w.from}</td><td>{w.to}</td><td>{w.colour}</td><td>{w.mm2}</td><td>{w.cable}</td></tr>)}</tbody></table>
      </details>

      <h4>Drawing</h4>
      <div class="row"><div class="seg">{STANDARDS.map((s) => <button class={std === s.id ? 'on' : ''} onClick={() => setStd(s.id)}>{s.name}</button>)}</div>
        <span class="small muted">{typ.drawing ? 'Drawing built in code; it follows the values above.' : 'No drawing yet: drawings for your own typicals come with the free-form editor.'}</span></div>
      <svg class="typical-preview" viewBox="-6 -4 162 130" data-testid="typical-preview"><rect x="-6" y="-4" width="162" height="130" fill="#fff" /><Prims prims={prims} /></svg>
    </div>
  );
}

/** Editable table of rows (array of objects). cols: [key, label, options|'bool'|'num'] */
function RowTable({ rows, cols, blank, onChange, ro }) {
  const set = (i, k, v) => { const r = structuredClone(rows); r[i][k] = v; onChange(r); };
  const move = (i, d) => { const r = structuredClone(rows); const [x] = r.splice(i, 1); r.splice(i + d, 0, x); onChange(r); };
  return (
    <table class="rowtable">
      <thead><tr>{cols.map((c) => <th>{c[1]}</th>)}{!ro && <th />}</tr></thead>
      <tbody>
        {rows.map((row, i) => <tr>
          {cols.map(([k, , t]) => <td>{
            t === 'bool' ? <input type="checkbox" disabled={ro} checked={!!row[k]} onChange={(e) => set(i, k, e.currentTarget.checked)} />
              : Array.isArray(t) ? <select disabled={ro} value={row[k]} onChange={(e) => set(i, k, e.currentTarget.value)}>{t.map((o) => <option>{o}</option>)}</select>
                : <input disabled={ro} value={row[k] ?? ''} onBlur={(e) => { let v = e.currentTarget.value; if (t === 'num') v = v === '' ? null : Number(v); if (v !== (row[k] ?? '')) set(i, k, v); }} />
          }</td>)}
          {!ro && <td class="nowrap"><button class="icon small" title="Up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button><button class="icon small" title="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))}>×</button></td>}
        </tr>)}
      </tbody>
      {!ro && <tfoot><tr><td colSpan={cols.length + 1}><button class="small" onClick={() => onChange([...structuredClone(rows), structuredClone(blank)])}>Add row</button></td></tr></tfoot>}
    </table>
  );
}
