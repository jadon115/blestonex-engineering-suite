// SLD: sources -> boards -> feeder list -> checks -> sheets -> BOQ -> issue.
// Everything calculated or drawn is derived from the entries at each render (deriveSld), never stored.
import { useMemo, useState } from 'preact/hooks';
import { useApp, commit, navigate, setUi, toast } from '../state.js';
import { useLib } from '../libstate.js';
import { TextInput, Modal, confirmBox } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { ItemSelect } from '../panel/Panel.jsx';
import { deriveSld } from '../../sld/derive.js';
import { createSld, boardsOf, waysOf, newBoard, newSource, tagSource, removeBoard, parseRating, ratingText, parseCableSize, cableSize, SOURCE_KINDS, BREAKER_TYPES, SWITCH_TYPES, CHANGEOVERS, isNum } from '../../sld/model.js';
import { FeederStep } from './SldFeeders.jsx';
import { ChecksStep, SldSheetsStep, SldBoqStep, SldIssueStep } from './SldOut.jsx';

export const SLD_STEPS = [
  { id: 'supply', label: 'Sources' },
  { id: 'boards', label: 'Boards' },
  { id: 'feeders', label: 'Feeder list' },
  { id: 'checks', label: 'Checks' },
  { id: 'sheets', label: 'Sheets' },
  { id: 'boq', label: 'BOQ' },
  { id: 'sissue', label: 'Issue' },
];
const STEP = { supply: SourcesStep, boards: BoardsStep, feeders: FeederStep, checks: ChecksStep, sheets: SldSheetsStep, boq: SldBoqStep, sissue: SldIssueStep };

/** Change the SLD. The first change creates project.sld. */
export function editSld(fn) { commit((p) => { p.sld ??= createSld(); fn(p, p.sld); }); }
export const goSld = (sstep) => navigate({ tab: 'sld', sstep });

const EMPTY = createSld();

export function Sld() {
  const route = useApp((s) => s.route);
  const project0 = useApp((s) => s.project);
  const boardId = useApp((s) => s.ui.boardId);
  const store = useLib();
  const lib = store?.lib || null;
  const project = useMemo(() => (project0.sld ? project0 : { ...project0, sld: EMPTY }), [project0]);
  const d = useMemo(() => deriveSld(project, lib), [project, lib, store?.version]);
  const [work, setWork] = useState(null); // {title, lines}
  if (!store) return <div class="page"><p>Loading library…</p></div>;
  const id = STEP[route.sstep] ? route.sstep : 'supply';
  const Step = STEP[id];
  const node = d.boards.find((n) => n.board.id === boardId) || d.boards[0] || null;
  return (
    <div class="page panel-page sld-page" data-testid={`sld-step-${id}`}>
      <Step project={project} sld={project.sld} lib={lib} d={d} node={node} showWork={(title, lines) => setWork({ title, lines: (lines || []).filter(Boolean) })} />
      {work && <Modal title={work.title} onClose={() => setWork(null)} actions={<button class="primary" onClick={() => setWork(null)}>Close</button>}><ul class="work" data-testid="working">{work.lines.map((l) => <li>{l}</li>)}</ul></Modal>}
    </div>
  );
}

export const NoBoard = () => <div class="empty-state"><p>No board yet.</p><button class="primary" onClick={() => goSld('boards')}>Add a board</button></div>;

export function BoardPicker({ d, node }) {
  if (d.boards.length < 2) return <p class="small muted panel-current">Board <b>{node.tag}</b> {node.board.name}</p>;
  return (
    <label class="row small panel-current">Board
      <select value={node.board.id} onChange={(e) => setUi({ boardId: e.currentTarget.value })} aria-label="Current board" data-testid="board-pick">
        {d.boards.map((n) => <option value={n.board.id}>{n.tag} {n.board.name}</option>)}
      </select>
    </label>
  );
}

