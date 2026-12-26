// The Library: catalogue items, rates, categories, symbols, typicals and branding profiles.
// Shared by every project on this computer and stored apart from projects.
// Everything lives in keyed collections (Map id -> value) so a change touches only what changed,
// undo stores only the inverse of each change, and 20,000 items stay quick on an 8 GB laptop.
import { computePrice, staleReasons, isNum, BASE_CURRENCY } from './pricing.js';

export const LIB_SCHEMA = 'bes.library';
export const LIB_VERSION = 2; // 2: Project Advisor rules. An older BES would drop them, so it must refuse the file
export const COLLECTIONS = ['items', 'rates', 'categories', 'parties', 'symbols', 'typicals', 'advisor', 'meta'];

export function newLibId(prefix) {
  const rnd = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${rnd}`;
}

export const DEFAULT_SETTINGS = Object.freeze({
  rounding: 1000, // round sell price up to the nearest 1,000 NGN
  defaultLandedFactor: 1.35,
  defaultMarkupPct: 25,
  landedBySupplier: {},
  landedByCategory: { cable: 1.0, enclosure: 1.15 },
  markupByCategory: {},
  stalePriceDays: 90,
  staleRateDays: 30,
  backupReminderDays: 7,
  lastBackupAt: null,
  importMappings: {}, // supplier -> column mapping
});

// ---------- categories: which technical fields a part has ----------

const F = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
export const DEFAULT_CATEGORIES = [
  { id: 'plc-cpu', name: 'PLC CPU / controller', fields: [F('series', 'Series'), F('di', 'On-board DI', 'number'), F('do', 'On-board DO', 'number'), F('ai', 'On-board AI', 'number'), F('ao', 'On-board AO', 'number'), F('supply', 'Supply'), F('comms', 'Comms ports'), F('memory', 'Work memory')] },
  { id: 'plc-io', name: 'PLC I/O module', fields: [F('series', 'Series'), F('channels', 'Channels', 'number'), F('signal', 'Signal type', 'select', { options: ['DI', 'DO', 'AI', 'AO', 'AI/AO', 'DI/DO', 'RTD', 'TC', 'Mixed'] }), F('range', 'Range (e.g. 4-20 mA, 24 V DC)'), F('wiring', 'Wiring (2-/4-wire, sink/source)')] },
  { id: 'plc-acc', name: 'PLC accessory (rack, base, connector)', fields: [F('series', 'Series'), F('fits', 'Fits')] },
  { id: 'interface', name: 'Interface / barrier / isolator', fields: [F('channels', 'Channels', 'number'), F('input', 'Input signal'), F('output', 'Output signal'), F('supply', 'Supply'), F('ex', 'Ex approval')] },
  { id: 'psu', name: 'Power supply', fields: [F('input', 'Input'), F('outV', 'Output V', 'number', { unit: 'V' }), F('outA', 'Output A', 'number', { unit: 'A' })] },
  { id: 'mcb', name: 'MCB / circuit breaker', fields: [F('poles', 'Poles', 'number'), F('ratingA', 'Rating', 'number', { unit: 'A' }), F('curve', 'Curve', 'select', { options: ['B', 'C', 'D', 'K', 'Z'] }), F('breakingKA', 'Breaking capacity', 'number', { unit: 'kA' })] },
  { id: 'mpcb', name: 'Motor protection breaker', fields: [F('poles', 'Poles', 'number'), F('setting', 'Setting range A'), F('breakingKA', 'Breaking capacity', 'number', { unit: 'kA' })] },
  { id: 'contactor', name: 'Contactor', fields: [F('poles', 'Main poles', 'number'), F('ac3kW', 'AC-3 rating at 400 V', 'number', { unit: 'kW' }), F('ac3A', 'AC-3 current', 'number', { unit: 'A' }), F('coil', 'Coil voltage'), F('aux', 'Aux contacts')] },
  { id: 'relay', name: 'Relay', fields: [F('coil', 'Coil voltage'), F('contacts', 'Contacts'), F('ratingA', 'Contact rating', 'number', { unit: 'A' })] },
  { id: 'terminal', name: 'Terminal block', fields: [F('type', 'Type', 'select', { options: ['Feed-through', 'Fuse', 'Disconnect', 'Earth', 'Double-level', 'Sensor'] }), F('mm2', 'Size', 'number', { unit: 'mm²' }), F('connection', 'Connection (screw, spring, push-in)')] },
  { id: 'cable', name: 'Cable', fields: [F('type', 'Type (e.g. LIYCY, SWA, NYY)'), F('cores', 'Cores', 'number'), F('mm2', 'Core size', 'number', { unit: 'mm²' }), F('od', 'Outer diameter', 'number', { unit: 'mm' }), F('screen', 'Screen')], unit: 'm' },
  { id: 'enclosure', name: 'Enclosure', fields: [F('h', 'Height', 'number', { unit: 'mm' }), F('w', 'Width', 'number', { unit: 'mm' }), F('d', 'Depth', 'number', { unit: 'mm' }), F('ip', 'IP rating'), F('material', 'Material')] },
  { id: 'vfd', name: 'Drive (VFD / soft starter)', fields: [F('kW', 'Rating', 'number', { unit: 'kW' }), F('supply', 'Supply'), F('frame', 'Frame')] },
  { id: 'instrument', name: 'Field instrument', fields: [F('measure', 'Measures'), F('output', 'Output'), F('range', 'Range'), F('ex', 'Ex approval')] },
  { id: 'pilot', name: 'Pilot device (button, lamp, selector)', fields: [F('kind', 'Kind'), F('colour', 'Colour'), F('voltage', 'Voltage')] },
  { id: 'misc', name: 'Other', fields: [] },
];

export const UNITS = ['each', 'm', 'roll', 'set', 'pack', 'lot'];

// ---------- items ----------

/** Key used to match the same part across files and laptops: manufacturer + part number, ignoring case, spaces and dashes. */
export function itemKey(manufacturer, partNumber) {
  const n = (s) => String(s || '').toUpperCase().replace(/[\s\-_./]/g, '');
  return `${n(manufacturer)}|${n(partNumber)}`;
}

export function createItem(fields = {}) {
  const now = new Date().toISOString();
  return {
    id: newLibId('item'),
    manufacturer: '', partNumber: '', description: '', category: 'misc', unit: 'each', datasheet: '', notes: '',
    tech: {},
    price: { cost: null, currency: BASE_CURRENCY, rateOverride: null, landedFactor: null, markupPct: null },
    supply: { supplier: '', quoteRef: '', datePriced: '', leadTimeWeeks: null, preferred: true, alternativeOf: '' },
    symbolId: '',
    accessories: [], // [{itemId, qty, per}] e.g. 1 end plate per terminal strip
    history: [], // newest first: {at, by, cost, currency, supplier, quoteRef, reason}
    seed: null, // {source, verifiedOn, lifecycle} for parts that came with BES
    createdAt: now, updatedAt: now,
    ...structuredClone(fields),
  };
}

export const HISTORY_KEEP = 50;

/** Record a price change in the item's history (call with the item before and after). */
export function withPriceHistory(before, after, { by = '', reason = '' } = {}) {
  const b = before?.price || {}, a = after.price || {};
  const changed = b.cost !== a.cost || b.currency !== a.currency || (before?.supply?.supplier || '') !== (after.supply?.supplier || '');
  if (!changed) return after;
  const entry = { at: new Date().toISOString(), by, cost: isNum(a.cost) ? a.cost : null, currency: a.currency, supplier: after.supply?.supplier || '', quoteRef: after.supply?.quoteRef || '', reason };
  let past = after.history || [];
  // First change of a part that had a price: keep the old price too, so the history shows where it came from.
  if (!past.length && isNum(b.cost)) past = [{ at: before.updatedAt || '', by: '', cost: b.cost, currency: b.currency, supplier: before.supply?.supplier || '', quoteRef: before.supply?.quoteRef || '', reason: 'Price before the first recorded change' }];
  return { ...after, history: [entry, ...past].slice(0, HISTORY_KEEP) };
}

export function validateItem(item, lib) {
  const out = [];
  if (!item.partNumber?.trim()) out.push({ level: 'error', field: 'partNumber', message: 'Part number is required' });
  if (!item.manufacturer?.trim()) out.push({ level: 'warning', field: 'manufacturer', message: 'No manufacturer' });
  if (!item.description?.trim()) out.push({ level: 'warning', field: 'description', message: 'No description' });
  if (lib) {
    const k = itemKey(item.manufacturer, item.partNumber);
    for (const other of lib.items.values()) {
      if (other.id !== item.id && itemKey(other.manufacturer, other.partNumber) === k && item.partNumber?.trim()) {
        out.push({ level: 'error', field: 'partNumber', message: `Same manufacturer and part number as another item (${other.description || other.partNumber})` });
        break;
      }
    }
  }
  const p = item.price || {};
  if (p.cost !== null && p.cost !== undefined && !isNum(p.cost)) out.push({ level: 'error', field: 'cost', message: 'Cost is not a number' });
  if (isNum(p.cost) && p.cost < 0) out.push({ level: 'error', field: 'cost', message: 'Cost is negative' });
  if (isNum(p.landedFactor) && p.landedFactor < 1) out.push({ level: 'warning', field: 'landedFactor', message: 'Landed factor below 1.00 means landed cost is less than cost' });
  return out;
}

// ---------- search ----------

const hayCache = new WeakMap();
export function haystack(item) {
  let h = hayCache.get(item);
  if (h === undefined) {
    const t = item.tech ? Object.values(item.tech).join(' ') : '';
    h = `${item.manufacturer} ${item.partNumber} ${item.partNumber.replace(/[\s\-]/g, '')} ${item.description} ${item.category} ${item.supply?.supplier || ''} ${t} ${item.notes || ''}`.toLowerCase();
    hayCache.set(item, h);
  }
  return h;
}

/** Items matching every word of the query and the filters; sorted by manufacturer then part number. */
export function searchItems(lib, { q = '', category = '', manufacturer = '', supplier = '', stale = false, unpriced = false, today = '' } = {}) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const it of lib.items.values()) {
    if (category && it.category !== category) continue;
    if (manufacturer && it.manufacturer !== manufacturer) continue;
    if (supplier && (it.supply?.supplier || '') !== supplier) continue;
    if (unpriced && isNum(it.price?.cost)) continue;
    if (words.length) {
      const h = haystack(it);
      let ok = true;
      for (const w of words) if (!h.includes(w)) { ok = false; break; }
      if (!ok) continue;
    }
    if (stale && !staleReasons(it, lib, today).length) continue;
    out.push(it);
  }
  out.sort((a, b) => (a.manufacturer || '').localeCompare(b.manufacturer || '') || (a.partNumber || '').localeCompare(b.partNumber || ''));
  return out;
}

export function distinct(lib, fn) {
  const s = new Set();
  for (const it of lib.items.values()) { const v = fn(it); if (v) s.add(v); }
  return [...s].sort((a, b) => a.localeCompare(b));
}

// ---------- the in-memory library with change log and undo ----------

export function emptyLibrary() {
  const lib = {};
  for (const c of COLLECTIONS) lib[c] = new Map();
  lib.settings = { ...structuredClone(DEFAULT_SETTINGS) };
  return lib;
}

/** Build the view used by pricing: rates map + settings. */
export function priceContext(lib) { return { rates: lib.rates, settings: lib.settings }; }

export function priceOf(item, lib) { return computePrice(item, priceContext(lib)); }

/**
 * A change set: list of {coll, id, value} (value null = delete). Applying returns the inverse change set.
 * Settings live in meta under id 'settings'.
 */
export function applyChanges(lib, changes) {
  const inverse = [];
  for (const { coll, id, value } of changes) {
    if (!COLLECTIONS.includes(coll)) throw new Error(`Unknown library collection ${coll}`);
    const m = lib[coll];
    const before = m.has(id) ? m.get(id) : null;
    inverse.push({ coll, id, value: before });
    if (value === null || value === undefined) m.delete(id); else m.set(id, value);
    if (coll === 'meta' && id === 'settings') lib.settings = value ? { ...structuredClone(DEFAULT_SETTINGS), ...value } : { ...structuredClone(DEFAULT_SETTINGS) };
  }
  return inverse.reverse();
}

export class LibraryStore {
  constructor(lib = emptyLibrary(), { onChange } = {}) {
    this.lib = lib;
    this.undoStack = [];
    this.redoStack = [];
    this.onChange = onChange || (() => {});
    this.version = 0;
  }
  /** Apply a labelled change set as one undo step. */
  commit(label, changes) {
    if (!changes.length) return;
    const inverse = applyChanges(this.lib, changes);
    this.undoStack.push({ label, inverse, forward: changes });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.version++;
    this.onChange(changes, label);
  }
  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    applyChanges(this.lib, step.inverse);
    this.redoStack.push(step);
    this.version++;
    this.onChange(step.inverse, `Undo ${step.label}`);
    return step.label;
  }
  redo() {
    const step = this.redoStack.pop();
    if (!step) return null;
    step.inverse = applyChanges(this.lib, step.forward);
    this.undoStack.push(step);
    this.version++;
    this.onChange(step.forward, `Redo ${step.label}`);
    return step.label;
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get undoLabel() { return this.undoStack[this.undoStack.length - 1]?.label || ''; }
}

// ---------- rates ----------

/** What a rate change would do: how many items re-price and the biggest change in sell price. */
export function previewRateChange(lib, currency, newRate, newDate, source = '') {
  const before = priceContext(lib);
  const rates = new Map(lib.rates);
  rates.set(currency, { currency, ngnPerUnit: newRate, date: newDate, source });
  const after = { rates, settings: lib.settings };
  let count = 0, largest = null;
  const rows = [];
  for (const it of lib.items.values()) {
    if ((it.price?.currency || BASE_CURRENCY) !== currency) continue;
    if (it.price?.rateOverride?.rate) continue; // fixed-rate quotes keep their own rate
    const a = computePrice(it, before), b = computePrice(it, after);
    if (a.sell === b.sell) continue;
    count++;
    const delta = isNum(a.sell) && isNum(b.sell) ? b.sell - a.sell : null;
    const pct = isNum(delta) && a.sell ? (delta / a.sell) * 100 : null;
    rows.push({ id: it.id, partNumber: it.partNumber, before: a.sell, after: b.sell, delta, pct });
    if (isNum(pct) && (!largest || Math.abs(pct) > Math.abs(largest.pct))) largest = { partNumber: it.partNumber, pct, before: a.sell, after: b.sell };
  }
  const overrides = [...lib.items.values()].filter((it) => it.price?.currency === currency && it.price?.rateOverride?.rate).length;
  return { count, largest, rows, overrides };
}

export function rateChange(currency, ngnPerUnit, date, source) {
  return [{ coll: 'rates', id: currency, value: { currency, ngnPerUnit, date, source } }];
}

// ---------- bulk change ----------

/** Build the change set for a bulk action over items. action: {kind:'costPct'|'landed'|'markup'|'supplier'|'category', value} */
export function bulkChanges(lib, ids, action, { by = '' } = {}) {
  const out = [];
  const now = new Date().toISOString();
  for (const id of ids) {
    const it = lib.items.get(id);
    if (!it) continue;
    let next = structuredClone(it);
    switch (action.kind) {
      case 'costPct':
        if (!isNum(it.price?.cost)) continue;
        next.price.cost = Math.round(it.price.cost * (1 + action.value / 100) * 100) / 100;
        next = withPriceHistory(it, next, { by, reason: `Bulk change ${action.value > 0 ? '+' : ''}${action.value}% cost` });
        break;
      case 'landed': next.price.landedFactor = action.value === null ? null : Number(action.value); break;
      case 'markup': next.price.markupPct = action.value === null ? null : Number(action.value); break;
      case 'supplier': next.supply.supplier = String(action.value || ''); next = withPriceHistory(it, next, { by, reason: 'Bulk change: supplier' }); break;
      case 'category': next.category = String(action.value || 'misc'); break;
      case 'datePriced': next.supply.datePriced = String(action.value || ''); break;
      default: throw new Error(`Unknown bulk action ${action.kind}`);
    }
    next.updatedAt = now;
    out.push({ coll: 'items', id, value: next });
  }
  return out;
}

/** Sell-price preview rows for a change set over items. */
export function previewItemChanges(lib, changes) {
  const ctx = priceContext(lib);
  return changes.filter((c) => c.coll === 'items').map((c) => {
    const before = lib.items.get(c.id) || null;
    const a = before ? computePrice(before, ctx) : null, b = c.value ? computePrice(c.value, ctx) : null;
    return { id: c.id, partNumber: (c.value || before)?.partNumber, description: (c.value || before)?.description, before: a?.sell ?? null, after: b?.sell ?? null, costBefore: before?.price?.cost ?? null, costAfter: c.value?.price?.cost ?? null };
  });
}

export function settingsChange(lib, patch) {
  return [{ coll: 'meta', id: 'settings', value: { ...lib.settings, ...patch } }];
}

// ---------- plain JSON form (for .beslib and storage) ----------

export function libraryToJSON(lib) {
  const collections = {};
  for (const c of COLLECTIONS) collections[c] = [...lib[c].entries()].map(([id, value]) => ({ id, value }));
  return { schema: LIB_SCHEMA, version: LIB_VERSION, savedAt: new Date().toISOString(), collections };
}

export function libraryFromJSON(json) {
  if (!json || json.schema !== LIB_SCHEMA) throw new Error('This is not a BES library file.');
  if (json.version > LIB_VERSION) throw new Error(`This library file was made by a newer BES (version ${json.version}); update BES first.`);
  const lib = emptyLibrary();
  for (const c of COLLECTIONS) for (const { id, value } of json.collections?.[c] || []) lib[c].set(id, value);
  const s = lib.meta.get('settings');
  lib.settings = { ...structuredClone(DEFAULT_SETTINGS), ...(s || {}) };
  return lib;
}

/** Problems in a library (used before restoring a file). */
export function validateLibrary(lib) {
  const out = [];
  const keys = new Map();
  for (const it of lib.items.values()) {
    if (!it || typeof it !== 'object' || !it.id) { out.push({ level: 'error', message: 'An item has no id' }); continue; }
    if (!it.partNumber) out.push({ level: 'warning', message: `Item ${it.id} has no part number` });
    const k = itemKey(it.manufacturer, it.partNumber);
    if (keys.has(k)) out.push({ level: 'warning', message: `Duplicate part ${it.manufacturer} ${it.partNumber}` });
    keys.set(k, it.id);
    if (it.price?.cost !== null && it.price?.cost !== undefined && !isNum(it.price.cost)) out.push({ level: 'error', message: `${it.partNumber}: cost is not a number` });
  }
  for (const r of lib.rates.values()) if (!isNum(r.ngnPerUnit) || r.ngnPerUnit <= 0) out.push({ level: 'error', message: `Rate for ${r.currency} is not a positive number` });
  return out;
}
