// Project details, branding (issuing party), symbol standard and the parts list priced from the library.
import { useMemo, useState } from 'preact/hooks';
import { useApp, commit, navigate, toast } from './state.js';
import { useLib, today } from './libstate.js';
import { TextInput, Modal } from './common.jsx';
import { searchItems, priceOf } from '../library/model.js';
import { formatNGN, isNum } from '../library/pricing.js';
import { STANDARDS } from '../library/symbols.js';
import { addPartLine, partsTotals, refreshDiff, applyRefresh } from '../library/projectUse.js';
import { toCSV } from '../library/tables.js';
import { downloadBytes } from '../storage/besfile.js';
import { Money, NumInput } from './library/bits.jsx';

const sameParty = (a, b) => JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 });

export function ProjectSettings() {
  const project = useApp((s) => s.project);
  const store = useLib();
  const meta = (k) => (v) => commit((p) => { p.meta[k] = v; });
  const libParties = store ? [...store.lib.parties.values()] : [];
  const party = project.parties.find((p) => p.id === project.meta.issuingPartyId);
  const libCopy = party ? libParties.find((p) => p.id === party.id) : null;
  const choose = (id) => {
    const src = project.parties.find((p) => p.id === id) || libParties.find((p) => p.id === id);
    if (!src) return;
    commit((p) => {
      if (!p.parties.some((x) => x.id === id)) p.parties.push(structuredClone(src));
      p.meta.issuingPartyId = id;
    });
  };
  const updateCopy = () => {
    commit((p) => { const i = p.parties.findIndex((x) => x.id === libCopy.id); p.parties[i] = structuredClone(libCopy); });
    toast(`This project now uses the library's "${libCopy.name}" profile. Drawings already issued are not changed.`, 'ok');
  };
  const allParties = [...project.parties, ...libParties.filter((l) => !project.parties.some((p) => p.id === l.id))];

  return (
    <div class="page">
      <h2>Project</h2>
      <section class="card">
        <div class="grid3">
          <label class="field"><span>Project number</span><TextInput value={project.meta.number} onCommit={meta('number')} /></label>
          <label class="field"><span>Project name</span><TextInput value={project.meta.name} onCommit={meta('name')} /></label>
          <label class="field"><span>Client ("Updated for" on the as-built)</span><TextInput value={project.meta.client} onCommit={meta('client')} /></label>
          <label class="field"><span>Site</span><TextInput value={project.meta.site} onCommit={meta('site')} /></label>
          <label class="field"><span>Your initials (marked by)</span><TextInput value={project.meta.markedBy} onCommit={meta('markedBy')} /></label>
          <label class="field"><span>Symbol standard</span>
            <select value={project.settings.symbolStandard || 'iec'} onChange={(e) => { const v = e.currentTarget.value; commit((p) => { p.settings.symbolStandard = v; }); }} data-testid="symbol-standard">
              {STANDARDS.map((s) => <option value={s.id}>{s.name}</option>)}
            </select><small class="hint">For new symbols you stamp. Symbols already placed keep their look.</small></label>
        </div>
      </section>
      <section class="card">
        <div class="row"><h3 class="grow">Issuing party (branding on this project)</h3><button class="small" onClick={() => navigate({ screen: 'library', libSection: 'branding' })}>Edit profiles in Library</button></div>
        <p class="small muted">The company whose logo and details appear on the side panel and on re-branded pages. This project keeps its own copy of the profile, so editing a profile in the Library never changes this project until you update its copy here.</p>
        <div class="row wrap" data-testid="party-picker">
          {allParties.map((p) => (
            <button class={`partycard ${project.meta.issuingPartyId === p.id ? 'on' : ''}`} onClick={() => choose(p.id)}>
              <span class="swatch" style={{ background: p.colours?.primary }} /><span class="swatch" style={{ background: p.colours?.accent || p.colours?.primary }} />
              <b>{p.name}</b><small>{p.website || p.regLine}</small>
            </button>
          ))}
        </div>
        {party && libCopy && !sameParty(party, libCopy) && (
          <p class="warnbox">The Library's "{libCopy.name}" profile differs from this project's copy. <button class="small" onClick={updateCopy} data-testid="update-party-copy">Use the Library version</button></p>
        )}
      </section>
      {store && <PartsList project={project} store={store} />}
    </div>
  );
}

