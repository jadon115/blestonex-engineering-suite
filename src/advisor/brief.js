// Reads a job typed in plain words. It matches words, numbers and units; it does not understand sentences.
// So everything it found is shown for the engineer to confirm, and every word it did not use is reported.
import { itemKey } from '../library/model.js';
import { parseAmount } from '../library/pricing.js';
import { deriveAdvisor } from './derive.js';
import { newEquipment, typesOf, QUESTIONS } from './model.js';

const NUM = '(?:\\d+(?:[.,]\\d+)*)';
const COUNT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, single: 1, pair: 2 };
const CW = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const toCount = (s) => COUNT[String(s).toLowerCase()] ?? parseAmount(s);
const DEVICE = '(?:analy[sz]ers?|sensors?|probes?|transmitters?|met(?:er|re)s?|instruments?|measurements?|monitors?|monitoring|indicators?)';
const DUTY = '(?:duty|working|running|assist)', STBY = '(?:stand[ -]?by)';

/** Families of motors: the type follows from "variable" or "fixed" speed. */
const FAMILY = { blower: ['eq_blower', 'eq_blower_vfd'], pump: ['eq_pump', 'eq_pump_vfd'], mixer: ['eq_mixer', 'eq_motor_vfd'], motor: ['eq_motor', 'eq_motor_vfd'] };

