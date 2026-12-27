// Project Advisor: brief -> questions -> equipment -> recommendations -> BOQ and issue -> send to the drawing modules.
// Everything shown is worked out from the entries at each render (deriveAdvisor), never stored.
import { useMemo } from 'preact/hooks';
import { useApp, commit, navigate, toast } from '../state.js';
import { useLib } from '../libstate.js';
import { TextInput, confirmBox } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { deriveAdvisor, questionsFor } from '../../advisor/derive.js';
import { createAdvisor, copyRules, rulesDiff, UNSURE } from '../../advisor/model.js';
import { BriefStep } from './Brief.jsx';
import { EquipmentStep } from './Equipment.jsx';
import { RecommendationsStep } from './Recommendations.jsx';
import { EstimateStep, SendStep } from './AdvisorOut.jsx';

export const ADVISOR_STEPS = [
  { id: 'brief', label: 'Brief' },
  { id: 'questions', label: 'Questions' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'recommend', label: 'Recommendations' },
  { id: 'estimate', label: 'BOQ & issue' },
  { id: 'send', label: 'Send to modules' },
];
const STEP = { brief: BriefStep, questions: QuestionsStep, equipment: EquipmentStep, recommend: RecommendationsStep, estimate: EstimateStep, send: SendStep };
export const goAdvisor = (astep) => navigate({ tab: 'advisor', astep });

export function Advisor() {
  const route = useApp((s) => s.route);
  const project0 = useApp((s) => s.project);
  const store = useLib();
  const lib = store?.lib || null;
  // before the first entry the screens show a draft; the first change stores it
  const draft = useMemo(() => (project0.advisor || !lib ? null : createAdvisor(lib)), [!project0.advisor, project0.id, lib, store?.version]);
  const project = useMemo(() => (project0.advisor ? project0 : { ...project0, advisor: draft }), [project0, draft]);
  const d = useMemo(() => (project.advisor ? deriveAdvisor(project, lib) : null), [project, lib, store?.version]);
  if (!store || !d) return <div class="page"><p>Loading library…</p></div>;
  const edit = (fn) => commit((p) => { p.advisor ??= structuredClone(draft); return fn(p.advisor, p); });
  const id = STEP[route.astep] ? route.astep : 'brief', Step = STEP[id];
  return (
    <div class="page panel-page advisor-page" data-testid={`advisor-step-${id}`}>
      <Step project={project} a={project.advisor} lib={lib} version={store.version} d={d} edit={edit} />
    </div>
  );
}

function QuestionsStep({ project, a, lib, version, d, edit }) {
  const set = (k, v) => edit((x) => { if (v === '' || v === null || v === undefined) delete x.answers[k]; else x.answers[k] = v; });
  const list = questionsFor(a);
  const left = list.filter((q) => !q.optional && a.answers[q.key] === undefined).length;
  return (
    <>
      <div class="row wrap"><h2 class="grow">Questions <span class="small muted">{left ? `${left} not answered yet` : 'all answered'}</span></h2>
        <button class="primary" onClick={() => goAdvisor('equipment')} data-testid="to-equipment">Next: equipment →</button></div>
      <p class="hint">Only questions your rules use are asked. Leave one on "Not sure" and BES uses the assumption shown, prints it, and you can change it later.</p>
      {project.advisor.issues.length === 0 && !d.rows.some((r) => r.type?.category !== 'panel') && <div class="card small"><p>The Advisor turns a list of equipment into a recommended control system, starters, instruments and panel parts, with the reason for each line, and a priced estimate.</p><p class="muted">It is an early estimate. It uses the rules in your Library and parts in your Catalogue, never a part number from anywhere else.</p></div>}
      <div class="card questions">
        {list.map((q) => {
          const v = a.answers[q.key], as = d.assumptions.find((x) => x.key === q.key);
          const options = q.key === 'platform' ? d.platforms.map((p) => ({ id: p.id, name: p.name })) : q.options;
          return (
            <div class="question" data-testid={`q-${q.key}`}>
              <label class="field"><span class="qlabel">{q.label}</span>
                {options ? (
                  <select value={v ?? ''} onChange={(e) => set(q.key, e.currentTarget.value)} aria-label={q.label}>
                    <option value="">(choose)</option>
                    {v && v !== UNSURE && !options.some((o) => o.id === v) && <option value={v}>(no longer in the rules)</option>}
                    {options.map((o) => <option value={o.id}>{o.name}</option>)}
                    <option value={UNSURE}>Not sure</option>
                  </select>
                ) : q.type === 'num' ? <NumInput value={v === UNSURE ? null : v ?? null} placeholder={`${q.assume}`} onCommit={(n) => { if (n !== null && (n < 0 || n > 200)) { toast('Spare must be between 0 and 200 %.', 'error'); return; } set(q.key, n); }} aria-label={q.label} />
                  : <TextInput value={v ?? ''} placeholder="for example Siemens, ABB" onCommit={(t) => set(q.key, t.trim())} aria-label={q.label} />}
              </label>
              <div class="small muted">{q.why}</div>
              {as && <div class={`small ${as.critical ? 'err' : 'warn'}`} data-testid={`assumed-${q.key}`}>{as.text}{as.critical ? '. Confirm this before ordering.' : ''}</div>}
            </div>
          );
        })}
      </div>
      <RulesUsed project={project} lib={lib} version={version} edit={edit} />
    </>
  );
}

/** The project keeps its own copy of the rules, so a later change in the Library never moves an old estimate. */
export function RulesUsed({ project, lib, version, edit }) {
  const diff = useMemo(() => rulesDiff(project, lib), [project.advisor.rules, lib, version]);
  const names = [...diff.added.map((n) => `new: ${n}`), ...diff.changed.map((n) => `changed: ${n}`), ...diff.removed.map((n) => `removed or switched off: ${n}`)];
  const update = async () => {
    if (!(await confirmBox({ title: 'Use the current rules', message: `This project will use the rules as they are in the Library now:\n${names.slice(0, 12).join('\n')}${names.length > 12 ? `\nand ${names.length - 12} more` : ''}\n\nLocked lines stay as they are.`, okLabel: 'Use them' }))) return;
    edit((a) => { a.rules = copyRules(lib); });
    toast('The project uses the current rules now.', 'ok');
  };
  return (
    <p class="small muted" data-testid="rules-used">{project.advisor.rules.filter((r) => r.kind === 'rule').length} rules in this project. <button class="small" onClick={() => navigate({ screen: 'library', libSection: 'advisor' })}>Open the rules in the Library</button>
      {names.length > 0 && <> <span class="warn">The Library has {names.length} rule change(s) this project does not use.</span> <button class="small" onClick={update} data-testid="rules-update">Use the current rules…</button></>}
    </p>
  );
}

export function Errors({ d, max = 8 }) {
  if (!d.errors.length) return null;
  return <div class="errorbox small" data-testid="advisor-errors"><b>{d.errors.length} problem(s) to fix before issuing</b><ul>{d.errors.slice(0, max).map((e) => <li>{e}</li>)}{d.errors.length > max && <li>… and {d.errors.length - max} more</li>}</ul></div>;
}
