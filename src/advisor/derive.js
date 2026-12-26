// Project Advisor calculations: signal counts, control system, rules, and the estimate BOQ. Pure functions.
// Every line says why it is there and shows its working. A part number appears only when that part is in the
// Library (or in the project's own copies); otherwise the line stays a specification.
import { isNum } from '../panel/model.js';
import { boqBook, itemFinder } from '../panel/derive.js';
import { priceOf, itemKey } from '../library/model.js';
import { parseAmount } from '../library/pricing.js';
import { QUESTIONS, UNSURE, CATEGORIES, partPool, recordProblems, signalTag } from './model.js';

export const SIGNALS = ['DI', 'DO', 'AI', 'AO']; // the order the Advisor lists them in
export const GROUPS = ['Control system', 'Motors', 'Valves', 'Field instruments', 'Panel'];
const GROUP_OF = { motor: 'Motors', valve: 'Valves', instrument: 'Field instruments', panel: 'Panel' };
const SIG_NAME = { DI: 'Digital inputs', DO: 'Digital outputs', AI: 'Analogue inputs', AO: 'Analogue outputs' };
const SIG_SPEC = { DI: 'digital input module, 24 V DC', DO: 'digital output module, 24 V DC', AI: 'analogue input module, 4-20 mA', AO: 'analogue output module, 4-20 mA' };
export const EXCLUDED = 'Not included: cables, terminals, ducting, labels, labour, transport and commissioning. Add them as manual lines.';

const num = (v) => { const n = parseAmount(v); return isNum(n) ? n : null; };
const flat = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, '');
/** 14 signals + 20 % = 16.8 -> 17. Binary noise (10 x 1.1 = 11.000000000000002) must not add a channel. */
export const withSpare = (count, spare) => Math.ceil(Math.round(count * (100 + spare) * 1e6) / 1e8);

export const isDiscontinued = (it) => /discontinu|spare parts only|obsolete|end of life|phase[d -]*out/i.test(`${it?.seed?.lifecycle || ''} ${it?.notes || ''}`);
const nameOf = (it) => `${it.manufacturer} ${it.partNumber}`.trim();

// ---------- answers ----------

export function readAnswers(a) {
  const values = {}, assumptions = [];
  for (const q of QUESTIONS) {
    const raw = a.answers[q.key], given = raw !== undefined && raw !== null && raw !== '' && raw !== UNSURE;
    values[q.key] = given ? raw : q.assume;
    if (given || q.optional || q.key === 'platform') continue;
    const name = q.options?.find((o) => o.id === q.assume)?.name ?? `${q.assume}${q.unit ? ` ${q.unit}` : ''}`;
    assumptions.push({ key: q.key, critical: !!q.critical, text: `${q.short}: ${name} assumed (${raw === UNSURE ? 'not sure' : 'not answered'})` });
  }
  return { values, assumptions };
}

/** Questions worth asking: the fixed ones, and those a rule in use looks at. */
export function questionsFor(a) {
  const used = new Set(a.rules.filter((r) => r.kind === 'rule').flatMap((r) => (r.when || []).map((w) => w.field)));
  return QUESTIONS.filter((q) => q.always || used.has(q.key));
}

// ---------- rules ----------

function compare(left, op, right) {
  if (op === '=' || op === '!=') { const l = num(left), r = num(right), same = l !== null && r !== null ? l === r : flat(left) === flat(right); return op === '=' ? same : !same; }
  const l = num(left), r = num(right);
  if (l === null || r === null) return false;
  return op === '<' ? l < r : op === '<=' ? l <= r : op === '>' ? l > r : l >= r;
}
export const ruleApplies = (rule, ctx) => rule.when.every((w) => compare(ctx[w.field], w.op, w.value));

/** Fill {kW} and the like. missing lists the names that have no value. */
export function fill(text, ctx) {
  const missing = [];
  const out = String(text ?? '').replace(/\{([^}]*)\}/g, (_, k) => { const v = ctx[k]; if (v === null || v === undefined || v === '') { missing.push(k); return '?'; } return String(v); });
  return { text: out, missing };
}

