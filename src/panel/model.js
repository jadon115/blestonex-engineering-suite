// Panel Designer data: panels (assemblies), their receivers (PLC cards, analysers), I/O rows, cables.
// Pure functions only, unit-tested in Node. Everything drawn or listed (schematics, terminal plan,
// cable schedule, BOQ) is derived from these rows each time, never stored.
import { newId } from '../core/model.js';

export const SIGNALS = ['AI', 'AO', 'DI', 'DO'];
export const WIRINGS = ['2-wire', '4-wire'];
export const RECEIVER_KINDS = [{ id: 'plc', name: 'PLC card' }, { id: 'analyser', name: 'Analyser / other device' }];

/** DIN 47100 core colours (first 12), the usual code for multi-core instrument cable such as LiYCY / Li2YCYv. */
export const DIN47100 = ['WH', 'BN', 'GN', 'YE', 'GY', 'PK', 'BU', 'RD', 'BK', 'VT', 'GYPK', 'RDBU'];

/** Fields an allocation sets, and which can be locked by a hand edit. */
export const ALLOC_FIELDS = ['barrier', 'terminals', 'receiver', 'cable', 'jb'];

/** Alarm limits a loop can carry, lowest first. */
export const ALARMS = ['LL', 'L', 'H', 'HH'];

export function createPanel(fields = {}) {
  const tag = fields.tag || '+PNL1';
  return {
    id: newId('asm'),
    type: 'panel',
    tag, // IEC 81346 location, e.g. +PLC01
    structure: `=${tag.replace(/^[+=]/, '')}`, // function / sheet structure, e.g. =PLC01
    name: '',
    location: '',
    enclosureItemId: '',
    controlVoltage: '24 V DC',
    pos24: '/24V',
    pos0: '/0V',
    docNumber: '',
    sheetSize: '', // '' = project default
    barrierPrefix: '-T',
    barrierStart: 1,
    strips: { AI: { tag: '-X1', start: 1 }, AO: { tag: '-X2', start: 1 }, DI: { tag: '-X3', start: 1 }, DO: { tag: '-X4', start: 1 } },
    sparePct: 10,
    terminalItemId: '', // catalogue item used for every feed-through terminal of the typicals
    fuseTerminalItemId: '', // catalogue item used for every fused terminal of the typicals
    byOthers: false, // an existing panel: its terminals and channels are typed, never allocated, and it stays out of the schematics and BOQ
    screenEarth: 'panel', // field cable screens on loop sheets: 'panel' (earthed at the panel end only) | 'none' (not shown)
    spurStart: 101, // first tag number of the short cables between instruments and junction boxes
    cablePrefix: '-W',
    cableStart: 1,
    multiCable: { type: 'Li2YCYv', cores: 8, mm2: 1.0, itemId: '' }, // shared by loops to the same field location
    singleCable: { type: 'LiYCY', cores: 2, mm2: 1.0, itemId: '' }, // loops with no field location
    receivers: [],
    rules: [{ signal: 'AI', ex: 'any', typicalId: 'typ_rn221n_loop' }],
    issues: [], // issued revisions: {code, date, by, description, fingerprint}
    loopDocNumber: '', // '' = made from the project number and panel tag
    loopIssues: [], // issued loop sheets: {code, date, by, description, rowIds, fingerprints:{rowId: text}}
    ...structuredClone(fields),
  };
}

export function createReceiver(fields = {}) {
  return {
    id: newId('rx'),
    kind: 'plc', // 'plc' | 'analyser'
    tag: '-A1',
    name: '',
    itemId: '',
    signal: 'AI',
    channels: 4,
    firstChannel: 0,
    plusPin: 'AI{n}+', // pin pattern; {n} = channel number. Enter the real pins from the card's manual once.
    minusPin: 'AI{n}-',
    ...structuredClone(fields),
  };
}

