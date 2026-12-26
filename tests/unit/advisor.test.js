// Project Advisor: rules, calculations, choices, document and sending. Made-up data only.
// Expected module and channel counts come from advisor-reference.py, a second calculation outside the app.
import { describe, it, expect } from 'vitest';
import { createProject, validateProject, migrateProject, SCHEMA_VERSION } from '../../src/core/model.js';
import { emptyLibrary, createItem, DEFAULT_CATEGORIES, libraryToJSON, libraryFromJSON } from '../../src/library/model.js';
import { packBeslib, unpackBeslib, previewMerge } from '../../src/library/beslib.js';
import { BUILTIN_TYPICALS } from '../../src/library/typicals.js';
import { seedItems } from '../../src/library/seed.js';
import { DEFAULT_ADVISOR, RULES, PLATFORMS } from '../../src/advisor/defaults.js';
import { createAdvisor, newEquipment, changeType, typesOf, recordProblems, starterChanges, rulesDiff, copyRules, keepParts, signalTag, UNSURE } from '../../src/advisor/model.js';
import { deriveAdvisor, withSpare, isDiscontinued, freeze, questionsFor } from '../../src/advisor/derive.js';
import { buildAdvisorSheets, wrapText, frozenLines, incompleteText } from '../../src/advisor/sheets.js';
import { planSend, applySend } from '../../src/advisor/send.js';
import { derivePanel } from '../../src/panel/derive.js';
import { deriveSld } from '../../src/sld/derive.js';
import { textWidth, frameOf } from '../../src/panel/sheets.js';

function library() {
  const lib = emptyLibrary();
  for (const c of DEFAULT_CATEGORIES) lib.categories.set(c.id, c);
  for (const i of seedItems()) lib.items.set(i.id, i);
  for (const t of BUILTIN_TYPICALS) lib.typicals.set(t.id, t);
  for (const a of DEFAULT_ADVISOR) lib.advisor.set(a.id, structuredClone(a));
  return lib;
}
let seq = 0;
function part(lib, partNumber, category, tech, sell, extra = {}) {
  const it = createItem({ id: `x${++seq}`, manufacturer: 'Testco', partNumber, description: extra.description || partNumber, category, tech, ...extra });
  it.price = { ...it.price, currency: 'NGN', cost: sell ?? null, date: '2026-12-01', landedFactor: 1, markupPct: 0 };
  lib.items.set(it.id, it);
  return it;
}
/** The worked example: 2 VFD blowers, 2 small DOL pumps, 1 oxygen analyser, 1 level transmitter, 1 panel. */
function job(lib, answers = { platform: 'pf_clx5380' }) {
  const p = createProject({ number: 'T-1', name: 'Test works' });
  p.advisor = createAdvisor(lib);
  p.advisor.answers = answers;
  const add = (id, f) => { const a = p.advisor; const e = newEquipment(a, typesOf(a).find((t) => t.id === id), f); a.equipment.push(e); return e; };
  add('eq_blower_vfd', { kW: 15 }); add('eq_blower_vfd', { kW: 15, duty: 'standby' });
  add('eq_pump', { kW: 2.2 }); add('eq_pump', { kW: 2.2 });
  add('eq_do'); add('eq_level');
  return p;
}
const line = (d, k) => d.lines.find((l) => l.key === k || l.key.startsWith(k));
const modules = (d, pf) => ['DI', 'DO', 'AI', 'AO'].map((s) => line(d, `ctl|${pf}|${s}`)?.qty ?? 0);

