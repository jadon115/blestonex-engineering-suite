// Supplier price-list import: map columns once, preview new / changed / unchanged, apply as one undo step.
import { itemKey, createItem, withPriceHistory } from './model.js';
import { parseAmount, isNum, CURRENCIES, BASE_CURRENCY } from './pricing.js';
import { excelDate } from './tables.js';

export const IMPORT_FIELDS = [
  { key: 'partNumber', label: 'Part number', required: true, guess: /^(part|article|order|cat(alog(ue)?)?|item|mlfb|product|ref(erence)?)\s*(no|nr|number|#|code)?\.?$|^part$|^sku$/i },
  { key: 'manufacturer', label: 'Manufacturer', guess: /^(manufacturer|make|brand|mfr|vendor)$/i },
  { key: 'description', label: 'Description', guess: /^(description|desc|name|product name|item description)$/i },
  { key: 'cost', label: 'Cost (unit price)', guess: /^(cost|price|unit price|net price|list price|amount|rate)(\s*\(.*\))?$/i },
  { key: 'currency', label: 'Currency', guess: /^(currency|curr|ccy)$/i },
  { key: 'category', label: 'Category', guess: /^(category|group|family|type)$/i },
  { key: 'unit', label: 'Unit', guess: /^(unit|uom|unit of measure)$/i },
  { key: 'supplier', label: 'Supplier', guess: /^(supplier|distributor)$/i },
  { key: 'quoteRef', label: 'Quote reference', guess: /^(quote|quotation|quote ref|quote no|offer)$/i },
  { key: 'datePriced', label: 'Date priced', guess: /^(date|price date|valid from|quote date)$/i },
  { key: 'leadTimeWeeks', label: 'Lead time (weeks)', guess: /^(lead ?time|delivery)(\s*\(.*\))?$/i },
];

/** Guess a column mapping from a header row. Returns {field: columnIndex}. */
export function guessMapping(header) {
  const map = {};
  header.forEach((h, i) => {
    const t = String(h ?? '').trim();
    for (const f of IMPORT_FIELDS) if (map[f.key] === undefined && f.guess.test(t)) { map[f.key] = i; break; }
  });
  return map;
}

/** Normalise a date cell to ISO yyyy-mm-dd, or '' if unreadable. Accepts ISO, dd.mm.yyyy, dd/mm/yyyy, Excel serials. */
export function normaliseDate(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return v > 20000 && v < 80000 ? excelDate(v) : '';
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s); // day first, as used in Nigeria and Europe
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

/**
 * Compare a price list with the library.
 * opts: { mapping:{field:col}, headerRow:true, fixed:{manufacturer, supplier, currency, category, datePriced}, decimal:'.'|',' }
 * Returns {new:[], changed:[], unchanged:[], errors:[{row, message}], rows}
 */
export function previewImport(lib, rows, opts) {
  const { mapping = {}, headerRow = true, fixed = {}, decimal = '.' } = opts;
  const res = { new: [], changed: [], unchanged: [], errors: [] };
  const byKey = new Map();
  for (const it of lib.items.values()) byKey.set(itemKey(it.manufacturer, it.partNumber), it);
  const seen = new Map();
  const cell = (r, f) => (mapping[f] === undefined || mapping[f] === null || mapping[f] === '' ? undefined : r[mapping[f]]);
  const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
  if (mapping.partNumber === undefined) { res.errors.push({ row: 0, message: 'Choose which column holds the part number' }); return res; }
  rows.forEach((r, i) => {
    if (headerRow && i === 0) return;
    const rowNo = i + 1; // as the person sees it in Excel
    const pn = str(cell(r, 'partNumber'));
    if (!pn) { if (r.some((c) => str(c))) res.errors.push({ row: rowNo, message: 'No part number' }); return; }
    const mfr = str(cell(r, 'manufacturer')) || str(fixed.manufacturer);
    const rawCost = cell(r, 'cost');
    let cost;
    if (mapping.cost !== undefined) {
      if (str(rawCost) === '') cost = undefined; // blank = leave the price as it is
      else {
        cost = parseAmount(rawCost, decimal);
        if (!isNum(cost)) { res.errors.push({ row: rowNo, message: `Price "${str(rawCost)}" is not a number` }); return; }
        if (cost < 0) { res.errors.push({ row: rowNo, message: 'Price is negative' }); return; }
      }
    }
    let currency = (str(cell(r, 'currency')) || str(fixed.currency) || '').toUpperCase().replace('₦', 'NGN').replace('€', 'EUR').replace('$', 'USD').replace('£', 'GBP');
    if (currency && !CURRENCIES.includes(currency) && !/^[A-Z]{3}$/.test(currency)) { res.errors.push({ row: rowNo, message: `Currency "${currency}" is not a 3-letter code` }); return; }
    const key = itemKey(mfr, pn);
    if (seen.has(key)) { res.errors.push({ row: rowNo, message: `Same part as row ${seen.get(key)}; only the first is used` }); return; }
    seen.set(key, rowNo);
    const lead = cell(r, 'leadTimeWeeks');
    const datePriced = normaliseDate(cell(r, 'datePriced')) || str(fixed.datePriced);
    const incoming = {
      manufacturer: mfr, partNumber: pn,
      description: str(cell(r, 'description')), category: str(cell(r, 'category')) || str(fixed.category),
      unit: str(cell(r, 'unit')), supplier: str(cell(r, 'supplier')) || str(fixed.supplier), quoteRef: str(cell(r, 'quoteRef')) || str(fixed.quoteRef),
      datePriced, leadTimeWeeks: lead === undefined || str(lead) === '' ? undefined : parseAmount(lead, decimal), cost, currency: currency || undefined,
    };
    const existing = byKey.get(key);
    if (!existing) { res.new.push({ row: rowNo, incoming }); return; }
    const diffs = [];
    if (cost !== undefined && cost !== existing.price?.cost) diffs.push('cost');
    if (incoming.currency && incoming.currency !== (existing.price?.currency || BASE_CURRENCY)) diffs.push('currency');
    if (incoming.description && incoming.description !== existing.description) diffs.push('description');
    if (incoming.supplier && incoming.supplier !== (existing.supply?.supplier || '')) diffs.push('supplier');
    if (incoming.datePriced && incoming.datePriced !== (existing.supply?.datePriced || '')) diffs.push('date');
    const pct = cost !== undefined && isNum(existing.price?.cost) && existing.price.cost > 0 ? ((cost - existing.price.cost) / existing.price.cost) * 100 : null;
    const entry = { row: rowNo, incoming, existing, diffs, pct };
    if (diffs.length) res.changed.push(entry); else res.unchanged.push(entry);
  });
  return res;
}

const CATEGORY_GUESS = [
  [/cpu|controller|logic controller|processor/i, 'plc-cpu'],
  [/\b(di|dq|do|ai|aq|ao)\b|input module|output module|i\/o|signal module/i, 'plc-io'],
  [/barrier|isolator|interface/i, 'interface'],
  [/power supply|psu|sitop/i, 'psu'],
  [/mcb|miniature circuit|circuit breaker/i, 'mcb'],
  [/contactor/i, 'contactor'],
  [/relay/i, 'relay'],
  [/terminal/i, 'terminal'],
  [/cable|wire/i, 'cable'],
  [/enclosure|cabinet/i, 'enclosure'],
];
export function guessCategory(text, categories) {
  const t = String(text || '');
  if (categories?.has?.(t)) return t;
  const byName = categories ? [...categories.values()].find((c) => c.name.toLowerCase() === t.toLowerCase()) : null;
  if (byName) return byName.id;
  for (const [re, id] of CATEGORY_GUESS) if (re.test(t)) return id;
  return 'misc';
}

/** Change set for the rows the person ticked. selected: Set of row numbers. */
export function importChanges(lib, preview, selected, { by = '', fileName = '' } = {}) {
  const out = [];
  const now = new Date().toISOString();
  const reason = `Price list import${fileName ? ` (${fileName})` : ''}`;
  for (const n of preview.new) {
    if (!selected.has(n.row)) continue;
    const x = n.incoming;
    const item = createItem({
      manufacturer: x.manufacturer, partNumber: x.partNumber, description: x.description,
      category: guessCategory(x.category || x.description, lib.categories), unit: x.unit || 'each',
      price: { cost: x.cost ?? null, currency: x.currency || BASE_CURRENCY, rateOverride: null, landedFactor: null, markupPct: null },
      supply: { supplier: x.supplier, quoteRef: x.quoteRef, datePriced: x.datePriced, leadTimeWeeks: isNum(x.leadTimeWeeks) ? x.leadTimeWeeks : null, preferred: true, alternativeOf: '' },
    });
    if (isNum(x.cost)) item.history = [{ at: now, by, cost: x.cost, currency: item.price.currency, supplier: x.supplier, quoteRef: x.quoteRef, reason }];
    out.push({ coll: 'items', id: item.id, value: item });
  }
  for (const c of preview.changed) {
    if (!selected.has(c.row)) continue;
    const x = c.incoming;
    let next = structuredClone(c.existing);
    if (x.cost !== undefined) next.price.cost = x.cost;
    if (x.currency) next.price.currency = x.currency;
    if (x.description) next.description = x.description;
    if (x.supplier) next.supply.supplier = x.supplier;
    if (x.quoteRef) next.supply.quoteRef = x.quoteRef;
    if (x.datePriced) next.supply.datePriced = x.datePriced;
    if (isNum(x.leadTimeWeeks)) next.supply.leadTimeWeeks = x.leadTimeWeeks;
    next = withPriceHistory(c.existing, next, { by, reason });
    next.updatedAt = now;
    out.push({ coll: 'items', id: next.id, value: next });
  }
  return out;
}