function PartsList({ project, store }) {
  const lib = store.lib;
  const [q, setQ] = useState('');
  const [refresh, setRefresh] = useState(null);
  const results = useMemo(() => (q.trim().length >= 2 ? searchItems(lib, { q }).slice(0, 12) : []), [q, store.version]);
  const tot = partsTotals(project);
  const add = (item) => {
    commit((p) => { addPartLine(p, item, lib, 1); });
    setQ('');
    const pr = priceOf(item, lib);
    if (!isNum(pr.sell)) toast(`${item.partNumber} has no sell price yet: ${pr.problems.join('; ')}`, 'error');
  };
  const setLine = (id, patch) => commit((p) => { const l = p.boqLines.find((x) => x.id === id); Object.assign(l, patch); });
  const remove = (id) => commit((p) => {
    const gone = p.boqLines.find((x) => x.id === id)?.itemId;
    p.boqLines = p.boqLines.filter((x) => x.id !== id);
    // only this part's copy may go: the panels' and boards' BOQs use the other copies
    const used = JSON.stringify([p.boqLines, p.assemblies, p.feeders, p.cables, p.sld]).includes(gone);
    if (!used) p.catalogue = p.catalogue.filter((c) => c.id !== gone);
  });
  const exportCSV = () => {
    const rows = [['Manufacturer', 'Part number', 'Description', 'Qty', 'Unit', 'Unit sell NGN', 'Extended NGN', 'Cost', 'Currency', 'Rate used', 'Rate date', 'Priced on', 'Note']];
    for (const l of tot.lines) rows.push([l.snap?.manufacturer, l.snap?.partNumber, l.snap?.description, l.qty, l.snap?.unit, l.unit ?? '', l.ext ?? '', l.snap?.price?.cost ?? '', l.snap?.price?.currency, l.snap?.price?.fx ?? '', l.snap?.price?.fxDate || '', l.snap?.snappedAt?.slice(0, 10), l.note]);
    rows.push(['', '', 'Total', '', '', '', tot.total]);
    downloadBytes(new TextEncoder().encode(toCSV(rows)), `${project.meta.number || 'project'}-parts-${today()}.csv`, 'text/csv');
  };
  return (
    <section class="card" data-testid="parts-list">
      <div class="row"><h3 class="grow">Parts list</h3>
        <button class="small" disabled={!project.catalogue.length} onClick={() => setRefresh(refreshDiff(project, lib))} data-testid="refresh-prices">Check library for new prices…</button>
        <button class="small" disabled={!tot.lines.length} onClick={exportCSV}>Export CSV</button></div>
      <p class="small muted">Prices are copied into the project when you add a part, so the .bes file opens with the same prices anywhere. Later library changes reach this project only when you refresh.</p>
      <div class="addpart">
        <input type="search" placeholder="Add a part: type part number or words…" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Add part from library" />
        {results.length > 0 && <ul class="dropdown">{results.map((it) => { const pr = priceOf(it, lib); return <li><button onClick={() => add(it)}><b>{it.partNumber}</b> <span class="muted">{it.manufacturer}</span> {it.description?.slice(0, 70)} <span class="grow" /><Money v={pr.sell} /></button></li>; })}</ul>}
      </div>
      {tot.lines.length > 0 && (
        <table class="parts" data-testid="parts-table"><thead><tr><th>Part</th><th>Description</th><th>Qty</th><th>Unit sell</th><th>Extended</th><th>Note</th><th /></tr></thead>
          <tbody>{tot.lines.map((l) => <tr>
            <td><b>{l.snap?.partNumber}</b><br /><small class="muted">{l.snap?.manufacturer}</small></td>
            <td class="small">{l.snap?.description}</td>
            <td><NumInput class="narrow" value={l.qty} onCommit={(v) => setLine(l.id, { qty: v ?? 0 })} aria-label="Quantity" /></td>
            <td class="num"><Money v={l.unit} /></td>
            <td class="num"><Money v={l.ext} unpriced="" /></td>
            <td><TextInput value={l.note} onCommit={(v) => setLine(l.id, { note: v })} /></td>
            <td><button class="icon small" title="Remove" onClick={() => remove(l.id)}>×</button></td>
          </tr>)}</tbody>
          <tfoot><tr><td colSpan={4}><b>Total</b>{tot.missing > 0 && <span class="warn small"> ({tot.missing} line(s) unpriced, not in total)</span>}</td><td class="num" data-testid="parts-total"><b>{formatNGN(tot.total)}</b></td><td colSpan={2} /></tr></tfoot>
        </table>
      )}
      {refresh && <RefreshDialog rows={refresh} lib={lib} onClose={() => setRefresh(null)} />}
    </section>
  );
}

function RefreshDialog({ rows, lib, onClose }) {
  const changed = rows.filter((r) => r.status === 'changed');
  const [sel, setSel] = useState(new Set(changed.map((r) => r.id)));
  const toggle = (id) => { const s = new Set(sel); if (s.has(id)) s.delete(id); else s.add(id); setSel(s); };
  const apply = () => { commit((p) => applyRefresh(p, lib, [...sel])); toast(`Updated ${sel.size} price(s) from the library`, 'ok'); onClose(); };
  return (
    <Modal wide title="Library prices for this project" onClose={onClose} actions={<><button onClick={onClose}>Close</button>{changed.length > 0 && <button class="primary" disabled={!sel.size} onClick={apply} data-testid="apply-refresh">Update {sel.size} price(s)</button>}</>}>
      {!rows.length ? <p data-testid="refresh-none">Every part in this project has the same price as in the library.</p> : (
        <table data-testid="refresh-table"><thead><tr><th /><th>Part</th><th>Project price</th><th>Library price now</th><th>Rate</th></tr></thead>
          <tbody>{rows.map((r) => <tr>
            <td>{r.status === 'changed' && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}</td>
            <td><b>{r.partNumber}</b>{r.status === 'missing' && <small class="warn"> not in this library (keeps the project price)</small>}</td>
            <td class="num"><Money v={r.before} /></td><td class="num">{r.status === 'missing' ? '' : <Money v={r.after} />}</td>
            <td class="small">{r.status === 'changed' && r.beforeFx !== r.afterFx ? `${r.beforeFx ?? '?'} → ${r.afterFx ?? '?'}` : ''}</td>
          </tr>)}</tbody></table>
      )}
    </Modal>
  );
}
