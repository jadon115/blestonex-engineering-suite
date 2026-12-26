// Feeder list import: CSV / .xlsx file or text pasted from Excel, matched to a board's ways by load tag.
import { parseCSV } from '../library/tables.js';
import { parseAmount } from '../library/pricing.js';
import { newFeeder, parseCableSize, parseRating, isNum, LOAD_KINDS } from './model.js';

export const WAY_FIELDS = [
  { key: 'tag', label: 'Load tag', required: true, guess: /^(tag|load ?tag|equipment( ?tag)?|item|tag ?(no|number))\.?$/i },
  { key: 'description', label: 'Load name', guess: /^(load|description|name|service|equipment ?name|load ?(name|description))$/i },
  { key: 'kind', label: 'Kind (motor, lighting, sockets, spare)', guess: /^(kind|type|load ?type)$/i },
  { key: 'kW', label: 'kW', guess: /^(kw|power( ?\(?kw\)?)?|rating ?\(?kw\)?|motor ?kw)$/i },
  { key: 'kVA', label: 'kVA', guess: /^kva$/i },
  { key: 'A', label: 'Load current A', guess: /^(a|amps?|flc|load ?current|current)( ?\(?a\)?)?$/i },
  { key: 'pf', label: 'Power factor', guess: /^(pf|power ?factor|cos ?(phi|φ)?)$/i },
  { key: 'effPct', label: 'Efficiency %', guess: /^(eff|efficiency|eta)\.?( ?\(?%\)?)?$/i },
  { key: 'phases', label: 'Phases (1 or 3, or L1, L2, L3)', guess: /^(phases?|ph)$/i },
  { key: 'starter', label: 'Starter (DOL, SD, SS, VFD)', guess: /^(starter|starter ?type|starting( ?method)?)$/i },
  { key: 'inputA', label: 'Drive input current A', guess: /^(drive ?)?input( ?current)?( ?\(?a\)?)?$/i },
  { key: 'duty', label: 'Duty or standby', guess: /^(duty|duty ?\/ ?standby|status)$/i },
  { key: 'demand', label: 'Demand factor', guess: /^(demand|demand ?factor|df)$/i },
  { key: 'brkType', label: 'Breaker type', guess: /^(breaker ?type|protection( ?type)?)$/i },
  { key: 'In', label: 'Breaker A', guess: /^(breaker|breaker ?(rating|size)?( ?\(?a\)?)?|in)$/i },
  { key: 'Icu', label: 'Breaking capacity kA', guess: /^(icu|ka|breaking ?capacity)( ?\(?ka\)?)?$/i },
  { key: 'size', label: 'Cable size (4x35)', guess: /^(cable|cable ?size|size)( ?\(?mm(2|²)\)?)?$/i },
  { key: 'cableType', label: 'Cable type', guess: /^cable ?type$/i },
  { key: 'lengthM', label: 'Cable length m', guess: /^(length|cable ?length)( ?\(?m\)?)?$/i },
  { key: 'ratingA', label: 'Cable rating A', guess: /^(iz|cable ?rating|ampacity)( ?\(?a\)?)?$/i },
];

/** Column order assumed for pasted rows with no header. */
export const WAY_PASTE_ORDER = ['tag', 'description', 'kW', 'pf', 'effPct', 'starter', 'duty', 'In', 'size', 'lengthM'];

export function guessWayMapping(header) {
  const map = {};
  header.forEach((h, i) => {
    const t = String(h ?? '').trim();
    const f = WAY_FIELDS.find((x) => map[x.key] === undefined && x.guess.test(t));
    if (f) map[f.key] = i;
  });
  // a list with "Item" numbers and a separate tag column: the tag column wins
  const tag = header.findIndex((h) => /tag/i.test(String(h ?? '')));
  if (tag >= 0 && Object.values(map).every((i) => i !== tag)) map.tag = tag;
  return map;
}

/** Rows of a table or pasted text -> {rows, mapping, headerRow}. */
export function readWays(rows) {
  const m = guessWayMapping((rows[0] || []).map(String));
  if (m.tag !== undefined && Object.keys(m).length >= 2) return { rows, mapping: m, headerRow: true };
  const width = Math.max(0, ...rows.map((r) => r.length));
  return { rows, mapping: Object.fromEntries(WAY_PASTE_ORDER.slice(0, width).map((k, i) => [k, i])), headerRow: false };
}
export const parseWaysText = (text) => readWays(parseCSV(String(text || ''), text.includes('\t') ? '\t' : undefined));

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

