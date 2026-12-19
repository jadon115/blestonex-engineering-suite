// Bulk change over the shown (or ticked) items, with a preview before apply.
import { useMemo, useState } from 'preact/hooks';
import { Modal } from '../common.jsx';
import { bulkChanges, previewItemChanges } from '../../library/model.js';
import { formatNGN, isNum } from '../../library/pricing.js';
import { libCommit, today } from '../libstate.js';
import { toast } from '../state.js';

const ACTIONS = [
  { kind: 'costPct', label: 'Change cost by %', input: 'number', hint: 'e.g. 8 for +8%, -5 for -5%' },
  { kind: 'landed', label: 'Set landed factor', input: 'number', hint: 'e.g. 1.40; empty = use the default' },
  { kind: 'markup', label: 'Set markup %', input: 'number', hint: 'empty = use the category or library default' },
  { kind: 'supplier', label: 'Set supplier', input: 'text' },
  { kind: 'datePriced', label: 'Set date priced', input: 'date' },
  { kind: 'category', label: 'Set category', input: 'category' },
];

export function BulkChange({ store, ids, scope, onClose }) {
  const lib = store.lib;
  const [kind, setKind] = useState('costPct');
  const [value, setValue] = useState('');
  const a = ACTIONS.find((x) => x.kind === kind);
  const parsed = a.input === 'number' ? (value.trim() === '' ? null : Number(value)) : a.input === 'date' && !value ? today() : value;
  const valid = a.input === 'number' ? (parsed === null ? kind !== 'costPct' : Number.isFinite(parsed)) : true;
  const changes = useMemo(() => (valid ? bulkChanges(lib, ids, { kind, value: parsed }, { by: lib.settings.initials || '' }) : []), [kind, value, store.version]);
  const rows = useMemo(() => previewItemChanges(lib, changes).filter((r) => r.before !== r.after || r.costBefore !== r.costAfter || kind !== 'costPct'), [changes]);
  const apply = () => {
    libCommit(`Bulk change: ${a.label} on ${changes.length} item(s)`, changes);
    toast(`Changed ${changes.length} item(s). Undo reverses it in one step.`, 'ok');
    onClose();
  };
  return (
    <Modal title={`Bulk change (${ids.length} ${scope} item(s))`} wide onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button class="primary" disabled={!valid || !changes.length} onClick={apply} data-testid="apply-bulk">Apply to {changes.length} item(s)</button></>}>
      <div class="row wrap">
        <select value={kind} onChange={(e) => { setKind(e.currentTarget.value); setValue(''); }}>{ACTIONS.map((x) => <option value={x.kind}>{x.label}</option>)}</select>
        {a.input === 'category'
          ? <select value={value} onChange={(e) => setValue(e.currentTarget.value)}><option value="" />{[...lib.categories.values()].map((c) => <option value={c.id}>{c.name}</option>)}</select>
          : <input type={a.input === 'date' ? 'date' : 'text'} inputMode={a.input === 'number' ? 'decimal' : undefined} value={value} placeholder={a.hint || ''} onInput={(e) => setValue(e.currentTarget.value)} aria-label="Value" />}
      </div>
      {!valid && <p class="warn">Enter a number.</p>}
      {kind === 'costPct' && <p class="small muted">Items without a cost are skipped. Each changed price is written to the item's price history.</p>}
      <p class="small">{rows.length} item(s) change sell price or cost. Preview (first 50):</p>
      <div class="table-wrap"><table class="small"><thead><tr><th>Part number</th><th>Description</th><th>Sell before</th><th>Sell after</th></tr></thead>
        <tbody>{rows.slice(0, 50).map((r) => <tr><td class="mono">{r.partNumber}</td><td>{r.description}</td><td>{isNum(r.before) ? formatNGN(r.before) : 'none'}</td><td>{isNum(r.after) ? formatNGN(r.after) : 'none'}</td></tr>)}</tbody></table></div>
    </Modal>
  );
}