describe('channels and modules', () => {
  it('matches the separate calculation for every spare setting', () => {
    const want = { 0: [[14, 4, 4, 2], [1, 1, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]], 10: [[16, 5, 5, 3], [1, 1, 1, 1], [1, 0, 2, 1], [1, 0, 2, 2]], 14: [[16, 5, 5, 3], [1, 1, 1, 1], [1, 0, 2, 1], [1, 0, 2, 2]], 15: [[17, 5, 5, 3], [2, 1, 1, 1], [1, 0, 2, 1], [1, 0, 2, 2]], 20: [[17, 5, 5, 3], [2, 1, 1, 1], [1, 0, 2, 1], [1, 0, 2, 2]], 25: [[18, 5, 5, 3], [2, 1, 1, 1], [1, 0, 2, 1], [1, 0, 2, 2]] };
    const lib = library();
    for (const [spare, [need, clx, m850, s7]] of Object.entries(want)) {
      const run = (platform) => deriveAdvisor(job(lib, { platform, spare: Number(spare) }), lib);
      const d = run('pf_clx5380');
      expect(d.counts).toEqual({ DI: 14, DO: 4, AI: 4, AO: 2 });
      expect(Object.values({ a: d.need.DI, b: d.need.DO, c: d.need.AI, e: d.need.AO })).toEqual(need);
      expect(modules(d, 'pf_clx5380')).toEqual(clx);
      expect(modules(run('pf_micro850'), 'pf_micro850')).toEqual(m850);
      expect(modules(run('pf_s71200'), 'pf_s71200')).toEqual(s7);
    }
  });
  it('rounds up exactly, without binary noise', () => {
    const exact = { 1: [1, 2, 2, 2, 2, 2, 2, 2, 2], 7: [7, 8, 8, 8, 8, 9, 9, 10, 10], 10: [10, 11, 11, 11, 12, 12, 12, 13, 14], 40: [40, 42, 43, 44, 45, 46, 48, 52, 54], 100: [100, 105, 108, 110, 113, 115, 120, 130, 134] };
    for (const [c, want] of Object.entries(exact)) expect([0, 5, 7.5, 10, 12.5, 15, 20, 30, 33.3].map((s) => withSpare(Number(c), s))).toEqual(want);
  });
  it('says when one module less would do, and at what spare', () => {
    const d = deriveAdvisor(job(library()), library());
    expect(line(d, 'ctl|pf_clx5380|DI').hint).toBe('1 module would be enough at 14% spare.');
    expect(line(d, 'ctl|pf_clx5380|DO').hint).toBe('');
  });
  it('checks the controller limit, and picks a controller that takes the modules', () => {
    const lib = library(), p = job(lib, { platform: 'pf_s71200' });
    expect(line(deriveAdvisor(p, lib), 'ctl|pf_s71200|CPU').item.partNumber).toBe('6ES7214-1AG40-0XB0'); // 5 modules: a 1212C takes 2
    p.advisor.choices['ctl|pf_s71200|CPU'] = { itemId: [...lib.items.values()].find((i) => i.partNumber === '6ES7212-1AE40-0XB0').id };
    const d = deriveAdvisor(p, lib);
    expect(d.errors.join()).toMatch(/takes 2 I\/O modules, but/);
  });
  it('a typed quantity below the signal count, or a module of the wrong kind, is an error', () => {
    const lib = library(), p = job(lib);
    p.advisor.equipment.push(...Array.from({ length: 4 }, (_, i) => newEquipment(p.advisor, typesOf(p.advisor).find((t) => t.id === 'eq_level_switch'), { tag: `LS-${i}` })));
    p.advisor.choices['ctl|pf_clx5380|DI'] = { qty: 1 };
    expect(deriveAdvisor(p, lib).errors.join()).toMatch(/1 × 16 channels is not enough for 18 signals/);
    p.advisor.choices['ctl|pf_clx5380|DI'] = { itemId: [...lib.items.values()].find((i) => i.partNumber === '5069-OB16').id };
    expect(deriveAdvisor(p, lib).errors.join()).toMatch(/5069-OB16 is a DO module/);
  });
  it('terminal blocks follow a typed number of modules, and a module of another series is an error', () => {
    const lib = library(), p = job(lib), pick = (pn) => [...lib.items.values()].find((i) => i.partNumber === pn).id;
    p.advisor.choices['ctl|pf_clx5380|DI'] = { qty: 3 };
    expect(line(deriveAdvisor(p, lib), 'ctl|pf_clx5380|x1').qty).toBe(6);
    p.advisor.choices['ctl|pf_clx5380|DI'] = { itemId: pick('TM3DI16') };
    expect(deriveAdvisor(p, lib).errors.join()).toMatch(/TM3DI16 is a Modicon TM3 module, not Compact 5000/);
  });
  it('an unknown limit is printed as not checked; a missing module stays a specification', () => {
    const lib = library();
    expect(line(deriveAdvisor(job(lib, { platform: 'pf_m580' }), lib), 'ctl|pf_m580|CPU').notes).toContain('Module limit not checked');
    const d = deriveAdvisor(job(lib, { platform: 'pf_et200sp' }), lib);
    expect(line(d, 'ctl|pf_et200sp|AO').item).toBe(null);
    expect(d.open.join()).toMatch(/AO|Analogue outputs/);
  });
});

