// The Advisor's document: estimate BOQ, reasons, answers and assumptions, equipment and signals, open points.
// Drawn with the same primitives as the drawing sheets, but text wraps, because reasons must be readable in full.
import { frameOf, frameAndTitle, line, rect, text, textWidth } from '../panel/sheets.js';
import { hash } from '../sld/sheets.js';
import { formatNGN, isNum } from '../library/pricing.js';
import { EXCLUDED, SIGNALS } from './derive.js';
import { QUESTIONS, signalTag } from './model.js';

const GREY = '#666', LIGHT = '#bbb', RED = '#b00020';

export function wrapText(t, size, maxW) {
  const out = [];
  let cur = '';
  for (let word of String(t ?? '').split(/\s+/).filter(Boolean)) {
    while (textWidth(word, size) > maxW) { // a part number longer than its column
      if (cur) { out.push(cur); cur = ''; }
      let n = word.length; while (n > 1 && textWidth(word.slice(0, n), size) > maxW) n--;
      out.push(word.slice(0, n)); word = word.slice(n);
    }
    const next = cur ? `${cur} ${word}` : word;
    if (textWidth(next, size) <= maxW) cur = next; else { out.push(cur); cur = word; }
  }
  if (cur || !out.length) out.push(cur);
  return out;
}

/** Pages of a table whose cells wrap. A row {head: 'text'} is a group heading; {cells, red, bold} a normal one. */
export function wrapTable(F, title, cols, rows, subtitle = '') {
  const S = 2.2, LH = 3.1, x0 = F.x0 + 4, width = F.x1 - F.x0 - 8, total = cols.reduce((s, c) => s + c.w, 0);
  const ws = cols.map((c) => (c.w / total) * width), end = F.bottom - 3;
  const pages = [];
  let o, y;
  const newPage = () => {
    o = []; pages.push(o); y = F.top + 7;
    o.push(text(x0, y, title, 3.4, { bold: true }));
    if (subtitle) o.push(text(x0 + textWidth(title, 3.4) + 4, y, subtitle, S, { color: GREY, maxW: width - textWidth(title, 3.4) - 4 }));
    y += 3;
    o.push(rect(x0, y, width, 5, { fill: '#e8efe9' }));
    let x = x0;
    cols.forEach((c, i) => { o.push(text(c.align === 'right' ? x + ws[i] - 0.8 : x + 0.8, y + 3.5, c.label, 2.1, { bold: true, maxW: ws[i] - 1.6, ...(c.align === 'right' ? { anchor: 'end' } : {}) })); x += ws[i]; });
    y += 5;
  };
  newPage();
  rows.forEach((r, k) => {
    if (r.head !== undefined) {
      if (y + 14 > end) newPage(); // never a heading alone at the foot of a page
      o.push(text(x0 + 0.8, y + 4.6, r.head, 2.6, { bold: true, color: r.red ? RED : '#006633', maxW: width - 2 }), line([[x0, y + 6], [x0 + width, y + 6]], 0.25));
      y += 6; return;
    }
    let cells = cols.map((c, i) => wrapText(r.cells[i], S, ws[i] - 1.6));
    while (cells.some((c) => c.length)) { // a row longer than a page continues on the next
      const need = Math.max(...cells.map((c) => c.length));
      let room = Math.floor((end - y - 1.8) / LH);
      if (room < need && y > F.top + 16) { newPage(); room = Math.floor((end - y - 1.8) / LH); }
      const n = Math.max(1, Math.min(need, room));
      let x = x0;
      cells.forEach((c, i) => {
        c.slice(0, n).forEach((t, j) => o.push(text(cols[i].align === 'right' ? x + ws[i] - 0.8 : x + 0.8, y + 3.3 + j * LH, t, S, { maxW: ws[i] - 1.6, bold: !!r.bold, ...(r.red ? { color: RED } : {}), ...(cols[i].align === 'right' ? { anchor: 'end' } : {}) })));
        x += ws[i];
      });
      y += n * LH + 1.8;
      o.push(line([[x0, y], [x0 + width, y]], 0.15, { stroke: LIGHT }));
      cells = cells.map((c) => c.slice(n));
    }
  });
  if (!rows.length) o.push(text(x0 + 0.8, y + 4, 'Nothing to list', S, { color: GREY }));
  return pages;
}