/** 'yes' | 'no' | 'unknown' (the part or the job lacks the figure). */
function checkPart(it, m, ctx) {
  const have = ['description', 'manufacturer', 'partNumber'].includes(m.field) ? it[m.field] : it.tech?.[m.field];
  const empty = have === undefined || have === null || String(have).trim() === '';
  if (m.op === 'filled') return empty ? 'no' : 'yes';
  const want = fill(m.value, ctx);
  if (want.missing.length) return 'unknown';
  if (m.op === 'has not') return flat(have).includes(flat(want.text)) ? 'no' : 'yes';
  if (empty) return 'unknown';
  if (m.op === 'has') return flat(have).includes(flat(want.text)) ? 'yes' : 'no';
  if (m.op === '=') return compare(have, '=', want.text) ? 'yes' : 'no';
  const w = num(want.text);
  if (w === null) return 'unknown';
  if (m.op === 'range includes') { const r = /(\d+(?:[.,]\d+)?)\s*(?:-|–|\.{2,3}|…|to)\s*(\d+(?:[.,]\d+)?)/.exec(String(have)); if (!r) return 'unknown'; return num(r[1]) <= w && w <= num(r[2]) ? 'yes' : 'no'; }
  const h = num(have);
  if (h === null) return 'unknown';
  return (m.op === '>=' ? h >= w : h <= w) ? 'yes' : 'no';
}
const checkAll = (it, match, ctx) => { const r = match.map((m) => checkPart(it, m, ctx)); return r.includes('no') ? 'no' : r.includes('unknown') ? 'unknown' : 'yes'; };

// ---------- ranking parts that fit ----------

function ranker(ans, sellOf) {
  const makes = String(ans.makes || '').split(/[,;]/).map(flat).filter(Boolean);
  const key = {
    current: (it) => (isDiscontinued(it) ? 1 : 0),
    make: (it) => { const i = makes.findIndex((m) => flat(it.manufacturer).includes(m)); return (i < 0 ? 99 : i) + (it.supply?.preferred === false ? 0.5 : 0); },
    price: (it) => sellOf(it) ?? Infinity,
    lead: (it) => (isNum(it.supply?.leadTimeWeeks) ? it.supply.leadTimeWeeks : Infinity),
  };
  const order = { economy: ['current', 'price', 'make', 'lead'], best: ['current', 'make', 'lead', 'price'] }[ans.budget] || ['current', 'make', 'price', 'lead'];
  const cmp = (x, y) => { for (const k of order) { const p = key[k](x), q = key[k](y); if (p !== q) return p < q ? -1 : 1; } return nameOf(x).localeCompare(nameOf(y)); };
  return { cmp, make: key.make };
}

/** Parts for one suggestion: best first. With a "at least" check only the smallest size that is enough counts as fitting. */
function partsFor(sug, ctx, pool, rank) {
  const res = { fits: [], larger: [], unknown: 0 };
  if (!sug.match.length) return res; // nothing to check a part against: never picked by itself
  for (const it of pool) {
    if (it.category !== sug.category) continue;
    const r = checkAll(it, sug.match, ctx);
    if (r === 'yes') res.fits.push(it); else if (r === 'unknown') res.unknown++;
  }
  const size = sug.match.find((m) => m.op === '>=');
  if (size && res.fits.length) {
    const v = (it) => num(it.tech?.[size.field]), min = Math.min(...res.fits.map(v));
    res.larger = res.fits.filter((it) => v(it) > min).sort((a, b) => v(a) - v(b) || rank.cmp(a, b));
    res.fits = res.fits.filter((it) => v(it) === min);
  }
  res.fits.sort(rank.cmp);
  return res;
}

// ---------- control system ----------

const takesCurrent = (it) => { const r = String(it.tech?.range || ''); return !r.trim() || /mA|current|\bI\b/i.test(r); };
const channelsOf = (it) => { const n = num(it.tech?.channels); return n > 0 ? n : 0; };