export function createIoRow(fields = {}) {
  return {
    id: newId('io'),
    assemblyId: '',
    tag: '',
    description: '',
    signal: 'AI',
    range: { low: 4, high: 20, unit: 'mA' },
    wiring: '2-wire',
    ex: false,
    fieldLocation: '',
    receiverKind: 'plc', // which kind of receiver the loop lands on
    typicalId: '', // '' = proposed by the panel's rules
    params: {}, // per-row overrides of the typical's parameters
    alloc: {}, // {barrier, strip, t1, receiverId, channel, cableId, pair}
    locks: {}, // {barrier:true, terminals:true, receiver:true, cable:true, jb:true}
    jbId: '', // junction box the loop runs through, '' = straight to the panel. alloc then also has {spurId, jt1}
    detail: {}, // loop sheet only: {alarms:{LL,L,H,HH}, plcTag, make, model, sheetNo}
    ...structuredClone(fields),
  };
}

export function createCable(fields = {}) {
  return {
    id: newId('cab'),
    assemblyId: '',
    tag: '-W1',
    type: 'Li2YCYv',
    cores: 8,
    mm2: 1.0,
    coreColours: DIN47100.slice(0, 8),
    from: '',
    to: '',
    lengthM: null,
    gland: '',
    itemId: '',
    auto: false, // made by Allocate; removed again when no loop uses it
    jbId: '', // multi-core cable between the panel and this junction box
    spurFor: '', // short cable between a junction box and this I/O row's instrument
    ...structuredClone(fields),
  };
}

/** Junction box of a panel, kept with the panels in project.assemblies. */
export function createJunctionBox(fields = {}) {
  return {
    id: newId('jb'),
    type: 'jb',
    assemblyId: '', // its panel
    tag: '-JB1',
    name: '',
    location: '',
    strip: '-XJ1',
    start: 1,
    screens: true, // one terminal per loop carries the cable screen through
    maxTerminals: null, // terminals that fit, when known
    itemId: '',
    terminalItemId: '',
    ...structuredClone(fields),
  };
}

export function jbsOf(project, panelId) {
  return (project.assemblies || []).filter((a) => a.type === 'jb' && a.assemblyId === panelId);
}

/** A new junction box with a tag no other assembly has and a strip name no other box of the panel has. */
export function newJunctionBox(project, panelId, fields = {}) {
  const tags = new Set((project.assemblies || []).map((a) => a.tag));
  const strips = new Set(jbsOf(project, panelId).map((j) => j.strip));
  const tag = fields.tag || nextTag('-JB', 1, tags);
  const n = /(\d+)\D*$/.exec(tag)?.[1];
  const strip = n && !strips.has(`-XJ${n}`) ? `-XJ${n}` : nextTag('-XJ', 1, strips);
  return createJunctionBox({ assemblyId: panelId, strip, ...fields, tag });
}

/** Send a row through a junction box ('' = straight to the panel). Its cable cores are allocated again. Mutates the row. */
export function setJunctionBox(row, jbId) {
  if ((row.jbId || '') === (jbId || '')) return;
  row.jbId = jbId || '';
  row.alloc = { ...(row.alloc || {}) };
  row.locks = { ...(row.locks || {}) };
  for (const k of ['cableId', 'pair', 'spurId', 'jt1']) delete row.alloc[k];
  delete row.locks.cable; delete row.locks.jb;
}

/** Remove a junction box: its loops go straight to the panel again. Mutates the project. */
export function removeJunctionBox(project, jbId) {
  for (const r of project.ioPoints || []) if (r.jbId === jbId) setJunctionBox(r, '');
  project.cables = project.cables.filter((c) => c.jbId !== jbId && !(c.spurFor && !project.ioPoints.find((r) => r.id === c.spurFor)?.jbId));
  project.assemblies = project.assemblies.filter((a) => a.id !== jbId);
}

export function coreColoursFor(cores) {
  const n = Math.max(0, Math.floor(Number(cores) || 0));
  return Array.from({ length: n }, (_, i) => DIN47100[i] || String(i + 1));
}