// Tried in this order; text already taken by an earlier one is not looked at again.
const PATTERNS = [
  ['bullet', /^[ \t]*\d{1,2}[.)](?=\s)/gm],
  // answers
  ['platform', /\bcompact ?logix(?: ?5380)?\b|\b5380\b/gi, 'pf_clx5380'],
  ['platform', /\bmicro ?850\b/gi, 'pf_micro850'], ['platform', /\bmicro ?870\b/gi, 'pf_micro870'],
  ['platform', /\bet[ -]?200 ?sp\b/gi, 'pf_et200sp'], ['platform', /\bs7[ -]?1500\b/gi, 'pf_s71500'],
  ['platform', /\bs7[ -]?1200 ?g2\b/gi, 'pf_s71200g2'], ['s71200', /\bs7[ -]?1200\b/gi],
  ['platform', /\bm221\b/gi, 'pf_m221'], ['platform', /\bm241\b/gi, 'pf_m241'], ['platform', /\bm580\b/gi, 'pf_m580'],
  ['spare', new RegExp(`\\b(${NUM}) ?(?:%|percent) ?(?:spares?(?: i/?o| capacity)?|reserve)\\b|\\bspares?(?: i/?o| capacity)? ?(?:of )?(${NUM}) ?(?:%|percent)`, 'gi')],
  ['voltage', /\b(380|400|415) ?v(?:olts?|ac)?\b(?: ?ac\b)?/gi],
  ['hazard', /\bnon[ -]?hazardous(?: areas?)?\b|\bsafe areas?\b/gi, 'no'],
  ['hazard', /\b(?:hazardous|explosive|classified)(?: (?:areas?|zones?|locations?|atmospheres?))?\b|\batex\b|\bzone ?[012]\b|\bex[ -]?(?:areas?|zones?|proof|rated)\b|\bexplosion[ -]?proof\b/gi, 'yes'],
  ['answer', /\b(?:unstable|unreliable|poor|erratic) (?:mains|supply|power|grid|electricity|nepa)(?: supply)?\b|\b(?:frequent |regular )?power (?:cuts?|outages?|failures?)\b/gi, ['unstable', 'yes']],
  ['answer', /\bhmis?\b|\btouch ?(?:screens?|panels?|displays?)\b|\boperator (?:displays?|panels?|screens?)\b/gi, ['hmi', 'yes']],
  ['answer', /\b(?:low|tight|small) (?:budget|cost)\b|\beconom(?:y|ical)\b|\bcheap(?:est)?\b/gi, ['budget', 'economy']],
  ['answer', /\bpremium\b|\bbest quality\b|\bhigh[ -]end\b/gi, ['budget', 'best']],
  // motors' own data
  ['phases', /\b(?:single|one|1)[ -]?ph(?:ase)?\b/gi, 1], ['phases', /\b(?:three|3)[ -]?ph(?:ase)?\b/gi, 3],
  ['kW', new RegExp(`(?<![\\d.,]|[a-wyz])(${NUM}|[.,]\\d+) ?(kw|kilowatts?|hp|horse ?power)\\b`, 'gi')],
  ['ratedA', new RegExp(`\\b(${NUM}) ?(?:amps?\\b|A\\b(?! ))|\\b(${NUM}) ?A\\b(?= (?:motor|nameplate|rated|FLC))`, 'g')],
  ['speed', /\bv[fs]ds?\b|\bafds?\b|\binverters?\b|\bvariable[ -]?(?:speed|frequency)(?: drives?)?\b|\bfrequency (?:drives?|converters?)\b|\bdrives?\b/gi, ['variable', 'VFD']],
  ['speed', /\bdols?\b|\bdirect[ -]on[ -]?line\b/gi, ['fixed', 'DOL']], ['speed', /\bstar[ -/]?delta\b|\bwye[ -]?delta\b/gi, ['fixed', 'SD']],
  ['speed', /\bsoft[ -]?start(?:ers?|ing)?\b/gi, ['fixed', 'SS']], ['speed', /\b(?:fixed|constant)[ -]speed\b/gi, ['fixed', '']],
  ['split', /\b(\d{1,2}) ?[dw] ?(?:\+|\/|&|,)? ?(\d{1,2}) ?s\b/gi],
  ['duty', new RegExp(`\\b(${CW}|\\d{1,2})(?: ?x)? ${DUTY}\\b`, 'gi')], ['standby', new RegExp(`\\b(${CW}|\\d{1,2})(?: ?x)? ${STBY}\\b`, 'gi')],
  ['pair', new RegExp(`\\b${DUTY} ?(?:/|-|&|\\+|and) ?${STBY}\\b`, 'gi')], ['duty', new RegExp(`\\b${DUTY}\\b`, 'gi')], ['standby', new RegExp(`\\b${STBY}\\b`, 'gi')],
  // instruments; "DO" in capitals only, because "do" is an ordinary word
  ['control', /\bDO(?:[ -]based)? control(?:led)?\b|\b(?:dissolved )?oxygen control(?:led)?\b/g, 'eq_do'], ['control', /\blevel control(?:led)?\b/gi, 'eq_level'], ['control', /\bpressure control(?:led)?\b/gi, 'eq_pressure'],
  ['control', /\bph control(?:led)?\b/gi, 'eq_ph'], ['control', /\bflow control(?:led)?\b/gi, 'eq_flow'],
  ['item', new RegExp(`\\b(?:DO|D\\.O\\.|[Dd]issolved [Oo]xygen|[Oo]xygen|O2)(?: ${DEVICE})?(?! ?(?:signals?|outputs?|points?|modules?|channels?|cards?)\\b)(?![\\w])`, 'g'), 'eq_do'],
  ['item', new RegExp(`\\bph(?: ${DEVICE})?\\b`, 'gi'), 'eq_ph'], ['item', new RegExp(`\\b(?:turbidity|tss|mlss|suspended solids)(?: ${DEVICE})?\\b`, 'gi'), 'eq_tss'],
  ['item', /\b(?:(?:high|low|level) )?(?:level|float) switch(?:es)?\b|\bfloats\b/gi, 'eq_level_switch'],
  ['item', new RegExp(`\\b(?:(?:ultrasonic|radar|hydrostatic) )?level ${DEVICE}\\b|\\b(?:ultrasonic|radar|hydrostatic) level\\b`, 'gi'), 'eq_level'],
  ['item', new RegExp(`\\b(?:(?:electro)?magnetic )?flow ?${DEVICE}\\b|\\bmag ?meters?\\b`, 'gi'), 'eq_flow'],
  ['item', new RegExp(`\\bpressure ${DEVICE}\\b`, 'gi'), 'eq_pressure'], ['item', new RegExp(`\\btemperature ${DEVICE}\\b`, 'gi'), 'eq_temperature'],
  // equipment
  ['item', /\b(?:control|modulating|proportional) valves?\b/gi, 'eq_valve_control'],
  ['item', /\b(?:(?:motori[sz]ed|actuated|electric|on[ -/]?off|open[ -/]close) )?valves?\b/gi, 'eq_valve'],
  ['item', /\b(?:chemical )?(?:dosing|metering) pumps?\b/gi, 'eq_dosing'],
  ['item', /\bblowers?\b/gi, 'blower'], ['item', /\bpumps?\b/gi, 'pump'], ['item', /\b(?:mixers?|agitators?|stirrers?)\b/gi, 'mixer'],
  ['item', /\b(?:motors?|fans?|compressors?|conveyors?|scrapers?|aerators?)\b/gi, 'motor'],
  ['item', /\b(?:(?:plc |control |main )+)?(?:panels?|cabinets?)\b/gi, 'eq_panel'],
  ['location', /\boutdoors?\b|\boutside\b/gi, 'outdoor'], ['location', /\bindoors?\b|\binside\b/gi, 'indoor'],
  ['known', /\b(?:4|0) ?(?:-|to) ?20 ?ma\b|\bplcs?\b/gi],
  // figures BES does not use here: taken as one piece so that they are never read as a quantity
  ['unused', new RegExp(`\\b${NUM} ?(?:-|–|to) ?${NUM}(?: ?(?:mm|m3/h|m³/h|m|bar|kpa|°c|mg/l|v|l/s|ma))?(?![\\w])`, 'gi')],
  ['unused', new RegExp(`\\b${NUM} ?(?:%|percent|m3/h|m³/h|m3|m³|l/s|lps|l/min|l/h|litres?|liters?|mm²?|cm|km|meters?|metres?|bar|kpa|psi|kva|kvar|mva|mw|watts?|w|v(?:olts?|dc|ac)?(?: ?[ad]c)?|hz|rpm|°c|ma|mg/l|ppm|days?|weeks?|months?|years?|hours?|hrs?|am|pm|di|do|ai|ao)(?![\\w])`, 'gi')],
  ['qty', new RegExp(`\\b(${NUM}) ?(?:nos?\\b\\.?|pcs\\b\\.?|units?\\b|sets?\\b|off\\b)`, 'gi'), 'marked'], ['qty', new RegExp(`\\b(${CW}) ?(?:nos?\\b\\.?|units?\\b|sets?\\b)?`, 'gi')],
  ['qty', /(?<=[\s(])x ?(\d{1,3})\b/gi, 'marked'], ['qty', /\b(\d{1,3}) ?x(?=[\s\d])/gi], ['qty', new RegExp(`(?<![\\w.,-])(${NUM})(?![\\w])`, 'g')],
];

