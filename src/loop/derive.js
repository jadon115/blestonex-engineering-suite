// Loop sheets are derived from Panel Designer's rows: every terminal, core, mark and pin comes from the same
// derived panel (derivePanel), so a loop sheet cannot disagree with the panel schematic. Only what a loop sheet
// needs on top (alarm limits, PLC tag, instrument make and model) is stored, in the row's `detail`.
import { ALARMS, isNum } from '../panel/model.js';
import { buildPanelSheets, isDrawn } from '../panel/sheets.js';

export const loopDocNumber = (project, panel) => panel.loopDocNumber || [project.meta.number, panel.tag.replace(/^\+/, ''), 'L'].filter(Boolean).join('-');

/** Alarm limits must rise LL < L < H < HH and lie inside the range. Returns messages. */
export function alarmProblems(row) {
  const al = row.detail?.alarms || {};
  const set = ALARMS.filter((k) => isNum(al[k]));
  const out = [];
  for (let i = 1; i < set.length; i++) if (!(al[set[i - 1]] < al[set[i]])) out.push(`Alarm ${set[i - 1]} (${al[set[i - 1]]}) must be below ${set[i]} (${al[set[i]]})`);
  const { low, high } = row.range || {};
  for (const k of set) if ((isNum(low) && al[k] < low) || (isNum(high) && al[k] > high)) out.push(`Alarm ${k} (${al[k]}) is outside the range`);
  return out;
}

/** Decimals (0-6) that show every value exactly. */
function decimalsFor(values, span) {
  for (let d = 0; d < 6; d++) if (values.every((v) => Math.abs(v - Number(v.toFixed(d))) <= span * 1e-9)) return d;
  return 6;
}