/** A number that opens its working. */
export function Num({ v, unit = '', digits = 1, onClick, bad, label, ...rest }) {
  if (!isNum(v)) return <span class="muted">?</span>;
  return <button class={`worknum ${bad ? 'bad' : ''}`} onClick={onClick} title="Show the working" aria-label={label} {...rest}>{v.toFixed(digits)}{unit && ` ${unit}`}</button>;
}

export function Findings({ list }) {
  return list.map((x) => <div class={x.level === 'warning' || x.accepted ? 'warn' : 'err'}>{x.message}{x.accepted ? ' (accepted)' : ''}</div>);
}

const Sel = ({ value, options, onChange, ...rest }) => <select value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value)} {...rest}>{options.map((o) => (typeof o === 'string' ? <option value={o}>{o}</option> : <option value={o.id}>{o.name}</option>))}</select>;
export { Sel };

/** Rating typed as 100, or 13-18 for a motor protection breaker. */
export function RatingInput({ value, onCommit, ...rest }) {
  return <TextInput class="narrow" inputMode="decimal" value={ratingText(value)} onCommit={(v) => { const r = parseRating(v); if (!r) { toast(`"${v}" is not a rating. Type a number such as 100, or a setting range such as 13-18.`, 'error'); return false; } onCommit(r); }} {...rest} />;
}
export function SizeInput({ value, onCommit, ...rest }) {
  return <TextInput class="cablesize" value={cableSize(value)} placeholder="4x35" onCommit={(v) => { const z = parseCableSize(v); if (!z) { toast(`"${v}" is not a cable size. Type cores x mm², such as 4x35, or 2x(4x120) for two cables in parallel.`, 'error'); return false; } onCommit(z.cores ? z : { runs: 1, mm2: null }); }} {...rest} />;
}

/** Breaker data known from a catalogue item. */
export function breakerFrom(lib, itemId) {
  const it = lib?.items.get(itemId), t = it?.tech || {}, out = { itemId };
  if (!it) return out;
  if (it.category === 'mpcb') { out.type = 'MPCB'; const r = parseRating(String(t.setting || '').replace(/[()]/g, '')); if (r?.In) Object.assign(out, r); } else {
    const m = /\b(MCCB|ACB|RCBO|MCB)\b/i.exec(`${it.description} ${it.partNumber}`); if (m) out.type = m[1].toUpperCase();
    if (Number(t.ratingA) > 0) { out.In = Number(t.ratingA); out.min = null; }
  }
  if (Number(t.breakingKA) > 0) out.Icu = Number(t.breakingKA);
  return out;
}
export function cableFrom(lib, itemId) {
  const t = lib?.items.get(itemId)?.tech || {}, out = { itemId };
  if (t.type) out.type = t.type;
  if (Number(t.cores) > 0) out.cores = Number(t.cores);
  if (Number(t.mm2) > 0) out.mm2 = Number(t.mm2);
  return out;
}