/** Pin name for a channel from a pattern like "AI{n}+" or "{n+1}". */
export function pinName(pattern, n) {
  return String(pattern ?? '').replace(/\{n(?:\+(\d+))?\}/g, (_, add) => String(n + (add ? Number(add) : 0)));
}

export function rowsOf(project, panelId) {
  return (project.ioPoints || []).filter((r) => r.assemblyId === panelId);
}
export function cablesOf(project, panelId) {
  return (project.cables || []).filter((c) => c.assemblyId === panelId);
}
export function panelsOf(project) {
  return (project.assemblies || []).filter((a) => a.type === 'panel');
}

/** Ex rule match: 'any' | 'yes' | 'no'. */
function exMatch(rule, row) {
  return !rule.ex || rule.ex === 'any' || (rule.ex === 'yes') === !!row.ex;
}

/** Typical for a row: the row's own choice, else the first panel rule that fits. Returns {typicalId, source}. */
export function typicalFor(panel, row) {
  if (row.typicalId === 'none') return { typicalId: '', source: 'none' };
  if (row.typicalId) return { typicalId: row.typicalId, source: 'row' };
  for (const r of panel.rules || []) {
    if (r.signal && r.signal !== row.signal) continue;
    if (!exMatch(r, row)) continue;
    if (r.typicalId) return { typicalId: r.typicalId, source: 'rule' };
  }
  return { typicalId: '', source: 'none' };
}

/** Signal a typical serves, from its name/parameters: the RN221N loop serves AI. Unknown typicals fit any signal. */
export function typicalSignal(typ) {
  if (!typ) return '';
  if (typ.signal) return typ.signal;
  if (typ.id === 'typ_rn221n_loop' || /4-20\s*mA/i.test(typ.name || '')) return 'AI';
  return '';
}

/** Next free tag with a prefix and a number (e.g. -T3), skipping taken ones. */
export function nextTag(prefix, start, taken) {
  let n = Math.max(1, Number(start) || 1);
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Normalise a row typed or imported (numbers, upper-case signal). */
export function normaliseRow(r) {
  const out = { ...r, range: { ...(r.range || {}) } };
  out.tag = String(out.tag || '').trim();
  out.signal = String(out.signal || 'AI').trim().toUpperCase();
  out.range.low = num(out.range.low);
  out.range.high = num(out.range.high);
  out.range.unit = String(out.range.unit ?? '').trim();
  return out;
}

/** Per-row problems that do not need the library (duplicate tags, ranges, signal). */
export function rowProblems(rows) {
  const out = new Map();
  const add = (id, level, message) => { if (!out.has(id)) out.set(id, []); out.get(id).push({ level, message }); };
  const seen = new Map();
  for (const r of rows) {
    if (!r.tag) add(r.id, 'error', 'Tag is empty');
    else if (seen.has(r.tag.toUpperCase())) { add(r.id, 'error', `Tag ${r.tag} is used twice`); add(seen.get(r.tag.toUpperCase()), 'error', `Tag ${r.tag} is used twice`); }
    else seen.set(r.tag.toUpperCase(), r.id);
    if (!SIGNALS.includes(r.signal)) add(r.id, 'error', `Signal type "${r.signal}" is not one of ${SIGNALS.join(', ')}`);
    const { low, high } = r.range || {};
    if (low !== null && low !== undefined && !isNum(low)) add(r.id, 'error', 'Range low is not a number');
    if (high !== null && high !== undefined && !isNum(high)) add(r.id, 'error', 'Range high is not a number');
    if (isNum(low) && isNum(high) && !(low < high)) add(r.id, 'error', 'Range low must be below range high');
  }
  return out;
}

/** Fill-series for tags: QIT-101 -> QIT-102. Returns '' when there is no number at the end. */
export function nextInSeries(tag) {
  const m = /^(.*?)(\d+)(\D*)$/.exec(String(tag || ''));
  if (!m) return '';
  const n = String(Number(m[2]) + 1).padStart(m[2].length, '0');
  return `${m[1]}${n}${m[3]}`;
}
