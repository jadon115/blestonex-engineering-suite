// Everything Panel Designer shows or prints is derived here from the panel's rows, cables and typicals:
// the loops (typical + values), terminal plan, wire list with markings, cable usage, problems and BOQ.
import { expandTypical, checkValues, defaultValues } from '../library/typicals.js';
import { itemKey } from '../library/model.js';
import { rowsOf, cablesOf, typicalFor, typicalSignal, pinName, rowProblems, isNum } from './model.js';
import { getTypical, needsOf } from './allocate.js';

/** Parameter values a row gives its typical. Only keys the typical declares are set; row overrides win. */
export function bindValues(typ, panel, row, ctx) {
  const keys = new Set((typ.params || []).map((p) => p.key));
  const a = row.alloc || {};
  const cable = ctx.cables.find((c) => c.id === a.cableId);
  const rx = (panel.receivers || []).find((x) => x.id === a.receiverId);
  const pair = Number(a.pair);
  const fmt = (v) => (isNum(v) ? String(v) : '');
  const v = {
    loop: row.tag, service: row.description, low: fmt(row.range?.low), high: fmt(row.range?.high), unit: row.range?.unit || '',
    barrier: a.barrier, strip: a.strip, t1: a.t1, pos24: panel.pos24, pos0: panel.pos0,
    cable: cable?.tag, coreP: cable && Number.isInteger(pair) ? cable.coreColours?.[2 * pair] : undefined, coreN: cable && Number.isInteger(pair) ? cable.coreColours?.[2 * pair + 1] : undefined,
    receiver: rx?.tag, rxPlus: rx && Number.isInteger(a.channel) ? pinName(rx.plusPin, a.channel) : undefined, rxMinus: rx && Number.isInteger(a.channel) ? pinName(rx.minusPin, a.channel) : undefined,
  };
  const out = {};
  // Allocation-bound keys never fall back to the typical's example defaults: an unallocated loop shows "?".
  for (const k of ['barrier', 'strip', 't1', 'cable', 'coreP', 'coreN', 'receiver', 'rxPlus', 'rxMinus']) if (keys.has(k)) out[k] = '?';
  for (const [k, val] of Object.entries(v)) if (keys.has(k) && val !== undefined && val !== null && val !== '') out[k] = val;
  for (const [k, val] of Object.entries(row.params || {})) if (keys.has(k) && val !== undefined && val !== null && String(val).trim() !== '') out[k] = val;
  return { ...defaultValues(typ), ...out };
}

/** Is a wire end on a potential (e.g. "/24V") rather than a device terminal? */
const isPotential = (s) => /^\//.test(String(s || '').trim());