/** Everything about one breaker and one cable, for sources and for the details of a way. set(part, patch). */
export function ProtectionFields({ lib, project, brk, cab, set, noCable = false }) {
  const N = (label, value, on, rest = {}) => <label class="field"><span>{label}</span><NumInput value={value} onCommit={on} aria-label={label} {...rest} /></label>;
  const T = (label, value, on, rest = {}) => <label class="field"><span>{label}</span><TextInput value={value} onCommit={on} aria-label={label} {...rest} /></label>;
  return (
    <>
      <fieldset class="block"><legend>Breaker</legend><div class="grid4">
        {T('Breaker tag', brk.tag, (v) => set('breaker', { tag: v.trim() }))}
        <label class="field"><span>Breaker type</span><Sel value={brk.type} options={BREAKER_TYPES} onChange={(v) => set('breaker', { type: v })} aria-label="Breaker type" /></label>
        <label class="field"><span>Breaker rating A (13-18 for a range)</span><RatingInput value={brk} onCommit={(r) => set('breaker', r)} aria-label="Breaker rating" /></label>
        {N('Breaking capacity kA', brk.Icu, (v) => set('breaker', { Icu: v }))}
        <label class="field"><span>Breaker, catalogue item</span><ItemSelect lib={lib} project={project} categories={['mcb', 'mpcb', 'misc']} value={brk.itemId} onChange={(v) => set('breaker', breakerFrom(lib, v))} label="Breaker item" /></label>
      </div></fieldset>
      {!noCable && <fieldset class="block"><legend>Cable</legend><div class="grid4">
        {T('Cable tag', cab.tag, (v) => set('cable', { tag: v.trim() }))}
        {T('Cable type', cab.type, (v) => set('cable', { type: v }))}
        <label class="field"><span>Size mm² (4x35)</span><SizeInput value={cab} onCommit={(z) => set('cable', z)} aria-label="Cable size" /></label>
        <label class="field"><span>Conductor</span><Sel value={cab.material} options={[{ id: 'Cu', name: 'Copper' }, { id: 'Al', name: 'Aluminium' }]} onChange={(v) => set('cable', { material: v })} aria-label="Conductor" /></label>
        {N('Length m', cab.lengthM, (v) => set('cable', { lengthM: v }))}
        {N('Rating of one cable A, from its table', cab.ratingA, (v) => set('cable', { ratingA: v }))}
        {N('Derating factor', cab.derate, (v) => set('cable', { derate: v }), { placeholder: '1' })}
        {T('Where the rating comes from', cab.ratingRef, (v) => set('cable', { ratingRef: v }))}
        <label class="field"><span>Cable, catalogue item (priced per metre)</span><ItemSelect lib={lib} project={project} categories={['cable']} value={cab.itemId} onChange={(v) => set('cable', cableFrom(lib, v))} label="Cable item" /></label>
      </div></fieldset>}
    </>
  );
}

/** Reason that lets failed checks through. It covers only the kinds of check that fail when it is given; a new failure must be accepted again. */
export function AcceptField({ findings, owner, onAccept }) {
  const failed = [...new Set(findings.filter((x) => x.level === 'check').map((x) => x.what))];
  if (!failed.length && !owner.accept) return null;
  const open = findings.some((x) => x.level === 'check' && !x.accepted);
  return (
    <label class="field"><span>Accept the failed checks: your reason (printed on the drawings)</span><div class="row">
      <TextInput class="grow" value={owner.accept} onCommit={(v) => onAccept(v.trim(), v.trim() ? failed : [])} aria-label="Reason to accept" data-testid="accept" />
      {owner.accept && open && <button class="small" onClick={() => onAccept(owner.accept, failed)} data-testid="accept-more">Same reason for the new failure</button>}
    </div></label>
  );
}

// ---------- sources ----------

