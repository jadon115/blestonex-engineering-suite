// Allocation: barrier tags, terminals, receiver channels and cable pairs. Hand edits lock a field.
import { commit, toast } from '../state.js';
import { TextInput } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { usePanel, goStep, ItemSelect } from './Panel.jsx';
import { allocatePanel, setLocked, unlock, needsOf } from '../../panel/allocate.js';
import { createCable, coreColoursFor, cablesOf, jbsOf, isNum } from '../../panel/model.js';

function editRow(id, fn) { commit((p) => { const r = p.ioPoints.find((x) => x.id === id); if (r) fn(r, p); }); }

/** quiet: speak only when something is wrong (used after an edit that needs allocating again). */
export function runAllocate(panelId, lib, { quiet = false } = {}) {
  let rep;
  commit((p) => { rep = allocatePanel(p, panelId, lib); });
  const parts = [];
  if (rep.created.length) parts.push(`made cable(s) ${rep.created.join(', ')}`);
  if (rep.errors.length) toast(`Allocated with ${rep.errors.length} problem(s):\n${rep.errors.slice(0, 4).join('\n')}`, 'error', 9000);
  else if (!quiet || rep.warnings.length) toast(`Allocated${parts.length ? `: ${parts.join('; ')}` : ''}${rep.warnings.length ? `\n${rep.warnings.join('\n')}` : ''}`, rep.warnings.length ? 'warn' : 'ok');
  return rep;
}

