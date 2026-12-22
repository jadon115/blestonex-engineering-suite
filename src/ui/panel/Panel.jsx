// Panel Designer: panels -> I/O list -> typicals -> allocation -> sheets -> BOQ -> issue.
// Everything shown here is derived from the project's rows each render (derivePanel), never stored.
import { useMemo } from 'preact/hooks';
import { app, useApp, commit, navigate, setUi, toast } from '../state.js';
import { useLib } from '../libstate.js';
import { derivePanel } from '../../panel/derive.js';
import { panelsOf, createPanel, rowsOf, createReceiver, RECEIVER_KINDS, SIGNALS } from '../../panel/model.js';
import { TextInput, confirmBox } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { IoStep, TypicalsStep } from './PanelIo.jsx';
import { AllocStep } from './PanelAlloc.jsx';
import { SheetsStep, BoqStep, PanelIssueStep } from './PanelOut.jsx';

export const PANEL_STEPS = [
  { id: 'panels', label: 'Panels' },
  { id: 'io', label: 'I/O list' },
  { id: 'typicals', label: 'Typicals' },
  { id: 'alloc', label: 'Allocation' },
  { id: 'sheets', label: 'Sheets' },
  { id: 'boq', label: 'BOQ' },
  { id: 'pissue', label: 'Issue' },
];

/** The open project's current panel, the library and the derived panel. */
export function usePanel() {
  const project = useApp((s) => s.project);
  const panelId = useApp((s) => s.ui.panelId);
  const store = useLib();
  const panels = panelsOf(project);
  const panel = panels.find((p) => p.id === panelId) || panels[0] || null;
  const lib = store?.lib || null;
  const d = useMemo(() => (panel ? derivePanel(project, panel.id, lib) : null), [project, panel?.id, store?.version, lib]);
  return { project, panels, panel, store, lib, d };
}

/** Change the current panel (draft callback gets the panel object of the draft). */
export function updatePanel(panelId, fn) {
  commit((p) => { const pn = p.assemblies.find((a) => a.id === panelId); if (pn) fn(pn, p); });
}

export function PanelDesigner() {
  const route = useApp((s) => s.route);
  const step = route.pstep || 'panels';
  const { panels, panel, store } = usePanel();
  if (!store) return <div class="page"><p>Loading library…</p></div>;
  const needsPanel = step !== 'panels';
  return (
    <div class="page panel-page" data-testid={`panel-step-${step}`}>
      {panels.length > 0 && step !== 'panels' && <PanelPicker panels={panels} panel={panel} />}
      {needsPanel && !panel ? <div class="empty-state"><p>No panel yet.</p><button class="primary" onClick={() => navigate({ pstep: 'panels' })}>Add a panel</button></div>
        : step === 'panels' ? <PanelsStep />
          : step === 'io' ? <IoStep />
            : step === 'typicals' ? <TypicalsStep />
              : step === 'alloc' ? <AllocStep />
                : step === 'sheets' ? <SheetsStep />
                  : step === 'boq' ? <BoqStep />
                    : <PanelIssueStep />}
    </div>
  );
}

export function PanelPicker({ panels, panel }) {
  if (panels.length < 2) return <p class="small muted panel-current">Panel <b>{panel.tag}</b> {panel.name}</p>;
  return (
    <label class="row small panel-current">Panel
      <select value={panel.id} onChange={(e) => setUi({ panelId: e.currentTarget.value })} aria-label="Current panel">
        {panels.map((p) => <option value={p.id}>{p.tag} {p.name}</option>)}
      </select>
    </label>
  );
}

/** <select> of catalogue items in some categories (the library can be large: capped and sorted). */
export function ItemSelect({ lib, project, categories, value, onChange, label = 'Catalogue item', ...rest }) {
  const items = [];
  if (lib) for (const it of lib.items.values()) if (!categories || categories.includes(it.category)) items.push(it);
  for (const s of project?.catalogue || []) if (!items.some((i) => i.id === s.id) && (!categories || categories.includes(s.category))) items.push(s);
  items.sort((a, b) => `${a.manufacturer} ${a.partNumber}`.localeCompare(`${b.manufacturer} ${b.partNumber}`));
  const shown = items.slice(0, 600);
  if (value && !shown.some((i) => i.id === value)) { const v = items.find((i) => i.id === value); if (v) shown.unshift(v); }
  return (
    <select value={value || ''} onChange={(e) => onChange(e.currentTarget.value)} aria-label={label} {...rest}>
      <option value="">(none)</option>
      {value && !items.some((i) => i.id === value) && <option value={value}>(item not found)</option>}
      {shown.map((i) => <option value={i.id}>{i.manufacturer} {i.partNumber} {i.description ? `– ${i.description.slice(0, 60)}` : ''}</option>)}
    </select>
  );
}