/** One table row -> fields of a way, or throws with what is wrong. Only mapped, filled cells are returned. */
function readRow(cell) {
  const out = { breaker: {}, cable: {} };
  const num = (k, label, { max = Infinity, zero = false } = {}) => {
    const s = str(cell(k)).replace(/\s*(kw|kva|ka|a|m|%)$/i, '');
    if (!s) return undefined;
    const v = parseAmount(s);
    if (!isNum(v) || v < 0 || (!zero && v === 0) || v > max) throw new Error(`${label} "${str(cell(k))}" is not a valid number`);
    return v;
  };
  if (str(cell('description'))) out.description = str(cell('description'));
  const kind = str(cell('kind')).toLowerCase();
  if (kind) {
    const k = /mot|pump|blower|mixer|fan/.test(kind) ? 'motor' : /light/.test(kind) ? 'lighting' : /socket|outlet/.test(kind) ? 'sockets' : /spare/.test(kind) ? 'spare' : LOAD_KINDS.some((x) => x.id === kind && x.id !== 'board' && x.id !== 'panel') ? kind : 'other';
    out.kind = k;
  }
  const loads = ['kW', 'kVA', 'A'].map((u) => [u, num(u, u === 'A' ? 'Load current' : u)]).filter(([, v]) => v !== undefined);
  if (loads.length) [out.unit, out.load] = loads[0]; // kW first, then kVA, then A
  let pf = num('pf', 'Power factor', { max: 100 });
  if (pf !== undefined) { if (pf > 1) pf /= 100; out.pf = pf; }
  let eff = num('effPct', 'Efficiency', { max: 100 });
  if (eff !== undefined) { if (eff <= 1) eff = Math.round(eff * 1e6) / 1e4; out.effPct = eff; }
  const ph = str(cell('phases')).toUpperCase().replace(/\s+/g, '');
  if (ph) {
    if (/^L[123]$/.test(ph)) { out.phases = 1; out.line = ph; } else if (/^(1|1PH|1-?PHASE|SINGLE(PHASE)?|SP|SPN)$/.test(ph)) out.phases = 1; else if (/^(3|3PH|3-?PHASE|THREE(PHASE)?|TP|TPN)$/.test(ph)) { out.phases = 3; out.line = ''; } else throw new Error(`Phases "${str(cell('phases'))}" is not 1, 3, L1, L2 or L3`);
  }
  const st = str(cell('starter')).toLowerCase().replace(/[\s\-/]/g, '');
  if (st) {
    const v = /^(dol|direct|directonline)$/.test(st) ? 'DOL' : /^(sd|yd|stardelta|wyedelta)$/.test(st) ? 'SD' : /^(ss|soft|softstarter|softstart)$/.test(st) ? 'SS' : /^(vfd|vsd|drive|inverter|fc)$/.test(st) ? 'VFD' : /^(none|no|n\/?a)$/.test(st) ? '' : null;
    if (v === null) throw new Error(`Starter "${str(cell('starter'))}" is not DOL, SD, SS or VFD`);
    out.starter = v;
  }
  const inputA = num('inputA', 'Drive input current'); if (inputA !== undefined) out.inputA = inputA;
  const duty = str(cell('duty')).toLowerCase();
  if (duty) { if (/^(s|sb|stand-?by|standby)$/.test(duty)) out.duty = 'standby'; else if (/^(d|duty|running|run|continuous)$/.test(duty)) out.duty = 'duty'; else throw new Error(`Duty "${str(cell('duty'))}" is not duty or standby`); }
  let dem = num('demand', 'Demand factor', { max: 100, zero: true });
  if (dem !== undefined) { if (dem > 1) dem /= 100; out.demand = dem; }
  const bt = str(cell('brkType')).toUpperCase();
  if (bt) { const t = ['MCCB', 'MPCB', 'RCBO', 'MCB', 'ACB'].find((x) => bt.includes(x)) || (/FUSE/.test(bt) ? 'Fuse' : null); if (!t) throw new Error(`Breaker type "${str(cell('brkType'))}" is not known`); out.breaker.type = t; }
  if (str(cell('In'))) {
    const s = str(cell('In')), t = ['MCCB', 'MPCB', 'RCBO', 'MCB', 'ACB'].find((x) => s.toUpperCase().includes(x));
    const r = parseRating(s.replace(/[a-z]*cb|rcbo/i, '').trim());
    if (!r) throw new Error(`Breaker "${s}" is not a rating such as 100 or 13-18`);
    Object.assign(out.breaker, r); if (t) out.breaker.type = t;
  }
  const icu = num('Icu', 'Breaking capacity'); if (icu !== undefined) out.breaker.Icu = icu;
  if (str(cell('size'))) { const z = parseCableSize(cell('size')); if (!z) throw new Error(`Cable size "${str(cell('size'))}" is not like 4x35`); Object.assign(out.cable, z); }
  if (str(cell('cableType'))) out.cable.type = str(cell('cableType'));
  const len = num('lengthM', 'Cable length', { zero: true }); if (len !== undefined) out.cable.lengthM = len;
  const iz = num('ratingA', 'Cable rating'); if (iz !== undefined) out.cable.ratingA = iz;
  return out;
}