function SourcesStep({ project, sld, lib, d, showWork }) {
  const boards = boardsOf(project);
  const [open, setOpen] = useState(null);
  const add = (kind) => editSld((p, q) => {
    let b = boardsOf(p)[0];
    if (!b) { b = newBoard(p, { name: 'Main board' }); p.assemblies.push(b); }
    const s = newSource(p, kind, b.id);
    if (kind === 'solar') s.parallel = q.sources.some((x) => !x.parallel);
    q.sources.push(s);
    setOpen(s.id);
  });
  const set = (id, fn) => editSld((p, q) => { const s = q.sources.find((x) => x.id === id); if (s) fn(s, p); });
  const setNum = (k) => (v) => { if (!(v > 0)) { toast('This must be a number above 0', 'error'); return; } editSld((p, q) => { q[k] = v; }); };
  return (
    <>
      <h2>Sources</h2>
      <p class="hint">Add every supply and choose the board it feeds. Then list the boards and their outgoing ways. You choose breakers and cables; BES checks them and never changes what you typed.</p>
      <div class="card">
        <h4>System</h4>
        <div class="grid4">
          {[['voltage', 'Voltage between phases V'], ['voltage1', 'Voltage phase to neutral V'], ['hz', 'Frequency Hz'], ['vdLighting', 'Voltage drop limit, lighting %'], ['vdOther', 'Voltage drop limit, other loads %']].map(([k, label]) => <label class="field"><span>{label}</span><NumInput value={sld[k]} onCommit={setNum(k)} aria-label={label} data-testid={`sys-${k}`} /></label>)}
        </div>
      </div>
      <div class="row wrap">{SOURCE_KINDS.map((k) => <button onClick={() => add(k.id)} data-testid={`add-${k.id}`}>Add {k.name.toLowerCase()}</button>)}</div>
      {d.sources.map((x) => {
        const { s } = x;
        const N = (label, k) => <label class="field"><span>{label}</span><NumInput value={s[k]} onCommit={(v) => set(s.id, (q) => { q[k] = v; })} aria-label={label} /></label>;
        const isOpen = open === s.id;
        return (
          <div class="card panel-editor" data-testid="source-card" data-tag={s.tag}>
            <div class="row wrap">
              <h3 class="grow">{s.tag} <span class="small muted">{SOURCE_KINDS.find((k) => k.id === s.kind)?.name}</span></h3>
              {isNum(x.In) && <span class="small">Rated <Num v={x.In} unit="A" onClick={() => showWork(`Rated current of ${s.tag}`, x.work)} data-testid="src-in" /></span>}
              {isNum(x.loading) && <span class="small">Loaded <Num v={x.loading} digits={0} unit="%" bad={x.loading > 100} onClick={() => showWork(`Loading of ${s.tag}`, x.work)} data-testid="src-loading" /></span>}
              {isNum(x.faultKA) && <span class="small">Fault level <Num v={x.faultKA} unit="kA" onClick={() => showWork(`Fault level at ${s.tag}, estimate`, x.faultWork)} data-testid="src-fault" /></span>}
              <button class="danger ghost" onClick={async () => { if (await confirmBox({ title: 'Delete source', message: `Delete ${s.tag}? Ctrl+Z undoes it.`, okLabel: 'Delete', danger: true })) editSld((p, q) => { q.sources = q.sources.filter((y) => y.id !== s.id); }); }}>Delete</button>
            </div>
            <div class="grid4">
              <label class="field"><span>Tag</span><TextInput value={s.tag} onCommit={(v) => set(s.id, (q) => { q.tag = v.trim(); })} aria-label="Source tag" /></label>
              <label class="field"><span>Name on the drawing (empty = standard name)</span><TextInput value={s.name} onCommit={(v) => set(s.id, (q) => { q.name = v.trim(); })} aria-label="Source name" /></label>
              <label class="field"><span>Feeds board</span><Sel value={s.boardId} options={[{ id: '', name: '(choose)' }, ...boards.map((b) => ({ id: b.id, name: `${b.tag} ${b.name}` }))]} onChange={(v) => set(s.id, (q, p) => { q.boardId = v; tagSource(p, q); })} aria-label="Feeds board" /></label>
              {N(s.kind === 'utility' ? 'Agreed capacity kVA' : 'Rating kVA', 'kVA')}
              {s.kind === 'transformer' && N('High voltage side kV', 'hvKV')}
              {s.kind === 'transformer' && N('Impedance uk % (nameplate)', 'ukPct')}
              {s.kind === 'utility' && N('Fault level from the supplier kA', 'faultKA')}
              {s.kind === 'generator' && N('Rated power factor', 'pf')}
              <label class="field"><span>Phases</span><Sel value={String(s.phases)} options={['3', '1']} onChange={(v) => set(s.id, (q) => { q.phases = Number(v); })} aria-label="Phases" /></label>
              {s.kind !== 'utility' && <label class="field"><span>Catalogue item</span><ItemSelect lib={lib} project={project} value={s.itemId} onChange={(v) => set(s.id, (q) => { q.itemId = v; })} label="Source item" /></label>}
            </div>
            {s.kind === 'solar' && <label class="row small"><input type="checkbox" checked={s.parallel} onChange={(e) => { const on = e.currentTarget.checked; set(s.id, (q) => { q.parallel = on; }); }} data-testid="solar-parallel" /> Runs in parallel with the main supply (grid-tied), so it needs no changeover and never carries the board alone</label>}
            <button class="small ghost" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}>{isOpen ? '▾' : '▸'} Breaker and cable: {[s.breaker.type, ratingText(s.breaker) ? `${ratingText(s.breaker)} A` : 'no rating', cableSize(s.cable) ? `${cableSize(s.cable)} mm²` : 'no cable size'].join(', ')}</button>
            {isOpen && <ProtectionFields lib={lib} project={project} brk={s.breaker} cab={s.cable} set={(part, patch) => set(s.id, (q) => { Object.assign(q[part], patch); })} />}
            <div class="small" data-testid="src-findings"><Findings list={x.findings} /></div>
            <AcceptField findings={x.findings} owner={s} onAccept={(v, kinds) => set(s.id, (q) => { q.accept = v; q.acceptFor = kinds; })} />
          </div>
        );
      })}
      {!d.sources.length && <div class="card"><p>No source yet. Start with the transformer or the utility supply; BES adds a main board for it.</p></div>}
      {d.sources.length > 0 && <div class="row"><span class="grow" /><button class="primary" onClick={() => goSld('boards')}>Next: boards →</button></div>}
    </>
  );
}

