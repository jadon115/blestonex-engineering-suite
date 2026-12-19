// Catalogue: the list of parts (opens first) and the item editor beside it.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { libCommit, today } from '../libstate.js';
import { searchItems, distinct, priceOf, createItem, withPriceHistory, validateItem, UNITS, itemKey } from '../../library/model.js';
import { staleReasons, CURRENCIES, BASE_CURRENCY, isNum, formatNGN, formatMoney, marginFromMarkup } from '../../library/pricing.js';
import { builtinSymbol, BUILTIN_SYMBOLS } from '../../library/symbols.js';
import { toCSV } from '../../library/tables.js';
import { downloadBytes } from '../../storage/besfile.js';
import { Money, NumInput, SymbolIcon, Problems } from './bits.jsx';
import { confirmBox, TextInput } from '../common.jsx';
import { toast } from '../state.js';
import { ImportPriceList } from './ImportPriceList.jsx';
import { BulkChange } from './BulkChange.jsx';

const ROW_H = 30;

export function Catalogue({ store }) {
  const lib = store.lib;
  const [f, setF] = useState({ q: '', category: '', manufacturer: '', supplier: '', stale: false, unpriced: false });
  const [selId, setSelId] = useState(null);
  const [ticked, setTicked] = useState(new Set());
  const [modal, setModal] = useState(null);
  const t = today();
  const list = useMemo(() => searchItems(lib, { ...f, today: t }), [store.version, f.q, f.category, f.manufacturer, f.supplier, f.stale, f.unpriced]);
  const mfrs = useMemo(() => distinct(lib, (i) => i.manufacturer), [store.version]);
  const sups = useMemo(() => distinct(lib, (i) => i.supply?.supplier), [store.version]);
  const cats = [...lib.categories.values()];
  const sel = selId ? lib.items.get(selId) : null;

  const newItem = () => {
    const it = createItem({ category: f.category || 'misc', manufacturer: f.manufacturer || '', partNumber: '' });
    libCommit('New item', [{ coll: 'items', id: it.id, value: it }]);
    setSelId(it.id);
  };
  const duplicate = () => {
    if (!sel) return;
    const it = createItem({ ...structuredClone(sel), id: undefined, partNumber: `${sel.partNumber} (copy)`, history: [], seed: null });
    it.id = createItem().id;
    libCommit('Duplicate item', [{ coll: 'items', id: it.id, value: it }]);
    setSelId(it.id);
  };
  const exportCSV = () => {
    const rows = [['Manufacturer', 'Part number', 'Description', 'Category', 'Unit', 'Cost', 'Currency', 'Rate used', 'Landed factor', 'Landed NGN', 'Markup %', 'Sell NGN', 'Margin %', 'Supplier', 'Quote ref', 'Date priced', 'Stale']];
    for (const it of list) {
      const p = priceOf(it, lib);
      rows.push([it.manufacturer, it.partNumber, it.description, lib.categories.get(it.category)?.name || it.category, it.unit, p.cost ?? '', p.currency, p.fx ?? '', p.landedFactor ?? '', p.landed ?? '', p.markupPct ?? '', p.sell ?? '', isNum(p.margin) ? (p.margin * 100).toFixed(1) : '', it.supply?.supplier || '', it.supply?.quoteRef || '', it.supply?.datePriced || '', staleReasons(it, lib, t).join('; ')]);
    }
    downloadBytes(new TextEncoder().encode(toCSV(rows)), `BES-catalogue-${t}.csv`, 'text/csv');
    toast(`Exported ${list.length} item(s) to CSV`, 'ok');
  };

  return (
    <div class="lib-split">
      <section class="lib-list">
        <div class="row wrap lib-filters">
          <input class="grow search" type="search" placeholder="Search part number, description, manufacturer…" value={f.q} onInput={(e) => setF({ ...f, q: e.currentTarget.value })} aria-label="Search catalogue" />
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.currentTarget.value })} aria-label="Category"><option value="">All categories</option>{cats.map((c) => <option value={c.id}>{c.name}</option>)}</select>
          <select value={f.manufacturer} onChange={(e) => setF({ ...f, manufacturer: e.currentTarget.value })} aria-label="Manufacturer"><option value="">All manufacturers</option>{mfrs.map((m) => <option>{m}</option>)}</select>
          <select value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.currentTarget.value })} aria-label="Supplier"><option value="">All suppliers</option>{sups.map((m) => <option>{m}</option>)}</select>
          <label class="small"><input type="checkbox" checked={f.stale} onChange={(e) => setF({ ...f, stale: e.currentTarget.checked })} /> Stale</label>
          <label class="small"><input type="checkbox" checked={f.unpriced} onChange={(e) => setF({ ...f, unpriced: e.currentTarget.checked })} /> Unpriced</label>
        </div>
        <div class="row wrap">
          <button class="primary" onClick={newItem}>New item</button>
          <button onClick={duplicate} disabled={!sel}>Duplicate</button>
          <button onClick={() => setModal('import')}>Import price list…</button>
          <button onClick={() => setModal('bulk')} disabled={!list.length}>Bulk price change…</button>
          <button onClick={exportCSV} disabled={!list.length}>Export CSV</button>
          <span class="grow" />
          <span class="small muted" data-testid="cat-count">{list.length} of {lib.items.size} item(s){ticked.size ? `, ${ticked.size} ticked` : ''}</span>
        </div>
        <VirtualTable list={list} lib={lib} today={t} selId={selId} onSelect={setSelId} ticked={ticked} setTicked={setTicked} />
      </section>
      <section class="lib-editor">
        {sel ? <ItemEditor key={sel.id} store={store} item={sel} onDeleted={() => setSelId(null)} /> : <div class="empty-state"><p>Choose an item to see and edit it, or press <b>New item</b>.</p><p class="small muted">Prices: Landed = Cost × Rate × Landed factor. Sell = Landed × (1 + Markup), rounded up to the nearest {formatNGN(lib.settings.rounding || 0) || 'kobo'}.</p></div>}
      </section>
      {modal === 'import' && <ImportPriceList store={store} onClose={() => setModal(null)} />}
      {modal === 'bulk' && <BulkChange store={store} ids={ticked.size ? [...ticked] : list.map((i) => i.id)} scope={ticked.size ? 'ticked' : 'shown'} onClose={() => setModal(null)} />}
    </div>
  );
}