/** 0, 25, 50, 75 and 100 % of a linear 4-20 mA loop, in mA and engineering units. null without a valid range. */
export function checkValues(range) {
  const { low, high } = range || {};
  if (!isNum(low) || !isNum(high) || !(low < high)) return null;
  const pct = [0, 25, 50, 75, 100];
  const vals = pct.map((p) => low + ((high - low) * p) / 100);
  const d = decimalsFor(vals, high - low);
  return pct.map((p, i) => {
    const t = vals[i].toFixed(d);
    return { pct: p, mA: (4 + (16 * p) / 100).toFixed(2), value: Number(t) === 0 ? (0).toFixed(d) : t };
  });
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Does a message name this tag (not merely a longer tag that starts with it)? */
const names = (message, tag) => !!tag && new RegExp(`(?<!\\w)${esc(tag)}(?![\\w-])`).test(message);

function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

const mm2Text = (v) => (isNum(v) ? v.toFixed(v < 1 ? 2 : 1) : '?');
const cableText = (c) => `${c.type} ${c.cores}x${mm2Text(c.mm2)}`.trim();

/** Everything one loop sheet shows, as plain values. The drawing uses only this, and so does the fingerprint. */
function factsOf(project, panel, d, L, refs) {
  const { row, values: v, typ, via } = L;
  const a = row.alloc || {};
  const det = row.detail || {};
  const rx = (panel.receivers || []).find((x) => x.id === a.receiverId);
  const cable = d.cables.find((c) => c.cable.id === a.cableId)?.cable;
  const kind = typ.drawing;
  const unit = v.unit || '';
  const range = isNum(row.range?.low) && isNum(row.range?.high) ? `${row.range.low} ... ${row.range.high} ${unit}`.trim() : '';
  const wires = d.wires.filter((w) => w.rowId === row.id).map((w) => ({ from: w.from, to: w.to, colour: w.colour || '', size: isNum(w.mm2) ? mm2Text(w.mm2) : '', mark: w.mark }));
  const t1 = Number(v.t1);
  const term = L.exp.terminals;
  const power = kind === 'rn221n-loop' ? `powered by ${v.barrier}` : kind === 'ai-24v' ? 'powered from the panel 24 V' : `powered by ${v.receiver}`;
  const alarms = ALARMS.filter((k) => isNum(det.alarms?.[k])).map((k) => `${k} ${det.alarms[k]}`).join('   ');
  const analyser = rx?.kind === 'analyser';
  return {
    tag: row.tag, service: row.description || '', wiring: row.wiring, ex: !!row.ex, kind, range, unit,
    location: row.fieldLocation || '', values: v, wires, byOthers: !!panel.byOthers,
    panel: { tag: panel.tag, name: panel.name || '', location: panel.location || '' },
    strip: v.strip, t: term.map((x) => x.number), t1,
    cable: cable ? { tag: cable.tag, text: `${cableText(cable)}${Number(cable.cores) > 2 ? `, pair ${Number(a.pair) + 1}` : ''}` } : null,
    via: via ? { tag: via.jb.tag, name: via.jb.name || '', location: via.jb.location || '', strip: via.jb.strip, terminals: via.terminals.filter((t) => !t.screen).map((t) => ({ number: t.number, field: t.field.colour, panel: t.panel.colour })), screen: via.screen, spur: { tag: via.spur.tag, text: cableText(via.spur) } } : null,
    screenEarth: panel.screenEarth || 'panel',
    receiver: { tag: v.receiver, name: rx?.name || '', analyser, channel: a.channel, plus: v.rxPlus, minus: v.rxMinus, plcTag: det.plcTag || '' },
    data: [
      ['Loop', [row.tag, row.description].filter(Boolean).join(', ')],
      ['Signal', `4-20 mA, ${row.wiring}, ${power}${row.ex ? ', Ex i' : ''}`],
      ['Range', range || '-'],
      ['Alarms', alarms ? `${alarms}${unit ? `   ${unit}` : ''}` : '-'],
      ['PLC tag', det.plcTag || '-'],
      ['Panel schematic', refs.schematic],
      ['Terminal plan', refs.terminal],
    ],
    devices: [
      [row.tag, [det.make, det.model].filter(Boolean).join(' ') || (row.description ? `${row.description} transmitter` : 'Transmitter'), row.fieldLocation || '-'],
      ...(via ? [[via.jb.tag, via.jb.name || 'Junction box', via.jb.location || '-']] : []),
      ...(kind === 'rn221n-loop' ? [[v.barrier, `${v.model} active barrier`, panel.tag]] : []),
      [v.receiver, rx?.name || (analyser ? 'Analyser' : 'PLC analogue input'), panel.tag],
    ],
    check: project.settings.loopCheckValues === false ? null : checkValues(row.range),
  };
}

/**
 * Loops of a panel, ready to list and draw.
 * Each: {L, row, status: 'ready' | 'problems' | 'none', errors, warnings, no, facts, fingerprint, last (its latest issue), changed}
 */
export function deriveLoops(project, panel, d, { size = 'A4' } = {}) {
  const set = panel.byOthers ? null : buildPanelSheets(project, d, { size });
  // sheet numbers: an issued loop keeps its number for good, new loops take the next free one
  const drawn = d.loops.filter((L) => isDrawn(L.typ) && L.exp);
  const no = new Map(), taken = new Set();
  for (const L of drawn) { const n = L.row.detail?.sheetNo; if (Number.isInteger(n) && n > 0 && !taken.has(n)) { no.set(L.row.id, n); taken.add(n); } }
  let next = Math.max(0, ...taken) + 1;
  for (const L of drawn) if (!no.has(L.row.id)) no.set(L.row.id, next++);

  return d.loops.map((L) => {
    const { row } = L;
    const last = (panel.loopIssues || []).filter((i) => i.rowIds.includes(row.id)).at(-1) || null;
    if (!no.has(row.id)) return { L, row, status: 'none', errors: [], warnings: [], no: null, facts: null, fingerprint: '', last, changed: false };
    const refs = set ? { schematic: set.loopsAt.get(row.id) || '-', terminal: set.termAt.get(row.id) || '-' } : { schematic: 'by others', terminal: 'by others' };
    const facts = factsOf(project, panel, d, L, refs);
    const own = L.problems.filter((p) => p.level === 'error').map((p) => p.message);
    const parts = [row.tag, facts.cable?.tag, facts.via?.spur.tag, facts.via?.tag, facts.strip];
    const shared = d.errors.filter((e) => !e.startsWith(`${row.tag}: `) && parts.some((t) => names(e, t)) && !own.some((m) => e.endsWith(`: ${m}`)));
    const errors = [...new Set([...own, ...shared, ...alarmProblems(row)])];
    if (!row.tag) errors.push('Tag is empty');
    const warnings = L.problems.filter((p) => p.level !== 'error').map((p) => p.message);
    if (!facts.range) warnings.push('No range, so no loop check values');
    if (facts.kind === 'rn221n-loop' && row.wiring === '4-wire') errors.push('The row is 4-wire, but the RN221N loop is drawn for a 2-wire transmitter');
    const fingerprint = hash(JSON.stringify(facts));
    return { L, row, status: errors.length ? 'problems' : 'ready', errors: [...new Set(errors)], warnings, no: no.get(row.id), facts, fingerprint, last, changed: !!last && last.fingerprints?.[row.id] !== fingerprint };
  });
}
