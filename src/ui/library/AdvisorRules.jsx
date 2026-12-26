// Library > Advisor: the equipment types, rules and control platforms the Project Advisor works with.
// Everything is edited in forms. A project keeps its own copy, so a change here never moves an old estimate.
import { useMemo, useState } from 'preact/hooks';
import { libCommit } from '../libstate.js';
import { useApp, navigate, toast } from '../state.js';
import { TextInput, confirmBox } from '../common.jsx';
import { NumInput, Problems } from './bits.jsx';
import { SignalRows } from '../advisor/Equipment.jsx';
import { newLibId } from '../../library/model.js';
import { DEFAULT_ADVISOR } from '../../advisor/defaults.js';
import { recordProblems, FIELDS, OPS, MATCH_OPS, PER, CATEGORIES, QUESTIONS, newEquipment, createAdvisor } from '../../advisor/model.js';
import { deriveAdvisor } from '../../advisor/derive.js';
import { wordTargets } from '../../advisor/brief.js';
import { STARTERS } from '../../sld/model.js';

const KINDS = [{ id: 'rule', name: 'Rules' }, { id: 'type', name: 'Equipment types' }, { id: 'platform', name: 'Control platforms' }, { id: 'word', name: 'Own words' }];
const BLANK = {
  rule: () => ({ name: 'New rule', role: '', order: 500, when: [{ field: 'category', op: '=', value: 'motor' }], suggest: [], why: '', starter: '', advice: '', source: '' }),
  type: () => ({ name: 'New equipment', category: 'instrument', prefix: 'XT-', start: 101, signals: [], speed: '', phases: 3, spec: '', why: '', measure: '' }),
  platform: () => ({ name: 'New platform', order: 500, series: '', cpus: [], extras: [], note: '' }),
  word: () => ({ name: 'new word', means: '' }),
};
const DEFAULTS = new Map(DEFAULT_ADVISOR.map((r) => [r.id, r]));

export function AdvisorRules({ store }) {
  const lib = store.lib;
  const route = useApp((s) => s.route);
  const [kind, setKind] = useState(route.advKind || 'rule');
  const [selId, setSelId] = useState(null);
  const all = [...lib.advisor.values()];
  const list = all.filter((r) => r.kind === kind).sort((a, b) => (kind === 'type' ? CATEGORIES.findIndex((c) => c.id === a.category) - CATEGORIES.findIndex((c) => c.id === b.category) : (a.order ?? 999) - (b.order ?? 999)) || a.name.localeCompare(b.name));
  const sel = list.find((r) => r.id === selId) || null;
  const targets = wordTargets(all.filter((r) => r.kind === 'type' && r.enabled));
  const rules = all.filter((r) => r.kind === 'rule' && r.enabled), left = rules.filter((r) => r.status !== 'reviewed').length;
  const put = (label, rec) => libCommit(label, [{ coll: 'advisor', id: rec.id, value: rec }]);
  const add = (from) => {
    const r = { ...(from ? structuredClone(from) : BLANK[kind]()), id: newLibId('adv'), kind, enabled: true, builtin: 0, edited: true, status: 'starter' };
    if (from) r.name = `${from.name} (copy)`;
    put(from ? 'Copy advisor record' : 'New advisor record', r); setSelId(r.id);
  };
  return (
    <div class="lib-split wide-editor">
      <section class="lib-list">
        <div class="row"><h3 class="grow">Project Advisor</h3><button class="primary" onClick={() => add()} data-testid="adv-new">New</button></div>
        <p class="small muted">What the Advisor knows. The starter rules are common practice, not a standard. Read each one, change it to how you work, and tick it as reviewed.{left > 0 && <b data-testid="adv-left"> {left} of {rules.length} rules are not reviewed yet.</b>}</p>
        <div class="seg">{KINDS.map((k) => <button class={kind === k.id ? 'on' : ''} onClick={() => { setKind(k.id); setSelId(null); navigate({ advKind: k.id }); }} data-kind={k.id}>{k.name}</button>)}</div>
        {kind === 'word' && <p class="small muted" data-testid="words-help">Your own names and abbreviations for the Brief, such as "booster" for a pump. The names of your own equipment types are known already.</p>}
        <ul class="plainlist adv-list" data-testid="adv-list">
          {list.map((r) => <li><button class={`listbtn ${r.id === selId ? 'on' : ''}`} onClick={() => setSelId(r.id)} data-id={r.id}><b>{r.name}</b>
            <small class="muted">{r.kind === 'rule' ? `decides: ${r.role}` : r.kind === 'type' ? CATEGORIES.find((c) => c.id === r.category)?.name : r.kind === 'word' ? `means: ${targets.find((t) => t.id === r.means)?.name || '?'}` : `modules: ${r.series}`}{!r.enabled && <span class="tag unchanged">off</span>}{r.status === 'reviewed' && <span class="tag loop-ready">reviewed</span>}{recordProblems(r).length > 0 && <span class="tag loop-problems">not used: has a problem</span>}</small></button></li>)}
        </ul>
      </section>
      <section class="lib-editor">
        {sel ? <Editor key={sel.id} rec={sel} lib={lib} version={store.version} put={put} onCopy={() => add(sel)} onGone={() => setSelId(null)} /> : <p class="muted">Pick one on the left to read or change it.</p>}
      </section>
    </div>
  );
}

