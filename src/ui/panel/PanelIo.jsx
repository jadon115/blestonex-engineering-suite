// I/O list (typed, pasted or imported) and the typical chosen for each row.
import { useMemo, useState } from 'preact/hooks';
import { commit, toast } from '../state.js';
import { TextInput, Modal, confirmBox } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { usePanel, updatePanel, goStep } from './Panel.jsx';
import { createIoRow, jbsOf, normaliseRow, nextInSeries, rowsOf, SIGNALS, WIRINGS, typicalFor, typicalSignal } from '../../panel/model.js';
import { getTypical } from '../../panel/allocate.js';
import { IO_FIELDS, PASTE_ORDER, guessIoMapping, previewIoImport, applyIoImport, parsePasted } from '../../panel/ioimport.js';
import { readTableFile } from '../../library/tables.js';
import { pickFiles } from '../../storage/besfile.js';
import { defaultValues } from '../../library/typicals.js';

const BOUND = new Set(['loop', 'service', 'low', 'high', 'unit', 'barrier', 'strip', 't1', 'cable', 'coreP', 'coreN', 'receiver', 'rxPlus', 'rxMinus', 'pos24', 'pos0']);

function setRow(id, fn) { commit((p) => { const r = p.ioPoints.find((x) => x.id === id); if (r) { fn(r); Object.assign(r, normaliseRow(r)); } }); }

export function IoStep() {
  const { project, panel, d } = usePanel();
  const rows = rowsOf(project, panel.id);
  const [importing, setImporting] = useState(null); // {name, sheets} | {pasted}
  const issues = useMemo(() => new Map(d.loops.map((L) => [L.row.id, L.problems.filter((p) => !/Not allocated|No receiver channel/.test(p.message))])), [d]);
  const addRow = () => {
    const last = rows[rows.length - 1];
    const base = last ? structuredClone(last) : {};
    delete base.id;
    const row = createIoRow({ ...base, assemblyId: panel.id, tag: last ? nextInSeries(last.tag) : '', alloc: {}, locks: {}, detail: { make: last?.detail?.make || '', model: last?.detail?.model || '' } });
    commit((p) => { p.ioPoints.push(row); });
  };
  const del = (id) => commit((p) => { p.ioPoints = p.ioPoints.filter((r) => r.id !== id); });
  const pickFile = async () => {
    const [f] = await pickFiles({ accept: '.csv,.txt,.xlsx' });
    if (!f) return;
    try { const t = readTableFile(f.name, new Uint8Array(await f.arrayBuffer())); setImporting({ name: f.name, sheets: t.sheets }); } catch (e) { toast(e.message, 'error', 0); }
  };
  const nErr = [...issues.values()].reduce((s, l) => s + l.filter((p) => p.level === 'error').length, 0);
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">I/O list <span class="small muted">{rows.length} row(s)</span></h2>
        <button onClick={pickFile} data-testid="io-import">Import CSV or Excel…</button>
        <button onClick={() => setImporting({ pasted: true })} data-testid="io-paste">Paste from Excel…</button>
        <button class="primary" onClick={addRow} data-testid="io-add">Add row</button>
      </div>
      <p class="hint">Add row copies the last row and counts its tag up (QIT-101 → QIT-102). Loops with the same field location share one multi-core cable.</p>
      {nErr > 0 && <div class="errorbox small">{nErr} problem(s) in the list: see the red notes in the last column.</div>}
      <div class="table-wrap">
        <table class="rowtable io-table" data-testid="io-table">
          <thead><tr><th>Tag</th><th>Service</th><th>Signal</th><th>Low</th><th>High</th><th>Unit</th><th>Wiring</th><th>Ex i</th><th>Field location</th><th>Lands on</th><th /><th>Check</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const pr = issues.get(r.id) || [];
              return (
                <tr data-tag={r.tag}>
                  <td><TextInput value={r.tag} onCommit={(v) => setRow(r.id, (x) => { x.tag = v; })} aria-label="Tag" /></td>
                  <td><TextInput value={r.description} onCommit={(v) => setRow(r.id, (x) => { x.description = v; })} aria-label="Service" /></td>
                  <td><select value={r.signal} onChange={(e) => setRow(r.id, (x) => { x.signal = e.currentTarget.value; })} aria-label="Signal">{SIGNALS.map((s) => <option>{s}</option>)}</select></td>
                  <td><NumInput class="narrow" value={r.range?.low} onCommit={(v) => setRow(r.id, (x) => { x.range = { ...x.range, low: v }; })} aria-label="Range low" /></td>
                  <td><NumInput class="narrow" value={r.range?.high} onCommit={(v) => setRow(r.id, (x) => { x.range = { ...x.range, high: v }; })} aria-label="Range high" /></td>
                  <td><TextInput class="narrow" value={r.range?.unit} onCommit={(v) => setRow(r.id, (x) => { x.range = { ...x.range, unit: v }; })} aria-label="Unit" /></td>
                  <td><select value={r.wiring} onChange={(e) => setRow(r.id, (x) => { x.wiring = e.currentTarget.value; })} aria-label="Wiring">{WIRINGS.map((s) => <option>{s}</option>)}</select></td>
                  <td><input type="checkbox" checked={!!r.ex} onChange={(e) => setRow(r.id, (x) => { x.ex = e.currentTarget.checked; })} aria-label="Ex i" /></td>
                  <td><TextInput value={r.fieldLocation} onCommit={(v) => setRow(r.id, (x) => { x.fieldLocation = v; })} aria-label="Field location" /></td>
                  <td><select value={r.receiverKind || 'plc'} onChange={(e) => setRow(r.id, (x) => { x.receiverKind = e.currentTarget.value; })} aria-label="Lands on"><option value="plc">PLC card</option><option value="analyser">Analyser</option></select></td>
                  <td class="nowrap"><button class="icon small" title="Delete row" onClick={() => del(r.id)} aria-label={`Delete ${r.tag}`}>×</button></td>
                  <td class="small">{pr.map((p) => <div class={p.level === 'error' ? 'err' : 'warn'}>{p.message}</div>)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 0 && <div class="row"><span class="grow" /><button class="primary" onClick={() => goStep('typicals')}>Next: typicals →</button></div>}
      {importing && <ImportIo panel={panel} rows={rows} source={importing} onClose={() => setImporting(null)} />}
    </>
  );
}