/** Best module of a platform for n channels, with its quantity. */
function pickModule(pf, sig, n, ctx) {
  const list = ctx.pool.filter((it) => it.category === 'plc-io' && it.tech?.signal === sig && flat(it.tech?.series) === flat(pf.series) && channelsOf(it) && (sig[0] !== 'A' || takesCurrent(it)));
  const rows = list.map((it) => ({ it, qty: Math.ceil(n / channelsOf(it)) }));
  const priced = rows.length > 0 && rows.every((r) => ctx.sellOf(r.it) !== null);
  const byPrice = (a, b) => (priced ? ctx.sellOf(a.it) * a.qty - ctx.sellOf(b.it) * b.qty : 0);
  rows.sort((a, b) => isDiscontinued(a.it) - isDiscontinued(b.it) || byPrice(a, b) || a.qty - b.qty || channelsOf(a.it) - channelsOf(b.it) || nameOf(a.it).localeCompare(nameOf(b.it)));
  const own = ctx.poolById.get(ctx.choices[`ctl|${pf.id}|${sig}`]?.itemId);
  if (own) { const ch = own.tech?.signal === sig ? channelsOf(own) : 0; return { it: own, qty: ch ? Math.ceil(n / ch) : null, others: rows.filter((r) => r.it.id !== own.id), chosen: true }; }
  return rows.length ? { ...rows[0], others: rows.slice(1) } : { it: null, qty: null, others: [] };
}

/** One platform worked out for the job: controller, modules per signal, and whether they fit. */
export function solvePlatform(pf, counts, need, ctx) {
  const opts = [];
  const own = ctx.choices[`ctl|${pf.id}|CPU`]?.itemId;
  const rows = pf.cpus.map((c, i) => ({ c, i, it: ctx.poolByKey.get(itemKey(c.manufacturer, c.partNumber)) })).filter((r) => r.it);
  if (own && ctx.poolById.has(own) && !rows.some((r) => r.it.id === own)) rows.push({ c: { max: null, source: 'not confirmed' }, i: 99, it: ctx.poolById.get(own) });
  if (!rows.length) rows.push({ c: { max: null, source: '' }, i: 0, it: null });
  for (const { c, i, it } of rows) {
    const on = { DI: num(c.di ?? it?.tech?.di) || 0, DO: num(c.do ?? it?.tech?.do) || 0, AI: 0, AO: 0 }; // on-board analogue is never counted: often 0-10 V only
    const mods = {}; let total = 0, gaps = 0, cost = it ? ctx.sellOf(it) : null, old = it && isDiscontinued(it) ? 1 : 0;
    for (const s of SIGNALS) {
      if (!counts[s]) continue;
      const rest = Math.max(0, need[s] - on[s]);
      const m = rest ? pickModule(pf, s, rest, ctx) : null;
      mods[s] = { need: need[s], onboard: Math.min(on[s], need[s]), rest, m };
      if (!rest) continue;
      total += m.qty ?? 1; // a missing module still takes at least one place
      if (!m.it || !m.qty) gaps++;
      else { const p = ctx.sellOf(m.it); cost = cost === null || p === null ? null : cost + p * m.qty; if (isDiscontinued(m.it)) old = 1; }
    }
    opts.push({ pf, c, i, cpu: it, mods, total, gaps, old, cost: gaps || !it ? null : cost, fits: isNum(c.max) ? total <= c.max : null });
  }
  const f = (o) => (o.fits === true ? 0 : o.fits === null ? 1 : 2);
  const allPriced = opts.every((o) => o.cost !== null);
  opts.sort((a, b) => (own ? (b.cpu?.id === own) - (a.cpu?.id === own) : 0) || f(a) - f(b) || a.old - b.old || (allPriced ? a.cost - b.cost : 0) || a.total - b.total || a.i - b.i);
  return { ...opts[0], others: opts.slice(1) };
}