// ---------- boards ----------

function BoardsStep({ project, lib, d, showWork }) {
  const set = (id, fn) => editSld((p) => { const b = p.assemblies.find((a) => a.id === id); if (b) fn(b); });
  const add = () => editSld((p) => { const b = newBoard(p); p.assemblies.push(b); });
  // project files with an empty or repeated tag cannot be opened again, so those are refused here
  const setTag = (b, v) => {
    const tag = v.trim();
    if (!tag) { toast('A board needs a tag', 'error'); return false; }
    if (project.assemblies.some((a) => a.id !== b.id && a.tag === tag)) { toast(`${tag} is already used`, 'error'); return false; }
    set(b.id, (x) => { x.tag = tag; });
    if (v !== tag) return false;
  };
  const del = async (n) => {
    if (!(await confirmBox({ title: 'Delete board', message: `Delete ${n.tag} with its ${n.ways.length} way(s)? Ctrl+Z undoes it.`, okLabel: 'Delete', danger: true }))) return;
    editSld((p) => removeBoard(p, n.board.id));
  };
  return (
    <>
      <div class="row wrap"><h2 class="grow">Boards <span class="small muted">{d.boards.length} board(s)</span></h2><button class="primary" onClick={add} data-testid="add-board">Add board</button></div>
      <p class="hint">A board is fed by a source (step 1) or by a way of another board: in that board's feeder list, add a way of kind "Another board".</p>
      {d.boards.map((n) => {
        const b = n.board;
        return (
          <div class="card panel-editor" data-testid="board-card" data-tag={b.tag}>
            <div class="row wrap">
              <h3 class="grow">{b.tag} <span class="small muted">{b.name}</span></h3>
              <span class="small">Running load <Num v={n.total.amps} unit="A" onClick={() => showWork(`Running load of ${n.tag}`, n.total.work)} data-testid="board-load" />{n.total.incomplete ? ' (not complete)' : ''}</span>
              <button onClick={() => { setUi({ boardId: b.id }); goSld('feeders'); }} data-testid="open-feeders">Feeder list ({waysOf(project, b.id).length})</button>
              <button class="danger ghost" onClick={() => del(n)}>Delete</button>
            </div>
            <p class="small muted">Fed from: {[...n.sources.map((x) => x.tag), ...n.feeds.map((w) => `${w.board.tag} ${w.f.breaker.tag}`)].join(', ') || 'nothing yet'}</p>
            <div class="grid4">
              <label class="field"><span>Tag</span><TextInput value={b.tag} onCommit={(v) => setTag(b, v)} aria-label="Board tag" /></label>
              <label class="field"><span>Name</span><TextInput value={b.name} onCommit={(v) => set(b.id, (x) => { x.name = v; })} aria-label="Board name" /></label>
              <label class="field"><span>Where it stands</span><TextInput value={b.location} onCommit={(v) => set(b.id, (x) => { x.location = v; })} aria-label="Board location" /></label>
              <label class="field"><span>Enclosure, catalogue item</span><ItemSelect lib={lib} project={project} categories={['enclosure', 'misc']} value={b.enclosureItemId} onChange={(v) => set(b.id, (x) => { x.enclosureItemId = v; })} label="Board enclosure" /></label>
              <label class="field"><span>Changeover between supplies</span><Sel value={b.changeover.mode} options={CHANGEOVERS} onChange={(v) => set(b.id, (x) => { x.changeover.mode = v; })} aria-label="Changeover" data-testid="changeover" /></label>
              {b.changeover.mode !== 'none' && <>
                <label class="field"><span>Changeover tag</span><TextInput value={b.changeover.tag} onCommit={(v) => set(b.id, (x) => { x.changeover.tag = v.trim(); })} aria-label="Changeover tag" /></label>
                <label class="field"><span>Changeover rating A</span><NumInput value={b.changeover.In} onCommit={(v) => set(b.id, (x) => { x.changeover.In = v; })} aria-label="Changeover rating" /></label>
                <label class="field"><span>Changeover, catalogue item</span><ItemSelect lib={lib} project={project} value={b.changeover.itemId} onChange={(v) => set(b.id, (x) => { x.changeover.itemId = v; })} label="Changeover item" /></label>
              </>}
              <label class="field"><span>Main switch rating A (empty = none)</span><NumInput value={b.mainSwitch.In} onCommit={(v) => set(b.id, (x) => { x.mainSwitch.In = v; x.mainSwitch.min = null; })} aria-label="Main switch rating" /></label>
              {isNum(b.mainSwitch.In) && <>
                <label class="field"><span>Main switch type</span><Sel value={b.mainSwitch.type} options={SWITCH_TYPES} onChange={(v) => set(b.id, (x) => { x.mainSwitch.type = v; })} aria-label="Main switch type" /></label>
                <label class="field"><span>Main switch tag</span><TextInput value={b.mainSwitch.tag} onCommit={(v) => set(b.id, (x) => { x.mainSwitch.tag = v.trim(); })} aria-label="Main switch tag" /></label>
                {b.mainSwitch.type !== 'Switch' && <label class="field"><span>Main switch breaking capacity kA</span><NumInput value={b.mainSwitch.Icu} onCommit={(v) => set(b.id, (x) => { x.mainSwitch.Icu = v; })} aria-label="Main switch breaking capacity" /></label>}
                <label class="field"><span>Main switch, catalogue item</span><ItemSelect lib={lib} project={project} categories={['mcb', 'misc']} value={b.mainSwitch.itemId} onChange={(v) => set(b.id, (x) => { x.mainSwitch.itemId = v; })} label="Main switch item" /></label>
              </>}
            </div>
            <label class="row small"><input type="checkbox" checked={b.meter} onChange={(e) => { const on = e.currentTarget.checked; set(b.id, (x) => { x.meter = on; }); }} /> Energy meter on the incomer</label>
            <div class="small" data-testid="board-findings"><Findings list={n.findings} /></div>
          </div>
        );
      })}
      {!d.boards.length && <div class="card"><p>No board yet. Add the main board first, then the MCCs and distribution boards.</p></div>}
      {d.boards.length > 0 && <div class="row"><span class="grow" /><button class="primary" onClick={() => goSld('feeders')}>Next: feeder list →</button></div>}
    </>
  );
}