function Editor({ rec, lib, version, put, onCopy, onGone }) {
  // the record as it is now: two quick changes can come before the screen is drawn again
  const now = () => structuredClone(lib.advisor.get(rec.id) || rec);
  const set = (k, v) => put(`Advisor: ${rec.name}`, { ...now(), [k]: v, edited: true });
  const flag = (k, v) => put(`Advisor: ${rec.name}`, { ...now(), [k]: v });
  const original = DEFAULTS.get(rec.id);
  const T = (label, k, rest = {}) => <label class={`field ${rest.wide ? 'span2' : ''}`}><span>{label}</span><TextInput value={rec[k]} onCommit={(v) => set(k, v)} aria-label={label} {...rest} wide={undefined} /></label>;
  const N = (label, k) => <label class="field"><span>{label}</span><NumInput value={rec[k]} onCommit={(v) => set(k, v)} aria-label={label} /></label>;
  const del = async () => {
    if (!(await confirmBox({ title: 'Delete', message: `Delete "${rec.name}" from the Library? Projects that use it keep their own copy.`, okLabel: 'Delete', danger: true }))) return;
    libCommit('Delete advisor record', [{ coll: 'advisor', id: rec.id, value: null }]); onGone(); toast('Deleted (Ctrl+Z to undo)', 'ok');
  };
  const restore = async () => {
    if (!(await confirmBox({ title: 'Back to the starter version', message: `Replace "${rec.name}" with the version that came with BES? Your changes to it are lost (Ctrl+Z undoes it).`, okLabel: 'Replace' }))) return;
    put('Restore starter record', structuredClone(original));
  };
  return (
    <div data-testid="adv-editor">
      <div class="row wrap"><h3 class="grow">{rec.name}</h3>
        <label class="row small"><input type="checkbox" checked={rec.enabled} onChange={(e) => flag('enabled', e.currentTarget.checked)} data-testid="adv-enabled" /> In use</label>
        {rec.kind !== 'word' && <label class="row small"><input type="checkbox" checked={rec.status === 'reviewed'} onChange={(e) => flag('status', e.currentTarget.checked ? 'reviewed' : 'starter')} data-testid="adv-reviewed" /> I have reviewed this</label>}
        <button class="small" onClick={onCopy}>Copy</button>
        {original ? rec.edited && <button class="small" onClick={restore} data-testid="adv-restore">Back to starter version</button> : <button class="small danger ghost" onClick={del}>Delete</button>}
      </div>
      <Problems list={recordProblems(rec).map((m) => ({ level: 'error', message: m }))} />
      {rec.kind === 'rule' && <RuleForm rec={rec} lib={lib} set={set} T={T} N={N} />}
      {rec.kind === 'type' && <TypeForm rec={rec} set={set} T={T} N={N} />}
      {rec.kind === 'platform' && <PlatformForm rec={rec} set={set} T={T} N={N} />}
      {rec.kind === 'word' && <div class="grid2">{T('Word or phrase, singular', 'name')}<label class="field"><span>Means</span><Sel value={rec.means} options={[{ id: '', name: '(choose)' }, ...wordTargets([...lib.advisor.values()].filter((r) => r.kind === 'type' && r.enabled))]} onChange={(v) => set('means', v)} aria-label="Means" /></label></div>}
      {rec.kind === 'rule' && <TryIt rec={rec} lib={lib} version={version} />}
    </div>
  );
}

const Sel = ({ value, options, onChange, ...rest }) => <select value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value)} {...rest}>{options.map((o) => (typeof o === 'string' ? <option value={o}>{o}</option> : <option value={o.id}>{o.name}</option>))}</select>;
const without = (list, i) => list.filter((_, j) => j !== i);
const patch = (list, i, p) => list.map((x, j) => (j === i ? { ...x, ...p } : x));

