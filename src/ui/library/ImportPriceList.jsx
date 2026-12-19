// Import a supplier price list: pick file, match columns (remembered per supplier), preview, tick, apply.
import { useMemo, useState } from 'preact/hooks';
import { Modal } from '../common.jsx';
import { pickFiles } from '../../storage/besfile.js';
import { readTableFile } from '../../library/tables.js';
import { IMPORT_FIELDS, guessMapping, previewImport, importChanges } from '../../library/priceImport.js';
import { settingsChange } from '../../library/model.js';
import { CURRENCIES, formatMoney, isNum } from '../../library/pricing.js';
import { libCommit, today } from '../libstate.js';
import { toast } from '../state.js';

export function ImportPriceList({ store, onClose }) {
  const lib = store.lib;
  const [file, setFile] = useState(null); // {name, sheets}
  const [sheet, setSheet] = useState(0);
  const [mapping, setMapping] = useState({});
  const [headerRow, setHeaderRow] = useState(true);
  const [fixed, setFixed] = useState({ manufacturer: '', supplier: '', currency: '', datePriced: today(), category: '' });
  const [decimal, setDecimal] = useState('.');
  const [step, setStep] = useState('pick');
  const [selected, setSelected] = useState(new Set());
  const [error, setError] = useState('');

  const rows = file?.sheets[sheet]?.rows || [];
  const header = headerRow ? (rows[0] || []).map(String) : (rows[0] || []).map((_, i) => `Column ${i + 1}`);

  const pick = async () => {
    const [f] = await pickFiles({ accept: '.csv,.txt,.xlsx' });
    if (!f) return;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const t = readTableFile(f.name, bytes);
      setFile({ name: f.name, sheets: t.sheets }); setSheet(0); setError('');
      const hdr = (t.sheets[0].rows[0] || []).map(String);
      // A mapping remembered for a supplier whose name is in the file name wins over guessing.
      const saved = Object.entries(lib.settings.importMappings || {}).find(([sup]) => sup && f.name.toLowerCase().includes(sup.toLowerCase()));
      if (saved) {
        const m = {};
        for (const [field, col] of Object.entries(saved[1].byHeader || {})) { const i = hdr.indexOf(col); if (i >= 0) m[field] = i; }
        setMapping(m); setFixed({ ...fixed, ...(saved[1].fixed || {}), supplier: saved[0], datePriced: today() }); setDecimal(saved[1].decimal || '.');
        toast(`Used the column matching saved for ${saved[0]}`, 'info');
      } else setMapping(guessMapping(hdr));
      setStep('map');
    } catch (e) { setError(e.message); }
  };

  const preview = useMemo(() => (step === 'preview' ? previewImport(lib, rows, { mapping, headerRow, fixed, decimal }) : null), [step, store.version]);

  const toPreview = () => {
    const p = previewImport(lib, rows, { mapping, headerRow, fixed, decimal });
    setSelected(new Set([...p.new, ...p.changed].map((r) => r.row)));
    setStep('preview');
  };

  const apply = () => {
    const changes = importChanges(lib, preview, selected, { by: lib.settings.initials || '', fileName: file.name });
    if (!changes.length) { toast('Nothing ticked to import', 'warn'); return; }
    const all = [...changes];
    if (fixed.supplier.trim()) {
      const byHeader = {};
      for (const [k, i] of Object.entries(mapping)) if (i !== undefined && i !== '' && header[i] !== undefined) byHeader[k] = header[i];
      all.push(...settingsChange(lib, { importMappings: { ...(lib.settings.importMappings || {}), [fixed.supplier.trim()]: { byHeader, decimal, fixed: { manufacturer: fixed.manufacturer, currency: fixed.currency, category: fixed.category } } } }));
    }
    libCommit(`Import ${file.name}`, all);
    const n = preview.new.filter((r) => selected.has(r.row)).length, c = preview.changed.filter((r) => selected.has(r.row)).length;
    toast(`Imported ${n} new and ${c} changed item(s). One Undo reverses the whole import.`, 'ok', 7000);
    onClose();
  };

  const toggle = (row, on) => { const s = new Set(selected); if (on) s.add(row); else s.delete(row); setSelected(s); };
  const group = (title, list, kind) => (
    <details open={kind !== 'unchanged'} class="imp-group"><summary><b>{title}</b> ({list.length})</summary>
      {list.length > 0 && <div class="table-wrap"><table class="small"><thead><tr>{kind !== 'unchanged' && <th />}<th>Row</th><th>Part number</th><th>Description</th>{kind === 'changed' ? <><th>Old cost</th><th>New cost</th><th>Change</th><th>What changed</th></> : <th>Cost</th>}</tr></thead>
        <tbody>{list.slice(0, 500).map((r) => (
          <tr data-row={r.row}>
            {kind !== 'unchanged' && <td><input type="checkbox" checked={selected.has(r.row)} onChange={(e) => toggle(r.row, e.currentTarget.checked)} aria-label={`Import row ${r.row}`} /></td>}
            <td>{r.row}</td><td class="mono">{r.incoming.manufacturer} {r.incoming.partNumber}</td><td>{r.incoming.description || r.existing?.description}</td>
            {kind === 'changed'
              ? <><td>{isNum(r.existing.price?.cost) ? formatMoney(r.existing.price.cost, r.existing.price.currency) : 'none'}</td><td>{r.incoming.cost !== undefined ? formatMoney(r.incoming.cost, r.incoming.currency || r.existing.price.currency) : 'kept'}</td><td class={isNum(r.pct) && Math.abs(r.pct) > 20 ? 'warn' : ''}>{isNum(r.pct) ? `${r.pct > 0 ? '+' : ''}${r.pct.toFixed(1)}%` : ''}</td><td>{r.diffs.join(', ')}</td></>
              : <td>{r.incoming.cost !== undefined ? formatMoney(r.incoming.cost, r.incoming.currency || 'NGN') : 'no price'}</td>}
          </tr>
        ))}</tbody></table>{list.length > 500 && <p class="small muted">Showing the first 500 of {list.length}; all ticked rows are imported.</p>}</div>}
    </details>
  );

  return (
    <Modal title="Import price list" wide onClose={onClose} actions={<>
      <button onClick={onClose}>Cancel</button>
      {step === 'map' && <button class="primary" onClick={toPreview} disabled={mapping.partNumber === undefined}>Preview</button>}
      {step === 'preview' && <><button onClick={() => setStep('map')}>Back</button><button class="primary" onClick={apply} data-testid="apply-import">Apply {selected.size} row(s)</button></>}
    </>}>
      {step === 'pick' && <div><p>Pick a supplier price list as CSV or Excel (.xlsx). You match its columns to BES fields once; BES remembers the matching for that supplier.</p><button class="primary" onClick={pick}>Choose file…</button>{error && <p class="errorbox">{error}</p>}</div>}
      {step === 'map' && file && (
        <div>
          <p class="small">{file.name}: {rows.length} row(s){file.sheets.length > 1 && <> on sheet <select value={sheet} onChange={(e) => { setSheet(Number(e.currentTarget.value)); setMapping(guessMapping((file.sheets[Number(e.currentTarget.value)].rows[0] || []).map(String))); }}>{file.sheets.map((s, i) => <option value={i}>{s.name}</option>)}</select></>}</p>
          <label class="small"><input type="checkbox" checked={headerRow} onChange={(e) => setHeaderRow(e.currentTarget.checked)} /> First row holds column names</label>
          <div class="grid3">
            {IMPORT_FIELDS.map((fd) => (
              <label class="field"><span>{fd.label}{fd.required ? ' *' : ''}</span>
                <select data-field={fd.key} value={mapping[fd.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [fd.key]: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value) })}>
                  <option value="">(not in file)</option>{header.map((h, i) => <option value={i}>{h || `Column ${i + 1}`}</option>)}
                </select></label>
            ))}
          </div>
          <h4>Values for the whole file (used where the file has no column)</h4>
          <div class="grid3">
            <label class="field"><span>Manufacturer</span><input value={fixed.manufacturer} onInput={(e) => setFixed({ ...fixed, manufacturer: e.currentTarget.value })} /></label>
            <label class="field"><span>Supplier (remembers this matching)</span><input data-testid="fixed-supplier" value={fixed.supplier} onInput={(e) => setFixed({ ...fixed, supplier: e.currentTarget.value })} /></label>
            <label class="field"><span>Currency</span><select value={fixed.currency} onChange={(e) => setFixed({ ...fixed, currency: e.currentTarget.value })}><option value="">NGN (if not given)</option>{CURRENCIES.map((c) => <option>{c}</option>)}</select></label>
            <label class="field"><span>Date priced</span><input type="date" value={fixed.datePriced} onChange={(e) => setFixed({ ...fixed, datePriced: e.currentTarget.value })} /></label>
            <label class="field"><span>Category for new parts</span><select value={fixed.category} onChange={(e) => setFixed({ ...fixed, category: e.currentTarget.value })}><option value="">Guess from description</option>{[...lib.categories.values()].map((c) => <option value={c.id}>{c.name}</option>)}</select></label>
            <label class="field"><span>Decimal separator in prices</span><select value={decimal} onChange={(e) => setDecimal(e.currentTarget.value)}><option value=".">Point: 1,234.50</option><option value=",">Comma: 1.234,50</option></select></label>
          </div>
          <h4>First rows of the file</h4>
          <div class="table-wrap"><table class="small"><tbody>{rows.slice(0, 6).map((r) => <tr>{r.map((c) => <td>{String(c)}</td>)}</tr>)}</tbody></table></div>
        </div>
      )}
      {step === 'preview' && preview && (
        <div>
          {preview.errors.length > 0 && <div class="errorbox"><b>{preview.errors.length} row(s) will not be imported:</b><ul>{preview.errors.slice(0, 50).map((e) => <li data-testid="import-error">Row {e.row}: {e.message}</li>)}</ul>{preview.errors.length > 50 && <p>…and {preview.errors.length - 50} more.</p>}</div>}
          <p data-testid="import-counts">{preview.new.length} new, {preview.changed.length} changed, {preview.unchanged.length} unchanged, {preview.errors.length} with errors.</p>
          {group('New', preview.new, 'new')}
          {group('Changed', preview.changed, 'changed')}
          {group('Unchanged', preview.unchanged, 'unchanged')}
        </div>
      )}
    </Modal>
  );
}