const GLUE = new Set(('a an the and or of for with to in at on by from is are be will shall should must need needs needed want wants we i you our my their its it this that there each per also plus please include including includes '
  + 'have has having using use used via as x no. new which one ones them these those rated rating power control controls controlled controller system supply install installed driven starter starters').split(' '));
/** Words that change what is meant. BES does not act on them, so they are pointed out. */
const CAUTION = new Set('existing old spare future optional broken faulty remove removed replace replacing replacement total combined all both not no without except excluding maybe either or'.split(' '));
const MAKES = [['Siemens', /\bsiemens\b/gi], ['Schneider Electric', /\bschneider(?: electric)?\b|\btelemecanique\b/gi], ['Rockwell Automation', /\brockwell(?: automation)?\b|\ballen[ -]?bradley\b/gi], ['ABB', /\babb\b/gi], ['Danfoss', /\bdanfoss\b/gi], ['WEG', /\bweg\b/gi], ['Eaton', /\beaton\b/gi], ['Phoenix Contact', /\bphoenix(?: contact)?\b/gi], ['Endress+Hauser', /\bendress ?(?:\+|and|&) ?hauser\b|\be\+h\b/gi]];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const round = (v) => Math.round(v * 100) / 100;

/** What an own word may stand for, for the select box in the Library: [{id, name}]. */
export function wordTargets(types) {
  return [...types.map((t) => ({ id: `type:${t.id}`, name: t.name })),
    ...QUESTIONS.filter((q) => q.options && ['location', 'unstable', 'hmi', 'budget'].includes(q.key)).flatMap((q) => q.options.map((o) => ({ id: `answer:${q.key}=${o.id}`, name: `${q.short}: ${o.name}` }))),
    { id: 'speed:variable', name: 'Variable speed (VFD)' }, { id: 'speed:fixed', name: 'Fixed speed' }, { id: 'skip', name: 'Nothing: leave this word out' }];
}