function PanelsStep() {
  const { project, panels, panel, lib } = usePanel();
  const add = () => {
    const taken = new Set(panels.map((p) => p.tag));
    let n = panels.length + 1; while (taken.has(`+CP${n}`)) n++;
    const pn = createPanel({ tag: `+CP${n}`, name: '' });
    commit((p) => { p.assemblies.push(pn); });
    setUi({ panelId: pn.id });
  };
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">Panels</h2>
        <button class="primary" onClick={add} data-testid="add-panel">Add panel</button>
      </div>
      {!panels.length && <div class="card"><p>Panel Designer turns an I/O list into schematic sheets, a terminal plan, a cable schedule, a wire list and a priced BOQ.</p><ol class="small"><li>Add a panel and its PLC card or analyser.</li><li>Enter or import the I/O list.</li><li>Check the typical for each signal, then Allocate.</li><li>Check the sheets, then issue a branded PDF.</li></ol><p class="small muted">Drawn so far: 4-20 mA inputs, through an RN221N barrier or straight to the PLC card. Other signals are listed but not drawn yet.</p></div>}
      {panels.length > 0 && (
        <div class="panel-cards">
          {panels.map((p) => (
            <button class={`card listbtn ${p.id === panel?.id ? 'on' : ''}`} onClick={() => setUi({ panelId: p.id })} data-testid="panel-card">
              <b>{p.tag} {p.name}</b>
              <small class="muted">{rowsOf(project, p.id).length} I/O row(s) · {(p.receivers || []).length} receiver(s){p.issues?.length ? ` · issued rev ${p.issues.at(-1).code}` : ''}</small>
            </button>
          ))}
        </div>
      )}
      {panel && <PanelEditor key={panel.id} panel={panel} project={project} lib={lib} />}
    </>
  );
}

