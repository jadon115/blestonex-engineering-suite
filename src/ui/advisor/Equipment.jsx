// The equipment list: one row per item, with the signals it brings.
import { useState } from 'preact/hooks';
import { toast } from '../state.js';
import { TextInput } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { newEquipment, changeType, typesOf, signalTag, CATEGORIES } from '../../advisor/model.js';
import { newId } from '../../core/model.js';
import { SIGNALS } from '../../advisor/derive.js';
import { WIRINGS, nextTag } from '../../panel/model.js';
import { Errors, goAdvisor } from './Advisor.jsx';

const countText = (c) => SIGNALS.filter((s) => c[s]).map((s) => `${c[s]} ${s}`).join(', ') || 'none';

export function EquipmentStep({ d, edit }) {
  const types = d.types;
  const [pick, setPick] = useState(types[0]?.id || '');
  const [qty, setQty] = useState(1);
  const [open, setOpen] = useState('');
  const ex = d.answers.hazardous === 'yes';
  const row = (id, fn) => edit((x) => { const e = x.equipment.find((q) => q.id === id); if (e) fn(e, x); });
  const add = () => {
    const n = Math.min(100, Math.max(1, Math.round(Number(qty) || 1)));
    edit((x) => { const t = typesOf(x).find((q) => q.id === pick); if (t) for (let i = 0; i < n; i++) x.equipment.push(newEquipment(x, t)); });
    toast(`Added ${n} row(s)`, 'ok', 2000);
  };
  const copy = (id) => edit((x) => {
    const i = x.equipment.findIndex((q) => q.id === id), e = x.equipment[i], m = /^(.*?)(\d+)$/.exec(e.tag);
    const tag = m ? nextTag(m[1], Number(m[2]) + 1, new Set(x.equipment.map((q) => q.tag))) : `${e.tag}-2`;
    x.equipment.splice(i + 1, 0, { ...structuredClone(e), id: newId('eq'), tag });
  });
  const Types = ({ value, ...rest }) => (
    <select value={value} {...rest}>
      {!types.some((t) => t.id === value) && <option value={value}>(choose)</option>}
      {CATEGORIES.map((c) => { const list = types.filter((t) => t.category === c.id); return list.length > 0 && <optgroup label={c.name}>{list.map((t) => <option value={t.id}>{t.name}</option>)}</optgroup>; })}
    </select>
  );
  return (
    <>
      <div class="row wrap"><h2 class="grow">Equipment <span class="small muted">{d.rows.length} item(s)</span></h2>
        <button class="primary" onClick={() => goAdvisor('recommend')} data-testid="to-recommend">Next: recommendations →</button></div>
      <p class="hint">Add everything the panel controls or measures. Each type brings its usual signals; open "Signals" to change them for one item. Change what a type brings every time in Library, Advisor.</p>
      <div class="card row wrap add-row">
        {Types({ value: pick, onChange: (e) => setPick(e.currentTarget.value), 'aria-label': 'Equipment to add', 'data-testid': 'eq-pick' })}
        <label class="row small">Quantity <input class="narrow" type="number" min="1" max="100" value={qty} onInput={(e) => setQty(e.currentTarget.value)} data-testid="eq-qty" /></label>
        <button class="primary" onClick={add} disabled={!pick} data-testid="eq-add">Add</button>
      </div>
      <div class="signal-totals" data-testid="signal-totals">{SIGNALS.map((s) => <div><b>{d.counts[s]}</b> {s}<small class="muted"> {d.need[s]} with {d.spare}% spare</small></div>)}</div>
      <div class="table-wrap">
        <table class="rowtable small eq-table" data-testid="eq-table">
          <thead><tr><th>Tag</th><th>Description</th><th>Type</th><th>Motor kW</th><th title="From the motor nameplate. Optional: needed to choose a motor protection breaker.">Nameplate A</th><th>Phases</th><th>Duty</th>{ex && <th>Hazardous area</th>}<th>Signals</th><th /></tr></thead>
          <tbody>{d.rows.map((r) => {
            const e = r.eq, motor = r.type?.category === 'motor';
            return (
              <>
                <tr data-tag={e.tag} key={e.id}>
                  <td><TextInput value={e.tag} onCommit={(v) => row(e.id, (q) => { q.tag = v.trim(); })} aria-label="Tag" /></td>
                  <td><TextInput value={e.description} onCommit={(v) => row(e.id, (q) => { q.description = v; })} aria-label="Description" /></td>
                  <td>{Types({ value: e.typeId, 'aria-label': 'Type', onChange: (ev) => { const id = ev.currentTarget.value; row(e.id, (q, x) => { const t = typesOf(x).find((k) => k.id === id); if (t) changeType(x, q, t); }); } })}</td>
                  <td>{motor && <NumInput class="narrow" value={e.kW} onCommit={(v) => row(e.id, (q) => { q.kW = v; })} aria-label="Motor kW" />}</td>
                  <td>{motor && <NumInput class="narrow" value={e.ratedA} onCommit={(v) => row(e.id, (q) => { q.ratedA = v; })} aria-label="Nameplate current A" />}</td>
                  <td>{motor && <select value={e.phases} onChange={(ev) => { const v = Number(ev.currentTarget.value); row(e.id, (q) => { q.phases = v; }); }} aria-label="Phases"><option value={3}>3</option><option value={1}>1</option></select>}</td>
                  <td>{motor && <select value={e.duty} onChange={(ev) => { const v = ev.currentTarget.value; row(e.id, (q) => { q.duty = v; }); }} aria-label="Duty"><option value="duty">duty</option><option value="standby">standby</option></select>}</td>
                  {ex && <td class="center"><input type="checkbox" checked={!!e.ex} onChange={(ev) => { const v = ev.currentTarget.checked; row(e.id, (q) => { q.ex = v; }); }} aria-label="In a hazardous area" /></td>}
                  <td class="nowrap"><button class="worknum" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? '' : e.id)} data-testid="eq-signals">{countText(r.counts)}</button></td>
                  <td class="nowrap"><button class="small" onClick={() => copy(e.id)} title="Add a copy with the next tag">Copy</button><button class="icon small" title="Remove (Ctrl+Z undoes it)" aria-label={`Remove ${e.tag}`} onClick={() => { edit((x) => { x.equipment = x.equipment.filter((q) => q.id !== e.id); }); }}>×</button></td>
                </tr>
                {r.problems.length > 0 && <tr class="details"><td colSpan={10} class="err">{r.problems.join('. ')}</td></tr>}
                {open === e.id && <tr class="details"><td colSpan={10}><Signals eq={e} set={(fn) => row(e.id, fn)} /></td></tr>}
              </>
            );
          })}</tbody>
        </table>
      </div>
      {!d.rows.length && <p class="muted">Nothing here yet. Choose a type above and press Add.</p>}
      <Errors d={d} />
    </>
  );
}