function ownPatterns(types, words) {
  const out = [], re = (w) => new RegExp(`(?<![\\w])${esc(w.trim()).replace(/ +/g, '\\s+')}(?:s|es)?(?![\\w])`, 'gi');
  for (const w of words) {
    if (!w.enabled || !w.name.trim()) continue;
    const [k, v] = String(w.means || '').split(':');
    if (k === 'type') out.push(['item', re(w.name), v, w.name]);
    else if (k === 'answer') out.push(['answer', re(w.name), v.split('=')]);
    else if (k === 'speed') out.push(['speed', re(w.name), [v, '']]);
    else if (k === 'skip') out.push(['known', re(w.name)]);
  }
  // the engineer's own equipment types are found by their name
  for (const t of types) if (!t.id.startsWith('eq_')) { const n = t.name.replace(/,.*$/, '').trim(); if (n) out.push(['item', re(n), t.id, n]); }
  return out.sort((a, b) => b[1].source.length - a[1].source.length);
}

/**
 * Read the text. types: equipment types in use; platforms: platforms in use; words: own words from the Library;
 * makers: manufacturers in the Catalogue. Returns
 * {items: [{typeId, qty, standby, kW, ratedA, phases, ex, starter, description, source, notes}],
 *  answers: [{key, value, text, notes}], spans: [{start, end, state: 'used'|'glue'|'unused'}], unused: [text], notes: [text]}
 */