describe('rules and parts', () => {
  it('starter records are all valid and rule thresholds do not overlap', () => {
    for (const r of DEFAULT_ADVISOR) expect([r.id, recordProblems(r)]).toEqual([r.id, []]);
    expect(new Set(DEFAULT_ADVISOR.map((r) => r.id)).size).toBe(DEFAULT_ADVISOR.length);
    const lib = library();
    for (const [kW, st] of [[0.37, 'DOL'], [7.5, 'DOL'], [7.6, 'SD'], [30, 'SD'], [30.1, 'SS'], [200, 'SS']]) {
      const p = job(lib); p.advisor.equipment.find((e) => e.typeId === 'eq_pump').kW = kW;
      const d = deriveAdvisor(p, lib);
      expect([kW, d.rows.find((r) => r.type.id === 'eq_pump').starter, d.conflicts.length]).toEqual([kW, st, 0]);
    }
  });
  it('never shows a part number that is not in the Library, and every line has a reason and a rule', () => {
    for (const lib of [library(), (() => { const l = library(); l.items.clear(); return l; })()]) for (const pf of PLATFORMS) {
      const d = deriveAdvisor(job(lib, { platform: pf.id, hazardous: 'yes', hmi: 'yes', unstable: 'yes' }), lib);
      const known = new Set([...lib.items.values()].map((i) => i.partNumber));
      for (const l of d.lines) { expect(l.why && l.ruleName && l.spec, l.key).toBeTruthy(); if (l.item) expect(known.has(l.item.partNumber)).toBe(true); }
      for (const l of d.boq.lines) if (l.partNumber) expect(known.has(l.partNumber)).toBe(true);
      expect(incompleteText(d)).not.toBe('');
    }
  });
  it('proposes the smallest size that is enough, in production first, then by budget', () => {
    const lib = library();
    part(lib, 'V11', 'vfd', { kW: 11 }, 10000);
    const old = part(lib, 'V15-OLD', 'vfd', { kW: 15 }, 5000, { notes: 'Discontinued by the maker' });
    part(lib, 'V15-B', 'vfd', { kW: 15 }, 90000); part(lib, 'V15-A', 'vfd', { kW: 15 }, 100000, { manufacturer: 'Makeright' });
    part(lib, 'V18', 'vfd', { kW: 18.5 }, 20000); part(lib, 'SS15', 'vfd', { kW: 15 }, 10, { description: 'Soft starter 15 kW' });
    const pick = (a) => line(deriveAdvisor(job(lib, { platform: 'pf_clx5380', ...a }), lib), 'ru_vfd').item.partNumber;
    expect(isDiscontinued(old)).toBe(true);
    expect(pick({})).toBe('V15-B');
    expect(pick({ makes: 'makeright' })).toBe('V15-A');
    expect(pick({ makes: 'makeright', budget: 'economy' })).toBe('V15-B');
    const l = line(deriveAdvisor(job(lib), lib), 'ru_vfd');
    expect(l.qty).toBe(2);
    expect(l.alternatives.map((x) => x.title)).toEqual(['Makeright V15-A', 'Testco V15-OLD', 'Testco V18']);
  });
  it('a chosen part that is too small is an error', () => {
    const lib = library(), v = part(lib, 'V11', 'vfd', { kW: 11 }, 100), p = job(lib);
    p.advisor.choices[line(deriveAdvisor(p, lib), 'ru_vfd').key] = { itemId: v.id };
    expect(deriveAdvisor(p, lib).errors.join()).toMatch(/V11 does not meet the specification/);
  });
  it('matches a motor breaker only when the nameplate current is known, and keeps different currents apart', () => {
    const lib = library(); part(lib, 'M4-6.3', 'mpcb', { setting: '4-6.3' }, 10); part(lib, 'M6-10', 'mpcb', { setting: '6,3...10 A' }, 10);
    const p = job(lib), pumps = p.advisor.equipment.filter((e) => e.typeId === 'eq_pump');
    expect(line(deriveAdvisor(p, lib), 'ru_dol|0').item).toBe(null);
    pumps[0].ratedA = 4.9; pumps[1].ratedA = 8;
    const ls = deriveAdvisor(p, lib).lines.filter((l) => l.key.startsWith('ru_dol|0'));
    expect(ls.map((l) => [l.item.partNumber, l.qty])).toEqual([['M4-6.3', 1], ['M6-10', 1]]);
  });
  it('platform not sure: the choice is stated as an assumption, and never a discontinued one while another fits', () => {
    const lib = library(), d = deriveAdvisor(job(lib, { platform: UNSURE, makes: 'Siemens' }), lib);
    expect(d.control.cpu.manufacturer).toBe('Siemens');
    expect(isDiscontinued(d.control.cpu)).toBe(false);
    expect(d.assumptions[0].text).toMatch(/Control platform: .* assumed \(not sure\)/);
  });
  it('hazardous area unanswered is an open point, and Ex marks only count when the answer is yes', () => {
    const lib = library(), p = job(lib); p.advisor.equipment.find((e) => e.typeId === 'eq_do').ex = true;
    let d = deriveAdvisor(p, lib);
    expect(d.open[0]).toMatch(/Hazardous area: No assumed.*Confirm/);
    expect(line(d, 'ru_ex_ai')).toBeUndefined();
    p.advisor.answers.hazardous = 'yes'; d = deriveAdvisor(p, lib);
    expect(line(d, 'ru_ex_ai').qty).toBe(1);
    expect(d.advice.some((a) => /zone, gas group/.test(a.text))).toBe(true);
  });
  it('two rules for the same decision must be settled by the engineer', () => {
    const lib = library(); lib.advisor.set('mine', { ...structuredClone(RULES[1]), id: 'mine', name: 'My rule', starter: 'SS' });
    const p = job(lib); let d = deriveAdvisor(p, lib);
    expect(d.conflicts).toHaveLength(2);
    expect(d.errors.join()).toMatch(/2 rules decide "Starter"/);
    for (const c of d.conflicts) p.advisor.conflicts[c.key] = 'mine';
    d = deriveAdvisor(p, lib);
    expect(d.errors).toEqual([]);
    expect(d.rows.find((r) => r.type.id === 'eq_pump').starter).toBe('SS');
  });
  it('a broken or disabled rule is not used, and a broken one is reported', () => {
    const lib = library(), p = job(lib);
    p.advisor.rules.find((r) => r.id === 'ru_vfd').suggest[0].spec = 'VFD {power}';
    const d = deriveAdvisor(p, lib);
    expect(d.open.join()).toMatch(/"Variable-speed motor gets a drive" is not used/);
    expect(d.open.join()).toMatch(/no rule covers this motor/);
    lib.advisor.get('ru_vfd').enabled = false;
    expect(copyRules(lib).some((r) => r.id === 'ru_vfd')).toBe(false);
  });
  it('asks only the questions a rule in use needs', () => {
    const lib = library(), a = createAdvisor(lib);
    expect(questionsFor(a).map((q) => q.key)).toContain('hmi');
    a.rules = a.rules.filter((r) => r.id !== 'ru_hmi');
    expect(questionsFor(a).map((q) => q.key)).not.toContain('hmi');
  });
});