const LABEL = { description: 'name', effPct: 'efficiency', pf: 'power factor', inputA: 'input current', lengthM: 'length', mm2: 'cable size', cores: 'cable size', runs: 'cable size', In: 'breaker', min: 'breaker', ratingA: 'cable rating', Icu: 'breaking capacity' };

/** Compare imported rows with a board's ways. Returns {new, changed, unchanged, errors} like the I/O list import. */
export function previewWays(existing, rows, { mapping = {}, headerRow = true } = {}) {
  const res = { new: [], changed: [], unchanged: [], errors: [] };
  if (mapping.tag === undefined) { res.errors.push({ row: 0, message: 'Choose which column holds the load tag' }); return res; }
  const byTag = new Map(existing.filter((f) => f.tag && f.kind !== 'spare').map((f) => [f.tag.toUpperCase(), f]));
  const seen = new Map();
  rows.forEach((r, i) => {
    if (headerRow && i === 0) return;
    const row = i + 1, cell = (k) => (mapping[k] === undefined ? undefined : r[mapping[k]]);
    if (!r.some((c) => str(c))) return;
    const tag = str(cell('tag')), spare = /^spare/i.test(tag);
    if (!tag) { res.errors.push({ row, message: 'No tag' }); return; }
    if (!spare && seen.has(tag.toUpperCase())) { res.errors.push({ row, message: `Tag ${tag} is also on row ${seen.get(tag.toUpperCase())}; only the first is used` }); return; }
    seen.set(tag.toUpperCase(), row);
    let inc;
    try { inc = readRow(cell); } catch (e) { res.errors.push({ row, message: e.message }); return; }
    if (spare || inc.kind === 'spare') { res.new.push({ row, incoming: { ...inc, tag: '', kind: 'spare' }, label: 'Spare' }); return; }
    inc.tag = tag;
    const old = byTag.get(tag.toUpperCase());
    if (!old) { res.new.push({ row, incoming: inc, label: tag }); return; }
    const diffs = new Set();
    for (const [k, v] of Object.entries(inc)) {
      if (k === 'breaker' || k === 'cable') { for (const [q, x] of Object.entries(v)) if (x !== old[k][q]) diffs.add(LABEL[q] || `${k} ${q}`); } else if (k !== 'tag' && v !== old[k]) diffs.add(LABEL[k] || k);
    }
    (diffs.size ? res.changed : res.unchanged).push({ row, incoming: inc, existing: old, diffs: [...diffs], label: tag });
  });
  return res;
}

/** Apply the ticked rows to a project draft. selected: Set of row numbers. */
export function applyWays(project, boardId, preview, selected) {
  let added = 0, changed = 0;
  for (const n of preview.new) {
    if (!selected.has(n.row)) continue;
    const kind = n.incoming.kind || (n.incoming.unit === 'kVA' ? 'other' : 'motor');
    project.feeders.push(newFeeder(project, boardId, { ...n.incoming, kind }));
    added++;
  }
  for (const c of preview.changed) {
    if (!selected.has(c.row)) continue;
    const f = project.feeders.find((x) => x.id === c.existing.id);
    if (!f) continue;
    const { breaker, cable, ...rest } = c.incoming;
    Object.assign(f, rest, { breaker: { ...f.breaker, ...breaker }, cable: { ...f.cable, ...cable } });
    changed++;
  }
  return { added, changed };
}
