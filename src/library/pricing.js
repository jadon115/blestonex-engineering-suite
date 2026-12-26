// Price maths for the Library. Pure functions, unit-tested against a hand-made table.
//
//   Landed (NGN) = Cost x FX x Landed factor
//   Sell (NGN)   = round up( Landed x (1 + Markup%) ) to the rounding step
//   Margin       = (Sell - Landed) / Sell
//
// A price is never guessed: a missing cost, rate or factor gives problems[] and no sell price.

export const BASE_CURRENCY = 'NGN';
export const CURRENCIES = ['NGN', 'USD', 'EUR', 'GBP', 'CNY', 'ZAR', 'AED', 'INR'];

/** Round to 2 decimals (kobo), half away from zero, robust to binary noise. */
export function round2(x) {
  if (!Number.isFinite(x)) return x;
  const s = Math.sign(x) || 1;
  return (s * Math.round(Math.abs(x) * 100 + 1e-7)) / 100;
}

/** Round up to a whole step (100, 1000...). step 0 or missing = round to kobo. */
export function roundUpTo(x, step) {
  if (!Number.isFinite(x)) return x;
  if (!step || step <= 0) return round2(x);
  // Remove binary noise below a millionth of a naira first, so an exact multiple of the step stays put
  // while 0.0001 above it still rounds up.
  const v = Math.round(x * 1e6) / 1e6;
  return round2(Math.ceil(v / step) * step);
}

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Parse a number typed by a person or found in a supplier file. decimal: '.' or ','. Returns NaN when not a number. */
export function parseAmount(v, decimal = '.') {
  if (isNum(v)) return v;
  if (v === null || v === undefined) return NaN;
  let s = String(v).trim();
  if (!s) return NaN;
  s = s.replace(/[\s\u00a0\u202f]/g, '').replace(/^(NGN|USD|EUR|GBP|₦|\$|€|£)/i, '').replace(/(NGN|USD|EUR|GBP|₦|\$|€|£)$/i, '');
  if (decimal === ',') s = s.replace(/\./g, '').replace(',', '.');
  // "7,5" and "0,855" are decimals; a comma before exactly three digits ("1,250") groups thousands
  else if (/^[-+]?\d+,\d+$/.test(s) && !/^[-+]?[1-9]\d{0,2},\d{3}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

/** NGN per unit of currency from the library rate table, or null. */
export function libraryRate(lib, currency) {
  if (!currency || currency === BASE_CURRENCY) return { rate: 1, date: null, source: 'local' };
  const r = lib.rates?.get ? lib.rates.get(currency) : lib.rates?.[currency];
  if (!r || !isNum(r.ngnPerUnit) || r.ngnPerUnit <= 0) return null;
  return { rate: r.ngnPerUnit, date: r.date || null, source: 'library', note: r.source || '' };
}

function get(mapOrObj, key) {
  if (!mapOrObj || key === undefined || key === null || key === '') return undefined;
  return mapOrObj.get ? mapOrObj.get(key) : mapOrObj[key];
}

/**
 * Work out an item's landed and sell price.
 * lib: { rates: Map|obj currency -> {ngnPerUnit,date,source}, settings: {rounding, defaultLandedFactor, defaultMarkupPct,
 *        landedBySupplier:{}, landedByCategory:{}, markupByCategory:{}} }
 */
export function computePrice(item, lib) {
  const st = lib.settings || {};
  const p = item?.price || {};
  const problems = [];
  const out = { currency: p.currency || BASE_CURRENCY, cost: isNum(p.cost) ? p.cost : null, fx: null, fxDate: null, fxSource: null, landedFactor: null, lfSource: null, markupPct: null, muSource: null, landed: null, sellRaw: null, sell: null, margin: null, rounding: st.rounding || 0, problems };
  if (!isNum(p.cost)) problems.push('No cost');
  else if (p.cost < 0) problems.push('Cost is negative');

  // FX: per-item override (a fixed-rate quote) wins, else the shared library rate for the currency.
  if (out.currency === BASE_CURRENCY) { out.fx = 1; out.fxSource = 'local'; }
  else if (p.rateOverride && isNum(p.rateOverride.rate) && p.rateOverride.rate > 0) {
    out.fx = p.rateOverride.rate; out.fxDate = p.rateOverride.date || null; out.fxSource = 'override';
  } else {
    const r = libraryRate(lib, out.currency);
    if (r) { out.fx = r.rate; out.fxDate = r.date; out.fxSource = 'library'; } else problems.push(`No ${out.currency} rate in the Rates table`);
  }

  // Landed factor: item, then supplier default, then category default, then global default.
  const lfS = get(st.landedBySupplier, item?.supply?.supplier);
  const lfC = get(st.landedByCategory, item?.category);
  if (isNum(p.landedFactor)) { out.landedFactor = p.landedFactor; out.lfSource = 'item'; }
  else if (isNum(lfS)) { out.landedFactor = lfS; out.lfSource = 'supplier'; }
  else if (isNum(lfC)) { out.landedFactor = lfC; out.lfSource = 'category'; }
  else if (isNum(st.defaultLandedFactor)) { out.landedFactor = st.defaultLandedFactor; out.lfSource = 'default'; }
  else problems.push('No landed factor');
  if (isNum(out.landedFactor) && out.landedFactor < 1) problems.push('Landed factor is below 1.00');

  const muC = get(st.markupByCategory, item?.category);
  if (isNum(p.markupPct)) { out.markupPct = p.markupPct; out.muSource = 'item'; }
  else if (isNum(muC)) { out.markupPct = muC; out.muSource = 'category'; }
  else if (isNum(st.defaultMarkupPct)) { out.markupPct = st.defaultMarkupPct; out.muSource = 'default'; }
  else problems.push('No markup');
  if (isNum(out.markupPct) && out.markupPct <= -100) problems.push('Markup must be above -100%');

  const blocking = problems.filter((x) => x !== 'Landed factor is below 1.00');
  if (!blocking.length) {
    out.landed = round2(p.cost * out.fx * out.landedFactor);
    out.sellRaw = round2(out.landed * (1 + out.markupPct / 100));
    out.sell = roundUpTo(out.landed * (1 + out.markupPct / 100), out.rounding);
    out.margin = out.sell > 0 ? (out.sell - out.landed) / out.sell : null;
  }
  return out;
}

/** Markup % that gives a wanted margin (for the "margin" box next to markup). */
export const markupFromMargin = (marginPct) => (marginPct >= 100 ? NaN : (marginPct / (100 - marginPct)) * 100);
export const marginFromMarkup = (markupPct) => (markupPct <= -100 ? NaN : (markupPct / (100 + markupPct)) * 100);

export function formatNGN(v, { decimals = 0 } = {}) {
  if (!isNum(v)) return '';
  return `₦${v.toLocaleString('en-NG', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}
export function formatMoney(v, currency) {
  if (!isNum(v)) return '';
  return `${v.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency || ''}`.trim();
}

export function daysBetween(isoA, isoB) {
  if (!isoA || !isoB) return null;
  const a = Date.parse(`${isoA.slice(0, 10)}T00:00:00Z`), b = Date.parse(`${isoB.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

/** Why a price is stale, or [] if fresh. today: ISO date. */
export function staleReasons(item, lib, today) {
  const st = lib.settings || {};
  const out = [];
  const pd = item?.supply?.datePriced;
  const priceDays = st.stalePriceDays ?? 90, rateDays = st.staleRateDays ?? 30;
  if (!isNum(item?.price?.cost)) return out;
  if (!pd) out.push('No date priced');
  else { const d = daysBetween(pd, today); if (d !== null && d > priceDays) out.push(`Priced ${d} days ago`); }
  const cur = item.price.currency || BASE_CURRENCY;
  if (cur !== BASE_CURRENCY) {
    const fxDate = item.price.rateOverride?.rate ? item.price.rateOverride.date : libraryRate(lib, cur)?.date;
    if (!fxDate) out.push(`${cur} rate has no date`);
    else { const d = daysBetween(fxDate, today); if (d !== null && d > rateDays) out.push(`${cur} rate is ${d} days old`); }
  }
  return out;
}
