// Project Advisor data: the answers, the equipment list, the engineer's choices, and the project's own copy of the
// rules. Recommendations and the BOQ are worked out from these each time (derive.js), never stored; an issue keeps
// a frozen copy of its lines.
import { newId } from '../core/model.js';
import { isNum, nextTag, SIGNALS } from '../panel/model.js';
import { itemKey } from '../library/model.js';
import { snapshotItem } from '../library/projectUse.js';

export const UNSURE = '?';
export const CATEGORIES = [{ id: 'motor', name: 'Motor' }, { id: 'valve', name: 'Valve' }, { id: 'instrument', name: 'Field instrument' }, { id: 'panel', name: 'Control panel' }];
const yesNo = [{ id: 'yes', name: 'Yes' }, { id: 'no', name: 'No' }];

/** assume: used for "Not sure" or no answer, and printed. always: asked even when no rule reads it. */
export const QUESTIONS = [
  { key: 'platform', label: 'Which control platform?', short: 'Control platform', why: 'Decides the controller and the I/O modules. "Not sure" compares every platform in your rules.', always: true, assume: '' },
  { key: 'spare', label: 'How much spare I/O, in %?', short: 'Spare I/O', why: 'Added to every signal count before the modules are chosen.', type: 'num', always: true, assume: 20, unit: '%' },
  { key: 'voltage', label: 'Supply voltage between phases?', short: 'Supply voltage', why: 'Drives, starters and the panel supply are chosen for it.', options: ['400', '415', '380'].map((id) => ({ id, name: `${id} V` })), always: true, assume: '400', unit: 'V' },
  { key: 'location', label: 'Where does the control panel stand?', short: 'Panel location', why: 'Decides the enclosure protection.', options: [{ id: 'indoor', name: 'Indoor' }, { id: 'outdoor', name: 'Outdoor' }], assume: 'outdoor' },
  { key: 'hazardous', label: 'Is any equipment in a hazardous (explosive) area?', short: 'Hazardous area', why: 'If yes, you mark the equipment and BES adds barriers and reminders.', options: yesNo, always: true, assume: 'no', critical: true },
  { key: 'unstable', label: 'Does the mains supply fail often?', short: 'Mains fails often', why: 'If yes, the PLC gets a 24 V DC backup.', options: yesNo, assume: 'yes' },
  { key: 'hmi', label: 'Does the operator need a display on the panel?', short: 'Operator display', why: 'Adds a touch display.', options: yesNo, assume: 'yes' },
  { key: 'budget', label: 'Budget level?', short: 'Budget level', why: 'Changes only the order of parts that already fit. It never lowers a rating or a protection level.', options: [{ id: 'economy', name: 'Economy: lowest price first' }, { id: 'standard', name: 'Standard: your makes first, then price' }, { id: 'best', name: 'Best: your makes first, then delivery time' }], always: true, assume: 'standard' },
  { key: 'makes', label: 'Which makes do you prefer? Separate them with commas, best first.', short: 'Preferred makes', why: 'When several parts fit, these come first. Leave empty for no preference.', type: 'text', always: true, assume: '', optional: true },
];

/** What a rule's condition can look at. */
export const FIELDS = [
  { key: 'category', label: 'Equipment is a', options: CATEGORIES }, { key: 'type', label: 'Equipment type', options: 'types' },
  { key: 'kW', label: 'Motor kW', num: true }, { key: 'speed', label: 'Motor speed', options: [{ id: 'fixed', name: 'fixed' }, { id: 'variable', name: 'variable' }] },
  { key: 'phases', label: 'Phases', num: true }, { key: 'duty', label: 'Duty', options: [{ id: 'duty', name: 'duty' }, { id: 'standby', name: 'standby' }] }, { key: 'ex', label: 'In a hazardous area', options: yesNo },
  ...SIGNALS.map((s) => ({ key: s, label: `Its ${s} signals`, num: true })),
  { key: 'motors', label: 'Motors in the job', num: true }, { key: 'motors3', label: 'Three-phase motors in the job', num: true },
  ...QUESTIONS.filter((q) => ['voltage', 'location', 'unstable', 'hmi', 'budget'].includes(q.key)).map((q) => ({ key: q.key, label: `Answer: ${q.short}`, options: q.options })),
];
export const OPS = ['=', '!=', '<', '<=', '>', '>='];
export const MATCH_OPS = ['>=', '<=', '=', 'has', 'has not', 'filled', 'range includes'];
export const PER = ['each', ...SIGNALS];
export const PLACEHOLDERS = ['kW', 'ratedA', 'voltage', 'type', 'spec', 'measure', 'typeWhy'];