function ImportIo({ panel, rows: existing, source, onClose }) {
  const { project } = usePanel();
  const boxes = jbsOf(project, panel.id);
  const [sheet, setSheet] = useState(0);
  const [text, setText] = useState('');
  const [state, setState] = useState(() => {
    if (source.pasted) return null;
    const rows0 = source.sheets[0].rows;
    const saved = panel.ioMapping?.byHeader;
    const hdr = (rows0[0] || []).map(String);
    let m = guessIoMapping(hdr);
    if (saved) { const mm = {}; for (const [f, col] of Object.entries(saved)) { const i = hdr.indexOf(col); if (i >= 0) mm[f] = i; } if (mm.tag !== undefined) m = mm; }
    return { rows: rows0, mapping: m, headerRow: true };
  });
  const [step, setStep] = useState(source.pasted ? 'paste' : 'map');
  const [selected, setSelected] = useState(new Set());
  const preview = useMemo(() => (step === 'preview' && state ? previewIoImport(existing, state.rows, { ...state, boxes }) : null), [step, state]);
  const header = state ? (state.headerRow ? (state.rows[0] || []).map(String) : (state.rows[0] || []).map((_, i) => `Column ${i + 1}`)) : [];

  const toPreview = () => {
    const pv = previewIoImport(existing, state.rows, { ...state, boxes });
    setSelected(new Set([...pv.new, ...pv.changed].map((x) => x.row)));
    setStep('preview');
  };
  const apply = () => {
    let res;
    commit((p) => {
      res = applyIoImport(p, panel.id, preview, selected);
      if (state.headerRow) {
        const pn = p.assemblies.find((a) => a.id === panel.id);
        const byHeader = {};
        for (const [f, i] of Object.entries(state.mapping)) if (header[i]) byHeader[f] = header[i];
        pn.ioMapping = { byHeader };
      }
    });
    toast(`Imported: ${res.added} new, ${res.changed} changed row(s). Ctrl+Z undoes the whole import.`, 'ok');
    onClose();
  };
  return (
    <Modal wide title={source.pasted ? 'Paste I/O rows from Excel' : `Import I/O list: ${source.name}`} onClose={onClose} actions={<>
      <button onClick={onClose}>Cancel</button>
      {step === 'paste' && <button class="primary" disabled={!text.trim()} onClick={() => { const r = parsePasted(text); setState(r); setStep('map'); }}>Next</button>}
      {step === 'map' && <button class="primary" disabled={state?.mapping.tag === undefined} onClick={toPreview} data-testid="io-preview">Preview</button>}
      {step === 'preview' && <><button onClick={() => setStep('map')}>Back</button><button class="primary" disabled={!selected.size} onClick={apply} data-testid="io-apply">Apply {selected.size} row(s)</button></>}
    </>}>
      {step === 'paste' && <>
        <p class="small">Copy the rows in Excel (with or without the header row) and paste them here. Without a header, columns are read in this order: {PASTE_ORDER.map((k) => IO_FIELDS.find((f) => f.key === k).label.split(' (')[0]).join(', ')}.</p>
        <textarea rows={10} style="width:100%" value={text} onInput={(e) => setText(e.currentTarget.value)} data-testid="io-paste-text" aria-label="Pasted rows" />
      </>}
      {step === 'map' && state && <>
        {source.sheets?.length > 1 && <label class="field"><span>Worksheet</span><select value={sheet} onChange={(e) => { const i = Number(e.currentTarget.value); setSheet(i); const rr = source.sheets[i].rows; setState({ rows: rr, mapping: guessIoMapping((rr[0] || []).map(String)), headerRow: true }); }}>{source.sheets.map((s, i) => <option value={i}>{s.name}</option>)}</select></label>}
        <label class="row small"><input type="checkbox" checked={state.headerRow} onChange={(e) => setState({ ...state, headerRow: e.currentTarget.checked })} /> First row is a header</label>
        <p class="small muted">Match each BES field to a column. A range in one cell (0-14, 4 ... 20 mA) can go in Range low alone.</p>
        <div class="grid3">
          {IO_FIELDS.map((f) => (
            <label class="field"><span>{f.label}{f.required ? ' *' : ''}</span>
              <select value={state.mapping[f.key] ?? ''} onChange={(e) => { const m = { ...state.mapping }; const v = e.currentTarget.value; if (v === '') delete m[f.key]; else m[f.key] = Number(v); setState({ ...state, mapping: m }); }} aria-label={f.label}>
                <option value="">(not in file)</option>
                {header.map((h, i) => <option value={i}>{h || `Column ${i + 1}`}</option>)}
              </select>
            </label>
          ))}
        </div>
        <p class="small muted">{state.rows.length - (state.headerRow ? 1 : 0)} row(s) in the file.</p>
      </>}
      {step === 'preview' && preview && <div data-testid="io-import-preview">
        <p><span class="tag new">{preview.new.length} new</span> <span class="tag changed">{preview.changed.length} changed</span> <span class="tag unchanged">{preview.unchanged.length} unchanged</span> {preview.errors.length > 0 && <span class="tag" style="background:#fdeaea;color:#a00">{preview.errors.length} not imported</span>}</p>
        {preview.errors.length > 0 && <div class="errorbox small" data-testid="io-import-errors"><b>Rows not imported</b><ul>{preview.errors.map((e) => <li>Row {e.row}: {e.message}</li>)}</ul></div>}
        <table class="small"><thead><tr><th /><th>Row</th><th>Tag</th><th>Status</th><th>Service</th><th>Signal</th><th>Range</th><th>Location</th><th>Junction box</th></tr></thead>
          <tbody>{[...preview.new.map((x) => ({ ...x, st: 'new' })), ...preview.changed.map((x) => ({ ...x, st: 'changed' }))].map((x) => (
            <tr><td><input type="checkbox" checked={selected.has(x.row)} onChange={(e) => { const s = new Set(selected); if (e.currentTarget.checked) s.add(x.row); else s.delete(x.row); setSelected(s); }} /></td>
              <td>{x.row}</td><td><b>{x.incoming.tag}</b></td><td><span class={`tag ${x.st}`}>{x.st}{x.diffs?.length ? `: ${x.diffs.join(', ')}` : ''}</span></td>
              <td>{x.incoming.description}</td><td>{x.incoming.signal}</td><td>{x.incoming.range ? `${x.incoming.range.low ?? ''} … ${x.incoming.range.high ?? ''} ${x.incoming.range.unit || ''}` : ''}</td><td>{x.incoming.fieldLocation}</td><td>{x.incoming.jb}</td></tr>
          ))}</tbody></table>
      </div>}
    </Modal>
  );
}