/** Marking (decided 19 Dec 2026): supply wires carry their potential; every other wire carries both ends. */
export function wireMarking(w) {
  if (w.potential) return String(w.potential).replace(/^\//, '');
  if (isPotential(w.to)) return String(w.to).replace(/^\//, '');
  if (isPotential(w.from)) return String(w.from).replace(/^\//, '');
  return `${w.from} / ${w.to}`;
}

/** Library-like lookup of catalogue items: project copies first, then the live library. */
function itemFinder(project, lib) {
  const byKey = new Map(), byId = new Map();
  if (lib?.items) for (const it of lib.items.values()) { byId.set(it.id, { item: it, snap: null }); byKey.set(itemKey(it.manufacturer, it.partNumber), it.id); }
  for (const s of project.catalogue || []) { const e = byId.get(s.id) || { item: null }; byId.set(s.id, { ...e, snap: s }); if (!byKey.has(s.key)) byKey.set(s.key, s.id); }
  return { byId: (id) => byId.get(id) || null, idByKey: (m, pn) => byKey.get(itemKey(m, pn)) || null };
}

/**
 * Derive a panel. lib may be null (a .bes opened on a laptop with an empty library still works from the
 * project's own copies). Returns loops, terminals, wires, cables, problems and boq.
 */
export function derivePanel(project, panelId, lib) {
  const panel = (project.assemblies || []).find((a) => a.id === panelId);
  if (!panel) return null;
  const rows = rowsOf(project, panelId);
  const cables = cablesOf(project, panelId);
  const ctx = { cables };
  const errors = [], warnings = [];
  const rowIssues = rowProblems(rows);
  const finder = itemFinder(project, lib);
  const libItems = { items: new Map() };
  // expandTypical looks parts up by manufacturer + part number: give it the project copies and the library.
  for (const s of project.catalogue || []) libItems.items.set(s.id, s);
  if (lib?.items) for (const it of lib.items.values()) libItems.items.set(it.id, it);

  const loops = rows.map((row) => {
    const { typicalId, source } = typicalFor(panel, row);
    const typ = getTypical(project, lib, typicalId);
    const problems = [...(rowIssues.get(row.id) || [])];
    if (!typicalId) problems.push({ level: 'warning', message: 'No typical: listed, but not drawn' });
    else if (!typ) problems.push({ level: 'error', message: 'Its typical is missing from the project and the library' });
    let values = null, exp = null;
    if (typ) {
      const sig = typicalSignal(typ);
      if (sig && sig !== row.signal) problems.push({ level: 'error', message: `Typical "${typ.name}" is for ${sig} signals, this row is ${row.signal}` });
      values = bindValues(typ, panel, row, ctx);
      exp = expandTypical(typ, values, libItems);
      for (const m of checkValues(typ, values)) problems.push({ level: 'error', message: m });
      const need = needsOf(typ);
      const a = row.alloc || {};
      if (need.barrier && !a.barrier) problems.push({ level: 'error', message: 'Not allocated: no barrier tag (press Allocate)' });
      if (need.terminals && !(a.strip && a.t1)) problems.push({ level: 'error', message: 'Not allocated: no terminals (press Allocate)' });
      if (need.receiver && !a.receiverId) problems.push({ level: 'error', message: 'No receiver channel' });
      if (need.cable && !a.cableId) problems.push({ level: 'error', message: 'Not allocated: no cable (press Allocate)' });
    }
    return { row, typ, typicalId, typicalSource: source, values, exp, problems, sheet: null, column: null };
  });

  // ---- terminals: every terminal the typicals create, with the wires on each side ----
  const termMap = new Map(); // "strip:number" -> terminal
  for (const L of loops) {
    if (!L.exp || (needsOf(L.typ).terminals && !L.row.alloc?.t1)) continue;
    for (const t of L.exp.terminals) {
      const key = `${t.strip}:${t.number}`;
      if (termMap.has(key)) { const other = termMap.get(key); L.problems.push({ level: 'error', message: `Terminal ${key} is also used by ${other.rowTag}` }); continue; }
      termMap.set(key, { strip: t.strip, number: t.number, purpose: t.purpose, rowId: L.row.id, rowTag: L.row.tag, internal: [], external: [], spare: false });
    }
  }
  const wires = [];
  for (const L of loops) {
    if (!L.exp) continue;
    for (const w of L.exp.wires) {
      const wire = { ...w, rowId: L.row.id, rowTag: L.row.tag, mark: wireMarking(w) };
      wires.push(wire);
      for (const [end, other] of [[w.from, w.to], [w.to, w.from]]) {
        const t = termMap.get(end);
        if (!t) continue;
        // a wire in a field cable is external; anything else is panel wiring
        (w.cable && w.cable !== 'twisted pair' && !String(w.cable).startsWith('{') ? t.external : t.internal).push({ to: other, colour: w.colour, mm2: w.mm2, cable: w.cable || '' });
      }
    }
  }
  const terminals = [...termMap.values()].sort((a, b) => a.strip.localeCompare(b.strip) || Number(a.number) - Number(b.number) || String(a.number).localeCompare(String(b.number)));
  // spares at the end of each strip
  const strips = [...new Set(terminals.map((t) => t.strip))];
  for (const s of strips) {
    const list = terminals.filter((t) => t.strip === s);
    const nSpare = Math.ceil((list.length * (Number(panel.sparePct) || 0)) / 100);
    let last = Math.max(...list.map((t) => Number(t.number)).filter(Number.isFinite));
    for (let k = 0; k < nSpare && Number.isFinite(last); k++) terminals.push({ strip: s, number: ++last, purpose: 'spare', rowId: null, rowTag: '', internal: [], external: [], spare: true });
  }
  terminals.sort((a, b) => a.strip.localeCompare(b.strip) || Number(a.number) - Number(b.number));

  // ---- cables: which pair carries which loop ----
  const cableUse = cables.map((c) => {
    const pairs = [];
    for (const L of loops) {
      const a = L.row.alloc || {};
      if (a.cableId !== c.id || !L.typ) continue;
      const n = needsOf(L.typ).pairs || 1;
      for (let k = 0; k < n; k++) { const p = Number(a.pair) + k; pairs.push({ pair: p, colours: [c.coreColours?.[2 * p], c.coreColours?.[2 * p + 1]], rowTag: L.row.tag }); }
    }
    pairs.sort((x, y) => x.pair - y.pair);
    const usedCores = pairs.length * 2;
    const spareCores = Math.max(0, (Number(c.cores) || 0) - usedCores);
    if (usedCores > (Number(c.cores) || 0)) errors.push(`Cable ${c.tag} has ${c.cores} cores but carries ${pairs.length} pairs`);
    if (pairs.length && !isNum(c.lengthM)) warnings.push(`Cable ${c.tag}: no length, so it is not priced in the BOQ`);
    if (!c.type) warnings.push(`Cable ${c.tag}: no cable type`);
    return { cable: c, pairs, spareCores };
  });

  // ---- problems ----
  for (const L of loops) for (const p of L.problems) (p.level === 'error' ? errors : warnings).push(`${L.row.tag || '(no tag)'}: ${p.message}`);
  const tagsB = new Map();
  for (const L of loops) { const b = L.row.alloc?.barrier; if (L.typ && needsOf(L.typ).barrier && b) { if (tagsB.has(b)) errors.push(`Barrier ${b} is used by ${tagsB.get(b)} and ${L.row.tag}`); else tagsB.set(b, L.row.tag); } }
  const chans = new Map();
  for (const L of loops) {
    const a = L.row.alloc || {};
    if (!L.typ || !needsOf(L.typ).receiver || !a.receiverId) continue;
    const rx = (panel.receivers || []).find((x) => x.id === a.receiverId);
    if (!rx) { errors.push(`${L.row.tag}: its receiver was deleted (press Allocate)`); continue; }
    if (rx.signal !== L.row.signal) errors.push(`${L.row.tag}: ${rx.tag} takes ${rx.signal}, the row is ${L.row.signal}`);
    const k = `${rx.id}:${a.channel}`;
    if (chans.has(k)) errors.push(`${rx.tag} channel ${a.channel} is used by ${chans.get(k)} and ${L.row.tag}`); else chans.set(k, L.row.tag);
  }
  if (!rows.length) warnings.push('The I/O list is empty');
  if (loops.some((L) => L.typ?.parts?.some((p) => /NOT confirmed/i.test(p.description || '')))) warnings.push('RN221N order code RN221N-8L1B is taken from a vendor drawing and not confirmed on the E+H site: confirm it before ordering');

  const boq = deriveBoq(project, panel, loops, cableUse, finder, lib);
  for (const w of boq.warnings) warnings.push(w);
  return { panel, rows, loops, terminals, wires, cables: cableUse, errors: [...new Set(errors)], warnings: [...new Set(warnings)], boq };
}

// ---------- BOQ ----------

function priceFrom(entry) {
  const sell = entry?.snap?.price?.sell;
  return { unit: isNum(sell) ? sell : null, copied: !!entry?.snap };
}

/** BOQ lines derived from what is placed, plus the panel's manual lines. Prices only from the project's copies. */
export function deriveBoq(project, panel, loops, cableUse, finder, lib) {
  const lines = new Map(); // key -> line
  const warnings = [];
  const add = (key, base, qty, source) => {
    const l = lines.get(key) || { key, qty: 0, sources: [], ...base };
    l.qty = Math.round((l.qty + qty) * 1000) / 1000;
    if (source && !l.sources.includes(source)) l.sources.push(source);
    lines.set(key, l);
  };
  const addItem = (itemId, qty, source) => {
    const e = finder.byId(itemId);
    if (!e) { add(`missing:${itemId}`, { itemId, description: 'Item no longer in the library or project', unit: 'each', missing: true }, qty, source); return; }
    const it = e.snap || e.item;
    add(`item:${itemId}`, { itemId, manufacturer: it.manufacturer, partNumber: it.partNumber, description: it.description, unit: it.unit || 'each' }, qty, source);
    // accessories (from the library item): qty per `per` of the parent, rounded up
    for (const acc of e.item?.accessories || []) {
      if (!acc.itemId) continue;
      const per = Number(acc.per) || 1;
      addItem(acc.itemId, Math.ceil(qty / per) * (Number(acc.qty) || 1), `accessory of ${it.partNumber}`);
    }
  };
  for (const L of loops) {
    if (!L.exp) continue;
    for (const p of L.exp.parts) {
      if (!p.qty) continue;
      let id = p.partNumber ? finder.idByKey(p.manufacturer, p.partNumber) : null;
      if (!p.partNumber && /terminal/i.test(p.description || '') && panel.terminalItemId) id = panel.terminalItemId;
      if (id) addItem(id, p.qty, L.row.tag);
      else add(`text:${itemKey(p.manufacturer, p.partNumber || p.description)}`, { itemId: null, manufacturer: p.manufacturer, partNumber: p.partNumber, description: p.description, unit: 'each', unresolved: true }, p.qty, L.row.tag);
    }
  }
  for (const rx of panel.receivers || []) if (rx.itemId) addItem(rx.itemId, 1, rx.tag);
  if (panel.enclosureItemId) addItem(panel.enclosureItemId, 1, panel.tag);
  for (const cu of cableUse) {
    const c = cu.cable;
    if (!cu.pairs.length && c.auto) continue;
    if (c.itemId && isNum(c.lengthM)) addItem(c.itemId, c.lengthM, c.tag);
    else add(`cable:${c.id}`, { itemId: c.itemId || null, description: `Cable ${c.tag} ${c.type} ${c.cores}x${c.mm2 ?? '?'} mm²${c.itemId ? '' : ' (choose the catalogue item)'}`, unit: 'm', unresolved: !c.itemId, noLength: !isNum(c.lengthM) }, isNum(c.lengthM) ? c.lengthM : 0, c.tag);
  }
  const out = [...lines.values()].map((l) => {
    const e = l.itemId ? finder.byId(l.itemId) : null;
    const pr = priceFrom(e);
    const live = !pr.copied && e?.item ? 'not copied' : null;
    const ext = isNum(pr.unit) ? Math.round(pr.unit * l.qty * 100) / 100 : null;
    return { ...l, unitPrice: pr.unit, ext, copied: pr.copied, live };
  });
  for (const m of panel.manualLines || []) {
    const e = m.itemId ? finder.byId(m.itemId) : null;
    const it = e ? (e.snap || e.item) : null;
    const override = isNum(m.price) ? m.price : null;
    const unitPrice = override ?? priceFrom(e).unit;
    out.push({ key: `manual:${m.id}`, manualId: m.id, itemId: m.itemId || null, manufacturer: it?.manufacturer || '', partNumber: it?.partNumber || '', description: m.description || it?.description || '', unit: m.unit || it?.unit || 'each', qty: Number(m.qty) || 0, sources: [m.reason ? `manual: ${m.reason}` : 'manual'], unitPrice, ext: isNum(unitPrice) ? Math.round(unitPrice * (Number(m.qty) || 0) * 100) / 100 : null, copied: override !== null || !!e?.snap, manual: true, override: override !== null });
    if (!m.reason) warnings.push(`Manual BOQ line "${m.description || it?.partNumber || ''}" has no reason`);
  }
  let total = 0, unpriced = 0, notCopied = 0;
  for (const l of out) { if (isNum(l.ext)) total += l.ext; else unpriced++; if (l.itemId && !l.copied) notCopied++; }
  if (unpriced) warnings.push(`${unpriced} BOQ line(s) have no price`);
  if (notCopied) warnings.push(`${notCopied} BOQ line(s) use library items whose prices are not copied into the project yet (BOQ: Copy prices)`);
  return { lines: out, total: Math.round(total * 100) / 100, unpriced, notCopied, currency: 'NGN', warnings };
}

/** Item ids the BOQ uses that the project has not copied yet. */
export function itemsToCopy(boq) {
  return [...new Set(boq.lines.filter((l) => l.itemId && !l.copied).map((l) => l.itemId))];
}

/** Short text fingerprint of everything that ends up on the drawings, to tell whether a revision is needed. */
export function fingerprint(d) {
  const s = JSON.stringify({
    rows: d.loops.map((L) => [L.row.tag, L.row.description, L.row.signal, L.row.range, L.row.fieldLocation, L.typicalId, L.values]),
    cables: d.cables.map((c) => [c.cable.tag, c.cable.type, c.cable.cores, c.cable.mm2, c.cable.lengthM, c.cable.to, c.pairs.map((p) => p.rowTag)]),
    panel: [d.panel.tag, d.panel.structure, d.panel.name, d.panel.pos24, d.panel.pos0, (d.panel.receivers || []).map((r) => [r.tag, r.kind, r.channels])],
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
