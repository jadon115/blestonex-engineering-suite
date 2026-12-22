// I/O list import: CSV / .xlsx file or text pasted from Excel. Columns are matched once (and remembered
// per panel), the preview shows new, changed and unchanged rows by tag, and bad rows are listed by row number.
import { parseCSV } from '../library/tables.js';
import { createIoRow, SIGNALS, WIRINGS, ALARMS, normaliseRow, jbsOf, newJunctionBox, setJunctionBox } from './model.js';
import { parseAmount, isNum } from '../library/pricing.js';

export const IO_FIELDS = [
  { key: 'tag', label: 'Tag', required: true, guess: /^(tag|tag ?(no|nr|number)|loop|loop ?tag|instrument( tag)?|kks)\.?$/i },
  { key: 'description', label: 'Description / service', guess: /^(description|desc|service|function|text|name|measurement)$/i },
  { key: 'signal', label: 'Signal type (AI, AO, DI, DO)', guess: /^(signal|signal ?type|type|i\/?o ?type|io)$/i },
  { key: 'low', label: 'Range low', guess: /^(range ?low|low|min|lrv|range ?min|from|range)$/i },
  { key: 'high', label: 'Range high', guess: /^(range ?high|high|max|urv|range ?max|to)$/i },
  { key: 'unit', label: 'Unit', guess: /^(unit|units|eng\.? ?unit|uom)$/i },
  { key: 'wiring', label: 'Wiring (2-wire, 4-wire)', guess: /^(wiring|wires|connection|loop ?power(ed)?)$/i },
  { key: 'ex', label: 'Ex i (yes/no)', guess: /^(ex|ex ?i|hazardous|atex|zone|is)$/i },
  { key: 'jb', label: 'Junction box tag (made when new)', guess: /^(field ?jb|jb|jb ?tag|junction ?box)$/i },
  { key: 'fieldLocation', label: 'Field location', guess: /^(field ?location|location|area|plant ?area)$/i },
  { key: 'receiverKind', label: 'Lands on (PLC / analyser)', guess: /^(lands ?on|receiver|destination|to)$/i },
  { key: 'plcTag', label: 'PLC tag', guess: /^(plc ?tag|symbol|variable)$/i },
  { key: 'make', label: 'Instrument make', guess: /^(make|manufacturer|vendor)$/i },
  { key: 'model', label: 'Instrument model', guess: /^(model|order ?code|part ?(no|number))\.?$/i },
  { key: 'alarmLL', label: 'Alarm LL', guess: /^(alarm ?)?(ll|low ?low)( ?alarm)?$/i },
  { key: 'alarmL', label: 'Alarm L', guess: /^(alarm ?l|l|alarm ?low|l(ow)? ?alarm)$/i },
  { key: 'alarmH', label: 'Alarm H', guess: /^(alarm ?h|h|alarm ?high|h(igh)? ?alarm)$/i },
  { key: 'alarmHH', label: 'Alarm HH', guess: /^(alarm ?)?(hh|high ?high)( ?alarm)?$/i },
];

/** Column order assumed for pasted rows with no header. */
export const PASTE_ORDER = ['tag', 'description', 'signal', 'low', 'high', 'unit', 'wiring', 'ex', 'fieldLocation'];

export function guessIoMapping(header) {
  const map = {};
  header.forEach((h, i) => {
    const t = String(h ?? '').trim();
    for (const f of IO_FIELDS) if (map[f.key] === undefined && f.guess.test(t)) { map[f.key] = i; break; }
  });
  return map;
}

/** Text pasted from Excel: tab separated. Returns {rows, mapping, headerRow}. */
export function parsePasted(text) {
  const rows = parseCSV(String(text || ''), text.includes('\t') ? '\t' : undefined);
  const first = (rows[0] || []).map(String);
  const m = guessIoMapping(first);
  if (m.tag !== undefined && Object.keys(m).length >= 2) return { rows, mapping: m, headerRow: true };
  const mapping = {};
  PASTE_ORDER.forEach((k, i) => { if (i < Math.max(...rows.map((r) => r.length), 0)) mapping[k] = i; });
  return { rows, mapping, headerRow: false };
}

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

function yesNo(v) {
  const s = str(v).toLowerCase();
  if (!s) return { ok: true, value: false };
  if (/^(y|yes|true|1|x|ex ?i|ex ?ia|ex ?ib|ja)$/.test(s)) return { ok: true, value: true };
  if (/^(n|no|false|0|-|non[- ]?ex|none)$/.test(s)) return { ok: true, value: false };
  return { ok: false };
}