function VirtualTable({ list, lib, today: t, selId, onSelect, ticked, setTicked }) {
  const ref = useRef();
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(600);
  useEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(scroll / ROW_H) - 5);
  const last = Math.min(list.length, Math.ceil((scroll + height) / ROW_H) + 5);
  const allTicked = list.length > 0 && list.every((i) => ticked.has(i.id));
  const tick = (id, on) => { const s = new Set(ticked); if (on) s.add(id); else s.delete(id); setTicked(s); };
  const onKey = (e) => {
    const i = list.findIndex((x) => x.id === selId);
    if (e.key === 'ArrowDown' && i < list.length - 1) { e.preventDefault(); onSelect(list[i + 1].id); }
    if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); onSelect(list[i - 1].id); }
  };
  return (
    <div class="vtable" role="grid" aria-rowcount={list.length} tabIndex={0} onKeyDown={onKey}>
      <div class="vrow vhead">
        <span class="c-tick"><input type="checkbox" aria-label="Tick all shown" checked={allTicked} onChange={(e) => setTicked(e.currentTarget.checked ? new Set(list.map((i) => i.id)) : new Set())} /></span>
        <span class="c-mfr">Manufacturer</span><span class="c-pn">Part number</span><span class="c-desc">Description</span>
        <span class="c-cost">Cost</span><span class="c-sell">Sell NGN</span><span class="c-date">Priced</span><span class="c-sup">Supplier</span>
      </div>
      <div class="vbody" ref={ref} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
        <div style={{ height: `${list.length * ROW_H}px`, position: 'relative' }}>
          {list.slice(first, last).map((it, k) => {
            const i = first + k;
            const p = priceOf(it, lib);
            const stale = staleReasons(it, lib, t);
            return (
              <div class={`vrow ${it.id === selId ? 'on' : ''}`} style={{ top: `${i * ROW_H}px` }} onClick={() => onSelect(it.id)} role="row" data-pn={it.partNumber}>
                <span class="c-tick" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Tick ${it.partNumber}`} checked={ticked.has(it.id)} onChange={(e) => tick(it.id, e.currentTarget.checked)} /></span>
                <span class="c-mfr">{it.manufacturer}</span>
                <span class="c-pn mono">{it.partNumber || <i class="muted">no part number</i>}</span>
                <span class="c-desc" title={it.description}>{it.description}</span>
                <span class="c-cost">{isNum(p.cost) ? formatMoney(p.cost, p.currency) : ''}</span>
                <span class="c-sell">{stale.length > 0 && <span class="stale-dot" title={stale.join('\n')} aria-label="Stale price" />}<Money v={p.sell} unpriced={isNum(p.cost) ? 'no price' : 'unpriced'} /></span>
                <span class="c-date">{it.supply?.datePriced || ''}</span>
                <span class="c-sup">{it.supply?.supplier || ''}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ItemEditor({ store, item, onDeleted }) {
  const lib = store.lib;
  const cat = lib.categories.get(item.category);
  const p = priceOf(item, lib);
  const problems = validateItem(item, lib);
  const stale = staleReasons(item, lib, today());
  const by = lib.settings.initials || '';
  const save = (label, fn, { history = false, reason = '' } = {}) => {
    let next = structuredClone(item);
    fn(next);
    next.updatedAt = new Date().toISOString();
    if (history) next = withPriceHistory(item, next, { by, reason });
    libCommit(`${label} (${item.partNumber || 'new item'})`, [{ coll: 'items', id: item.id, value: next }]);
  };
  const del = async () => {
    if (!await confirmBox({ title: 'Delete item', message: `Delete ${item.manufacturer} ${item.partNumber} from the library?\nProjects that already use it keep their own copy. You can undo this.`, okLabel: 'Delete', danger: true })) return;
    libCommit(`Delete ${item.partNumber}`, [{ coll: 'items', id: item.id, value: null }]);
    onDeleted();
  };
  const rateNote = p.fxSource === 'override' ? `fixed quote rate${p.fxDate ? ` of ${p.fxDate}` : ''}` : p.fxSource === 'library' ? `library rate${p.fxDate ? ` of ${p.fxDate}` : ''}` : 'local purchase';
  const symList = BUILTIN_SYMBOLS.iec.concat([...lib.symbols.values()]);
  const linkedSym = item.symbolId ? (lib.symbols.get(item.symbolId) || builtinSymbol(item.symbolId, 'iec')) : null;

  return (
    <div class="item-editor" data-testid="item-editor">
      <div class="row"><h3 class="grow">{item.manufacturer} <span class="mono">{item.partNumber}</span></h3><button class="danger ghost small" onClick={del}>Delete</button></div>
      {item.seed && <p class="hint">Template part that came with BES: checked {item.seed.verifiedOn} against {item.seed.source}. {item.seed.lifecycle}</p>}
      <Problems list={problems} />
      <fieldset class="block"><legend>Identity</legend>
        <div class="grid2">
          <label class="field"><span>Manufacturer</span><TextInput value={item.manufacturer} onCommit={(v) => save('Manufacturer', (n) => { n.manufacturer = v.trim(); })} /></label>
          <label class="field"><span>Part number *</span><TextInput value={item.partNumber} onCommit={(v) => save('Part number', (n) => { n.partNumber = v.trim(); })} class="mono" /></label>
          <label class="field span2"><span>Description</span><TextInput value={item.description} onCommit={(v) => save('Description', (n) => { n.description = v; })} /></label>
          <label class="field"><span>Category</span><select value={item.category} onChange={(e) => save('Category', (n) => { n.category = e.currentTarget.value; })}>{[...lib.categories.values()].map((c) => <option value={c.id}>{c.name}</option>)}</select></label>
          <label class="field"><span>Unit</span><select value={item.unit} onChange={(e) => save('Unit', (n) => { n.unit = e.currentTarget.value; })}>{UNITS.map((u) => <option>{u}</option>)}</select></label>
          <label class="field span2"><span>Datasheet link</span><TextInput value={item.datasheet} placeholder="https://…" onCommit={(v) => save('Datasheet', (n) => { n.datasheet = v.trim(); })} /></label>
          <label class="field span2"><span>Notes</span><TextInput value={item.notes} onCommit={(v) => save('Notes', (n) => { n.notes = v; })} /></label>
        </div>
      </fieldset>
      {cat?.fields?.length > 0 && (
        <fieldset class="block"><legend>Technical ({cat.name})</legend>
          <div class="grid3">
            {cat.fields.map((fd) => (
              <label class="field"><span>{fd.label}{fd.unit ? ` (${fd.unit})` : ''}</span>
                {fd.type === 'select'
                  ? <select value={item.tech?.[fd.key] ?? ''} onChange={(e) => save(fd.label, (n) => { n.tech = { ...n.tech, [fd.key]: e.currentTarget.value }; })}><option value="" />{fd.options.map((o) => <option>{o}</option>)}</select>
                  : fd.type === 'number'
                    ? <NumInput value={item.tech?.[fd.key] ?? null} onCommit={(v) => save(fd.label, (n) => { n.tech = { ...n.tech, [fd.key]: v }; })} />
                    : <TextInput value={item.tech?.[fd.key] ?? ''} onCommit={(v) => save(fd.label, (n) => { n.tech = { ...n.tech, [fd.key]: v }; })} />}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset class="block"><legend>Pricing</legend>
        <div class="grid3">
          <label class="field"><span>Cost (per {item.unit})</span><NumInput value={item.price.cost} aria-label="Cost" onCommit={(v) => save('Cost', (n) => { n.price.cost = v; }, { history: true, reason: 'Edited' })} /></label>
          <label class="field"><span>Currency</span><select aria-label="Currency" value={item.price.currency} onChange={(e) => save('Currency', (n) => { n.price.currency = e.currentTarget.value; }, { history: true, reason: 'Currency changed' })}>{[...new Set([...CURRENCIES, ...lib.rates.keys()])].map((c) => <option>{c}</option>)}</select></label>
          <label class="field"><span>Rate used</span>
            {item.price.currency === BASE_CURRENCY ? <span class="small muted">Local purchase (rate 1)</span> : (
              <span class="row"><select value={item.price.rateOverride ? 'own' : 'lib'} onChange={(e) => save('Rate source', (n) => { n.price.rateOverride = e.currentTarget.value === 'own' ? { rate: p.fx || null, date: today(), note: '' } : null; })}><option value="lib">Library {item.price.currency} rate</option><option value="own">Fixed rate on this quote</option></select></span>
            )}
          </label>
          {item.price.rateOverride && item.price.currency !== BASE_CURRENCY && <>
            <label class="field"><span>Fixed rate (NGN per {item.price.currency})</span><NumInput value={item.price.rateOverride.rate} onCommit={(v) => save('Fixed rate', (n) => { n.price.rateOverride = { ...n.price.rateOverride, rate: v }; })} /></label>
            <label class="field"><span>Rate date</span><input type="date" value={item.price.rateOverride.date || ''} onChange={(e) => save('Rate date', (n) => { n.price.rateOverride = { ...n.price.rateOverride, date: e.currentTarget.value }; })} /></label>
          </>}
          <label class="field"><span>Landed factor</span><NumInput value={item.price.landedFactor} aria-label="Landed factor" placeholder={isNum(p.landedFactor) ? `${p.landedFactor} (${p.lfSource})` : ''} onCommit={(v) => save('Landed factor', (n) => { n.price.landedFactor = v; })} /></label>
          <label class="field"><span>Markup %</span><NumInput value={item.price.markupPct} aria-label="Markup" placeholder={isNum(p.markupPct) ? `${p.markupPct} (${p.muSource})` : ''} onCommit={(v) => save('Markup', (n) => { n.price.markupPct = v; })} /></label>
          <div class="field"><span>Margin it gives</span><span class="small">{isNum(p.markupPct) ? `${marginFromMarkup(p.markupPct).toFixed(1)}% of sell` : ''}</span></div>
        </div>
        <div class="price-result" data-testid="price-result">
          {p.problems.length && !isNum(p.sell)
            ? <span class="warn">{p.problems.join('. ')}</span>
            : <>
              <span>Cost {formatMoney(p.cost, p.currency)} × {p.fx?.toLocaleString('en-NG')} ({rateNote}) × {p.landedFactor} = landed <b>{formatNGN(p.landed, { decimals: 2 })}</b></span>
              <span>Sell <b data-testid="sell">{formatNGN(p.sell)}</b> (markup {p.markupPct}%, margin {isNum(p.margin) ? (p.margin * 100).toFixed(1) : '?'}%{p.rounding ? `, rounded up to ${formatNGN(p.rounding)}` : ''})</span>
              {p.problems.length > 0 && <span class="warn">{p.problems.join('. ')}</span>}
            </>}
          {stale.length > 0 && <span class="warn"><span class="stale-dot" /> Stale: {stale.join('; ')}</span>}
        </div>
      </fieldset>
      <fieldset class="block"><legend>Supply</legend>
        <div class="grid3">
          <label class="field"><span>Supplier</span><TextInput value={item.supply.supplier} onCommit={(v) => save('Supplier', (n) => { n.supply.supplier = v.trim(); }, { history: true, reason: 'Supplier changed' })} /></label>
          <label class="field"><span>Quote reference</span><TextInput value={item.supply.quoteRef} onCommit={(v) => save('Quote reference', (n) => { n.supply.quoteRef = v.trim(); })} /></label>
          <label class="field"><span>Date priced</span><input type="date" aria-label="Date priced" value={item.supply.datePriced || ''} onChange={(e) => save('Date priced', (n) => { n.supply.datePriced = e.currentTarget.value; })} /></label>
          <label class="field"><span>Lead time (weeks)</span><NumInput value={item.supply.leadTimeWeeks} onCommit={(v) => save('Lead time', (n) => { n.supply.leadTimeWeeks = v; })} /></label>
          <label class="field"><span>Preferred part</span><select value={item.supply.preferred ? 'yes' : 'no'} onChange={(e) => save('Preferred', (n) => { n.supply.preferred = e.currentTarget.value === 'yes'; })}><option value="yes">Preferred</option><option value="no">Alternative</option></select></label>
          {!item.supply.preferred && <label class="field"><span>Alternative of (part number)</span><TextInput value={item.supply.alternativeOf} onCommit={(v) => save('Alternative of', (n) => { n.supply.alternativeOf = v.trim(); })} /></label>}
        </div>
      </fieldset>
      <fieldset class="block"><legend>Drawing and accessories</legend>
        <div class="row wrap">
          <label class="field"><span>Symbol</span><select value={item.symbolId || ''} onChange={(e) => save('Symbol', (n) => { n.symbolId = e.currentTarget.value; })}><option value="">(none)</option>{symList.map((s) => <option value={s.id}>{s.name}</option>)}</select></label>
          {linkedSym && <SymbolIcon sym={linkedSym} size={48} />}
        </div>
        <Accessories store={store} item={item} save={save} />
      </fieldset>
      <fieldset class="block"><legend>Price history (last 10)</legend>
        {!item.history?.length ? <p class="small muted">No price changes yet.</p> : (
          <table class="small"><thead><tr><th>When</th><th>Cost</th><th>Supplier</th><th>Why</th><th>By</th></tr></thead>
            <tbody>{item.history.slice(0, 10).map((h) => <tr><td>{h.at?.slice(0, 10)}</td><td>{isNum(h.cost) ? formatMoney(h.cost, h.currency) : 'no price'}</td><td>{h.supplier}</td><td>{h.reason}</td><td>{h.by}</td></tr>)}</tbody></table>
        )}
      </fieldset>
    </div>
  );
}

function Accessories({ store, item, save }) {
  const lib = store.lib;
  const [q, setQ] = useState('');
  const hits = q.trim().length >= 2 ? searchItems(lib, { q }).filter((i) => i.id !== item.id).slice(0, 8) : [];
  return (
    <div class="accessories">
      <span class="small">Accessories (added to a BOQ with this part)</span>
      {(item.accessories || []).map((a, i) => {
        const it = lib.items.get(a.itemId);
        return (
          <div class="row small">
            <span class="grow">{it ? `${it.manufacturer} ${it.partNumber}: ${it.description}` : <i class="warn">missing item</i>}</span>
            <NumInput class="narrow" value={a.qty} aria-label="Quantity" onCommit={(v) => save('Accessory quantity', (n) => { n.accessories[i].qty = v ?? 1; })} />
            <span>per</span>
            <NumInput class="narrow" value={a.per} aria-label="Per" onCommit={(v) => save('Accessory per', (n) => { n.accessories[i].per = v ?? 1; })} />
            <span>{item.unit}</span>
            <button class="small ghost" onClick={() => save('Remove accessory', (n) => { n.accessories.splice(i, 1); })}>Remove</button>
          </div>
        );
      })}
      <input type="search" placeholder="Add accessory: search part…" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      {hits.map((h) => <button class="chip" onClick={() => { save('Add accessory', (n) => { n.accessories = [...(n.accessories || []), { itemId: h.id, qty: 1, per: 1 }]; }); setQ(''); }}>{h.manufacturer} {h.partNumber}</button>)}
    </div>
  );
}

export { itemKey };