function RuleForm({ rec, lib, set, T, N }) {
  const types = [...lib.advisor.values()].filter((r) => r.kind === 'type').map((t) => ({ id: t.id, name: t.name }));
  const optionsOf = (f) => (f?.options === 'types' ? types : f?.options);
  const setField = (i, field) => { const f = FIELDS.find((x) => x.key === field); set('when', patch(rec.when, i, { field, op: '=', value: f.num ? '' : optionsOf(f)?.[0]?.id || '' })); };
  const setG = (i, p) => set('suggest', patch(rec.suggest, i, p));
  const cats = [...lib.categories.values()].filter((c) => !['plc-cpu', 'plc-io'].includes(c.id)).map((c) => ({ id: c.id, name: c.name }));
  return (
    <>
      <div class="grid2">{T('Name', 'name', { wide: true })}{T('What it decides (two rules for the same thing are a conflict)', 'role')}{N('Order (small first)', 'order')}</div>
      <h4>Applies when all of these are true</h4>
      <div class="table-wrap"><table class="rowtable small" data-testid="rule-when"><tbody>{rec.when.map((w, i) => { const f = FIELDS.find((x) => x.key === w.field), opts = optionsOf(f); return (
        <tr><td><Sel value={w.field} options={FIELDS.map((x) => ({ id: x.key, name: x.label }))} onChange={(v) => setField(i, v)} aria-label="Condition on" /></td>
          <td><Sel value={w.op} options={f?.num ? OPS : ['=', '!=']} onChange={(op) => set('when', patch(rec.when, i, { op }))} aria-label="Compare" /></td>
          <td>{opts ? <Sel value={String(w.value)} options={opts} onChange={(value) => set('when', patch(rec.when, i, { value }))} aria-label="Value" /> : <NumInput value={w.value === '' ? null : Number(w.value)} onCommit={(v) => set('when', patch(rec.when, i, { value: v ?? '' }))} aria-label="Value" />}</td>
          <td><button class="icon small" onClick={() => set('when', without(rec.when, i))} aria-label="Remove condition">×</button></td></tr>); })}</tbody></table></div>
      <button class="small" onClick={() => set('when', [...rec.when, { field: 'kW', op: '<=', value: '' }])}>Add condition</button>
      <h4>Then suggest</h4>
      <p class="small muted">In a text, {'{kW}'}, {'{ratedA}'}, {'{voltage}'}, {'{type}'} and {'{spec}'} are filled in from the job. A part from the Catalogue is proposed only when it passes every part check. With no check, BES shows the specification and you choose.</p>
      {rec.suggest.map((g, i) => {
        const fields = [...(lib.categories.get(g.category)?.fields || []).map((f) => ({ id: f.key, name: f.label })), { id: 'description', name: 'Description' }, { id: 'manufacturer', name: 'Make' }];
        const setM = (j, p) => setG(i, { match: patch(g.match, j, p) });
        return (
          <div class="card" data-testid="rule-suggest">
            <div class="grid2">
              <label class="field"><span>Function</span><TextInput value={g.fn} onCommit={(fn) => setG(i, { fn })} aria-label="Function" /></label>
              <label class="field"><span>Catalogue category</span><Sel value={g.category} options={cats} onChange={(category) => setG(i, { category, match: [] })} aria-label="Catalogue category" /></label>
              <label class="field span2"><span>Specification</span><TextInput value={g.spec} onCommit={(spec) => setG(i, { spec })} aria-label="Specification" /></label>
              <label class="field"><span>Quantity</span><NumInput value={Number(g.qty)} onCommit={(qty) => setG(i, { qty: qty ?? 1 })} aria-label="Quantity" /></label>
              <label class="field"><span>For</span><Sel value={g.per} options={PER.map((p) => ({ id: p, name: p === 'each' ? 'each item' : `each ${p} signal of the item` }))} onChange={(per) => setG(i, { per })} aria-label="Per" /></label>
            </div>
            <table class="rowtable small"><tbody>{g.match.map((m, j) => <tr>
              <td><Sel value={m.field} options={fields.some((f) => f.id === m.field) ? fields : [{ id: m.field, name: m.field }, ...fields]} onChange={(field) => setM(j, { field })} aria-label="Part data" /></td>
              <td><Sel value={m.op} options={MATCH_OPS} onChange={(op) => setM(j, { op })} aria-label="Part check" /></td>
              <td>{m.op !== 'filled' && <TextInput value={String(m.value ?? '')} onCommit={(value) => setM(j, { value })} aria-label="Part check value" />}</td>
              <td><button class="icon small" onClick={() => setG(i, { match: without(g.match, j) })} aria-label="Remove check">×</button></td></tr>)}</tbody></table>
            <div class="row"><button class="small" onClick={() => setG(i, { match: [...g.match, { field: fields[0].id, op: '>=', value: '' }] })}>Add part check</button><span class="grow" /><button class="small danger ghost" onClick={() => set('suggest', without(rec.suggest, i))}>Remove suggestion</button></div>
          </div>
        );
      })}
      <button class="small" onClick={() => set('suggest', [...rec.suggest, { fn: '', category: 'misc', spec: '', match: [], qty: 1, per: 'each' }])}>Add suggestion</button>
      <h4>Explain</h4>
      <div class="grid2">{T('Reason printed beside the line', 'why', { wide: true })}{T('Advice printed under open points (optional)', 'advice', { wide: true })}{T('Where the rule comes from', 'source')}
        <label class="field"><span>Starter type in the SLD (motors only)</span><Sel value={rec.starter} options={STARTERS} onChange={(v) => set('starter', v)} aria-label="Starter type" /></label></div>
    </>
  );
}

