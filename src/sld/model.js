// SLD: data of the power supply. Sources and the drawing settings live in project.sld, boards in
// project.assemblies (type 'board'), outgoing ways in project.feeders. Everything calculated or drawn is
// derived from these (derive.js, sheets.js) and never stored.
import { newId } from '../core/model.js';
import { isNum, nextTag } from '../panel/model.js';

export const SOURCE_KINDS = [
  { id: 'transformer', name: 'Transformer', prefix: '-T' },
  { id: 'utility', name: 'Utility supply (low voltage)', prefix: '-U' },
  { id: 'generator', name: 'Generator', prefix: '-G' },
  { id: 'solar', name: 'Solar inverter', prefix: '-PV' },
];
export const LOAD_KINDS = [
  { id: 'motor', name: 'Motor' }, { id: 'lighting', name: 'Lighting' }, { id: 'sockets', name: 'Sockets' }, { id: 'other', name: 'Other load' },
  { id: 'board', name: 'Another board' }, { id: 'panel', name: 'Panel from Panel Designer' }, { id: 'spare', name: 'Spare way' },
];
export const STARTERS = [{ id: '', name: 'none' }, { id: 'DOL', name: 'DOL' }, { id: 'SD', name: 'Star-delta' }, { id: 'SS', name: 'Soft starter' }, { id: 'VFD', name: 'VFD' }];
export const BREAKER_TYPES = ['MCB', 'MCCB', 'ACB', 'MPCB', 'RCBO', 'Fuse'];
export const SWITCH_TYPES = ['Switch', ...BREAKER_TYPES];
export const CHANGEOVERS = [{ id: 'none', name: 'none' }, { id: 'manual', name: 'manual' }, { id: 'auto', name: 'automatic' }];
export const LOAD_UNITS = ['kW', 'kVA', 'A'];
export const LINES = ['L1', 'L2', 'L3'];

const structured = (base, fields) => {
  const f = structuredClone(fields);
  for (const k of ['breaker', 'cable', 'changeover', 'mainSwitch']) if (f[k] && base[k]) f[k] = { ...base[k], ...f[k] };
  return { ...base, ...f };
};

export function createSld() {
  return {
    voltage: 400, voltage1: 230, hz: 50, // between phases, phase to neutral
    vdLighting: 3, vdOther: 5, // voltage drop limits in %, added up from the source
    sources: [], sheetSize: 'A3', docNumber: '', title: '',
    issues: [], // {code, date, by, description, fingerprint, at}
  };
}

const breaker = (type = 'MCCB') => ({ tag: '', type, In: null, min: null, Icu: null, itemId: '' }); // min: lowest setting of an MPCB
/** ratingA: current rating of one run from the maker's table, before the derating factor. */
const cable = () => ({ tag: '', type: '', cores: 4, mm2: null, material: 'Cu', runs: 1, lengthM: null, ratingA: null, derate: 1, ratingRef: '', itemId: '' });

export function createSource(fields = {}) {
  return structured({
    id: newId('src'), kind: 'transformer', tag: '-T1', name: '', boardId: '', kVA: null, phases: 3,
    hvKV: 11, ukPct: null, // transformer
    faultKA: null, // utility: fault level given by the supplier
    pf: 0.8, // generator: rated power factor
    parallel: false, // solar: runs together with the main supply, never alone
    breaker: breaker(), cable: cable(), itemId: '', accept: '', acceptFor: [],
  }, fields);
}

export function createBoard(fields = {}) {
  return structured({
    id: newId('brd'), type: 'board', tag: '+MDB', name: '', location: '',
    changeover: { mode: 'none', tag: '-QC1', In: null, itemId: '' },
    mainSwitch: { tag: '-Q0', type: 'Switch', In: null, Icu: null, itemId: '' }, // In empty = no main switch drawn
    meter: false, enclosureItemId: '', manualLines: [],
  }, fields);
}

export function createFeeder(fields = {}) {
  return structured({
    id: newId('way'), boardId: '', tag: '', description: '', kind: 'motor', refId: '', // board or panel this way feeds
    load: null, unit: 'kW', pf: null, effPct: null, phases: 3, line: '', // line: L1-L3 of a single-phase way
    starter: '', inputA: null, // VFD or soft starter: input current from its datasheet
    duty: 'duty', demand: 1, breaker: breaker(), cable: cable(), starterItemId: '',
    accept: '', acceptFor: [], // the engineer's reason, and which failed checks it covers: breaker, cable, icu, drop, overload
  }, fields);
}

export const boardsOf = (project) => (project.assemblies || []).filter((a) => a.type === 'board');
export const waysOf = (project, boardId) => (project.feeders || []).filter((f) => f.boardId === boardId);