function PanelEditor({ panel, project, lib }) {
  const set = (label, fn) => updatePanel(panel.id, fn);
  const del = async () => {
    const n = rowsOf(project, panel.id).length;
    if (!(await confirmBox({ title: 'Delete panel', message: `Delete panel ${panel.tag} with its ${n} I/O row(s) and its cables? Ctrl+Z undoes it.`, okLabel: 'Delete', danger: true }))) return;
    commit((p) => {
      p.assemblies = p.assemblies.filter((a) => a.id !== panel.id && !(a.type === 'jb' && a.assemblyId === panel.id));
      p.ioPoints = p.ioPoints.filter((r) => r.assemblyId !== panel.id);
      p.cables = p.cables.filter((c) => c.assemblyId !== panel.id);
    });
    setUi({ panelId: null });
  };
  const F = ({ label, k, hint, ...rest }) => <label class="field"><span>{label}</span><TextInput value={panel[k]} onCommit={(v) => set(label, (pn) => { pn[k] = v; })} {...rest} />{hint && <small class="hint">{hint}</small>}</label>;
  return (
    <div class="card panel-editor" data-testid="panel-editor">
      <div class="row"><h3 class="grow">Panel {panel.tag}</h3><button class="danger ghost" onClick={del}>Delete panel</button></div>
      <label class="row small"><input type="checkbox" checked={!!panel.byOthers} onChange={(e) => { const on = e.currentTarget.checked; set('By others', (pn) => { pn.byOthers = on; }); }} data-testid="panel-by-others" /> Existing panel by others: type its terminals and channels from the client's drawing. BES draws loop sheets for it, but no schematics, and leaves the panel itself out of the BOQ.</label>
      <div class="grid4">
        {F({ label: "Location tag (+)", k: "tag", 'data-testid': "panel-tag" })}
        {F({ label: "Structure on sheets (=)", k: "structure", hint: "Printed as =STRUCTURE/sheet.column" })}
        {F({ label: "Name", k: "name", 'data-testid': "panel-name" })}
        {F({ label: "Where it stands", k: "location" })}
        {F({ label: "Drawing number", k: "docNumber", placeholder: [project.meta.number, panel.tag.replace(/^\+/, ''), 'E'].filter(Boolean).join('-') })}
        {F({ label: "Control voltage", k: "controlVoltage" })}
        {F({ label: "Supply potential +", k: "pos24" })}
        {F({ label: "Supply potential -", k: "pos0" })}
      </div>
      <div class="grid4">
        <label class="field"><span>Enclosure</span><ItemSelect lib={lib} project={project} categories={['enclosure']} value={panel.enclosureItemId} onChange={(v) => set('Enclosure', (pn) => { pn.enclosureItemId = v; })} /></label>
        <label class="field"><span>Terminal block for the typicals</span><ItemSelect lib={lib} project={project} categories={['terminal']} value={panel.terminalItemId} onChange={(v) => set('Terminal item', (pn) => { pn.terminalItemId = v; })} /></label>
        <label class="field"><span>Fused terminal block for the typicals</span><ItemSelect lib={lib} project={project} categories={['terminal']} value={panel.fuseTerminalItemId} onChange={(v) => set('Fused terminal item', (pn) => { pn.fuseTerminalItemId = v; })} label="Fused terminal block" /></label>
        <label class="field"><span>Spare terminals and channels %</span><NumInput value={panel.sparePct} onCommit={(v) => set('Spare', (pn) => { pn.sparePct = v ?? 0; })} /></label>
        <label class="field"><span>Barrier tags</span><div class="row"><TextInput class="narrow" value={panel.barrierPrefix} onCommit={(v) => set('Barrier prefix', (pn) => { pn.barrierPrefix = v; })} aria-label="Barrier prefix" /><span class="small muted">from</span><NumInput class="narrow" value={panel.barrierStart} onCommit={(v) => set('Barrier start', (pn) => { pn.barrierStart = v ?? 1; })} aria-label="First barrier number" /></div></label>
      </div>

      <h4>Terminal strips per signal type</h4>
      <div class="grid4">
        {SIGNALS.map((s) => (
          <label class="field"><span>{s} strip and first terminal</span><div class="row">
            <TextInput class="narrow" value={panel.strips?.[s]?.tag} onCommit={(v) => set('Strip', (pn) => { pn.strips = { ...pn.strips, [s]: { ...(pn.strips?.[s] || {}), tag: v } }; })} aria-label={`${s} strip`} data-testid={`strip-${s}`} />
            <NumInput class="narrow" value={panel.strips?.[s]?.start} onCommit={(v) => set('Strip start', (pn) => { pn.strips = { ...pn.strips, [s]: { ...(pn.strips?.[s] || {}), start: v ?? 1 } }; })} aria-label={`${s} first terminal`} data-testid={`strip-start-${s}`} />
          </div></label>
        ))}
      </div>

      <h4>Field cables made by Allocate</h4>
      <div class="grid2">
        {[['multiCable', 'Shared by loops going to the same field location'], ['singleCable', 'For a loop with no field location']].map(([k, title]) => (
          <fieldset class="block"><legend>{title}</legend><div class="row wrap">
            <label class="field"><span>Type</span><TextInput value={panel[k]?.type} onCommit={(v) => set('Cable type', (pn) => { pn[k] = { ...pn[k], type: v }; })} data-testid={`${k}-type`} /></label>
            <label class="field"><span>Cores</span><NumInput class="narrow" value={panel[k]?.cores} onCommit={(v) => set('Cable cores', (pn) => { pn[k] = { ...pn[k], cores: v ?? 2 }; })} data-testid={`${k}-cores`} /></label>
            <label class="field"><span>mm²</span><NumInput class="narrow" value={panel[k]?.mm2} onCommit={(v) => set('Cable size', (pn) => { pn[k] = { ...pn[k], mm2: v }; })} /></label>
            <label class="field grow"><span>Catalogue item (priced per metre)</span><ItemSelect lib={lib} project={project} categories={['cable']} value={panel[k]?.itemId} onChange={(v) => set('Cable item', (pn) => { pn[k] = { ...pn[k], itemId: v }; })} /></label>
          </div></fieldset>
        ))}
      </div>
      <div class="row small"><span>Cable tags</span><TextInput class="narrow" value={panel.cablePrefix} onCommit={(v) => set('Cable prefix', (pn) => { pn.cablePrefix = v; })} aria-label="Cable prefix" /><span class="muted">from</span><NumInput class="narrow" value={panel.cableStart} onCommit={(v) => set('Cable start', (pn) => { pn.cableStart = v ?? 1; })} aria-label="First cable number" data-testid="cable-start" /><span class="muted">, instrument to junction box from</span><NumInput class="narrow" value={panel.spurStart ?? 101} onCommit={(v) => set('Junction box cable start', (pn) => { pn.spurStart = v ?? 101; })} aria-label="First instrument cable number" /></div>

      <Receivers panel={panel} project={project} lib={lib} />
    </div>
  );
}