function TypeForm({ rec, set, T, N }) {
  const motor = rec.category === 'motor';
  return (
    <>
      <div class="grid2">{T('Name', 'name', { wide: true })}
        <label class="field"><span>Kind</span><Sel value={rec.category} options={CATEGORIES} onChange={(v) => set('category', v)} aria-label="Kind" /></label>
        {T('Tag starts with', 'prefix')}{N('First number', 'start')}
        {motor && <label class="field"><span>Speed</span><Sel value={rec.speed} options={[{ id: 'fixed', name: 'fixed' }, { id: 'variable', name: 'variable' }]} onChange={(v) => set('speed', v)} aria-label="Speed" /></label>}
        {motor && <label class="field"><span>Phases</span><Sel value={String(rec.phases)} options={['3', '1']} onChange={(v) => set('phases', Number(v))} aria-label="Phases" /></label>}
        {!motor && rec.category !== 'panel' && <>{T('Specification', 'spec', { wide: true })}{T('Reason', 'why', { wide: true })}{rec.category === 'instrument' && T('Catalogue "Measures" must contain', 'measure')}</>}
      </div>
      <h4>Signals it brings</h4>
      <SignalRows signals={rec.signals} onChange={(v) => set('signals', v)} />
    </>
  );
}

function PlatformForm({ rec, set, T, N }) {
  const cell = (list, k, i, f, rest = {}) => <TextInput value={list[i][f]} onCommit={(v) => set(k, patch(list, i, { [f]: v.trim() }))} aria-label={f} {...rest} />;
  const num = (list, k, i, f, label) => <NumInput class="narrow" value={list[i][f]} onCommit={(v) => set(k, patch(list, i, { [f]: v }))} aria-label={label} />;
  return (
    <>
      <div class="grid2">{T('Name', 'name', { wide: true })}{T('Module series, as in the Catalogue', 'series')}{N('Order (small first)', 'order')}{T('Note printed with the controller', 'note', { wide: true })}</div>
      <h4>Controllers</h4>
      <p class="small muted">Only controllers that are also in the Catalogue are proposed. Leave the module limit empty if you have not checked it: it then prints as "not checked". On-board analogue is not counted, because it is often 0-10 V only.</p>
      <div class="table-wrap"><table class="rowtable small" data-testid="pf-cpus"><thead><tr><th>Make</th><th>Part number</th><th>Most I/O modules</th><th>On-board DI</th><th>On-board DO</th><th>Source of the limit</th><th /></tr></thead>
        <tbody>{rec.cpus.map((c, i) => <tr><td>{cell(rec.cpus, 'cpus', i, 'manufacturer')}</td><td>{cell(rec.cpus, 'cpus', i, 'partNumber')}</td><td>{num(rec.cpus, 'cpus', i, 'max', 'Most I/O modules')}</td><td>{num(rec.cpus, 'cpus', i, 'di', 'On-board DI')}</td><td>{num(rec.cpus, 'cpus', i, 'do', 'On-board DO')}</td><td>{cell(rec.cpus, 'cpus', i, 'source')}</td><td><button class="icon small" onClick={() => set('cpus', without(rec.cpus, i))} aria-label="Remove controller">×</button></td></tr>)}</tbody></table></div>
      <p class="small muted">On-board DI and DO left empty are taken from the Catalogue.</p>
      <button class="small" onClick={() => set('cpus', [...rec.cpus, { manufacturer: rec.cpus.at(-1)?.manufacturer || '', partNumber: '', max: null, di: null, do: null, source: '' }])}>Add controller</button>
      <h4>Parts it always needs</h4>
      <div class="table-wrap"><table class="rowtable small"><thead><tr><th>Function</th><th>Specification</th><th>Quantity</th><th>Make</th><th>Part number</th><th /></tr></thead>
        <tbody>{rec.extras.map((x, i) => <tr><td>{cell(rec.extras, 'extras', i, 'fn')}</td><td>{cell(rec.extras, 'extras', i, 'spec')}</td><td><Sel value={x.per} options={[{ id: 'job', name: 'one' }, { id: 'module', name: 'one for each I/O module' }, { id: 'bus', name: 'one if there are modules' }]} onChange={(per) => set('extras', patch(rec.extras, i, { per }))} aria-label="Quantity" /></td><td>{cell(rec.extras, 'extras', i, 'manufacturer')}</td><td>{cell(rec.extras, 'extras', i, 'partNumber')}</td><td><button class="icon small" onClick={() => set('extras', without(rec.extras, i))} aria-label="Remove part">×</button></td></tr>)}</tbody></table></div>
      <button class="small" onClick={() => set('extras', [...rec.extras, { fn: '', spec: '', per: 'job', manufacturer: '', partNumber: '' }])}>Add part</button>
    </>
  );
}