describe('locks and choices', () => {
  it('changing an answer moves the open lines and leaves a locked line alone', () => {
    const lib = library(), p = job(lib), key = 'ctl|pf_clx5380|DI';
    p.advisor.choices[key] = { locked: freeze(line(deriveAdvisor(p, lib), key)) };
    p.advisor.answers.spare = 200;
    const d = deriveAdvisor(p, lib);
    expect(line(d, key).qty).toBe(2); expect(line(d, key).moved).toBe(true);
    expect(line(d, 'ctl|pf_clx5380|AI').qty).toBe(2);
    expect(d.open.join()).toMatch(/is locked and no longer matches/);
    p.advisor.answers.platform = 'pf_m221'; // the line itself is gone now
    const e = deriveAdvisor(p, lib);
    expect(line(e, key).orphan).toBe(true); expect(line(e, key).item.partNumber).toBe('5069-IB16');
  });
  it('a line left out needs no part and is not in the BOQ', () => {
    const lib = library(), p = job(lib), l = line(deriveAdvisor(p, lib), 'ru_hmi|0') || line(deriveAdvisor(p, lib), 'ru_hmi');
    const before = deriveAdvisor(p, lib).boq.lines.length;
    p.advisor.choices[l.key] = { skip: 'Client supplies it' };
    expect(deriveAdvisor(p, lib).boq.lines).toHaveLength(before - 1);
  });
});