function ioWork(sig, count, spare, x) {
  const w = [[`${SIG_NAME[sig].replace(/s$/, '')} signals`, String(count)], [`Spare ${spare}%`, String(Math.round(count * spare) / 100)], ['Channels needed (rounded up)', String(x.need)]];
  if (x.onboard) w.push(['Already on the controller', String(x.onboard)], ['Channels still needed', String(x.rest)]);
  if (x.m?.it && x.m.qty) w.push(['Channels per module', String(channelsOf(x.m.it))], ['Modules', String(x.m.qty)]);
  return w;
}
/** "One module would be enough at 14% spare", when one module less still leaves room for every signal. */
function spareHint(count, spare, onboard, m) {
  if (!m?.it || !(m.qty > 1)) return '';
  const room = channelsOf(m.it) * (m.qty - 1) + onboard;
  const pct = Math.floor((room / count - 1) * 100 + 1e-9);
  if (room < count || pct >= spare) return '';
  return `${m.qty - 1} module${m.qty > 2 ? 's' : ''} would be enough at ${pct}% spare.`;
}
const summary = (o) => [o.cpu ? o.cpu.partNumber : 'no controller in the Library', ...SIGNALS.filter((s) => o.mods[s]?.rest).map((s) => (o.mods[s].m.it ? `${o.mods[s].m.qty ?? '?'} × ${o.mods[s].m.it.partNumber}` : `no ${s} module in the Library`))].join(', ');

// ---------- the whole job ----------