export function readBrief(text, { types, platforms = [], words = [], makers = [] }) {
  const src = String(text || '').replace(/\u00a0/g, ' ').replace(/×/g, 'x');
  const taken = new Uint8Array(src.length), hits = [];
  const typeById = new Map(types.map((t) => [t.id, t]));
  const take = (kind, start, end, m, value, name) => { for (let i = start; i < end; i++) if (taken[i]) return; taken.fill(1, start, end); hits.push({ kind, start, end, m, value, name, text: src.slice(start, end) }); };
  const run = (list) => { for (const [kind, re, value, name] of list) for (const m of src.matchAll(re)) if (m[0].length) take(kind, m.index, m.index + m[0].length, m, value, name); };
  run(ownPatterns(types, words));
  run(MAKES.map(([n, re]) => ['make', re, n]));
  run(makers.filter((n) => n && n.length > 2 && !MAKES.some(([x]) => itemKey(x, '') === itemKey(n, ''))).map((n) => ['make', new RegExp(`(?<![\\w])${esc(n)}(?![\\w])`, 'gi'), n]));
  run(PATTERNS);
  hits.sort((a, b) => a.start - b.start);

  // clauses and sentences
  const clause = new Uint16Array(src.length + 1), sentence = new Uint16Array(src.length + 1);
  let c = 0, s = 0;
  for (let i = 0; i <= src.length; i++) {
    if (i < src.length && !taken[i]) {
      const rest = src.slice(i);
      if (/^(?:[;\n]|[.!?](?=\s|$))/.test(rest)) { s++; c++; } else if (/^[,()/+&]/.test(rest) || (/^(?:and|plus)\b/i.test(rest) && !/\w/.test(src[i - 1] || ''))) c++;
    }
    clause[i] = c; sentence[i] = s;
  }
  for (const h of hits) { h.c = clause[h.start]; h.s = sentence[h.start]; h.used = true; }

  // "no", "without" straight before a word turns it around
  for (const h of hits) {
    const m = /(?:^|[^\w])((?:no|not|without|excluding|except)(?: (?:a|an|any|the))?)\s+$/i.exec(src.slice(0, h.start));
    if (!m) continue;
    const at = h.start - m[0].length + m[0].indexOf(m[1]);
    if (taken[at]) continue; // "2 no pumps": this "no" is a count
    h.no = true; taken.fill(1, at, at + m[1].length); hits.push({ kind: 'known', start: at, end: at + m[1].length, used: true, text: m[1] });
  }
  hits.sort((a, b) => a.start - b.start);

  const notes = [], answers = [];
  const drop = (h, why) => { h.used = false; if (why) notes.push(why); };
  const answer = (h, key, value, note = '') => {
    const have = answers.find((a) => a.key === key);
    if (have && have.value !== value) { drop(h, `"${h.text}" is not used, because "${have.text}" already answers that question`); return; }
    if (!have) answers.push({ key, value, text: h.text, note });
  };

  // equipment nouns
  const nouns = hits.filter((h) => h.kind === 'item').map((h) => {
    const family = FAMILY[h.value], type = family ? null : typeById.get(h.value);
    return Object.assign(h, { family, type, motor: !!family || type?.category === 'motor', plural: /s$/i.test(h.text) && !/(?:tss|mlss|solids)$/i.test(h.text), d: {} });
  });
  const real = (n) => n.value !== 'eq_panel';
  /** Words BES does not know between two places: they may name equipment it does not know, such as a generator. */
  const strange = (from, to) => [...src.slice(from, to).matchAll(/[\p{L}][\p{L}\p{N}'’-]*/gu)].filter((m) => !taken[from + m.index] && !/\d/.test(m[0]) && !GLUE.has(m[0].toLowerCase()) && !CAUTION.has(m[0].toLowerCase()));
  const elsewhere = (h) => {
    let from = h.start, to = h.end;
    while (from > 0 && clause[from - 1] === h.c) from--;
    while (to < src.length && clause[to] === h.c) to++;
    const mine = nouns.filter((n) => n.c === h.c);
    if (!mine.length) return strange(from, to).length > 0; // "20 kW generator, 1 pump"
    const next = mine.find((n) => n.start > h.start), end = next ? next.start : to;
    if (!next && /^\s+\p{L}/u.test(src.slice(h.end)) && strange(h.end, end).some((m) => !src.slice(h.end, h.end + m.index).trim())) return true; // "pump with 20 kW generator"
    const w = /\bwith\s+([^,;]*)$/i.exec(src.slice(from, h.start)); // "pump with generator 20 kW"
    return !!w && strange(h.start - w[1].length, h.start).length > 0;
  };
  /** The noun an attribute belongs to, or null. */
  const ownerOf = (h, key, ok) => {
    if (elsewhere(h)) return null;
    const free = (n) => n.d[key] === undefined;
    const inC = nouns.filter((n) => n.c === h.c && ok(n));
    if (inC.length) return [...inC].reverse().find((n) => n.start < h.start && free(n)) || inC.find((n) => n.start > h.start && free(n)) || null;
    const inS = nouns.filter((n) => n.s === h.s && ok(n)), before = inS.filter((n) => n.start < h.start).at(-1);
    return before ? (free(before) ? before : null) : inS.find((n) => n.start > h.start && free(n)) || null;
  };
  const motor = (n) => n.motor;
  const give = (h, key, value, ok = motor) => { const n = ownerOf(h, key, ok); if (!n) { drop(h, `"${h.text}" is not used: it is not clear which equipment it belongs to`); return null; } n.d[key] = value; n.parts = [...(n.parts || []), h]; return n; };

  hits.forEach((h, i) => {
    const near = src.slice(Math.max(0, h.start - 14), h.start), after = src.slice(h.end, h.end + 14);
    if (h.kind === 'unused') { h.used = false; return; }
    if (h.kind === 'kW') {
      if (/\b(?:total|combined)\b/i.test(near) || /^\s*(?:in )?(?:total|combined)\b/i.test(after)) { drop(h, `"${h.text}" is not used, because it looks like a total and not the rating of one motor`); return; }
      const hp = /^h/i.test(h.m[2]), v = parseAmount(h.m[1].replace(/^[.,]/, '0.'));
      if (!(v > 0)) { drop(h, `"${h.text}" is not a rating BES can read`); return; }
      const n = give(h, 'kW', hp ? round(v * 0.7457) : v);
      if (n && hp) n.d.note = `${h.text} is ${round(v * 0.7457)} kW. Check the kW on the nameplate`;
    } else if (h.kind === 'ratedA') { const v = parseAmount(h.m[1] ?? h.m[2]); if (v > 0) give(h, 'ratedA', v); else drop(h); }
    else if (h.kind === 'phases') give(h, 'phases', h.value);
    else if (h.kind === 'speed') give(h, 'speed', h.no ? [h.value[0] === 'variable' ? 'fixed' : '', ''] : h.value);
    else if (h.kind === 'split') { const n = give(h, 'duty', Number(h.m[1])); if (n) n.d.standby = Number(h.m[2]); }
    else if (h.kind === 'pair') { const n = give(h, 'pair', true); if (n) n.d.standby ??= undefined; }
    else if (h.kind === 'duty' || h.kind === 'standby') { if (h.no) return; give(h, h.kind, h.m[1] ? toCount(h.m[1]) : true); }
    else if (h.kind === 'qty') {
      const v = toCount(h.m[1]);
      if (!Number.isInteger(v) || v < 1 || v > 200) { drop(h, `"${h.text}" is not used: it is not a quantity BES can read`); return; }
      const next = nouns.find((n) => n.c === h.c && n.start > h.start && n.d.qty === undefined);
      const between = next ? hits.slice(i + 1).some((x) => x.kind === 'qty' && x.start < next.start) : false;
      if (next && !between) { next.d.qty = v; next.parts = [...(next.parts || []), h]; return; }
      const prev = nouns.filter((n) => n.s === h.s && n.start < h.start).at(-1);
      const gap = prev ? src.slice(prev.end, h.start) : '';
      const clear = h.value === 'marked' || prev?.plural || /[:=(]\s*$/.test(gap);
      if (prev && prev.d.qty === undefined && clear && (prev.c === h.c || /^\s*\($/.test(gap))) { prev.d.qty = v; prev.parts = [...(prev.parts || []), h]; return; }
      drop(h, prev && prev.c === h.c && !clear ? `"${src.slice(prev.start, h.end)}" is read as one item; ${h.text} is not used as a quantity` : `"${h.text}" is not used: it is not clear what it counts`);
    } else if (h.kind === 'platform') {
      if (h.no) { drop(h); return; }
      if (platforms.some((p) => p.id === h.value)) answer(h, 'platform', h.value); else drop(h, `"${h.text}" is not among the control platforms in your rules`);
    } else if (h.kind === 's71200') drop(h, 'S7-1200: choose the first generation or G2 under Questions. The first generation is being discontinued');
    else if (h.kind === 'spare') { const v = parseAmount(h.m[1] ?? h.m[2]); if (v >= 0 && v <= 200) answer(h, 'spare', v); else drop(h); }
    else if (h.kind === 'voltage') { const n = nouns.find((x) => x.c === h.c && x.motor); answer(h, 'voltage', h.m[1]); if (n) n.parts = [...(n.parts || []), h]; }
    else if (h.kind === 'hazard') {
      const yes = (h.value === 'yes') !== !!h.no, own = nouns.filter((n) => n.c === h.c && real(n));
      if (yes) for (const n of own) n.d.ex = true;
      const have = answers.find((a) => a.key === 'hazardous');
      if (have && have.value === 'yes' && !yes) return; // "pumps in zone 1, panel in safe area"
      if (have && have.value === 'no' && yes) { have.value = 'yes'; have.text = h.text; return; }
      if (!have) answers.push({ key: 'hazardous', value: yes ? 'yes' : 'no', text: h.text, note: yes && !own.length ? 'Tick the equipment that stands in it, in the equipment list' : '' });
    } else if (h.kind === 'answer') {
      const [key, value] = h.value;
      if (!h.no) answer(h, key, value); else if (key === 'hmi' || key === 'unstable') answer(h, key, 'no'); else drop(h);
    } else if (h.kind === 'location') {
      const other = nouns.filter((n) => n.c === h.c);
      if (other.length && other.every(real)) { drop(h, `"${h.text}" is not used: BES asks only where the control panel stands`); return; }
      if (h.no) { drop(h); return; }
      answer(h, 'location', h.value);
    } else if (h.kind === 'make') {
      if (h.no) { drop(h, `"${h.text}" is not used: BES cannot exclude a make`); return; }
      const have = answers.find((a) => a.key === 'makes');
      if (!have) answers.push({ key: 'makes', value: h.value, text: h.text, note: '' }); else if (!have.value.split(', ').includes(h.value)) { have.value += `, ${h.value}`; have.text += `, ${h.text}`; }
    }
  });

  // "two duty pumps and one standby pump, 11 kW each": the rating is for both
  for (const h of hits) {
    const n = h.kind === 'kW' && nouns.find((x) => x.parts?.includes(h));
    if (!n || !(/^\s*each\b/i.test(src.slice(h.end)) || /\beach\s+(?:of\s+)?$/i.test(src.slice(0, h.start)))) continue;
    for (const o of nouns) if (o !== n && o.s === n.s && o.start < n.start && o.value === n.value && o.d.kW === undefined) {
      o.d.kW = n.d.kW; o.d.note = [n.d.note, `${h.text} taken from "each"`].filter(Boolean).join('. ');
      if (o.d.speed === undefined && n.d.speed) o.d.speed = n.d.speed;
    }
  }

  // names: the words straight before a motor or valve, as in "raw sewage pump"
  const wordsIn = [...src.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu)].map((m) => ({ start: m.index, end: m.index + m[0].replace(/[.'’-]+$/, '').length })).filter((w) => !taken.subarray(w.start, w.end).some(Boolean)).map((w) => ({ ...w, text: src.slice(w.start, w.end) }));
  const state = new Map(wordsIn.map((w) => [w, CAUTION.has(w.text.toLowerCase()) ? 'unused' : GLUE.has(w.text.toLowerCase()) ? 'glue' : 'unused']));
  for (const n of nouns) {
    const names = [];
    if (n.motor || n.value === 'eq_valve') for (let end = n.start; names.length < 3;) {
      const w = wordsIn.find((x) => x.end <= end && /^[\s-]+$/.test(src.slice(x.end, end)));
      if (!w || /\d/.test(w.text) || state.get(w) === 'glue' || CAUTION.has(w.text.toLowerCase())) break;
      names.unshift(w); end = w.start;
    }
    for (const w of names) state.set(w, 'used');
    n.names = names;
  }

  // items
  const items = [];
  const add = (typeId, f) => {
    const type = typeById.get(typeId);
    if (!type) { notes.push(`"${f.source}" is not used: that equipment type is not in your rules`); return; }
    items.push({ typeId, qty: 1, standby: 0, kW: null, ratedA: null, phases: type.phases || 3, ex: false, starter: '', description: type.name.replace(/,.*$/, ''), notes: [], ...f });
  };
  for (const n of nouns) {
    const { d } = n, source = [...(n.names || []), ...(n.parts || []), n].sort((a, b) => a.start - b.start).map((x) => x.text).join(' ');
    if (n.no) { notes.push(`"${n.text}" is left out, because you wrote "no" or "without"`); continue; }
    if (!real(n)) { items.push({ panel: true, qty: d.qty ?? 1, source }); continue; }
    const note = [];
    const numD = typeof d.duty === 'number' ? d.duty : null, numS = typeof d.standby === 'number' ? d.standby : null;
    let qty = d.qty, standby = 0;
    if (numD !== null || numS !== null) {
      const sum = (numD ?? 0) + (numS ?? 0);
      standby = numS ?? 0;
      if (qty === undefined) qty = numS !== null && numD === null && d.duty === true ? sum + 1 : sum;
      else if (numD !== null && qty !== sum) note.push(`You wrote ${qty}, but duty and standby add up to ${sum}`);
      if (standby > qty) { note.push(`${standby} standby is more than ${qty}`); standby = qty; }
    } else if (d.pair || (d.duty === true && d.standby === true)) { if (qty === undefined) qty = 2; if (qty > 1) standby = 1; if (qty !== 2) note.push('One standby assumed'); } else if (d.standby === true) { standby = 1; if ((qty ?? 1) > 1) note.push('One standby assumed'); }
    if (qty === undefined) { qty = 1; if (n.plural) note.push('How many? One assumed'); }
    if (d.note) note.push(d.note);
    const [speed, starter] = d.speed || [];
    const typeId = n.family ? n.family[speed === 'variable' ? 1 : 0] : n.value;
    if (n.family && !speed) note.push('No speed control mentioned: fixed speed assumed');
    if (!n.family && n.motor && speed && n.type.speed !== speed) note.push(`${n.type.name} is a ${n.type.speed}-speed type, so "${speed} speed" is not used`);
    if (n.motor && d.kW === undefined) note.push('No kW given');
    const base = n.names?.length || (n.family && !/^(?:pump|blower|mixer|motor)s?$/i.test(n.text)) || n.name ? cap([...(n.names || []).map((w) => w.text), n.text.replace(/(?<=[^s])s$/i, '')].join(' ')) : undefined;
    add(typeId, { qty, standby: n.motor ? standby : 0, kW: d.kW ?? null, ratedA: d.ratedA ?? null, ...(d.phases ? { phases: d.phases } : {}), ex: !!d.ex, starter: starter || '', ...(base ? { description: base } : n.family ? { description: cap(n.value) } : {}), source, notes: note });
  }
  // "level control" needs a level instrument, unless one is listed
  for (const h of hits.filter((x) => x.kind === 'control')) {
    if (h.no) { drop(h); continue; }
    if (!items.some((x) => x.typeId === h.value)) add(h.value, { source: h.text, notes: [`"${h.text}" needs a measurement: one assumed`] });
  }

  for (const w of wordsIn) if (CAUTION.has(w.text.toLowerCase()) && state.get(w) === 'unused' && !/^(?:or|total)$/i.test(w.text)) notes.push(`BES does not act on the word "${w.text}". Check what it changes`);
  const spans = [...hits.map((h) => ({ start: h.start, end: h.end, state: h.used ? 'used' : 'unused' })), ...wordsIn.map((w) => ({ start: w.start, end: w.end, state: state.get(w) }))].sort((a, b) => a.start - b.start);
  return { items, answers, spans, unused: spans.filter((x) => x.state === 'unused').map((x) => src.slice(x.start, x.end)), notes: [...new Set(notes)] };
}

/** Rows for the equipment list. Mutates a (project.advisor). Returns how many rows were added. */
export function addBriefItems(a, items) {
  let n = 0;
  for (const it of items) {
    const type = typesOf(a).find((t) => t.id === (it.panel ? 'eq_panel' : it.typeId));
    if (!type) continue;
    // the list starts with one control panel, so only further panels are added
    const qty = it.panel ? Math.max(0, it.qty - a.equipment.filter((e) => e.typeId === type.id).length) : it.qty;
    const motor = type.category === 'motor';
    for (let i = 0; i < qty; i++) {
      a.equipment.push(newEquipment(a, type, it.panel ? {} : { description: it.description, ex: !!it.ex, ...(motor ? { kW: it.kW, ratedA: it.ratedA, phases: it.phases, duty: i >= qty - it.standby ? 'standby' : 'duty' } : {}) }));
      n++;
    }
  }
  return n;
}

/** Where the starter named in the text is not the one the rules give: {index of item: note}. */
export function starterNotes(project, lib, items) {
  const NAME = { DOL: 'DOL', SD: 'star-delta', SS: 'a soft starter', VFD: 'a VFD' }, out = {};
  const list = items.map((it, i) => ({ it, i })).filter(({ it }) => it.starter && it.kW > 0);
  if (!list.length) return out;
  const advisor = { ...structuredClone(project.advisor), equipment: [], choices: {} };
  const rows = list.map(({ it, i }) => { const at = advisor.equipment.length; addBriefItems(advisor, [{ ...it, qty: 1, standby: 0 }]); return { it, i, at }; });
  const d = deriveAdvisor({ ...project, advisor }, lib);
  for (const { it, i, at } of rows) { const got = d.rows[at]?.starter; if (got !== it.starter) out[i] = `You wrote ${NAME[it.starter]}, but your rules give ${got ? NAME[got] : 'no starter'} at ${it.kW} kW. The starter follows the rules`; }
  return out;
}