describe('estimate and document', () => {
  it('the total is marked incomplete, and copied prices no longer follow the Library', () => {
    const lib = library(), v = part(lib, 'V15', 'vfd', { kW: 15 }, 1000), p = job(lib);
    let d = deriveAdvisor(p, lib);
    expect(d.boq.total).toBe(2000); expect(d.boq.notCopied).toBeGreaterThan(0);
    keepParts(p, lib, d.boq.lines.map((l) => l.itemId).filter(Boolean));
    d = deriveAdvisor(p, lib);
    expect(d.boq.total).toBe(2000); expect(incompleteText(d)).toMatch(/without a price/);
    // opened on a laptop whose library is empty: same parts, same total
    expect(deriveAdvisor(p, null).boq.total).toBe(2000);
    expect(deriveAdvisor(p, null).lines.map((l) => l.item?.partNumber)).toEqual(d.lines.map((l) => l.item?.partNumber));
    lib.items.set(v.id, { ...v, price: { ...v.price, cost: 9000 } });
    expect(deriveAdvisor(p, lib).boq.total).toBe(2000);
    expect(v.id).toBe(line(d, 'ru_vfd').item.id);
  });
  it('builds sheets with nothing outside the frame and stable fingerprints', () => {
    const lib = library(), p = job(lib, { platform: 'pf_clx5380', hazardous: 'yes' });
    for (let i = 0; i < 40; i++) p.advisor.equipment.push(newEquipment(p.advisor, typesOf(p.advisor).find((t) => t.id === 'eq_motor'), { kW: 1.1 + i }));
    const d = deriveAdvisor(p, lib), a = buildAdvisorSheets(p, d), F = frameOf('A4');
    for (const s of a.sheets) for (const t of s.prims.filter((x) => x.type === 'text')) { expect(t.y).toBeLessThanOrEqual(F.y1); expect(t.x).toBeGreaterThanOrEqual(F.x0); }
    expect(buildAdvisorSheets(p, d).fingerprint).toBe(a.fingerprint);
    p.advisor.answers.spare = 30;
    expect(buildAdvisorSheets(p, deriveAdvisor(p, lib)).fingerprint).not.toBe(a.fingerprint);
    const words = a.sheets.flatMap((s) => s.prims).filter((x) => x.type === 'text').map((x) => x.text).join(' ');
    expect(words).toMatch(/INCOMPLETE TOTAL/); expect(words).toMatch(/Assumed by BES/);
    for (const e of p.advisor.equipment) expect(words).toContain(e.tag);
    expect(frozenLines(d.boq)).toHaveLength(d.boq.lines.length);
  });
  it('wraps text without losing any', () => {
    const t = 'Isolating Ex i barrier 6ES7131-6BH01-0BA0-VERY-LONG-NUMBER certified';
    const w = wrapText(t, 2.2, 20);
    expect(w.join('').replace(/\s/g, '')).toBe(t.replace(/\s/g, ''));
    for (const x of w) expect(textWidth(x, 2.2)).toBeLessThanOrEqual(20);
  });
});