function Receivers({ panel, project, lib }) {
  const set = (fn) => updatePanel(panel.id, fn);
  const setRx = (i, patch) => set((pn) => { pn.receivers[i] = { ...pn.receivers[i], ...patch }; });
  const fromItem = (i, itemId) => {
    const it = lib?.items.get(itemId);
    const patch = { itemId };
    if (it) {
      const t = it.tech || {};
      if (Number.isFinite(Number(t.channels)) && Number(t.channels) > 0) patch.channels = Number(t.channels);
      else if (it.category === 'plc-cpu' && Number(t.ai) > 0) { patch.channels = Number(t.ai); patch.signal = 'AI'; }
      if (['AI', 'AO', 'DI', 'DO'].includes(t.signal)) patch.signal = t.signal;
      if (!panel.receivers[i].name) patch.name = it.description?.slice(0, 40) || '';
    }
    setRx(i, patch);
  };
  const add = () => {
    const taken = new Set((panel.receivers || []).map((r) => r.tag));
    let n = 11; while (taken.has(`-A${n}`)) n++;
    set((pn) => { pn.receivers = [...(pn.receivers || []), createReceiver({ tag: `-A${n}` })]; });
  };
  return (
    <>
      <h4>Receivers: PLC cards and analysers the loops land on</h4>
      <p class="hint">Channel pins: BES does not know which connector pin each channel uses. Enter the pin pattern once from the card's manual: {'{n}'} is the channel number, {'{n+1}'} adds one (for example AI{'{n}'}+ gives AI0+, AI1+).</p>
      <div class="table-wrap">
        <table class="rowtable receivers" data-testid="receivers">
          <thead><tr><th>Tag</th><th>Kind</th><th>Name</th><th>Catalogue item</th><th>Signal</th><th>Channels</th><th>First</th><th>+ pin</th><th>- pin</th><th /></tr></thead>
          <tbody>
            {(panel.receivers || []).map((rx, i) => (
              <tr>
                <td><TextInput value={rx.tag} onCommit={(v) => setRx(i, { tag: v })} aria-label="Receiver tag" /></td>
                <td><select value={rx.kind} onChange={(e) => setRx(i, { kind: e.currentTarget.value })} aria-label="Receiver kind">{RECEIVER_KINDS.map((k) => <option value={k.id}>{k.name}</option>)}</select></td>
                <td><TextInput value={rx.name} onCommit={(v) => setRx(i, { name: v })} aria-label="Receiver name" /></td>
                <td><ItemSelect lib={lib} project={project} categories={['plc-io', 'plc-cpu', 'instrument', 'interface', 'misc']} value={rx.itemId} onChange={(v) => fromItem(i, v)} /></td>
                <td><select value={rx.signal} onChange={(e) => setRx(i, { signal: e.currentTarget.value })} aria-label="Receiver signal">{SIGNALS.map((s) => <option>{s}</option>)}</select></td>
                <td><NumInput class="narrow" value={rx.channels} onCommit={(v) => setRx(i, { channels: Math.max(1, Math.floor(v ?? 1)) })} aria-label="Channels" /></td>
                <td><NumInput class="narrow" value={rx.firstChannel} onCommit={(v) => setRx(i, { firstChannel: Math.max(0, Math.floor(v ?? 0)) })} aria-label="First channel" /></td>
                <td><TextInput class="narrow" value={rx.plusPin} onCommit={(v) => setRx(i, { plusPin: v })} aria-label="Plus pin pattern" /></td>
                <td><TextInput class="narrow" value={rx.minusPin} onCommit={(v) => setRx(i, { minusPin: v })} aria-label="Minus pin pattern" /></td>
                <td><button class="icon small" title="Remove" onClick={() => set((pn) => { pn.receivers = pn.receivers.filter((_, j) => j !== i); })}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button class="small" onClick={add} data-testid="add-receiver">Add receiver</button>
    </>
  );
}

export function goStep(pstep) { navigate({ tab: 'panel', pstep }); }
export { toast, app };
