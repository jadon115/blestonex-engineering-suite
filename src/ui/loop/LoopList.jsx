// The loop list (what each loop sheet needs on top of the I/O list) and the junction boxes.
import { useState } from 'preact/hooks';
import { commit, navigate } from '../state.js';
import { TextInput, confirmBox } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { ItemSelect } from '../panel/Panel.jsx';
import { runAllocate } from '../panel/PanelAlloc.jsx';
import { setLocked, unlock } from '../../panel/allocate.js';
import { ALARMS, jbsOf, newJunctionBox, removeJunctionBox, setJunctionBox, isNum } from '../../panel/model.js';

const editRow = (id, fn) => commit((p) => { const r = p.ioPoints.find((x) => x.id === id); if (r) fn(r, p); });
const editDetail = (id, fn) => editRow(id, (r) => { r.detail = { ...(r.detail || {}) }; fn(r.detail); });

export const STATUS = { ready: 'ready', problems: 'missing data', none: 'no loop sheet' };

/** Which number a new or changed loop is waiting on. */
export const issueText = (l) => (!l.facts ? '' : !l.last ? 'not issued' : l.changed ? `changed since ${l.last.code}` : `rev ${l.last.code}`);

export function LoopList({ project, panel, lib, loops }) {
  const [sel, setSel] = useState(new Set());
  const [box, setBox] = useState('');
  const boxes = jbsOf(project, panel.id);
  const count = (s) => loops.filter((l) => l.status === s).length;
  const picked = loops.filter((l) => sel.has(l.row.id));
  const toggle = (id) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setSel(n); };
  const route = () => {
    commit((p) => {
      let id = box;
      if (box === 'new') { const jb = newJunctionBox(p, panel.id, { location: picked[0]?.row.fieldLocation || '' }); p.assemblies.push(jb); id = jb.id; }
      for (const l of picked) setJunctionBox(p.ioPoints.find((r) => r.id === l.row.id), id);
    });
    setSel(new Set()); setBox('');
    runAllocate(panel.id, lib, { quiet: true });
  };
  const setBoxOf = (row, v) => { editRow(row.id, (r) => setJunctionBox(r, v)); runAllocate(panel.id, lib, { quiet: true }); };
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">Loop list</h2>
        <button onClick={() => navigate({ tab: 'panel', pstep: 'io' })}>Edit I/O list</button>
        <button onClick={() => navigate({ tab: 'panel', pstep: 'alloc' })}>Edit terminals and channels</button>
        <button class="primary" onClick={() => runAllocate(panel.id, lib)} data-testid="loop-allocate">Allocate</button>
      </div>
      <p class="small" data-testid="loop-counts"><b>{count('ready')} ready, {count('problems')} missing data{count('none') ? `, ${count('none')} with no loop sheet` : ''}</b></p>
      <p class="hint">Every loop comes from the I/O list, so nothing is typed twice. Add here only what the loop sheet needs on top. Everything in this table is optional.{panel.byOthers ? ` ${panel.tag} is by others: type its terminals and channels under "Edit terminals and channels".` : ''}</p>
      <div class="row wrap small">
        <label class="row"><input type="checkbox" checked={sel.size === loops.length} onChange={(e) => setSel(e.currentTarget.checked ? new Set(loops.map((l) => l.row.id)) : new Set())} aria-label="Select all loops" /> Select all</label>
        <span class="muted">{picked.length} selected</span>
        <select value={box} onChange={(e) => setBox(e.currentTarget.value)} aria-label="Send selected loops" data-testid="route-box">
          <option value="">straight to the panel</option>{boxes.map((j) => <option value={j.id}>through {j.tag} {j.name}</option>)}<option value="new">through a new junction box</option>
        </select>
        <button class="small" disabled={!picked.length} onClick={route} data-testid="route-apply">Send selected</button>
      </div>
      <div class="table-wrap">
        <table class="rowtable io-table loop-table" data-testid="loop-table">
          <thead><tr><th /><th>Loop</th><th>Status</th><th>Junction box</th>{ALARMS.map((k) => <th>{k}</th>)}<th>PLC tag</th><th>Make</th><th>Model</th><th>Issued</th></tr></thead>
          <tbody>{loops.map((l) => {
            const r = l.row, det = r.detail || {};
            return (
              <tr data-tag={r.tag}>
                <td><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.tag}`} /></td>
                <td><b>{r.tag || '(no tag)'}</b><div class="small muted">{r.description}{l.facts?.range ? `, ${l.facts.range}` : ''}</div></td>
                <td class="small"><span class={`tag loop-${l.status}`} data-testid="loop-status">{STATUS[l.status]}</span>
                  {l.status === 'none' && <div class="muted">{l.L.typ ? 'this typical has no drawing yet' : 'no typical for this signal'}</div>}
                  {l.errors.map((m) => <div class="err">{m}</div>)}{l.warnings.map((m) => <div class="warn">{m}</div>)}</td>
                <td><select value={r.jbId || ''} onChange={(e) => setBoxOf(r, e.currentTarget.value)} aria-label={`Junction box of ${r.tag}`}><option value="">(direct)</option>{boxes.map((j) => <option value={j.id}>{j.tag}</option>)}</select></td>
                {ALARMS.map((k) => <td><NumInput class="narrow" value={det.alarms?.[k]} onCommit={(v) => editDetail(r.id, (x) => { x.alarms = { ...(x.alarms || {}), [k]: v }; if (!isNum(v)) delete x.alarms[k]; })} aria-label={`${k} of ${r.tag}`} /></td>)}
                <td><TextInput value={det.plcTag || ''} onCommit={(v) => editDetail(r.id, (x) => { x.plcTag = v; })} aria-label={`PLC tag of ${r.tag}`} /></td>
                <td><TextInput value={det.make || ''} onCommit={(v) => editDetail(r.id, (x) => { x.make = v; })} aria-label={`Make of ${r.tag}`} /></td>
                <td><TextInput value={det.model || ''} onCommit={(v) => editDetail(r.id, (x) => { x.model = v; })} aria-label={`Model of ${r.tag}`} /></td>
                <td class="small nowrap">{issueText(l)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      <div class="row"><span class="grow" /><button class="primary" onClick={() => navigate({ lstep: 'sheets' })}>Next: loop sheets →</button></div>
    </>
  );
}

export function BoxesStep({ project, panel, lib, d }) {
  const boxes = d.boxes;
  const set = (id, fn) => commit((p) => { const j = p.assemblies.find((a) => a.id === id); if (j) fn(j); });
  // anything that moves box terminals is followed by Allocate, so the sheets never show the old numbers
  const setAndAllocate = (id, fn) => { set(id, fn); runAllocate(panel.id, lib, { quiet: true }); };
  const add = () => commit((p) => { p.assemblies.push(newJunctionBox(p, panel.id)); });
  const del = async (b) => {
    if (b.loops && !(await confirmBox({ title: 'Delete junction box', message: `Delete ${b.jb.tag}? Its ${b.loops} loop(s) then run straight to the panel. Ctrl+Z undoes it.`, okLabel: 'Delete', danger: true }))) return;
    commit((p) => removeJunctionBox(p, b.jb.id));
    if (b.loops) runAllocate(panel.id, lib, { quiet: true });
  };
  return (
    <>
      <div class="row wrap"><h2 class="grow">Junction boxes <span class="small muted">{boxes.length} box(es)</span></h2><button class="primary" onClick={add} data-testid="add-box">Add junction box</button></div>
      <p class="hint">Each instrument gets a short cable to the box, and its loop goes on in the box's shared cable to the panel. Choose the box of each loop in the Loop list. Cable types come from the panel's cable settings and can be changed per cable in Panel Designer, Allocation.</p>
      {boxes.map((b) => {
        const j = b.jb;
        return (
          <div class="card" data-testid="box-card" data-tag={j.tag}>
            <div class="row"><h3 class="grow">{j.tag} <span class="small muted">{b.loops} loop(s), {b.terminals.length} terminal(s) with spares</span></h3><button class="danger ghost" onClick={() => del(b)}>Delete</button></div>
            <div class="grid4">
              <label class="field"><span>Tag</span><TextInput value={j.tag} onCommit={(v) => set(j.id, (x) => { x.tag = v; })} aria-label="Box tag" /></label>
              <label class="field"><span>Name</span><TextInput value={j.name} onCommit={(v) => set(j.id, (x) => { x.name = v; })} aria-label="Box name" /></label>
              <label class="field"><span>Where it stands</span><TextInput value={j.location} onCommit={(v) => set(j.id, (x) => { x.location = v; })} aria-label="Box location" /></label>
              <label class="field"><span>Terminal strip and first terminal</span><div class="row"><TextInput class="narrow" value={j.strip} onCommit={(v) => set(j.id, (x) => { x.strip = v; })} aria-label="Box strip" /><NumInput class="narrow" value={j.start} onCommit={(v) => setAndAllocate(j.id, (x) => { x.start = Math.max(1, Math.floor(v ?? 1)); })} aria-label="Box first terminal" /></div></label>
              <label class="field"><span>Terminals that fit (empty = not checked)</span><NumInput value={j.maxTerminals} onCommit={(v) => set(j.id, (x) => { x.maxTerminals = v; })} aria-label="Terminals that fit" /></label>
              <label class="field"><span>Box, catalogue item</span><ItemSelect lib={lib} project={project} categories={['enclosure', 'misc']} value={j.itemId} onChange={(v) => set(j.id, (x) => { x.itemId = v; })} label="Box item" /></label>
              <label class="field"><span>Terminal, catalogue item</span><ItemSelect lib={lib} project={project} categories={['terminal']} value={j.terminalItemId} onChange={(v) => set(j.id, (x) => { x.terminalItemId = v; })} label="Box terminal item" /></label>
              <label class="row small"><input type="checkbox" checked={j.screens} onChange={(e) => { const on = e.currentTarget.checked; setAndAllocate(j.id, (x) => { x.screens = on; }); }} /> One terminal per loop for the cable screen</label>
            </div>
            {b.loops > 0 && <div class="table-wrap"><table class="rowtable small" data-testid="box-terminals">
              <thead><tr><th>Terminal</th><th>Purpose</th><th>From instrument</th><th>To panel</th><th>First terminal</th></tr></thead>
              <tbody>{b.terminals.map((t, i) => {
                const row = t.rowId && b.terminals[i - 1]?.rowId !== t.rowId ? project.ioPoints.find((r) => r.id === t.rowId) : null;
                return (
                  <tr class={t.rowId ? '' : 'muted'}><td>{j.strip}:{t.number}</td><td>{t.purpose}</td><td>{t.field ? `${t.field.cable} ${t.field.colour}` : ''}</td><td>{t.panel ? `${t.panel.cable} ${t.panel.colour}, ${t.panel.to}` : ''}</td>
                    <td>{row && <div class="row"><NumInput class="narrow" value={row.alloc?.jt1} onCommit={(v) => { editRow(row.id, (r) => (isNum(v) ? setLocked(r, 'jb', { jt1: v }) : unlock(r, 'jb'))); runAllocate(panel.id, lib, { quiet: true }); }} aria-label={`First box terminal of ${row.tag}`} />
                      {row.locks?.jb && <button class="lock on" title="Set by hand: kept when you allocate again. Click to release." onClick={() => editRow(row.id, (r) => unlock(r, 'jb'))} aria-label={`Unlock box terminals of ${row.tag}`}>🔒</button>}</div>}</td></tr>
                );
              })}</tbody></table></div>}
          </div>
        );
      })}
      {!boxes.length && <div class="card"><p>No junction box yet. Loops without one run straight to the panel.</p></div>}
    </>
  );
}
