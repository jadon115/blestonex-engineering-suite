// BES project model: creation, validation, migration and small domain rules.
// Pure functions only (no DOM), so everything here is unit-tested in Node.

export const SCHEMA = 'bes.project';
export const SCHEMA_VERSION = 6; // 2: library snapshot (catalogue), parts list (boqLines), symbol standard; 3: Panel Designer (typicals snapshot, sheet size); 4: Loops (junction boxes, loop details); 5: SLD (sources, boards, feeders); 6: Project Advisor

export function newId(prefix = 'id') {
  const rnd = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${rnd}`;
}

export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** dd.mm.yyyy, the style used on European/Nigerian drawings. */
export function formatDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

export const BLESTONEX_PARTY = Object.freeze({
  id: 'party_blestonex',
  name: 'BLESTONEX GLOBAL SERVICES LTD',
  regLine: 'RC 8363089',
  website: 'www.blestonex.com',
  // Built-in vector logo: the logo sheet PDF, cropped to the primary variant.
  logo: { kind: 'builtin-pdf', asset: 'blestonex-logo.pdf', crop: { left: 70, bottom: 112, right: 146, top: 194 } },
  colours: { primary: '#006633', accent: '#D4AF37' },
});

export function createProject({ number = '', name = '', client = '', site = '' } = {}) {
  const now = new Date().toISOString();
  return {
    schema: SCHEMA,
    schemaVersion: SCHEMA_VERSION,
    id: newId('prj'),
    createdAt: now,
    updatedAt: now,
    meta: { number, name, client, site, issuingPartyId: BLESTONEX_PARTY.id, markedBy: '' },
    parties: [structuredClone(BLESTONEX_PARTY)],
    settings: {
      outputSize: 'original', // 'original' | 'A3'
      deltaLabel: 'revision', // 'revision' | 'change'
      keepCloudsOnAsBuilt: false,
      correctedCopy: false, // issuing also makes the corrected drawing without the side panel
      fileNamePattern: '{doc}_{rev}_{kind}',
      symbolStandard: 'iec', // 'iec' | 'ansi'
      sheetSize: 'A4', // generated drawings (Panel Designer, Loops): 'A4' | 'A3', landscape
      loopCheckValues: true, // loop sheets carry the 0-100 % check table
    },
    catalogue: [], // snapshots of library items this project uses, with the price they had
    boqLines: [], // manual parts list: {id, itemId, qty, note}
    typicals: [], // snapshots of library typicals the project uses
    files: [], // {id, name, mime, size, kind: 'pdf'|'image'|'derived-image'}
    sets: [], // drawing sets (one imported document)
    sheets: [],
    changes: [],
    marks: [],
    revisions: [],
    // Engineering model collections (used by later modules; validated now so the schema is fixed).
    locations: [], assemblies: [], devices: [], ioPoints: [], terminals: [], wires: [], cables: [], feeders: [],
    sld: null, // SLD settings and sources, made on first use (src/sld/model.js)
    advisor: null, // Project Advisor: answers, equipment, choices, rules, made on first use (src/advisor/model.js)
  };
}

export function createSet({ fileId, name }) {
  return {
    id: newId('set'),
    fileId,
    name,
    docNumber: '',
    originalBy: '',
    originalRev: '',
    originalRevDate: '',
    template: null, // {fields:{docNumber,page,structure,title,titleBlock}: rect, grid?}
  };
}

export function createSheet({ setId, fileId, pageIndex, kind, widthPt, heightPt }) {
  return {
    id: newId('sh'),
    setId,
    fileId,
    pageIndex,
    kind, // 'vector' | 'raster' | 'blank'
    widthPt,
    heightPt,
    docNumber: '',
    page: '',
    structure: '',
    title: '',
    hidden: false,
    pageMode: 'keep', // 'keep' | 'rebrand' | 'new'
    scale: null, // {unitsPerPt, unit:'mm'} after calibration
    grid: null, // {edges:[x...], labels:[...]} column grid
  };
}

// ---------- validation ----------

const isStr = (v) => typeof v === 'string';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isPt = (p) => p && isNum(p.x) && isNum(p.y);

export const MARK_TOOLS = ['cloud', 'line', 'wire', 'symbol', 'text', 'dimension', 'strike', 'crossout', 'callout', 'mask'];

/** Treatments a tool may carry, first = default. */
export const TREATMENTS = {
  cloud: ['note'],
  line: ['add', 'note'],
  wire: ['add', 'note'],
  symbol: ['add', 'note'],
  text: ['add', 'note'],
  dimension: ['add', 'note'],
  callout: ['note', 'add'],
  strike: ['delete', 'note'],
  crossout: ['delete', 'note'],
  mask: ['delete'],
};

function validateGeom(m) {
  const g = m.geom || {};
  switch (m.tool) {
    case 'cloud': case 'crossout': case 'mask':
      return isNum(g.x) && isNum(g.y) && isNum(g.w) && isNum(g.h) && g.w > 0 && g.h > 0;
    case 'line': case 'wire':
      return Array.isArray(g.points) && g.points.length >= 2 && g.points.every(isPt);
    case 'strike': case 'dimension':
      return isPt(g.p1) && isPt(g.p2);
    case 'symbol': case 'text':
      return isPt(g.at);
    case 'callout':
      return isPt(g.anchor) && isPt(g.at);
    default:
      return false;
  }
}

/** Returns a list of {level:'error'|'warning', path, message}. Never throws. */
export function validateProject(p) {
  const out = [];
  const err = (path, message) => out.push({ level: 'error', path, message });
  const warn = (path, message) => out.push({ level: 'warning', path, message });
  if (!p || typeof p !== 'object') return [{ level: 'error', path: '', message: 'Not a project object' }];
  if (p.schema !== SCHEMA) err('schema', `Expected schema "${SCHEMA}"`);
  if (!Number.isInteger(p.schemaVersion) || p.schemaVersion < 1) err('schemaVersion', 'Missing schema version');
  if (p.schemaVersion > SCHEMA_VERSION) err('schemaVersion', `File was made by a newer BES (schema ${p.schemaVersion}); update BES first`);
  for (const k of ['files', 'sets', 'sheets', 'changes', 'marks', 'revisions', 'parties']) {
    if (!Array.isArray(p[k])) err(k, `Missing list "${k}"`);
  }
  if (out.some((e) => e.level === 'error')) return out;

  const ids = new Set();
  const uniq = (coll) => p[coll].forEach((e, i) => {
    if (!isStr(e.id)) err(`${coll}[${i}].id`, 'Missing id');
    else if (ids.has(e.id)) err(`${coll}[${i}].id`, `Duplicate id ${e.id}`);
    else ids.add(e.id);
  });
  ['sets', 'sheets', 'changes', 'marks', 'revisions'].forEach(uniq);
  const fileIds = new Set(p.files.map((f) => f.id));
  const setIds = new Set(p.sets.map((s) => s.id));
  const sheetIds = new Set(p.sheets.map((s) => s.id));
  const changeIds = new Set(p.changes.map((c) => c.id));

  p.sets.forEach((s, i) => { if (s.fileId && !fileIds.has(s.fileId)) err(`sets[${i}]`, 'Refers to a missing file'); });
  p.sheets.forEach((s, i) => {
    if (!setIds.has(s.setId)) err(`sheets[${i}]`, 'Refers to a missing drawing set');
    if (s.kind !== 'blank' && !fileIds.has(s.fileId)) err(`sheets[${i}]`, 'Refers to a missing file');
    if (!(isNum(s.widthPt) && isNum(s.heightPt) && s.widthPt > 0 && s.heightPt > 0)) err(`sheets[${i}]`, 'Invalid sheet size');
  });
  const numbers = new Set();
  p.changes.forEach((c, i) => {
    if (!sheetIds.has(c.sheetId)) err(`changes[${i}]`, 'Refers to a missing sheet');
    if (!Number.isInteger(c.number) || c.number < 1) err(`changes[${i}]`, 'Invalid change number');
    if (numbers.has(c.number)) err(`changes[${i}]`, `Duplicate change number ${c.number}`);
    numbers.add(c.number);
  });
  p.marks.forEach((m, i) => {
    if (!MARK_TOOLS.includes(m.tool)) { err(`marks[${i}]`, `Unknown tool "${m.tool}"`); return; }
    if (!sheetIds.has(m.sheetId)) err(`marks[${i}]`, 'Refers to a missing sheet');
    if (m.changeId && !changeIds.has(m.changeId)) err(`marks[${i}]`, 'Refers to a missing change');
    if (!TREATMENTS[m.tool].includes(m.treatment)) err(`marks[${i}]`, `Treatment "${m.treatment}" not allowed for ${m.tool}`);
    if (!validateGeom(m)) err(`marks[${i}]`, `Invalid geometry for ${m.tool}`);
  });
  // Engineering collections: tags unique per collection when present (cables, devices and junction boxes per panel, as
  // their full designation is +PANEL-W1).
  // Ways of a board may still be untagged or repeated while they are typed: the SLD checks say so.
  for (const coll of ['devices', 'cables', 'ioPoints', 'assemblies', 'feeders']) {
    const arr = p[coll];
    if (arr === undefined) continue;
    if (!Array.isArray(arr)) { err(coll, `"${coll}" must be a list`); continue; }
    const tags = new Map();
    arr.forEach((e, i) => {
      if (!isStr(e.tag) || !e.tag.trim()) { if (coll !== 'ioPoints' && coll !== 'feeders') err(`${coll}[${i}]`, 'Missing tag'); return; }
      const key = coll === 'cables' || coll === 'devices' || e.type === 'jb' ? `${e.assemblyId || ''}|${e.tag}` : coll === 'feeders' ? `${e.boardId || ''}|${e.tag}` : e.tag;
      if (tags.has(key)) { if (coll === 'ioPoints' || coll === 'feeders') warn(`${coll}[${i}]`, `Duplicate tag ${e.tag}`); else err(`${coll}[${i}]`, `Duplicate tag ${e.tag}`); }
      tags.set(key, i);
    });
  }
  if (Array.isArray(p.ioPoints)) p.ioPoints.forEach((io, i) => {
    if (io.range && isNum(io.range.low) && isNum(io.range.high) && !(io.range.low < io.range.high)) {
      err(`ioPoints[${i}]`, `${io.tag}: range low must be below high`);
    }
  });
  if (Array.isArray(p.boqLines)) {
    const snap = new Set((p.catalogue || []).map((c) => c.id));
    p.boqLines.forEach((l, i) => {
      if (!snap.has(l.itemId)) err(`boqLines[${i}]`, 'Parts list line refers to an item the project has no copy of');
      if (!isNum(l.qty) || l.qty < 0) err(`boqLines[${i}]`, 'Parts list quantity must be a number of 0 or more');
    });
  }
  if (p.advisor) for (const k of ['equipment', 'rules', 'manualLines', 'parts', 'issues']) {
    if (!Array.isArray(p.advisor[k])) err(`advisor.${k}`, `Project Advisor: missing list "${k}"`);
  }
  if (!p.meta?.number) warn('meta.number', 'Project number is empty');
  return out;
}

/** Upgrade older files step by step. Returns a new object. */
export function migrateProject(p) {
  const q = structuredClone(p);
  if (q.schemaVersion === undefined) q.schemaVersion = 1;
  if (q.schemaVersion === 1) {
    // v2: library snapshot and parts list; nothing existing changes meaning.
    q.catalogue = Array.isArray(q.catalogue) ? q.catalogue : [];
    q.boqLines = Array.isArray(q.boqLines) ? q.boqLines : [];
    q.schemaVersion = 2;
  }
  if (q.schemaVersion === 2) {
    // v3: Panel Designer. Adds the typicals snapshot and the sheet size; nothing existing changes meaning.
    q.typicals = Array.isArray(q.typicals) ? q.typicals : [];
    q.schemaVersion = 3;
  }
  if (q.schemaVersion === 3) {
    // v4: Loops. Junction boxes live in assemblies (type 'jb'); I/O rows may carry jbId and detail. Nothing existing changes meaning.
    q.schemaVersion = 4;
  }
  if (q.schemaVersion === 4) {
    // v5: SLD. Boards live in assemblies (type 'board'), ways in feeders, sources in sld. Nothing existing changes meaning.
    q.schemaVersion = 5;
  }
  if (q.schemaVersion === 5) {
    // v6: Project Advisor in advisor. Nothing existing changes meaning.
    q.schemaVersion = 6;
  }
  if (q.sld === undefined) q.sld = null;
  if (q.advisor === undefined) q.advisor = null;
  for (const k of ['locations', 'assemblies', 'devices', 'ioPoints', 'terminals', 'wires', 'cables', 'feeders']) {
    if (!Array.isArray(q[k])) q[k] = [];
  }
  if (!Array.isArray(q.catalogue)) q.catalogue = [];
  if (!Array.isArray(q.boqLines)) q.boqLines = [];
  if (!Array.isArray(q.typicals)) q.typicals = [];
  q.settings = { outputSize: 'original', deltaLabel: 'revision', keepCloudsOnAsBuilt: false, fileNamePattern: '{doc}_{rev}_{kind}', symbolStandard: 'iec', sheetSize: 'A4', loopCheckValues: true, ...(q.settings || {}) };
  return q;
}

// ---------- revisions ----------

/** Letters before issue, numbers after. After a letter the first issued revision is 0. */
export function nextRevisionCode(codes) {
  const list = (codes || []).filter((c) => isStr(c) && c.trim());
  if (!list.length) return '0';
  const last = list[list.length - 1].trim();
  if (/^\d+$/.test(last)) return String(Number(last) + 1);
  return '0';
}

/** Revision codes that apply to a sheet, oldest first: the original, then BES revisions. */
export function sheetRevisionRows(project, sheet) {
  const set = project.sets.find((s) => s.id === sheet.setId);
  const rows = [];
  if (set && (set.originalRev || set.originalRevDate)) {
    rows.push({ code: set.originalRev || '-', date: set.originalRevDate || '', by: set.originalBy || '', description: 'Original issue, as received.' });
  }
  for (const r of project.revisions) {
    if (r.sheetIds.includes(sheet.id)) rows.push({ code: r.code, date: r.date, by: r.by, description: r.sheetDescriptions?.[sheet.id] || r.description });
  }
  return rows;
}

export function nextChangeNumber(project) {
  return project.changes.reduce((m, c) => Math.max(m, c.number), 0) + 1;
}

// ---------- locations ----------

export function normaliseStructure(s) {
  return (s || '').replace(/\s+/g, '').trim();
}

/** Column label for an x position, from a grid {edges:[x0..xn], labels:[...]}. */
export function gridColumn(grid, x) {
  if (!grid || !Array.isArray(grid.edges) || grid.edges.length < 2) return '';
  for (let i = 0; i < grid.edges.length - 1; i++) {
    if (x >= grid.edges[i] && x < grid.edges[i + 1]) return grid.labels[i] ?? String(i);
  }
  return '';
}

/** EPLAN-style location: =STRUCTURE/PAGE.COLUMN, degrading gracefully when parts are unknown. */
export function locationOf(sheet, x) {
  const st = normaliseStructure(sheet.structure);
  const col = gridColumn(sheet.grid, x);
  let s = `${st}/${sheet.page || '?'}`;
  if (col !== '') s += `.${col}`;
  return s;
}

export function changeKind(project, changeId) {
  const ms = project.marks.filter((m) => m.changeId === changeId && m.tool !== 'cloud');
  const add = ms.some((m) => m.treatment === 'add');
  const del = ms.some((m) => m.treatment === 'delete');
  if (add && del) return 'replace';
  if (add) return 'add';
  if (del) return 'delete';
  return 'note';
}

/** Problems that block issue for the given sheets. */
export function issueBlockers(project, sheetIds) {
  const out = [];
  const ids = new Set(sheetIds);
  for (const c of project.changes) {
    if (!ids.has(c.sheetId) || c.revisionId) continue;
    if (!c.description || !c.description.trim()) out.push(`Change ${c.number} has no description`);
  }
  const loose = project.marks.filter((m) => ids.has(m.sheetId) && !m.changeId && !m.revisionId);
  if (loose.length) out.push(`${loose.length} mark(s) are not inside any change cloud`);
  return out;
}

export function fileName(pattern, { doc, rev, kind }) {
  const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'drawing';
  return `${pattern.replace('{doc}', safe(doc)).replace('{rev}', safe(rev)).replace('{kind}', safe(kind))}.pdf`;
}