describe('sending to the other modules', () => {
  it('creates ways and I/O rows once, and never touches an edited one', () => {
    const lib = library(), p = job(lib); let d = deriveAdvisor(p, lib);
    const all = (pl) => ({ ways: new Set(pl.ways.map((w) => w.key)), signals: new Set(pl.signals.map((s) => s.key)) });
    const r = applySend(p, d, all(planSend(p, d)));
    expect([r.ways, r.signals, r.panel.tag, r.board.tag]).toEqual([4, 24, '+CP1', '+MDB']);
    expect(validateProject(p).filter((x) => x.level === 'error')).toEqual([]);
    expect(p.feeders.map((f) => [f.tag, f.load, f.starter, f.duty])).toEqual([['-M1', 15, 'VFD', 'duty'], ['-M2', 15, 'VFD', 'standby'], ['-M3', 2.2, 'DOL', 'duty'], ['-M4', 2.2, 'DOL', 'duty']]);
    // only what Panel Designer says of any new row: it still has to be allocated
    expect(derivePanel(p, r.panel.id, lib).errors.filter((x) => !/press Allocate|No receiver channel|First terminal number/.test(x))).toEqual([]);
    expect(() => deriveSld(p, lib)).not.toThrow();
    p.feeders[0].load = 18.5; p.ioPoints[0].tag = 'RENAMED'; p.ioPoints[0].description = 'mine';
    const before = JSON.stringify([p.feeders, p.ioPoints]); d = deriveAdvisor(p, lib);
    const again = applySend(p, d, all(planSend(p, d)));
    expect([again.ways, again.signals]).toEqual([0, 0]);
    expect(JSON.stringify([p.feeders, p.ioPoints])).toBe(before);
    expect(planSend(p, d).ways[0].differs).toEqual(['18.5 kW there, 15 kW here']);
    expect(p.assemblies).toHaveLength(2);
  });
  it('recognises rows typed by hand by their tag', () => {
    const lib = library(), p = job(lib), d = deriveAdvisor(p, lib), pl = planSend(p, d);
    applySend(p, d, { ways: new Set([pl.ways[0].key]), signals: new Set() });
    delete p.feeders[0].advisorId;
    expect(planSend(p, d).ways.map((w) => w.status)).toEqual(['there', 'new', 'new', 'new']);
  });
});

describe('storage', () => {
  it('older projects open unchanged apart from the empty advisor', () => {
    const p = createProject({ number: 'T' }), old = structuredClone(p); delete old.advisor; old.schemaVersion = 5;
    expect(migrateProject(old)).toEqual({ ...old, schemaVersion: SCHEMA_VERSION, advisor: null });
  });
  it('starter updates replace only untouched records', () => {
    const lib = library(), next = structuredClone(DEFAULT_ADVISOR).map((r) => ({ ...r, builtin: 2 }));
    expect(starterChanges(lib, DEFAULT_ADVISOR)).toEqual([]);
    lib.advisor.get('ru_vfd').edited = true; lib.advisor.get('ru_dol').status = 'reviewed';
    expect(starterChanges(lib, next)).toHaveLength(next.length - 2);
  });
  it('rules travel in the library backup, and a project notices changed rules', () => {
    const lib = library(), back = unpackBeslib(packBeslib(lib)).lib;
    expect(previewMerge(lib, back).rows.filter((r) => r.coll === 'advisor' && r.status !== 'unchanged')).toEqual([]);
    expect(() => libraryFromJSON({ ...libraryToJSON(lib), version: 99 })).toThrow(/newer BES/);
    const p = job(lib);
    expect(rulesDiff(p, lib)).toEqual({ added: [], changed: [], removed: [] });
    lib.advisor.set('ru_dol', { ...lib.advisor.get('ru_dol'), why: 'x' });
    expect(rulesDiff(p, lib).changed).toEqual(['Small fixed-speed motor starts DOL']);
  });
  it('changing a type replaces signals and gives a fitting tag', () => {
    const lib = library(), a = createAdvisor(lib), t = (id) => typesOf(a).find((x) => x.id === id);
    const e = newEquipment(a, t('eq_pump'), { kW: 4 }); a.equipment.push(e);
    changeType(a, e, t('eq_level'));
    expect([e.tag, e.kW, e.description, signalTag(e, e.signals[0])]).toEqual(['LIT-101', null, 'Level transmitter', 'LIT-101']);
  });
});