/** What a way is called: a way to a board or panel carries that board's or panel's own tag. */
export function wayTag(project, f) {
  if (f.kind === 'board' || f.kind === 'panel') return (project.assemblies || []).find((a) => a.id === f.refId)?.tag || '';
  return f.tag || '';
}

const cableTags = (project, boardId) => [...waysOf(project, boardId).map((f) => f.cable.tag), ...(project.sld?.sources || []).filter((s) => s.boardId === boardId).map((s) => s.cable.tag)];
const breakerTags = (project, boardId) => {
  const b = boardsOf(project).find((x) => x.id === boardId);
  return [...waysOf(project, boardId).map((f) => f.breaker.tag), ...(project.sld?.sources || []).filter((s) => s.boardId === boardId).map((s) => s.breaker.tag), b?.mainSwitch.tag, b?.changeover.tag];
};

/** A new way on a board, with the next free breaker and cable tags. */
export function newFeeder(project, boardId, fields = {}) {
  const f = createFeeder({ ...fields, boardId });
  f.breaker.tag = nextTag('-Q', 1, new Set(breakerTags(project, boardId)));
  f.cable.tag = f.kind === 'spare' ? '' : nextTag('-W', 1, new Set(cableTags(project, boardId)));
  return f;
}

export function newSource(project, kind, boardId) {
  const k = SOURCE_KINDS.find((x) => x.id === kind);
  const s = createSource({ kind, boardId, tag: nextTag(k.prefix, 1, new Set(project.sld.sources.map((x) => x.tag))) });
  tagSource(project, s);
  return s;
}

/** Breaker and cable tags of a source, free on the board it feeds. Mutates the source. */
export function tagSource(project, s) {
  const others = { ...project, sld: { ...project.sld, sources: project.sld.sources.filter((x) => x.id !== s.id) } };
  s.breaker.tag = nextTag('-QS', 1, new Set(breakerTags(others, s.boardId)));
  s.cable.tag = nextTag('-WS', 1, new Set(cableTags(others, s.boardId)));
}

export function newBoard(project, fields = {}) {
  const taken = new Set((project.assemblies || []).map((a) => a.tag));
  const tag = fields.tag || (!taken.has('+MDB') ? '+MDB' : nextTag('+DB', 1, taken));
  return createBoard({ ...fields, tag });
}

/** Remove a board with its ways; ways and sources that fed it stay, unconnected. Mutates the project. */
export function removeBoard(project, id) {
  project.assemblies = project.assemblies.filter((a) => a.id !== id);
  project.feeders = project.feeders.filter((f) => f.boardId !== id);
  for (const f of project.feeders) if (f.refId === id) f.refId = '';
  for (const s of project.sld.sources) if (s.boardId === id) s.boardId = '';
}

/** "100" -> {In: 100}, "13-18" -> {min: 13, In: 18}; null when it is neither. */
export function parseRating(v) {
  const s = String(v ?? '').trim().replace(/\s*A$/i, '').replace(/,/g, '.');
  if (!s) return { In: null, min: null };
  const m = /^(\d+(?:\.\d+)?)(?:\s*(?:-|–|to|\.{2,3})\s*(\d+(?:\.\d+)?))?$/i.exec(s);
  if (!m) return null;
  const a = Number(m[1]), b = m[2] === undefined ? null : Number(m[2]);
  if (b === null) return { In: a, min: null };
  return a < b ? { min: a, In: b } : null;
}
export const ratingText = (b) => (isNum(b?.In) ? (isNum(b.min) ? `${b.min}-${b.In}` : String(b.In)) : '');

/** "4x35", "4C x 35mm²", "2x(4x120)", "3 x 2.5 mm2" -> {runs, cores, mm2}; null when not understood. */
export function parseCableSize(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/mm²|mm2|sqmm|mm/g, '').replace(/×|\*/g, 'x').replace(/,/g, '.').replace(/\s+/g, '');
  if (!s) return { runs: 1, cores: null, mm2: null };
  const m = /^(?:(\d+)x\()?(\d+)(?:c|core)?x?(\d+(?:\.\d+)?)\)?$/.exec(/x|c/.test(s) ? s : '');
  if (!m || !/[xc]/.test(s.replace(/^\d+x\(/, ''))) return null;
  return { runs: m[1] ? Number(m[1]) : 1, cores: Number(m[2]), mm2: Number(m[3]) };
}
export const cableSize = (c) => (isNum(c?.mm2) ? `${c.runs > 1 ? `${c.runs}x(` : ''}${c.cores}x${c.mm2}${c.runs > 1 ? ')' : ''}` : '');

export { isNum };