/** Signals of one item, or of an equipment type in the Library. */
export function SignalRows({ signals, onChange, tagOf }) {
  const set = (i, k, v) => onChange(signals.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  return (
    <div class="table-wrap"><table class="rowtable small" data-testid="signal-rows">
      <thead><tr><th>Signal</th><th>Type</th><th>Tag ending</th>{tagOf && <th>Tag</th>}<th>Range low</th><th>Range high</th><th>Unit</th><th>Wiring</th><th /></tr></thead>
      <tbody>{signals.map((s, i) => { const an = s.signal?.[0] === 'A'; return (
        <tr>
          <td><TextInput value={s.name} onCommit={(v) => set(i, 'name', v)} aria-label="Signal name" /></td>
          <td><select value={s.signal} onChange={(e) => set(i, 'signal', e.currentTarget.value)} aria-label="Signal type">{SIGNALS.map((x) => <option>{x}</option>)}</select></td>
          <td><TextInput class="narrow" value={s.suffix} onCommit={(v) => set(i, 'suffix', v.trim())} aria-label="Tag ending" /></td>
          {tagOf && <td class="nowrap">{tagOf(s)}</td>}
          <td>{an && <NumInput class="narrow" value={s.low} onCommit={(v) => set(i, 'low', v)} aria-label="Range low" />}</td>
          <td>{an && <NumInput class="narrow" value={s.high} onCommit={(v) => set(i, 'high', v)} aria-label="Range high" />}</td>
          <td>{an && <TextInput class="narrow" value={s.unit} onCommit={(v) => set(i, 'unit', v.trim())} aria-label="Unit" />}</td>
          <td>{an && <select value={s.wiring || ''} onChange={(e) => set(i, 'wiring', e.currentTarget.value)} aria-label="Wiring"><option value="">(not set)</option>{WIRINGS.map((w) => <option>{w}</option>)}</select>}</td>
          <td><button class="icon small" onClick={() => onChange(signals.filter((_, j) => j !== i))} aria-label="Remove signal">×</button></td>
        </tr>); })}</tbody>
      <tfoot><tr><td colSpan={9}><button class="small" onClick={() => onChange([...signals, { name: 'New signal', suffix: `S${signals.length + 1}`, signal: 'DI', low: null, high: null, unit: '', wiring: '' }])} data-testid="signal-add">Add signal</button></td></tr></tfoot>
    </table></div>
  );
}

const Signals = ({ eq, set }) => <div class="way-details"><SignalRows signals={eq.signals} tagOf={(s) => signalTag(eq, s)} onChange={(list) => set((q) => { q.signals = list; })} /></div>;