export const advisorDocNumber = (project) => project.advisor?.docNumber || [project.meta.number, 'EST'].filter(Boolean).join('-');
export const partText = (l) => (l.item ? `${l.item.manufacturer} ${l.item.partNumber}` : '');
const money = (v) => (isNum(v) ? formatNGN(v) : '');
const list = (tags, n = 8) => tags.slice(0, n).join(', ') + (tags.length > n ? ` +${tags.length - n}` : '');

/** Why the total is not the whole price, or '' when every line has a part and a price. */
export function incompleteText(d) {
  const p = [];
  if (d.boq.unpriced) p.push(`${d.boq.unpriced} line(s) without a price are not in the total`);
  if (d.noPart) p.push(`${d.noPart} line(s) without a part`);
  return p.join(', ');
}

export function answerRows(project, d) {
  const a = project.advisor;
  return QUESTIONS.filter((q) => q.always || a.rules.some((r) => r.kind === 'rule' && r.when.some((w) => w.field === q.key))).map((q) => {
    const as = d.assumptions.find((x) => x.key === q.key);
    const v = q.key === 'platform' ? d.control?.pf.name || 'none' : q.options?.find((o) => o.id === d.answers[q.key])?.name ?? (d.answers[q.key] === '' ? 'no preference' : `${d.answers[q.key]}${q.unit ? ` ${q.unit}` : ''}`);
    return { cells: [q.label, v, as ? 'Assumed by BES. Please confirm.' : 'Given'], red: !!as?.critical };
  });
}