function normSignal(v) {
  const s = str(v).toUpperCase().replace(/\s+/g, '');
  const map = { AQ: 'AO', DQ: 'DO', 'ANALOGIN': 'AI', 'ANALOGUEIN': 'AI', 'ANALOGINPUT': 'AI', 'ANALOGUEINPUT': 'AI', 'ANALOGOUT': 'AO', 'ANALOGUEOUTPUT': 'AO', 'DIGITALIN': 'DI', 'DIGITALINPUT': 'DI', 'DIGITALOUT': 'DO', 'DIGITALOUTPUT': 'DO', '4-20MA': 'AI', '4..20MA': 'AI', '4...20MA': 'AI' };
  return map[s] || s;
}

/** Range written in one cell, e.g. "0-14", "0 ... 100", "-50 to 150". */
export function splitRange(v) {
  const m = /^\s*(-?[\d.,]+)\s*(?:-|–|\.{2,3}|to)\s*(-?[\d.,]+)\s*(.*)$/i.exec(str(v));
  if (!m) return null;
  return { low: parseAmount(m[1]), high: parseAmount(m[2]), unit: m[3].trim() };
}

/**
 * Compare imported rows with the panel's I/O list by tag.
 * Returns {new:[{row, incoming}], changed:[{row, incoming, existing, diffs}], unchanged:[], errors:[{row, message}]}
 */
export function previewIoImport(existingRows, rows, { mapping = {}, headerRow = true, boxes = [] } = {}) {
  const res = { new: [], changed: [], unchanged: [], errors: [] };
  if (mapping.tag === undefined) { res.errors.push({ row: 0, message: 'Choose which column holds the tag' }); return res; }
  const byTag = new Map(existingRows.map((r) => [r.tag.toUpperCase(), r]));
  const seen = new Map();
  const jbTags = new Map(boxes.map((b) => [b.id, b.tag]));
  const cell = (r, f) => (mapping[f] === undefined || mapping[f] === '' || mapping[f] === null ? undefined : r[mapping[f]]);
  rows.forEach((r, i) => {
    if (headerRow && i === 0) return;
    const rowNo = i + 1;
    const tag = str(cell(r, 'tag'));
    if (!tag) { if (r.some((c) => str(c))) res.errors.push({ row: rowNo, message: 'No tag' }); return; }
    if (seen.has(tag.toUpperCase())) { res.errors.push({ row: rowNo, message: `Tag ${tag} is also on row ${seen.get(tag.toUpperCase())}; only the first is used` }); return; }
    seen.set(tag.toUpperCase(), rowNo);
    const inc = { tag };
    if (mapping.description !== undefined) inc.description = str(cell(r, 'description'));
    if (mapping.signal !== undefined) {
      const s = normSignal(cell(r, 'signal'));
      if (s && !SIGNALS.includes(s)) { res.errors.push({ row: rowNo, message: `Signal "${str(cell(r, 'signal'))}" is not AI, AO, DI or DO` }); return; }
      if (s) inc.signal = s;
    }
    let low = cell(r, 'low'), high = cell(r, 'high'), unit = cell(r, 'unit');
    if (mapping.low !== undefined && mapping.high === undefined) { const sr = splitRange(low); if (sr) { low = sr.low; high = sr.high; if (!str(unit)) unit = sr.unit; } }
    if (mapping.low !== undefined || mapping.high !== undefined || mapping.unit !== undefined) {
      const lo = str(low) === '' ? null : parseAmount(low), hi = str(high) === '' ? null : parseAmount(high);
      if (lo !== null && !isNum(lo)) { res.errors.push({ row: rowNo, message: `Range low "${str(low)}" is not a number` }); return; }
      if (hi !== null && !isNum(hi)) { res.errors.push({ row: rowNo, message: `Range high "${str(high)}" is not a number` }); return; }
      if (isNum(lo) && isNum(hi) && !(lo < hi)) { res.errors.push({ row: rowNo, message: `Range low ${lo} is not below range high ${hi}` }); return; }
      inc.range = { low: lo, high: hi, unit: str(unit) };
    }
    if (mapping.wiring !== undefined && str(cell(r, 'wiring'))) {
      const w = str(cell(r, 'wiring')).toLowerCase().replace(/\s+/g, '');
      const wv = /^(2|2w|2-wire|2wire|two|loop)/.test(w) ? '2-wire' : /^(4|4w|4-wire|4wire|four|ext)/.test(w) ? '4-wire' : null;
      if (!wv) { res.errors.push({ row: rowNo, message: `Wiring "${str(cell(r, 'wiring'))}" is not 2-wire or 4-wire` }); return; }
      inc.wiring = wv;
    }
    if (mapping.ex !== undefined) { const e = yesNo(cell(r, 'ex')); if (!e.ok) { res.errors.push({ row: rowNo, message: `Ex "${str(cell(r, 'ex'))}" is not yes or no` }); return; } inc.ex = e.value; }
    if (mapping.fieldLocation !== undefined) inc.fieldLocation = str(cell(r, 'fieldLocation'));
    if (mapping.receiverKind !== undefined && str(cell(r, 'receiverKind'))) inc.receiverKind = /anal|liquiline|device|other/i.test(str(cell(r, 'receiverKind'))) ? 'analyser' : 'plc';
    if (mapping.jb !== undefined) inc.jb = str(cell(r, 'jb'));
    const detail = {};
    for (const k of ['plcTag', 'make', 'model']) if (mapping[k] !== undefined) detail[k] = str(cell(r, k));
    for (const a of ALARMS) {
      if (mapping[`alarm${a}`] === undefined) continue;
      const raw = str(cell(r, `alarm${a}`));
      const v = raw === '' ? null : parseAmount(raw);
      if (v !== null && !isNum(v)) { res.errors.push({ row: rowNo, message: `Alarm ${a} "${raw}" is not a number` }); return; }
      detail.alarms = { ...detail.alarms, [a]: v };
    }
    if (Object.keys(detail).length) inc.detail = detail;
    const existing = byTag.get(tag.toUpperCase());
    if (!existing) { res.new.push({ row: rowNo, incoming: inc }); return; }
    const diffs = [];
    for (const k of ['description', 'signal', 'wiring', 'ex', 'fieldLocation', 'receiverKind']) if (inc[k] !== undefined && inc[k] !== existing[k]) diffs.push(k);
    if (inc.range && (inc.range.low !== existing.range?.low || inc.range.high !== existing.range?.high || inc.range.unit !== (existing.range?.unit || ''))) diffs.push('range');
    if (inc.jb !== undefined && inc.jb.toUpperCase() !== (jbTags.get(existing.jbId) || '').toUpperCase()) diffs.push('junction box');
    for (const k of ['plcTag', 'make', 'model']) if (inc.detail?.[k] !== undefined && inc.detail[k] !== (existing.detail?.[k] || '')) diffs.push(k);
    if (Object.entries(inc.detail?.alarms || {}).some(([a, v]) => v !== (existing.detail?.alarms?.[a] ?? null))) diffs.push('alarms');
    (diffs.length ? res.changed : res.unchanged).push({ row: rowNo, incoming: inc, existing, diffs });
  });
  return res;
}