export function AllocStep() {
  const { project, panel, lib, d } = usePanel();
  const cables = cablesOf(project, panel.id).filter((c) => !c.spurFor); // junction box cables follow their instrument
  const boxes = jbsOf(project, panel.id);
  const rxs = panel.receivers || [];
  const anyLocked = d.loops.some((L) => Object.keys(L.row.locks || {}).length);
  const Lock = ({ row, field }) => (row.locks?.[field]
    ? <button class="lock on" title="Set by hand: kept when you allocate again. Click to release." onClick={() => editRow(row.id, (r) => unlock(r, field))} aria-label={`Unlock ${field} of ${row.tag}`}>🔒</button>
    : <span class="lock" title="Allocated automatically" />);
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">Allocation</h2>
        {anyLocked && <button onClick={() => commit((p) => { for (const r of p.ioPoints) if (r.assemblyId === panel.id) unlock(r); })}>Release all hand edits</button>}
        <button class="primary" onClick={() => runAllocate(panel.id, lib)} data-testid="allocate">Allocate</button>
      </div>
      <p class="hint">Allocate fills, in I/O-list order: the next free barrier tag, the next free terminals on the signal's strip, the next free channel of the right kind, and a pair in a cable to the same field location. Change any cell by hand and it is locked (🔒): allocating again keeps it and moves only the other rows.</p>
      {panel.byOthers && <div class="warnbox small">{panel.tag} is by others: type its barrier, terminal and channel numbers from the client's drawing. Allocate only makes the field cables and junction box terminals.</div>}
      <Problems d={d} />
      <div class="table-wrap">
        <table class="rowtable alloc-table" data-testid="alloc-table">
          <thead><tr><th>Tag</th><th>Barrier</th><th>Terminals</th><th>Receiver</th><th>Channel</th><th>Cable</th><th>Pair</th></tr></thead>
          <tbody>{d.loops.map((L) => {
            const r = L.row, a = r.alloc || {}, need = needsOf(L.typ);
            const cab = cables.find((c) => c.id === a.cableId);
            const pairs = cab ? Math.floor((Number(cab.cores) || 0) / 2) : 0;
            return (
              <tr data-tag={r.tag}>
                <td><b>{r.tag}</b><div class="small muted">{L.typ ? L.typ.name.split(',')[0] : 'no typical'}{r.jbId ? ` · via ${boxes.find((j) => j.id === r.jbId)?.tag || '?'}` : ''}</div></td>
                <td>{need.barrier ? <div class="row"><TextInput class="narrow" value={a.barrier || ''} onCommit={(v) => editRow(r.id, (x) => setLocked(x, 'barrier', { barrier: v }))} aria-label={`Barrier of ${r.tag}`} /><Lock row={r} field="barrier" /></div> : <span class="muted">-</span>}</td>
                <td>{need.terminals ? <div class="row nowrap">
                  <TextInput class="narrow" value={a.strip || ''} onCommit={(v) => editRow(r.id, (x) => setLocked(x, 'terminals', { strip: v, t1: x.alloc?.t1 }))} aria-label={`Strip of ${r.tag}`} />
                  <span>:</span>
                  <NumInput class="narrow" value={a.t1} onCommit={(v) => editRow(r.id, (x) => setLocked(x, 'terminals', { strip: x.alloc?.strip, t1: v }))} aria-label={`First terminal of ${r.tag}`} />
                  <span class="small muted">{isNum(a.t1) && need.terminals > 1 ? `to ${a.t1 + need.terminals - 1}` : ''}</span><Lock row={r} field="terminals" /></div> : <span class="muted">-</span>}</td>
                <td>{need.receiver ? <select value={a.receiverId || ''} onChange={(e) => editRow(r.id, (x) => setLocked(x, 'receiver', { receiverId: e.currentTarget.value, channel: x.alloc?.channel }))} aria-label={`Receiver of ${r.tag}`}>
                  <option value="">(none)</option>{rxs.map((rx) => <option value={rx.id}>{rx.tag} {rx.name}</option>)}</select> : <span class="muted">-</span>}</td>
                <td>{need.receiver ? <div class="row"><NumInput class="narrow" value={a.channel} onCommit={(v) => editRow(r.id, (x) => setLocked(x, 'receiver', { receiverId: x.alloc?.receiverId, channel: v }))} aria-label={`Channel of ${r.tag}`} /><Lock row={r} field="receiver" /></div> : <span class="muted">-</span>}</td>
                <td>{need.cable ? <select value={a.cableId || ''} onChange={(e) => editRow(r.id, (x, p) => { const c = p.cables.find((k) => k.id === e.currentTarget.value); if (c) { c.auto = false; const jb = p.assemblies.find((j) => j.id === x.jbId); if (jb && !c.jbId && !p.ioPoints.some((o) => o.id !== x.id && o.alloc?.cableId === c.id)) { c.jbId = jb.id; c.to = jb.tag; } } setLocked(x, 'cable', { cableId: e.currentTarget.value, pair: 0 }); })} aria-label={`Cable of ${r.tag}`}>
                  <option value="">(none)</option>{cables.map((c) => <option value={c.id}>{c.tag} {c.type} → {c.to}</option>)}</select> : <span class="muted">-</span>}</td>
                <td>{need.cable && cab ? <div class="row"><select value={a.pair ?? 0} onChange={(e) => editRow(r.id, (x, p) => { const c = p.cables.find((k) => k.id === x.alloc?.cableId); if (c) c.auto = false; setLocked(x, 'cable', { cableId: x.alloc?.cableId, pair: Number(e.currentTarget.value) }); })} aria-label={`Pair of ${r.tag}`}>
                  {Array.from({ length: pairs }, (_, i) => <option value={i}>{i + 1}: {cab.coreColours?.[2 * i]}/{cab.coreColours?.[2 * i + 1]}</option>)}</select><Lock row={r} field="cable" /></div> : null}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <Cables panel={panel} project={project} lib={lib} d={d} />
      <div class="row"><span class="grow" /><button class="primary" onClick={() => goStep('sheets')}>Next: sheets →</button></div>
    </>
  );
}

export function Problems({ d, max = 12 }) {
  if (!d.errors.length && !d.warnings.length) return <div class="okbox small" data-testid="panel-ok">No problems found.</div>;
  return (
    <>
      {d.errors.length > 0 && <div class="errorbox small" data-testid="panel-errors"><b>{d.errors.length} problem(s) block issuing</b><ul>{d.errors.slice(0, max).map((e) => <li>{e}</li>)}{d.errors.length > max && <li>… and {d.errors.length - max} more</li>}</ul></div>}
      {d.warnings.length > 0 && <div class="warnbox small" data-testid="panel-warnings"><b>{d.warnings.length} warning(s), printed on the issue</b><ul>{d.warnings.slice(0, max).map((e) => <li>{e}</li>)}{d.warnings.length > max && <li>… and {d.warnings.length - max} more</li>}</ul></div>}
    </>
  );
}

function Cables({ panel, project, lib, d }) {
  const set = (id, fn) => commit((p) => { const c = p.cables.find((x) => x.id === id); if (c) { fn(c); c.auto = false; } });
  const add = () => {
    const taken = new Set(cablesOf(project, panel.id).map((c) => c.tag));
    let n = Number(panel.cableStart) || 1; while (taken.has(`${panel.cablePrefix || '-W'}${n}`)) n++;
    const spec = panel.multiCable || {};
    commit((p) => { p.cables.push(createCable({ assemblyId: panel.id, tag: `${panel.cablePrefix || '-W'}${n}`, type: spec.type, cores: spec.cores, mm2: spec.mm2, coreColours: coreColoursFor(spec.cores), from: panel.tag, itemId: spec.itemId || '' })); });
  };
  const use = new Map(d.cables.map((c) => [c.cable.id, c]));
  return (
    <div class="card">
      <div class="row"><h3 class="grow">Cables</h3><button class="small" onClick={add}>Add cable</button></div>
      <p class="hint">Cables made by Allocate are re-made each time until you edit them; an edited cable (length, type…) is kept.</p>
      <div class="table-wrap">
        <table class="rowtable" data-testid="cable-table">
          <thead><tr><th>Tag</th><th>Type</th><th>Cores</th><th>mm²</th><th>From</th><th>To</th><th>Length m</th><th>Gland</th><th>Catalogue item</th><th>Pairs used</th><th /></tr></thead>
          <tbody>{cablesOf(project, panel.id).map((c) => {
            const u = use.get(c.id);
            return (
              <tr data-tag={c.tag}>
                <td><TextInput class="narrow" value={c.tag} onCommit={(v) => set(c.id, (x) => { x.tag = v; })} aria-label="Cable tag" />{c.auto && <span class="tag" title="Made by Allocate">auto</span>}</td>
                <td><TextInput value={c.type} onCommit={(v) => set(c.id, (x) => { x.type = v; })} aria-label="Cable type" /></td>
                <td><NumInput class="narrow" value={c.cores} onCommit={(v) => set(c.id, (x) => { x.cores = Math.max(2, Math.floor(v ?? 2)); x.coreColours = coreColoursFor(x.cores); })} aria-label="Cores" /></td>
                <td><NumInput class="narrow" value={c.mm2} onCommit={(v) => set(c.id, (x) => { x.mm2 = v; })} aria-label="Core size" /></td>
                <td>{c.spurFor ? u?.cable.from : <TextInput class="narrow" value={c.from} onCommit={(v) => set(c.id, (x) => { x.from = v; })} aria-label="From" />}</td>
                <td>{c.spurFor || c.jbId ? u?.cable.to : <TextInput value={c.to} onCommit={(v) => set(c.id, (x) => { x.to = v; })} aria-label="To" />}</td>
                <td><NumInput class="narrow" value={c.lengthM} onCommit={(v) => set(c.id, (x) => { x.lengthM = v; })} aria-label={`Length of ${c.tag}`} /></td>
                <td><TextInput class="narrow" value={c.gland} onCommit={(v) => set(c.id, (x) => { x.gland = v; })} aria-label="Gland" /></td>
                <td><ItemSelect lib={lib} project={project} categories={['cable']} value={c.itemId} onChange={(v) => set(c.id, (x) => { x.itemId = v; })} /></td>
                <td class="small">{u ? u.pairs.map((p) => `${p.colours.join('/')} ${p.rowTag}`).join(', ') : ''}{u ? <div class="muted">{u.spareCores} spare core(s)</div> : null}</td>
                <td>{!u?.pairs.length && <button class="icon small" title="Delete unused cable" onClick={() => commit((p) => { p.cables = p.cables.filter((x) => x.id !== c.id); })}>×</button>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}