export function TypicalsStep() {
  const { project, panel, lib, d } = usePanel();
  const typicals = [...(lib?.typicals?.values() || [])];
  for (const t of project.typicals || []) if (!typicals.some((x) => x.id === t.id)) typicals.push(t);
  const [open, setOpen] = useState(null);
  const [sel, setSel] = useState(new Set());
  const nameOf = (id) => typicals.find((t) => t.id === id)?.name || id;
  const setRules = (rules) => updatePanel(panel.id, (pn) => { pn.rules = rules; });
  const setMany = (typicalId) => { commit((p) => { for (const r of p.ioPoints) if (sel.has(r.id)) r.typicalId = typicalId; }); toast(`Typical set for ${sel.size} row(s)`, 'ok'); };
  return (
    <>
      <h2>Typicals</h2>
      <div class="card">
        <h4>Rules: which typical a signal gets when the row does not choose one</h4>
        <table class="rowtable" data-testid="typical-rules"><thead><tr><th>Signal</th><th>Ex i</th><th>Typical</th><th /></tr></thead>
          <tbody>{(panel.rules || []).map((r, i) => (
            <tr>
              <td><select value={r.signal} onChange={(e) => setRules(panel.rules.map((x, j) => (j === i ? { ...x, signal: e.currentTarget.value } : x)))}>{SIGNALS.map((s) => <option>{s}</option>)}</select></td>
              <td><select value={r.ex || 'any'} onChange={(e) => setRules(panel.rules.map((x, j) => (j === i ? { ...x, ex: e.currentTarget.value } : x)))}><option value="any">any</option><option value="yes">Ex i only</option><option value="no">non-Ex only</option></select></td>
              <td><select value={r.typicalId} onChange={(e) => setRules(panel.rules.map((x, j) => (j === i ? { ...x, typicalId: e.currentTarget.value } : x)))}>{typicals.map((t) => <option value={t.id}>{t.name}</option>)}</select></td>
              <td><button class="icon small" onClick={() => setRules(panel.rules.filter((_, j) => j !== i))} title="Remove rule">×</button></td>
            </tr>))}</tbody>
        </table>
        <button class="small" onClick={() => setRules([...(panel.rules || []), { signal: 'AI', ex: 'any', typicalId: typicals[0]?.id || '' }])}>Add rule</button>
        <p class="hint">The first rule that fits wins. The built-in 4-20 mA typicals have drawings; a typical you make in the Library is listed and wired in the lists, but drawn only once the free-form editor exists.</p>
      </div>
      {sel.size > 0 && <div class="row small card"><b>{sel.size} selected</b><span>Set typical:</span>
        <select onChange={(e) => { if (e.currentTarget.value) setMany(e.currentTarget.value === 'auto' ? '' : e.currentTarget.value); e.currentTarget.value = ''; }} aria-label="Set typical for selected"><option value="">choose…</option><option value="auto">Auto (by rule)</option><option value="none">None</option>{typicals.map((t) => <option value={t.id}>{t.name}</option>)}</select>
        <button class="small ghost" onClick={() => setSel(new Set())}>Clear selection</button></div>}
      <div class="table-wrap">
        <table class="rowtable" data-testid="typical-rows">
          <thead><tr><th><input type="checkbox" aria-label="Select all" checked={sel.size && sel.size === d.loops.length} onChange={(e) => setSel(e.currentTarget.checked ? new Set(d.loops.map((L) => L.row.id)) : new Set())} /></th><th>Tag</th><th>Signal</th><th>Typical</th><th>Parameters</th><th>Check</th></tr></thead>
          <tbody>{d.loops.map((L) => {
            const r = L.row;
            const prop = typicalFor(panel, { ...r, typicalId: '' }).typicalId;
            const own = Object.keys(r.params || {}).filter((k) => String(r.params[k] ?? '').trim() !== '').length;
            const typ = L.typ;
            const sig = typicalSignal(typ);
            return [
              <tr data-tag={r.tag}>
                <td><input type="checkbox" checked={sel.has(r.id)} onChange={(e) => { const s = new Set(sel); if (e.currentTarget.checked) s.add(r.id); else s.delete(r.id); setSel(s); }} aria-label={`Select ${r.tag}`} /></td>
                <td><b>{r.tag}</b> <span class="small muted">{r.description}</span></td>
                <td>{r.signal}{r.ex ? ' Ex i' : ''}</td>
                <td><select value={r.typicalId || ''} onChange={(e) => setRow(r.id, (x) => { x.typicalId = e.currentTarget.value; })} aria-label={`Typical for ${r.tag}`}>
                  <option value="">Auto: {prop ? nameOf(prop) : 'no rule fits'}</option>
                  <option value="none">None (list only)</option>
                  {typicals.map((t) => <option value={t.id}>{t.name}</option>)}
                </select>{sig && sig !== r.signal && <div class="err small">for {sig} signals</div>}</td>
                <td>{typ ? <button class="small" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Close' : 'Edit'}{own ? ` (${own} own)` : ''}</button> : <span class="muted small">-</span>}</td>
                <td class="small">{L.problems.filter((p) => p.level === 'error' && !/Not allocated|No receiver/.test(p.message)).map((p) => <div class="err">{p.message}</div>)}</td>
              </tr>,
              open === r.id && typ ? <tr><td /><td colSpan={5}><ParamEditor row={r} typ={typ} values={L.values} /></td></tr> : null,
            ];
          })}</tbody>
        </table>
      </div>
      <div class="row"><span class="grow" /><button class="primary" onClick={() => goStep('alloc')}>Next: allocation →</button></div>
    </>
  );
}

/** Per-row overrides of a typical's parameters. Values filled by allocation are shown, not edited, here. */
function ParamEditor({ row, typ, values }) {
  const defs = defaultValues(typ);
  return (
    <div class="grid4 param-editor">
      {typ.params.map((p) => BOUND.has(p.key)
        ? <label class="field"><span>{p.label}</span><input value={values?.[p.key] ?? ''} disabled title="Comes from the I/O row or the allocation" /></label>
        : <label class="field"><span>{p.label}</span><TextInput value={row.params?.[p.key] ?? ''} placeholder={String(defs[p.key] ?? '')} onCommit={(v) => setRow(row.id, (x) => { x.params = { ...(x.params || {}), [p.key]: v }; if (!v) delete x.params[p.key]; })} aria-label={p.label} /></label>)}
    </div>
  );
}

export { getTypical, confirmBox };