/** Runs the real calculation on one made-up item with only this rule switched on. */
function TryIt({ rec, lib, version }) {
  const types = [...lib.advisor.values()].filter((r) => r.kind === 'type' && !recordProblems(r).length);
  const wanted = rec.when.find((w) => w.field === 'category' && w.op === '=')?.value, speed = rec.when.find((w) => w.field === 'speed' && w.op === '=')?.value;
  const first = types.find((t) => (!wanted || t.category === wanted) && (!speed || t.speed === speed)) || types[0];
  const [v, setV] = useState({ typeId: first?.id, kW: 5.5, ratedA: null, duty: 'duty', ex: 'no', answers: {} });
  const type = types.find((t) => t.id === v.typeId);
  const asked = QUESTIONS.filter((q) => q.options && rec.when.some((w) => w.field === q.key));
  const res = useMemo(() => {
    if (!type || recordProblems(rec).length) return null;
    const advisor = { ...createAdvisor(lib), rules: [...types, { ...rec, enabled: true }], equipment: [], answers: { ...v.answers, hazardous: v.ex } };
    advisor.equipment.push(newEquipment(advisor, type, { kW: type.category === 'motor' ? v.kW : null, ratedA: v.ratedA, duty: v.duty, ex: v.ex === 'yes' }));
    const pump = types.find((t) => t.category === 'motor');
    if (type.category === 'panel' && pump) advisor.equipment.push(newEquipment(advisor, pump, { kW: v.kW })); // a panel rule may count motors
    const d = deriveAdvisor({ catalogue: [], meta: {}, advisor }, lib);
    return { applies: d.rows[0].rules.some((r) => r.id === rec.id), lines: d.lines.filter((l) => l.ruleId === rec.id) };
  }, [rec, v, version]);
  const on = (k) => (x) => setV({ ...v, [k]: x });
  return (
    <div class="card" data-testid="try-it"><h4>Try it</h4>
      <div class="grid3">
        <label class="field"><span>Equipment</span><Sel value={v.typeId} options={types.map((t) => ({ id: t.id, name: t.name }))} onChange={on('typeId')} aria-label="Try with" /></label>
        <label class="field"><span>Motor kW</span><NumInput value={v.kW} onCommit={on('kW')} aria-label="Try kW" /></label>
        <label class="field"><span>Nameplate A</span><NumInput value={v.ratedA} onCommit={on('ratedA')} aria-label="Try nameplate A" /></label>
        <label class="field"><span>Hazardous area</span><Sel value={v.ex} options={['no', 'yes']} onChange={on('ex')} aria-label="Try hazardous" /></label>
        {asked.map((q) => <label class="field"><span>{q.short}</span><Sel value={v.answers[q.key] || q.assume} options={q.options} onChange={(x) => setV({ ...v, answers: { ...v.answers, [q.key]: x } })} aria-label={`Try ${q.short}`} /></label>)}
      </div>
      <div data-testid="try-result">{!res ? <p class="err small">Fix the problems above first.</p> : !res.applies ? <p class="small warn">The rule does not apply to this.</p> : (
        <><p class="small okbox">The rule applies.</p><ul class="small">{res.lines.map((l) => <li><b>{l.qty} × {l.fn}</b>: {l.item ? `${l.item.manufacturer} ${l.item.partNumber}` : 'no part in the Catalogue fits, so this specification is shown'}. {l.spec}</li>)}{!res.lines.length && <li>It gives advice only.</li>}</ul></>)}</div>
    </div>
  );
}