/** Works out everything the Advisor shows. lib may be null (a .bes on a laptop with another library). */
export function deriveAdvisor(project, lib) {
  const a = project.advisor, errors = [], open = [], advice = [];
  const { values: ans, assumptions } = readAnswers(a);
  const spare = num(ans.spare) ?? 20;
  const poolById = partPool(project, lib), pool = [...poolById.values()];
  const poolByKey = new Map(pool.map((it) => [itemKey(it.manufacturer, it.partNumber), it]));
  const snaps = new Map(project.catalogue.map((c) => [c.id, c.price?.sell])); // the project's own prices come first
  const sellOf = (it) => { const live = lib?.items.get(it.id); const v = snaps.get(it.id) ?? (live ? priceOf(live, lib).sell : null); return isNum(v) ? v : null; };
  const rank = ranker(ans, sellOf);
  const good = a.rules.filter((r) => { const p = recordProblems(r); if (p.length) open.push(`"${r?.name || 'A rule'}" is not used: ${p[0]}`); return !p.length; });
  const types = new Map(good.filter((r) => r.kind === 'type').map((t) => [t.id, t]));
  const rules = good.filter((r) => r.kind === 'rule').sort((x, y) => (x.order ?? 999) - (y.order ?? 999) || x.name.localeCompare(y.name));
  const platforms = good.filter((r) => r.kind === 'platform').sort((x, y) => (x.order ?? 999) - (y.order ?? 999) || x.name.localeCompare(y.name));

  // equipment and signals
  const counts = { DI: 0, DO: 0, AI: 0, AO: 0 }, tags = new Map(), sigTags = new Map();
  const rows = a.equipment.map((eq) => {
    const type = types.get(eq.typeId) || null, problems = [], own = { DI: 0, DO: 0, AI: 0, AO: 0 };
    const tag = String(eq.tag || '').trim(), name = tag || eq.description || 'A row';
    if (!type) problems.push('Choose an equipment type');
    if (!tag) problems.push('It has no tag');
    else if (tags.has(tag.toUpperCase())) problems.push(`Tag ${tag} is used twice`);
    tags.set(tag.toUpperCase(), eq.id);
    if (type?.category === 'motor' && !(eq.kW > 0)) problems.push('Enter the motor kW');
    for (const s of eq.signals) {
      if (!SIGNALS.includes(s.signal)) { problems.push(`Signal "${s.name || ''}" has no type`); continue; }
      counts[s.signal]++; own[s.signal]++;
      if (isNum(s.low) && isNum(s.high) && !(s.low < s.high)) problems.push(`${s.name}: range low must be below high`);
      const t = signalTag({ ...eq, tag }, s).toUpperCase();
      if (tag && sigTags.has(t)) problems.push(`Signal tag ${t} is used twice`);
      sigTags.set(t, eq.id);
    }
    problems.forEach((p) => errors.push(`${name}: ${p}`));
    return { eq, type, name, counts: own, problems, starter: '', rules: [] };
  });
  if (!a.equipment.length) errors.push('The equipment list is empty');
  const need = Object.fromEntries(SIGNALS.map((s) => [s, withSpare(counts[s], spare)]));

  const lines = new Map();
  const put = (l) => {
    const have = lines.get(l.key);
    if (!have) { lines.set(l.key, l); return; }
    have.qty += l.qty; for (const t of l.tags) if (!have.tags.includes(t)) have.tags.push(t);
  };

  // control system
  const ctx = { pool, poolById, poolByKey, sellOf, choices: a.choices };
  let control = null, solutions = [];
  if (SIGNALS.some((s) => counts[s])) {
    solutions = platforms.map((pf) => solvePlatform(pf, counts, need, ctx));
    const picked = solutions.find((s) => s.pf.id === ans.platform);
    if (picked) control = picked;
    else if (solutions.length) {
      const f = (o) => (o.fits === true ? 0 : o.fits === null ? 1 : 2), mk = (o) => (o.cpu ? rank.make(o.cpu) : 999);
      const priced = solutions.every((o) => o.cost !== null);
      const price = (x, y) => (priced ? x.cost - y.cost : 0), make = (x, y) => mk(x) - mk(y);
      const tooMany = (o) => (o.fits === false ? 1 : 0);
      // a make the engineer named comes before a make whose modules happen to be complete in the Library
      const [k1, k2] = ans.budget === 'economy' ? [price, make] : [make, price];
      control = [...solutions].sort((x, y) => (x.cpu ? 0 : 1) - (y.cpu ? 0 : 1) || tooMany(x) - tooMany(y) || x.old - y.old || k1(x, y) || x.gaps - y.gaps || f(x) - f(y) || k2(x, y) || (x.pf.order ?? 999) - (y.pf.order ?? 999))[0];
      assumptions.unshift({ key: 'platform', critical: false, text: `Control platform: ${control.pf.name} assumed (${ans.platform && ans.platform !== UNSURE ? 'the chosen platform is not in the rules' : a.answers.platform === UNSURE ? 'not sure' : 'not answered'})` });
    } else errors.push('There is no control platform in the rules');
  }
  if (control) {
    const { pf, cpu, c, total } = control, G = 'Control system';
    const base = { group: G, ruleId: pf.id, ruleName: pf.name, ruleStatus: pf.status, source: '', tags: [], notes: [], alternatives: [], work: [] };
    const alt = solutions.filter((s) => s.pf.id !== pf.id).map((s) => ({ platformId: s.pf.id, title: s.pf.name, text: `${summary(s)}${s.fits === false ? '. Too many modules for its controller' : ''}${s.old ? '. Being discontinued' : ''}` }));
    const limit = isNum(c.max) ? `${total} I/O module${total === 1 ? '' : 's'} needed; this controller takes ${c.max}` : `${total} I/O module${total === 1 ? '' : 's'} needed; the limit of this controller is not checked`;
    const on = ['DI', 'DO'].filter((s) => control.mods[s]?.onboard).map((s) => `${control.mods[s].onboard} ${s}`);
    const others = control.others.filter((o) => o.cpu).map((o) => ({ itemId: o.cpu.id, title: nameOf(o.cpu), text: `${o.total} module(s) needed${isNum(o.c.max) ? `, takes ${o.c.max}` : ', limit not checked'}` }));
    put({ ...base, key: `ctl|${pf.id}|CPU`, fn: 'Controller', qty: 1, category: 'plc-cpu', spec: `${pf.name} controller for ${total} I/O module(s)`, item: cpu, why: `${limit}${on.length ? `. Its own ${on.join(' and ')} are used first` : ''}`, source: c.source || '', notes: [...(isNum(c.max) ? [] : ['Module limit not checked']), ...(pf.note ? [pf.note] : []), 'Memory, speed and communication ports are not checked'], alternatives: [...others, ...alt], work: [['I/O modules', String(total)], ['Controller takes', isNum(c.max) ? String(c.max) : 'not checked']] });
    for (const s of SIGNALS) {
      const x = control.mods[s];
      if (!x || !x.rest) continue;
      const hint = spareHint(counts[s], spare, x.onboard, x.m);
      const why = `${counts[s]} signal${counts[s] === 1 ? '' : 's'} + ${spare}% spare = ${x.need} channel${x.need === 1 ? '' : 's'}${x.onboard ? `, ${x.onboard} on the controller` : ''}`;
      const notes = [];
      if (x.m.it && !x.m.qty) notes.push(`${x.m.it.partNumber} has no channel count for ${s} in the Library, so the quantity is not worked out`);
      if (s === 'AI' && x.m.it && !String(x.m.it.tech?.range || '').trim()) notes.push('The Library does not say which signals this module takes. Check that it takes 4-20 mA.');
      put({ ...base, key: `ctl|${pf.id}|${s}`, fn: SIG_NAME[s], qty: x.m.qty ?? 1, qtyOpen: !x.m.qty, category: 'plc-io', spec: x.m.it ? `${pf.series} ${SIG_SPEC[s]}` : `${pf.series} ${SIG_SPEC[s]}, for ${x.rest} channels in total`, item: x.m.it, why, work: ioWork(s, counts[s], spare, x), hint, notes, alternatives: [...x.m.others.map((r) => ({ itemId: r.it.id, title: nameOf(r.it), text: `${r.qty} × ${channelsOf(r.it)} channels${isDiscontinued(r.it) ? '. Being discontinued' : ''}` })), ...alt] });
    }
    pf.extras.forEach((x, i) => {
      const qty = x.per === 'module' ? total : x.per === 'bus' ? (total ? 1 : 0) : 1;
      if (!qty) return;
      put({ ...base, key: `ctl|${pf.id}|x${i}`, fn: x.fn, qty, category: 'plc-acc', spec: x.spec, item: x.partNumber ? poolByKey.get(itemKey(x.manufacturer, x.partNumber)) || null : null, why: x.per === 'module' ? `One for each of the ${total} I/O modules` : x.per === 'bus' ? 'One at the end of the expansion modules' : `Needed with ${pf.name}` });
    });
  }

  // rules, equipment by equipment
  const isMotor = (r) => r.type?.category === 'motor';
  const job = { motors: rows.filter(isMotor).length, motors3: rows.filter((r) => isMotor(r) && r.eq.phases === 3).length };
  const conflicts = [];
  for (const r of rows) {
    if (!r.type || (isMotor(r) && !(r.eq.kW > 0))) continue;
    const c = { ...ans, ...job, ...r.counts, category: r.type.category, type: r.type.id, kW: r.eq.kW, ratedA: r.eq.ratedA, speed: r.type.speed, phases: r.eq.phases, duty: r.eq.duty, ex: ans.hazardous === 'yes' && r.eq.ex ? 'yes' : 'no' };
    const words = { ...c, type: r.type.name.replace(/,.*$/, ''), spec: r.type.spec, measure: r.type.measure, typeWhy: r.type.why || 'Listed in your equipment' };
    const byRole = new Map();
    for (const rule of rules) if (ruleApplies(rule, c)) byRole.set(rule.role, [...(byRole.get(rule.role) || []), rule]);
    if (isMotor(r) && ![...byRole.values()].flat().some((x) => x.starter || x.suggest.length)) open.push(`${r.name}: no rule covers this motor`);
    for (const [role, list] of byRole) {
      const key = `${r.eq.id}|${role}`;
      let rule = list[0];
      if (list.length > 1) {
        const mine = list.find((x) => x.id === a.conflicts[key]);
        conflicts.push({ key, tag: r.name, role, rules: list, chosen: mine?.id || '' });
        if (mine) rule = mine; else errors.push(`${r.name}: ${list.length} rules decide "${role}". Choose one in Recommendations`);
      }
      r.rules.push(rule);
      if (rule.starter) r.starter = rule.starter;
      if (rule.advice) { const t = advice.find((x) => x.text === rule.advice); if (t) t.tags.push(r.name); else advice.push({ text: rule.advice, tags: [r.name] }); }
      rule.suggest.forEach((g, i) => {
        const qty = Number(g.qty) * (g.per === 'each' ? 1 : r.counts[g.per]);
        if (!(qty > 0)) return;
        const spec = fill(g.spec, words).text, fn = fill(g.fn, words).text;
        const p = partsFor(g, words, pool, rank);
        const wants = g.match.map((m) => ({ m, f: fill(m.value, words) }));
        const lacks = [...new Set(wants.flatMap((w) => w.f.missing))];
        const notes = [];
        if (lacks.includes('ratedA')) { notes.push('Enter the nameplate current in the equipment list so BES can match the setting range'); if (!open.includes(`${r.name}: nameplate current not entered`)) open.push(`${r.name}: nameplate current not entered`); }
        if (!g.match.length) notes.push('BES cannot check parts for this line. You choose the part.');
        else if (p.unknown && !lacks.length) notes.push(`${p.unknown} part(s) of this category lack the data to be checked`);
        const best = p.fits[0] || p.larger[0] || null;
        const others = [...p.fits, ...p.larger].filter((it) => it !== best).slice(0, 6).map((it) => ({ itemId: it.id, title: nameOf(it), text: `${it.description || ''}${isDiscontinued(it) ? ' (being discontinued)' : ''}` }));
        // a rated current changes which breaker fits, so motors with different currents never share that line
        const sizeKey = wants.filter((w) => /ratedA/.test(String(w.m.value))).map((w) => w.f.text).join();
        put({ key: `${rule.id}|${i}|${spec}${sizeKey ? `|${sizeKey}` : ''}`, group: GROUP_OF[r.type.category], fn, qty, category: g.category, spec, item: best, why: fill(rule.why, words).text, ruleId: rule.id, ruleName: rule.name, ruleStatus: rule.status, source: rule.source, tags: [r.name], notes, alternatives: others, work: wants.map((w) => [`Part check: ${w.m.field} ${w.m.op}`, w.m.op === 'filled' ? 'yes' : w.f.text]), check: { match: g.match, words } });
      });
    }
    if (r.eq.ex && ans.hazardous !== 'yes') open.push(`${r.name} is marked hazardous, but the hazardous area question says no`);
  }
  if (ans.hazardous === 'yes' && !rows.some((r) => r.eq.ex)) open.push('The job has a hazardous area, but no equipment is marked');

  // the engineer's choices on top
  const out = [];
  for (const l of lines.values()) {
    const ch = a.choices[l.key] || {}, own = ch.itemId ? poolById.get(ch.itemId) : null;
    if (l.category === 'plc-acc' || !l.key.startsWith('ctl|')) { if (own) l.item = own; }
    l.chosen = !!own; l.suggestedQty = l.qty;
    if (ch.itemId && !own) { l.notes.push('The part you chose is no longer in the Library'); }
    if (own && l.check?.match.length) { const r = checkAll(own, l.check.match, l.check.words); if (r === 'no') l.bad = `${own.partNumber} does not meet the specification`; else if (r === 'unknown') l.notes.push(`${own.partNumber} lacks the data to be checked`); }
    if (own && l.key.endsWith('|CPU') && control && !control.pf.cpus.some((c) => itemKey(c.manufacturer, c.partNumber) === itemKey(own.manufacturer, own.partNumber))) l.notes.push(`${own.partNumber} is not listed under ${control.pf.name} in your rules`);
    if (isNum(ch.qty)) { l.qty = ch.qty; l.qtyOpen = false; }
    if (ch.skip) l.skip = ch.skip;
    delete l.check;
    if (ch.locked) {
      const was = ch.locked, id = l.item?.id || '';
      const moved = was.itemId !== id || was.qty !== l.qty || was.spec !== l.spec;
      out.push({ ...l, ...was, item: was.itemId ? poolById.get(was.itemId) || null : null, locked: true, skip: l.skip, notes: moved ? [`Locked. BES would now suggest ${l.qty} × ${l.item ? l.item.partNumber : l.spec}`, ...l.notes] : l.notes, moved, bad: l.bad && was.itemId === id ? l.bad : '' });
    } else out.push(l);
  }
  for (const [key, ch] of Object.entries(a.choices)) if (ch.locked && !lines.has(key)) out.push({ ...ch.locked, key, item: ch.locked.itemId ? poolById.get(ch.locked.itemId) || null : null, locked: true, orphan: true, skip: ch.skip || '', notes: ['Locked. The job no longer calls for this line. Unlock it to remove it.'], alternatives: [], suggestedQty: 0 });
  out.sort((x, y) => GROUPS.indexOf(x.group) - GROUPS.indexOf(y.group));

  // module limit again with the lines as they now stand (locks and typed quantities included)
  if (control) {
    const cpu = out.find((l) => l.key === `ctl|${control.pf.id}|CPU`);
    const n = SIGNALS.reduce((t, s) => { const l = out.find((x) => x.key === `ctl|${control.pf.id}|${s}`); return t + (l && !l.skip ? l.qty : 0); }, 0);
    const c = cpu?.item && control.pf.cpus.find((x) => itemKey(x.manufacturer, x.partNumber) === itemKey(cpu.item.manufacturer, cpu.item.partNumber));
    if (cpu && !cpu.skip && isNum(c?.max) && n > c.max) { cpu.bad = `${cpu.item.partNumber} takes ${c.max} I/O module${c.max === 1 ? '' : 's'}, but ${n} are needed`; }
    for (const s of SIGNALS) { // enough channels after a typed quantity, a lock or another controller?
      const l = out.find((x) => x.key === `ctl|${control.pf.id}|${s}`), x = control.mods[s];
      if (!l?.item || !x || l.skip) continue;
      const ch = channelsOf(l.item);
      if (ch && l.item.tech?.signal === s && ch * l.qty + x.onboard < counts[s]) l.bad = `${l.qty} × ${ch} channels is not enough for ${counts[s]} signals`;
      else if (ch && l.item.tech?.signal === s && ch * l.qty < x.rest) l.notes.push(`Less than ${spare}% spare`);
      if (l.item.tech?.signal && l.item.tech.signal !== s) l.bad = `${l.item.partNumber} is a ${l.item.tech.signal} module`;
      else if (l.item.tech?.series && flat(l.item.tech.series) !== flat(control.pf.series)) l.bad = `${l.item.partNumber} is a ${l.item.tech.series} module, not ${control.pf.series}`;
    }
    control.pf.extras.forEach((x, i) => { // terminal blocks and the like follow the modules as they now stand
      const key = `ctl|${control.pf.id}|x${i}`, l = out.find((y) => y.key === key);
      if (x.per !== 'module' || !l || l.locked || isNum(a.choices[key]?.qty) || l.qty === n) return;
      l.qty = n; l.suggestedQty = n; l.why = `One for each of the ${n} I/O modules`;
    });
  }
  for (const l of out) {
    if (l.skip) continue;
    if (l.bad) errors.push(`${l.fn}: ${l.bad}`);
    if (l.item && isDiscontinued(l.item)) { l.notes.push(`Being discontinued: ${l.item.seed?.lifecycle || l.item.notes}`); open.push(`${l.item.partNumber} is being discontinued`); }
    if (l.moved || l.orphan) open.push(`${l.fn} is locked and no longer matches the job`);
    if (l.qtyOpen) open.push(`${l.fn}: quantity not worked out`);
  }
  const active = out.filter((l) => !l.skip), noPart = active.filter((l) => !l.item).length;
  if (noPart) open.push(`${noPart} line(s) are specifications without a part`);
  for (const x of assumptions) if (x.critical) open.unshift(`${x.text}. Confirm this before ordering`);
  const unreviewed = new Set(active.filter((l) => l.ruleStatus !== 'reviewed').map((l) => l.ruleName));

  // estimate BOQ
  const finder = itemFinder(project, lib), book = boqBook(finder, sellOf);
  for (const l of active) {
    if (l.item && finder.byId(l.item.id)) book.addItem(l.item.id, l.qty, l.fn);
    else book.add(`spec:${l.key}`, { itemId: null, manufacturer: '', partNumber: '', description: l.spec, unit: 'each', unresolved: true }, l.qty, l.fn);
  }
  const boq = book.finish(a.manualLines);
  return { answers: ans, spare, assumptions, rows, counts, need, control, solutions, platforms, types: [...types.values()], lines: out, conflicts, noPart, unreviewed: [...unreviewed], advice, open: [...new Set(open)], errors: [...new Set(errors)], boq, categoryName: (id) => CATEGORIES.find((c) => c.id === id)?.name || '' };
}

/** What a lock keeps of a line. */
export const freeze = (l) => ({ group: l.group, fn: l.fn, qty: l.qty, category: l.category, spec: l.spec, itemId: l.item?.id || '', why: l.why, ruleId: l.ruleId, ruleName: l.ruleName, ruleStatus: l.ruleStatus, source: l.source, tags: [...l.tags], work: l.work, hint: '' });