const str = (v) => typeof v === 'string';
/** Problems of a library record (type, rule or platform). A record with problems is never used. */
export function recordProblems(r) {
  const out = [];
  if (!r || typeof r !== 'object') return ['Not a record'];
  if (!str(r.name) || !r.name.trim()) out.push('It has no name');
  if (r.kind === 'type') {
    if (!CATEGORIES.some((c) => c.id === r.category)) out.push('It has no kind of equipment');
    if (!Array.isArray(r.signals)) out.push('Its signal list is damaged');
    else {
      const seen = new Set();
      for (const s of r.signals) {
        if (!SIGNALS.includes(s?.signal)) out.push(`Signal "${s?.name || ''}" has no signal type`);
        const k = String(s?.suffix || '').toUpperCase();
        if (seen.has(k)) out.push(k ? `Tag ending ${k} is used twice` : 'Only one signal can have no tag ending'); seen.add(k);
      }
    }
  } else if (r.kind === 'rule') {
    if (!str(r.role) || !r.role.trim()) out.push('It does not say what it decides');
    if (!str(r.why) || !r.why.trim()) out.push('It gives no reason');
    if (!Array.isArray(r.when) || !Array.isArray(r.suggest)) return [...out, 'Its conditions or suggestions are damaged'];
    if (!r.when.length) out.push('It has no condition, so it would apply to everything');
    if (!r.suggest.length && !String(r.advice || '').trim()) out.push('It suggests nothing and gives no advice');
    for (const w of r.when) {
      const f = FIELDS.find((x) => x.key === w?.field);
      if (!f || !OPS.includes(w.op)) out.push('A condition is not complete');
      else if (f.num ? !isNum(Number(w.value)) || String(w.value).trim() === '' : !String(w.value ?? '').trim()) out.push(`Condition "${f.label}" needs a ${f.num ? 'number' : 'value'}`);
      else if (!f.num && !['=', '!='].includes(w.op)) out.push(`Condition "${f.label}" can only use = or !=`);
    }
    const texts = [r.why];
    for (const g of r.suggest) {
      if (!String(g?.fn || '').trim() || !String(g?.spec || '').trim()) out.push('Every suggestion needs a function and a specification');
      if (!(Number(g?.qty) > 0) || !PER.includes(g?.per)) out.push(`"${g?.fn || 'Suggestion'}" needs a quantity above 0`);
      if (!Array.isArray(g?.match)) out.push(`"${g?.fn || 'Suggestion'}" has a damaged match list`);
      else for (const m of g.match) { if (!m?.field || !MATCH_OPS.includes(m.op) || (m.op !== 'filled' && !String(m.value ?? '').trim())) out.push(`"${g.fn}": a part check is not complete`); texts.push(m?.value); }
      texts.push(g?.fn, g?.spec);
    }
    for (const t of texts) for (const [, k] of String(t ?? '').matchAll(/\{([^}]*)\}/g)) if (!PLACEHOLDERS.includes(k)) out.push(`{${k}} is not known. Use ${PLACEHOLDERS.slice(0, 3).map((x) => `{${x}}`).join(', ')}`);
  } else if (r.kind === 'platform') {
    if (!String(r.series || '').trim()) out.push('It does not name the module series');
    if (!Array.isArray(r.cpus) || !r.cpus.length) out.push('It has no controller');
    else for (const c of r.cpus) { if (!String(c?.partNumber || '').trim()) out.push('A controller has no part number'); if (c?.max !== null && c?.max !== undefined && !(isNum(c.max) && c.max >= 0)) out.push(`${c.partNumber}: the module limit is not a number`); }
    if (!Array.isArray(r.extras)) out.push('Its extra parts are damaged');
  } else if (r.kind === 'word') {
    if (!/^(?:type|answer|speed):.+|^skip$/.test(r.means || '')) out.push('Choose what the word means');
  } else out.push('Unknown kind of record');
  return [...new Set(out)];
}