/** Apply the ticked preview rows to a project draft. selected: Set of row numbers. Returns counts. */
export function applyIoImport(project, panelId, preview, selected) {
  let added = 0, changed = 0;
  /** Junction box and loop details of an imported row; the box is made when the panel has none with that tag. */
  const finish = (r, inc) => {
    if (inc.jb !== undefined) {
      let box = inc.jb ? jbsOf(project, panelId).find((j) => j.tag.toUpperCase() === inc.jb.toUpperCase()) : null;
      if (inc.jb && !box) {
        box = newJunctionBox(project, panelId, { tag: inc.jb });
        project.assemblies.push(box);
      }
      setJunctionBox(r, box?.id || '');
    }
    if (inc.detail) r.detail = { ...(r.detail || {}), ...inc.detail, ...(inc.detail.alarms ? { alarms: { ...(r.detail?.alarms || {}), ...inc.detail.alarms } } : {}) };
  };
  const plain = ({ jb, detail, ...rest }) => rest;
  for (const n of preview.new) {
    if (!selected.has(n.row)) continue;
    const r = normaliseRow(createIoRow({ assemblyId: panelId, ...plain(n.incoming) }));
    finish(r, n.incoming);
    project.ioPoints.push(r);
    added++;
  }
  for (const c of preview.changed) {
    if (!selected.has(c.row)) continue;
    const r = project.ioPoints.find((x) => x.id === c.existing.id);
    if (!r) continue;
    Object.assign(r, normaliseRow({ ...r, ...plain(c.incoming), range: c.incoming.range ? { ...c.incoming.range } : r.range }));
    finish(r, c.incoming);
    changed++;
  }
  return { added, changed };
}

export { WIRINGS };
