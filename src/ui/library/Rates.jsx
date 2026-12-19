// Rates: one shared rate per currency (decided by Nonso), default landed factors and markups, rounding, staleness.
import { useState } from 'preact/hooks';
import { libCommit, today } from '../libstate.js';
import { previewRateChange, rateChange, settingsChange, distinct } from '../../library/model.js';
import { CURRENCIES, BASE_CURRENCY, formatNGN, isNum, daysBetween, marginFromMarkup } from '../../library/pricing.js';
import { Modal } from '../common.jsx';
import { NumInput } from './bits.jsx';
import { toast } from '../state.js';

export function Rates({ store }) {
  const lib = store.lib;
  const st = lib.settings;
  const [edit, setEdit] = useState(null); // {currency, rate, date, source, isNew}
  const rates = [...lib.rates.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  const used = new Set([...lib.items.values()].map((i) => i.price?.currency).filter((c) => c && c !== BASE_CURRENCY));
  const missing = [...used].filter((c) => !lib.rates.has(c));
  const set = (label, patch) => libCommit(label, settingsChange(lib, patch));
  const cats = [...lib.categories.values()];
  const suppliers = distinct(lib, (i) => i.supply?.supplier);
  return (
    <div class="page lib-page">
      <section class="card">
        <h3>Exchange rates (NGN per unit)</h3>
        <p class="small muted">Every part bought in a currency uses this one rate, unless the part has its own fixed quote rate. BES never fetches rates from the internet: you type them, with a date and where they came from.</p>
        {missing.length > 0 && <p class="warnbox">No rate yet for {missing.join(', ')}: parts in {missing.length > 1 ? 'these currencies' : 'this currency'} show no sell price.</p>}
        <table data-testid="rates-table"><thead><tr><th>Currency</th><th>NGN per unit</th><th>Date</th><th>Source</th><th>Age</th><th>Parts</th><th /></tr></thead>
          <tbody>{rates.map((r) => {
            const age = daysBetween(r.date, today());
            const n = [...lib.items.values()].filter((i) => i.price?.currency === r.currency).length;
            return <tr><td><b>{r.currency}</b></td><td class="num">{r.ngnPerUnit.toLocaleString('en-NG')}</td><td>{r.date}</td><td>{r.source}</td><td class={age > (st.staleRateDays ?? 30) ? 'warn' : ''}>{age === null ? '' : `${age} day(s)`}</td><td>{n}</td><td><button class="small" onClick={() => setEdit({ currency: r.currency, rate: r.ngnPerUnit, date: today(), source: r.source })}>Update rate…</button></td></tr>;
          })}</tbody></table>
        <button onClick={() => setEdit({ currency: missing[0] || 'USD', rate: null, date: today(), source: '', isNew: true })}>Add a currency rate…</button>
      </section>
      <section class="card">
        <h3>Defaults</h3>
        <div class="grid3">
          <label class="field"><span>Default landed factor</span><NumInput value={st.defaultLandedFactor} onCommit={(v) => set('Default landed factor', { defaultLandedFactor: v })} /></label>
          <label class="field"><span>Default markup %</span><NumInput value={st.defaultMarkupPct} onCommit={(v) => set('Default markup', { defaultMarkupPct: v })} /><small class="hint">{isNum(st.defaultMarkupPct) ? `= ${marginFromMarkup(st.defaultMarkupPct).toFixed(1)}% margin` : ''}</small></label>
          <label class="field"><span>Round sell price up to</span><select value={st.rounding || 0} onChange={(e) => set('Rounding', { rounding: Number(e.currentTarget.value) })}><option value="0">No rounding (kobo)</option><option value="10">₦10</option><option value="100">₦100</option><option value="1000">₦1,000</option></select></label>
          <label class="field"><span>Price is stale after (days)</span><NumInput value={st.stalePriceDays} onCommit={(v) => set('Stale price days', { stalePriceDays: v ?? 90 })} /></label>
          <label class="field"><span>Rate is stale after (days)</span><NumInput value={st.staleRateDays} onCommit={(v) => set('Stale rate days', { staleRateDays: v ?? 30 })} /></label>
          <label class="field"><span>Your initials (price history)</span><input value={st.initials || ''} onBlur={(e) => { if (e.currentTarget.value !== (st.initials || '')) set('Initials', { initials: e.currentTarget.value.trim() }); }} /></label>
        </div>
        <p class="small muted">Which value a part uses: its own value first, then the supplier default, then the category default, then the default above.</p>
      </section>
      <section class="card">
        <h3>By category</h3>
        <table><thead><tr><th>Category</th><th>Landed factor</th><th>Markup %</th></tr></thead>
          <tbody>{cats.map((c) => <tr><td>{c.name}</td>
            <td><NumInput class="narrow" value={st.landedByCategory?.[c.id] ?? null} placeholder="default" aria-label={`Landed factor ${c.name}`} onCommit={(v) => { const m = { ...(st.landedByCategory || {}) }; if (v === null) delete m[c.id]; else m[c.id] = v; set(`Landed factor for ${c.name}`, { landedByCategory: m }); }} /></td>
            <td><NumInput class="narrow" value={st.markupByCategory?.[c.id] ?? null} placeholder="default" aria-label={`Markup ${c.name}`} onCommit={(v) => { const m = { ...(st.markupByCategory || {}) }; if (v === null) delete m[c.id]; else m[c.id] = v; set(`Markup for ${c.name}`, { markupByCategory: m }); }} /></td></tr>)}</tbody></table>
      </section>
      <section class="card">
        <h3>By supplier</h3>
        {!suppliers.length ? <p class="small muted">Suppliers appear here once parts name one.</p> : (
          <table><thead><tr><th>Supplier</th><th>Landed factor</th></tr></thead>
            <tbody>{suppliers.map((s) => <tr><td>{s}</td><td><NumInput class="narrow" value={st.landedBySupplier?.[s] ?? null} placeholder="default" onCommit={(v) => { const m = { ...(st.landedBySupplier || {}) }; if (v === null) delete m[s]; else m[s] = v; set(`Landed factor for ${s}`, { landedBySupplier: m }); }} /></td></tr>)}</tbody></table>
        )}
      </section>
      {edit && <RateEditor store={store} init={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function RateEditor({ store, init, onClose }) {
  const lib = store.lib;
  const [r, setR] = useState(init);
  const ok = r.currency && r.currency !== BASE_CURRENCY && /^[A-Z]{3}$/.test(r.currency) && isNum(r.rate) && r.rate > 0 && r.date;
  const pv = ok ? previewRateChange(lib, r.currency, r.rate, r.date, r.source) : null;
  const apply = () => {
    libCommit(`${r.currency} rate ${r.rate}`, rateChange(r.currency, r.rate, r.date, r.source));
    toast(`${r.currency} rate saved; ${pv.count} part(s) re-priced`, 'ok');
    onClose();
  };
  return (
    <Modal title={init.isNew ? 'Add a currency rate' : `Update ${init.currency} rate`} onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button class="primary" disabled={!ok} onClick={apply} data-testid="apply-rate">Save rate</button></>}>
      <div class="grid2">
        <label class="field"><span>Currency</span>{init.isNew ? <input list="cur-list" value={r.currency} onInput={(e) => setR({ ...r, currency: e.currentTarget.value.toUpperCase().trim() })} /> : <b>{r.currency}</b>}<datalist id="cur-list">{CURRENCIES.filter((c) => c !== BASE_CURRENCY).map((c) => <option>{c}</option>)}</datalist></label>
        <label class="field"><span>NGN per 1 {r.currency}</span><input inputMode="decimal" aria-label="Rate" value={r.rateText ?? (isNum(r.rate) ? String(r.rate) : '')} onInput={(e) => { const t = e.currentTarget.value; const n = Number(t.replace(/,/g, '').trim()); setR({ ...r, rateText: t, rate: t.trim() !== '' && Number.isFinite(n) ? n : null }); }} /></label>
        <label class="field"><span>Date</span><input type="date" value={r.date} onChange={(e) => setR({ ...r, date: e.currentTarget.value })} /></label>
        <label class="field"><span>Source</span><input value={r.source} placeholder="e.g. CBN official, bank quote" onInput={(e) => setR({ ...r, source: e.currentTarget.value })} /></label>
      </div>
      {pv && (
        <div class="price-result" data-testid="rate-preview">
          <span><b>{pv.count}</b> part(s) in {r.currency} change sell price.</span>
          {pv.largest && <span>Largest change: {pv.largest.partNumber} {formatNGN(pv.largest.before)} → {formatNGN(pv.largest.after)} ({pv.largest.pct > 0 ? '+' : ''}{pv.largest.pct.toFixed(1)}%)</span>}
          {pv.overrides > 0 && <span class="small muted">{pv.overrides} part(s) keep their own fixed quote rate.</span>}
        </div>
      )}
    </Modal>
  );
}