/** Library changes that bring in the starter records: new ones, and newer versions of ones nobody touched. */
export function starterChanges(lib, defaults) {
  const out = [];
  for (const d of defaults) {
    const have = lib.advisor.get(d.id);
    if (!have || (have.builtin && have.builtin < d.builtin && !have.edited && have.status !== 'reviewed')) out.push({ coll: 'advisor', id: d.id, value: structuredClone(d) });
  }
  return out;
}

const plainRule = ({ builtin, edited, ...r }) => r;
export const copyRules = (lib) => [...lib.advisor.values()].filter((r) => r.kind !== 'word' && r.enabled && !recordProblems(r).length).map((r) => plainRule(structuredClone(r)));

/** Differences between the project's copy of the rules and the library: {added, changed, removed} names. */
export function rulesDiff(project, lib) {
  const mine = new Map(project.advisor.rules.map((r) => [r.id, r])), now = new Map(copyRules(lib).map((r) => [r.id, r]));
  const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
  const s = (r) => JSON.stringify(r, (k, v) => sorted(v));
  return {
    added: [...now.values()].filter((r) => !mine.has(r.id)).map((r) => r.name),
    changed: [...now.values()].filter((r) => mine.has(r.id) && s(mine.get(r.id)) !== s(r)).map((r) => r.name),
    removed: [...mine.values()].filter((r) => !now.has(r.id)).map((r) => r.name),
  };
}

export function createAdvisor(lib) {
  const a = { answers: {}, equipment: [], choices: {}, conflicts: {}, manualLines: [], brief: { text: '', added: '' }, rules: copyRules(lib), parts: [], docNumber: '', issues: [] };
  const panel = a.rules.find((r) => r.id === 'eq_panel');
  if (panel) a.equipment.push(newEquipment(a, panel));
  return a;
}

export const typesOf = (a) => a.rules.filter((r) => r.kind === 'type');
export function newEquipment(a, type, fields = {}) {
  return { id: newId('eq'), typeId: type.id, tag: nextTag(type.prefix, type.start, new Set(a.equipment.map((e) => e.tag))), description: type.name.replace(/,.*$/, ''), kW: null, ratedA: null, phases: type.phases || 3, duty: 'duty', ex: false, signals: structuredClone(type.signals), ...fields };
}
/** Another type for a row: its signals come from the new type, and the tag follows when it was a standard one. */
export function changeType(a, eq, type) {
  const old = typesOf(a).find((t) => t.id === eq.typeId);
  eq.typeId = type.id; eq.signals = structuredClone(type.signals); eq.phases = type.phases || 3;
  if (old && eq.description === old.name.replace(/,.*$/, '')) eq.description = type.name.replace(/,.*$/, '');
  if (!old || old.prefix !== type.prefix) eq.tag = nextTag(type.prefix, type.start, new Set(a.equipment.filter((e) => e !== eq).map((e) => e.tag)));
  if (type.category !== 'motor') { eq.kW = null; eq.ratedA = null; }
}

export const signalTag = (eq, s) => (s.suffix ? `${eq.tag.replace(/^[-+=]/, '')}-${s.suffix}` : eq.tag);

/** Keep copies of library items in the project: price (catalogue) and technical data (advisor.parts). Mutates the draft. */
export function keepParts(project, lib, ids) {
  for (const id of new Set(ids)) {
    const it = lib?.items.get(id);
    if (!it) continue;
    if (!project.catalogue.some((c) => c.id === id)) project.catalogue.push(snapshotItem(it, lib));
    if (!project.advisor.parts.some((c) => c.id === id)) project.advisor.parts.push(structuredClone({ id, manufacturer: it.manufacturer, partNumber: it.partNumber, description: it.description, category: it.category, unit: it.unit, tech: it.tech || {}, notes: it.notes || '', supply: { leadTimeWeeks: it.supply?.leadTimeWeeks ?? null, preferred: it.supply?.preferred !== false } }));
  }
}

/** Every part the Advisor can choose from: the library, then the project's own copies of parts the library lacks. */
export function partPool(project, lib) {
  const pool = new Map(lib ? lib.items : []);
  const keys = new Set([...pool.values()].map((i) => itemKey(i.manufacturer, i.partNumber)));
  for (const p of project.advisor?.parts || []) if (!pool.has(p.id) && !keys.has(itemKey(p.manufacturer, p.partNumber))) pool.set(p.id, p);
  return pool;
}
