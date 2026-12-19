// How a project uses the library: it stores its own copy (snapshot) of each item with the price breakdown
// and the rate it was priced at, so a .bes file opens anywhere and later price changes never alter it
// unless you refresh on purpose.
import { priceOf, itemKey, newLibId } from './model.js';
import { isNum } from './pricing.js';

export function snapshotItem(item, lib, at = new Date().toISOString()) {
  const p = priceOf(item, lib);
  return {
    id: item.id, key: itemKey(item.manufacturer, item.partNumber),
    manufacturer: item.manufacturer, partNumber: item.partNumber, description: item.description, category: item.category, unit: item.unit,
    price: { currency: p.currency, cost: p.cost, fx: p.fx, fxDate: p.fxDate, fxSource: p.fxSource, landedFactor: p.landedFactor, landed: p.landed, markupPct: p.markupPct, sell: p.sell, margin: p.margin, rounding: p.rounding, problems: p.problems },
    snappedAt: at,
  };
}

/** Add a library item to a project's parts list (mutates the project draft). Returns the line. */
export function addPartLine(project, item, lib, qty = 1, note = '') {
  if (!project.catalogue.some((c) => c.id === item.id)) project.catalogue.push(snapshotItem(item, lib));
  const line = { id: newLibId('boq'), itemId: item.id, qty, note };
  project.boqLines.push(line);
  return line;
}

export function partsTotals(project) {
  const byId = new Map(project.catalogue.map((c) => [c.id, c]));
  let total = 0, missing = 0;
  const lines = project.boqLines.map((l) => {
    const snap = byId.get(l.itemId);
    const unit = snap?.price?.sell;
    const ext = isNum(unit) && isNum(l.qty) ? Math.round(unit * l.qty * 100) / 100 : null;
    if (isNum(ext)) total += ext; else missing++;
    return { ...l, snap, unit, ext };
  });
  return { lines, total: Math.round(total * 100) / 100, missing };
}

/** Lines whose library price differs from the project's copy. Items deleted from the library are reported too. */
export function refreshDiff(project, lib) {
  const out = [];
  const byKey = new Map();
  for (const it of lib.items.values()) byKey.set(itemKey(it.manufacturer, it.partNumber), it);
  for (const snap of project.catalogue) {
    const item = lib.items.get(snap.id) || byKey.get(snap.key);
    if (!item) { out.push({ id: snap.id, partNumber: snap.partNumber, status: 'missing', before: snap.price.sell, after: null }); continue; }
    const now = snapshotItem(item, lib, snap.snappedAt);
    const changed = now.price.sell !== snap.price.sell || now.description !== snap.description || now.price.cost !== snap.price.cost || now.price.fx !== snap.price.fx;
    if (changed) out.push({ id: snap.id, partNumber: snap.partNumber, description: item.description, status: 'changed', before: snap.price.sell, after: now.price.sell, beforeFx: snap.price.fx, afterFx: now.price.fx, item });
  }
  return out;
}

/** Apply chosen refresh rows to the project draft. */
export function applyRefresh(project, lib, ids) {
  const want = new Set(ids);
  const byKey = new Map();
  for (const it of lib.items.values()) byKey.set(itemKey(it.manufacturer, it.partNumber), it);
  project.catalogue = project.catalogue.map((snap) => {
    if (!want.has(snap.id)) return snap;
    const item = lib.items.get(snap.id) || byKey.get(snap.key);
    return item ? { ...snapshotItem(item, lib), id: snap.id } : snap;
  });
}