/** d: deriveAdvisor() result. opts: {size, party, pending}. Returns {sheets, docNumber, fingerprint}. */
export function buildAdvisorSheets(project, d, opts = {}) {
  const F = frameOf(opts.size || 'A4'), docNumber = advisorDocNumber(project), pages = [];
  const addPages = (kind, title, prims) => prims.forEach((p, i) => pages.push({ kind, title: `${title}${prims.length > 1 ? ` (${i + 1}/${prims.length})` : ''}`, prims: p }));
  const missing = incompleteText(d);
  const boqRows = d.boq.lines.map((l, i) => ({ cells: [i + 1, [l.manufacturer, l.partNumber].filter(Boolean).join(' ') || (l.manual ? '' : 'to be chosen'), l.description, l.qty, l.unit, isNum(l.unitPrice) ? money(l.unitPrice) : 'no price', money(l.ext), l.sources.join(', ')] }));
  boqRows.push({ cells: ['', '', missing ? `INCOMPLETE TOTAL (NGN): ${missing}` : 'TOTAL (NGN)', '', '', '', money(d.boq.total), ''], bold: true, red: !!missing }, { cells: ['', '', EXCLUDED, '', '', '', '', ''] });
  addPages('boq', 'Estimate: bill of quantities', wrapTable(F, 'Bill of quantities, estimate', [
    { label: '#', w: 4 }, { label: 'Part', w: 22 }, { label: 'Description', w: 44 }, { label: 'Qty', w: 7, align: 'right' }, { label: 'Unit', w: 7 }, { label: 'Unit price', w: 15, align: 'right' }, { label: 'Amount', w: 16, align: 'right' }, { label: 'For', w: 20 },
  ], boqRows, 'An early estimate from an equipment list, not an offer'));

  const why = [];
  let group = '';
  for (const l of d.lines) {
    if (l.group !== group) { group = l.group; why.push({ head: group }); }
    why.push({ cells: [l.fn, l.skip ? 'not needed' : l.qty, partText(l) || l.spec, [l.why, l.hint, ...l.notes].filter(Boolean).map((s) => s.replace(/[.\s]+$/, '')).join('. ') + (l.skip ? `. Left out by the engineer: ${l.skip}` : ''), `${l.ruleName}${l.ruleStatus === 'reviewed' ? '' : ' (not reviewed)'}`, list(l.tags)] });
  }
  addPages('why', 'Why each line is there', wrapTable(F, 'Why each line is there', [
    { label: 'Function', w: 16 }, { label: 'Qty', w: 7, align: 'right' }, { label: 'Part or specification', w: 30 }, { label: 'Reason and notes', w: 50 }, { label: 'Rule', w: 20 }, { label: 'Equipment', w: 16 },
  ], why));

  const c = d.counts, eq = [];
  for (const r of d.rows) eq.push({ cells: [r.eq.tag, r.eq.description, r.type?.name || '?', isNum(r.eq.kW) ? String(r.eq.kW) : '', r.type?.category === 'motor' ? `${r.eq.phases}-phase, ${r.eq.duty}` : '', r.eq.ex && d.answers.hazardous === 'yes' ? 'yes' : '', r.eq.signals.map((s) => `${signalTag(r.eq, s)} (${s.signal})`).join(', ')] });
  eq.push({ bold: true, cells: ['', '', '', '', '', '', SIGNALS.map((s) => `${s} ${c[s]}`).join(', ')] });
  addPages('equipment', 'Equipment and signals', wrapTable(F, 'Equipment and signals', [
    { label: 'Tag', w: 11 }, { label: 'Description', w: 22 }, { label: 'Type', w: 22 }, { label: 'kW', w: 6, align: 'right' }, { label: 'Motor', w: 14 }, { label: 'Ex area', w: 7 }, { label: 'Signals', w: 60 },
  ], eq));

  const notes = [{ head: 'Answers and assumptions' }, ...answerRows(project, d)];
  if (d.open.length || d.unreviewed.length) notes.push({ head: 'Open points', red: true });
  for (const t of d.open) notes.push({ cells: [t, '', 'Open'] });
  if (d.unreviewed.length) notes.push({ cells: [`Starter rules not yet reviewed by the engineer: ${d.unreviewed.join(', ')}`, '', 'Open'] });
  if (d.advice.length) notes.push({ head: 'Check on site or with the maker' });
  for (const x of d.advice) notes.push({ cells: [x.text, list(x.tags), ''] });
  notes.push({ head: 'Limits of this estimate' }, { cells: [EXCLUDED, '', ''] }, { cells: ['Cable sizes, breaker ratings of the supply, enclosure size and heat are not worked out here. They come from the single-line diagram and the panel design.', '', ''] });
  addPages('notes', 'Assumptions and open points', wrapTable(F, 'Assumptions and open points', [{ label: 'Item', w: 80 }, { label: 'Answer or equipment', w: 40 }, { label: 'Status', w: 25 }], notes));

  const revisions = [...(project.advisor.issues || []).map(({ code, date, by, description }) => ({ code, date, by, description })), ...(opts.pending ? [opts.pending] : [])];
  const fingerprint = hash(JSON.stringify([F.size, pages.map((p) => [p.title, p.prims])]));
  const base = { project, panel: { structure: '=EST' }, party: opts.party, docNumber, revisions, currentRev: revisions.at(-1)?.code || '', total: pages.length, panelTitle: 'Equipment proposal and estimate' };
  const sheets = pages.map((p, i) => ({ number: i + 1, kind: p.kind, title: p.title, size: F.size, W: F.W, H: F.H, prims: [...p.prims, ...frameAndTitle(F, { number: i + 1, title: p.title }, base)] }));
  return { sheets, docNumber, fingerprint };
}

/** What an issue keeps: the priced lines exactly as printed. */
export const frozenLines = (boq) => boq.lines.map((l) => ({ part: [l.manufacturer, l.partNumber].filter(Boolean).join(' '), description: l.description, qty: l.qty, unit: l.unit, unitPrice: l.unitPrice, ext: l.ext, sources: [...l.sources] }));
