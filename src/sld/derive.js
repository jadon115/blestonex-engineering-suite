// SLD calculations. Everything shown, checked or drawn is derived here from the sources, boards and ways.
// Loads are added as active and reactive current per phase, so single-phase ways load the phase they sit on.
// Every result keeps its working as text, so the engineer can follow each number.
//
// Sources for the constants (read 26 Dec 2026):
// - voltage drop and R = 23.7/S copper, 37.6/S aluminium, X = 0.08 ohm/km:
//   https://www.electrical-installation.org/enwiki/Calculation_of_voltage_drop_in_steady_load_conditions
// - fault level at a transformer Isc = In x 100 / uk, network impedance ignored:
//   https://www.electrical-installation.org/enwiki/Short-circuit_current_at_the_secondary_terminals_of_a_MV/LV_distribution_transformer
import { isNum } from '../panel/model.js';
import { boqBook, itemFinder } from '../panel/derive.js';
import { boardsOf, waysOf, wayTag, cableSize, ratingText, LINES } from './model.js';

export const RHO = { Cu: 23.7, Al: 37.6 }; // ohm mm2/km
export const X_KM = 0.08; // ohm/km
const R3 = Math.sqrt(3);
const EPS = 1e-9;

const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
const sinOf = (pf) => Math.sqrt(Math.max(0, 1 - pf * pf));
const pos = (v) => isNum(v) && v > 0;
const okPf = (v) => isNum(v) && v > 0 && v <= 1;

/** Resistance and reactance of one cable run set, per km. */
export function cableImpedance(c) {
  const n = Math.max(1, Number(c.runs) || 1);
  return { R: (RHO[c.material] || RHO.Cu) / c.mm2 / n, X: X_KM / n };
}

/** Voltage drop of a cable in V and %: {volts, pct, work} or null when the size or length is missing. */
export function voltageDrop(sld, c, amps, pf, phases) {
  if (!pos(c?.mm2) || !(isNum(c?.lengthM) && c.lengthM >= 0) || !isNum(amps) || !okPf(pf)) return null;
  const { R, X } = cableImpedance(c);
  const k = phases === 1 ? 2 : R3, U = phases === 1 ? sld.voltage1 : sld.voltage;
  const volts = (k * amps * (R * pf + X * sinOf(pf)) * c.lengthM) / 1000;
  const n = c.runs > 1 ? ` / ${c.runs} runs` : '';
  return {
    volts, pct: (100 * volts) / U,
    work: [`R = ${RHO[c.material] || RHO.Cu} / ${c.mm2} mm²${n} = ${R.toFixed(3)} ohm/km, X = ${X_KM}${n} = ${X.toFixed(3)} ohm/km`,
      `dU = ${phases === 1 ? '2' : '√3'} × ${f1(amps)} A × (${R.toFixed(3)} × ${f2(pf)} + ${X.toFixed(3)} × ${f2(sinOf(pf))}) × ${c.lengthM} m / 1000 = ${f2(volts)} V`,
      `${f2(volts)} V / ${U} V = ${f2((100 * volts) / U)} %`],
  };
}

/** Current rating of a cable after derating, all runs together. null when no rating is entered. */
export function cableRating(c) {
  if (!pos(c?.ratingA)) return null;
  const k = pos(c.derate) ? c.derate : 1;
  return c.ratingA * k * Math.max(1, Number(c.runs) || 1);
}

/**
 * Load of one way (not a board): {P, S (kW, kVA from the supply), amps (at the board), pf, cableAmps, cablePf, missing, work}.
 * A motor's kW is its shaft output, so the efficiency is needed; other kW loads are what they draw.
 */
export function wayLoad(sld, f) {
  const one = f.phases === 1;
  const U = one ? sld.voltage1 : sld.voltage, k = one ? 1 : R3, kText = one ? '' : '√3 × ';
  const missing = [], work = [];
  const load = f.load;
  if (!pos(load)) return { missing: ['no load entered'], work };
  if (!isNum(f.pf)) missing.push('no power factor'); else if (!okPf(f.pf)) missing.push(`power factor ${f.pf} is not between 0 and 1`);
  const motorKW = f.kind === 'motor' && f.unit === 'kW';
  const effGiven = isNum(f.effPct);
  if (effGiven && !(f.effPct > 0 && f.effPct <= 100)) missing.push(`efficiency ${f.effPct} % is not between 0 and 100`);
  else if (motorKW && !effGiven) missing.push('no efficiency');
  if (missing.length) return { missing, work };
  const eff = effGiven && f.unit === 'kW' ? f.effPct / 100 : 1;
  let P, S, amps;
  if (f.unit === 'kW') {
    P = load / eff; S = P / f.pf;
    if (eff !== 1) work.push(`Input = ${load} kW / ${f2(f.effPct)} % = ${f2(P)} kW`);
    amps = (S * 1000) / (k * U);
    work.push(`Ib = ${f2(P)} kW × 1000 / (${kText}${U} V × ${f.pf}) = ${f1(amps)} A`);
  } else if (f.unit === 'kVA') {
    S = load; P = S * f.pf; amps = (S * 1000) / (k * U);
    work.push(`Ib = ${load} kVA × 1000 / (${kText}${U} V) = ${f1(amps)} A`);
  } else {
    amps = load; S = (k * U * amps) / 1000; P = S * f.pf;
    work.push(`Ib = ${f1(amps)} A as entered`);
  }
  const res = { P, S, amps, pf: f.pf, cableAmps: amps, cablePf: f.pf, missing, work };
  if ((f.starter === 'VFD' || f.starter === 'SS') && pos(f.inputA)) {
    const sIn = (k * U * f.inputA) / 1000;
    work.push(`Motor current ${f1(amps)} A flows in the cable; the board supplies the drive's input current, ${f1(f.inputA)} A from its datasheet`);
    if (sIn < P * (1 - 1e-6)) missing.push(`input current ${f.inputA} A is too low for ${f1(P)} kW`);
    else { res.amps = f.inputA; res.S = sIn; res.pf = P / sIn; }
  }
  return res;
}

/** Ib <= In <= Iz of a breaker and cable, as findings {level, what, message}. */
function protection(out, ib, brk, cab, name = 'load current') {
  if (!pos(brk?.In)) { out.push({ level: 'error', message: 'no breaker rating' }); return; }
  if (isNum(ib) && ib > brk.In + EPS) out.push({ level: 'check', what: 'breaker', message: `${name} ${f1(ib)} A is above the breaker rating ${brk.In} A` });
  if (isNum(ib) && pos(brk.min) && ib < brk.min - EPS) out.push({ level: 'check', what: 'breaker', message: `${name} ${f1(ib)} A is below the breaker's setting range ${ratingText(brk)} A` });
  if (!cab) return;
  const iz = cableRating(cab);
  if (iz === null) out.push({ level: 'warning', what: 'rating', message: 'cable rating not checked (no rating entered)' });
  else if (brk.In > iz + EPS) out.push({ level: 'check', what: 'cable', message: `breaker rating ${brk.In} A is above the cable rating ${f1(iz)} A${pos(cab.derate) && cab.derate !== 1 ? ' after derating' : ''}` });
}

function protectionWork(ib, brk, cab) {
  const iz = cableRating(cab);
  const w = [];
  if (iz !== null) w.push(`Iz = ${cab.ratingA} A${pos(cab.derate) && cab.derate !== 1 ? ` × ${cab.derate}` : ''}${cab.runs > 1 ? ` × ${cab.runs} runs` : ''} = ${f1(iz)} A${cab.ratingRef ? ` (${cab.ratingRef})` : ''}`);
  w.push(`Ib ${isNum(ib) ? f1(ib) : '?'} A ≤ In ${pos(brk.In) ? brk.In : '?'} A ≤ Iz ${iz === null ? 'not entered' : `${f1(iz)} A`}`);
  return w;
}

const zero = () => LINES.map(() => [0, 0]);
/** Add a way's current to the phases. A single-phase way without a phase is spread evenly. */
function addWay(ph, amps, pf, phases, lineNo, factor) {
  const ip = amps * pf * factor, iq = amps * sinOf(pf) * factor;
  if (phases === 1 && lineNo >= 0) { ph[lineNo][0] += ip; ph[lineNo][1] += iq; return; }
  const n = phases === 1 ? 3 : 1;
  for (const p of ph) { p[0] += ip / n; p[1] += iq / n; }
}

export function deriveSld(project, lib) {
  const sld = project.sld;
  if (!sld) return null;
  const errors = [], warnings = [];
  const boards = boardsOf(project);
  const byId = new Map(boards.map((b) => [b.id, b]));
  const U1 = sld.voltage1;
  // owner: the way or source whose engineer may have accepted this kind of failed check
  const finding = (list, tag, x, owner) => {
    const accept = String(owner?.accept || '').trim();
    const accepted = x.level === 'check' && accept && (owner.acceptFor || []).includes(x.what);
    list.push({ ...x, accepted: !!accepted });
    if (x.level === 'warning') warnings.push(`${tag}: ${x.message}`);
    else if (!accepted) errors.push(`${tag}: ${x.message}`);
    else warnings.push(`${tag}: ${x.message} (accepted: ${accept})`);
  };

  for (const [k, name] of [['voltage', 'Voltage between phases'], ['voltage1', 'Phase voltage'], ['vdLighting', 'Voltage drop limit for lighting'], ['vdOther', 'Voltage drop limit']]) if (!pos(sld[k])) errors.push(`${name} must be above 0`);
  if (pos(sld.voltage) && pos(U1) && Math.abs(U1 * R3 - sld.voltage) > sld.voltage * 0.02) warnings.push(`${sld.voltage} V between phases does not match ${U1} V phase to neutral`);

  // ---- who feeds what ----
  const B = new Map(boards.map((b) => [b.id, { board: b, tag: b.tag, ways: [], sources: [], feeds: [], findings: [], phases: 3 }]));
  for (const f of project.feeders || []) {
    const n = B.get(f.boardId);
    if (!n) continue;
    const w = { f, tag: wayTag(project, f), board: n, findings: [], no: n.ways.length + 1 };
    w.label = f.kind === 'spare' ? `${n.tag} ${f.breaker.tag || `way ${w.no}`}` : w.tag ? `${n.tag} ${w.tag}` : `${n.tag} way ${w.no}`;
    n.ways.push(w);
    if (f.kind === 'board') B.get(f.refId)?.feeds.push(w);
  }
  const sources = sld.sources.map((s) => {
    const x = { s, tag: s.tag, board: B.get(s.boardId) || null, findings: [] };
    x.board?.sources.push(x);
    return x;
  });

  // ---- order: every board after the boards it feeds; loops found on the way ----
  const order = [], state = new Map();
  const visit = (n) => {
    if (state.get(n) === 2) return;
    if (state.get(n) === 1) { n.loop = true; return; }
    state.set(n, 1);
    for (const w of [...n.ways].reverse()) { const c = w.f.kind === 'board' && B.get(w.f.refId); if (c) visit(c); }
    state.set(n, 2); order.push(n);
  };
  for (const n of [...B.values()].reverse()) visit(n); // walked backwards, so that `top` keeps the order of the ways
  const top = [...order].reverse(); // every board after the boards that feed it

  // a board fed only by single-phase ways or sources is a single-phase board
  for (const n of top) {
    const main = n.sources.filter((x) => !x.s.parallel);
    const inc = [...main.map((x) => x.s.phases), ...n.feeds.map((w) => w.f.phases)];
    n.phases = inc.length && inc.every((p) => p === 1) ? 1 : 3;
  }

  // ---- loads, from the ends up ----
  for (const n of order) {
    const ph = zero();
    let P = 0, Q = 0, noPhase = 0, incomplete = false;
    for (const w of n.ways) {
      const { f } = w;
      if (f.kind === 'spare') continue;
      w.phases = f.phases;
      if (f.kind === 'board') {
        const c = B.get(f.refId);
        if (!c || n.loop || c.loop) { w.load = { missing: [c ? 'boards feed each other in a loop' : 'no board chosen'], work: [] }; } else {
          const t = c.total;
          w.load = { P: t.P, S: t.S, amps: t.amps, pf: t.pf, cableAmps: t.amps, cablePf: t.pf, missing: [], work: [`Running load of ${c.tag}: ${f1(t.amps)} A in its most loaded phase`] };
          if (t.incomplete) incomplete = true;
          w.child = c;
        }
      } else w.load = wayLoad(sld, f);
      if (n.phases === 1 && f.phases !== 1) w.load.missing.push('a three-phase way on a single-phase board');
      if (w.load.missing.length || !isNum(w.load.amps)) { incomplete = true; continue; }
      if (f.duty === 'standby') continue;
      const d = isNum(f.demand) && f.demand >= 0 && f.demand <= 1 ? f.demand : 1;
      w.counted = d;
      P += w.load.P * d; Q += Math.sqrt(Math.max(0, w.load.S ** 2 - w.load.P ** 2)) * d;
      const li = LINES.indexOf(f.line);
      if (f.phases === 1 && li < 0 && n.phases === 3) noPhase++;
      if (w.child && f.phases === 3) w.child.total.ph.forEach((c, i) => { ph[i][0] += c[0] * d; ph[i][1] += c[1] * d; });
      else addWay(ph, w.load.amps, w.load.pf, n.phases === 1 ? 3 : f.phases, li, d);
    }
    const mags = ph.map(([a, b]) => Math.hypot(a, b));
    const amps = Math.max(...mags), iMax = ph[mags.indexOf(amps)];
    const S = Math.hypot(P, Q);
    n.total = { P, Q, S, amps, ph, mags, pf: amps > EPS ? Math.min(1, iMax[0] / amps) : 1, incomplete, noPhase };
    n.total.work = [`Duty ways with their demand factors: ${f1(P)} kW, ${f1(Q)} kvar, ${f1(S)} kVA`,
      n.phases === 1 ? `Current ${f1(amps)} A` : `Current per phase: L1 ${f1(mags[0])} A, L2 ${f1(mags[1])} A, L3 ${f1(mags[2])} A`];
    if (noPhase) warnings.push(`${n.tag}: ${noPhase} single-phase way(s) with no phase chosen are counted as spread evenly`);
    if (incomplete) warnings.push(`${n.tag}: the running load is not complete, because some loads are missing data`);
  }

  // ---- sources ----
  for (const x of sources) {
    const { s } = x, add = (level, message, what) => finding(x.findings, s.tag || 'Source', { level, message, what }, s);
    if (!String(s.tag || '').trim()) add('error', 'the source has no tag');
    if (!x.board) { add('error', 'does not feed a board'); continue; }
    const U = s.phases === 1 ? U1 : sld.voltage, k = s.phases === 1 ? 1 : R3;
    x.In = pos(s.kVA) ? (s.kVA * 1000) / (k * U) : null;
    const t = x.board.total;
    x.work = [];
    if (x.In !== null) x.work.push(`In = ${s.kVA} kVA × 1000 / (${s.phases === 1 ? '' : '√3 × '}${U} V) = ${f1(x.In)} A`);
    if (s.kind === 'transformer') {
      if (!pos(s.kVA)) add('error', 'no kVA rating');
      if (!pos(s.ukPct)) add('warning', 'no impedance uk %, so the fault level is not checked');
      else if (x.In !== null) { x.faultKA = x.In / (s.ukPct / 100) / 1000; x.faultWork = [`Isc = ${f1(x.In)} A × 100 / ${s.ukPct} = ${f1(x.faultKA)} kA (transformer only: network, cables and motors ignored)`]; }
    } else if (s.kind === 'utility') {
      if (pos(s.faultKA)) { x.faultKA = s.faultKA; x.faultWork = [`${s.faultKA} kA as given by the supplier`]; } else add('warning', 'no fault level from the supplier, so breaking capacity is not checked');
      if (!pos(s.kVA)) add('warning', 'no agreed capacity entered, so its loading is not checked');
    } else {
      if (!pos(s.kVA)) add('error', 'no kVA rating');
      if (!s.parallel) add('warning', 'fault level not calculated for this source');
    }
    if (s.parallel) {
      const prot = [];
      protection(prot, x.In, s.breaker, s.cable, 'rated current');
      for (const p of prot) finding(x.findings, s.tag, p, s);
      x.protWork = protectionWork(x.In, s.breaker, s.cable);
    } else {
      if (x.In !== null) {
        x.loading = (100 * t.amps) / x.In;
        x.work.push(`Loading = ${f1(t.amps)} A / ${f1(x.In)} A = ${x.loading.toFixed(0)} %`);
        if (x.loading > 100 + 1e-6) add('check', `overloaded: ${x.board.tag} needs ${f1(t.amps)} A, it can give ${f1(x.In)} A (${x.loading.toFixed(0)} %)`, 'overload');
        if (s.kind === 'generator' && okPf(s.pf)) {
          x.kW = s.kVA * s.pf; x.loadingKW = (100 * t.P) / x.kW;
          x.work.push(`Active power = ${f1(t.P)} kW / (${s.kVA} kVA × ${s.pf} = ${f1(x.kW)} kW) = ${x.loadingKW.toFixed(0)} %`);
          if (x.loadingKW > 100 + 1e-6 && x.loading <= 100 + 1e-6) add('check', `overloaded: ${f1(t.P)} kW on a ${f1(x.kW)} kW generator`, 'overload');
        }
      }
      const prot = [];
      protection(prot, t.amps, s.breaker, s.cable, 'running load');
      for (const p of prot) finding(x.findings, s.tag, p, s);
      x.protWork = protectionWork(t.amps, s.breaker, s.cable);
    }
    x.drop = s.parallel ? null : voltageDrop(sld, s.cable, t.amps, t.pf, s.phases);
  }

  // ---- boards, from the sources down: incomers, voltage at the board, fault level ----
  for (const n of top) {
    const b = n.board, add = (level, message) => finding(n.findings, n.tag, { level, message });
    const main = n.sources.filter((x) => !x.s.parallel);
    const inc = main.length + n.feeds.length;
    n.incomers = inc;
    if (n.loop) add('error', 'boards feed each other in a loop');
    if (!inc) add('error', n.sources.length ? 'has only a source that cannot run alone' : 'is not fed by any source or board');
    if (inc > 1 && b.changeover.mode === 'none') add('error', `has ${inc} supplies but no changeover, so they could be connected together`);
    if (inc > 1 && b.changeover.mode !== 'none') {
      if (!pos(b.changeover.In)) add('warning', 'no changeover rating entered');
      else if (n.total.amps > b.changeover.In + EPS) add('error', `running load ${f1(n.total.amps)} A is above the changeover rating ${b.changeover.In} A`);
    }
    if (pos(b.mainSwitch.In) && n.total.amps > b.mainSwitch.In + EPS) add('error', `running load ${f1(n.total.amps)} A is above the main switch rating ${b.mainSwitch.In} A`);
    if (n.phases === 3 && n.feeds.some((w) => w.f.phases === 1)) add('error', 'is a three-phase board with a single-phase supply');
    // worst voltage drop up to this board, over its supplies
    const paths = [
      ...main.map((x) => ({ from: x.tag, pct: x.drop?.pct ?? null, own: x.drop?.pct ?? null })),
      ...n.feeds.map((w) => { const own = voltageDrop(sld, w.f.cable, w.load?.cableAmps, w.load?.cablePf, w.f.phases)?.pct ?? null; const up = w.board.vd; return { from: w.board.tag, own, pct: own === null || !up || up.pct === null ? null : up.pct + own }; }),
    ];
    const known = paths.filter((p) => p.pct !== null);
    n.vd = { paths, pct: known.length === paths.length && paths.length ? Math.max(...known.map((p) => p.pct)) : null };
    // fault level: at a transformer or as given; further down it is only an upper limit
    const direct = main.map((x) => x.faultKA).filter(isNum);
    const up = n.feeds.map((w) => w.board.fault?.kA).filter(isNum);
    n.fault = direct.length || up.length ? { kA: Math.max(...direct, ...up), exact: !!direct.length && Math.max(...direct) >= Math.max(0, ...up) } : null;
  }
  const breaking = (list, tag, brk, fault, owner) => {
    if (!fault || !pos(brk.In)) return;
    if (!pos(brk.Icu)) finding(list, tag, { level: 'warning', what: 'icu', message: 'breaking capacity not checked (none entered)' });
    else if (brk.Icu < fault.kA - EPS) {
      if (fault.exact) finding(list, tag, { level: 'check', what: 'icu', message: `breaking capacity ${brk.Icu} kA is below the fault level ${f1(fault.kA)} kA` }, owner);
      else finding(list, tag, { level: 'warning', what: 'icu', message: `breaking capacity ${brk.Icu} kA is below the ${f1(fault.kA)} kA at the source; the cables in between reduce it, which BES does not calculate` });
    }
  };

  // ---- ways ----
  for (const n of B.values()) {
    for (const w of n.ways) {
      const { f } = w, add = (x) => finding(w.findings, w.label, x, f);
      if (f.kind === 'spare') { breaking(w.findings, w.label, f.breaker, n.fault, f); continue; }
      if (!String(w.tag || '').trim()) add({ level: 'error', message: f.kind === 'board' ? 'no board chosen' : f.kind === 'panel' ? 'no panel chosen' : 'no tag' });
      for (const m of w.load.missing) if (m !== 'no board chosen') add({ level: 'error', what: 'load', message: m });
      const ib = w.load.missing.length ? null : w.load.amps;
      if (isNum(f.demand) && !(f.demand >= 0 && f.demand <= 1)) add({ level: 'error', message: `demand factor ${f.demand} is not between 0 and 1` });
      if (f.starter === 'VFD' && !pos(f.inputA) && ib !== null) add({ level: 'warning', what: 'load', message: "the drive's input current is not entered; the motor current is used" });
      const prot = [];
      protection(prot, ib, f.breaker, f.cable);
      prot.forEach(add);
      const iz = cableRating(f.cable);
      if (iz !== null && ib !== null && w.load.cableAmps > iz + EPS && !(f.breaker.In > iz)) add({ level: 'check', what: 'cable', message: `cable current ${f1(w.load.cableAmps)} A is above the cable rating ${f1(iz)} A` });
      w.iz = iz;
      w.protWork = protectionWork(ib, f.breaker, f.cable);
      breaking(w.findings, w.label, f.breaker, n.fault, f);
      w.limit = f.kind === 'lighting' ? sld.vdLighting : sld.vdOther;
      w.drop = ib === null ? null : voltageDrop(sld, f.cable, w.load.cableAmps, w.load.cablePf, f.phases);
      if (ib !== null && !w.drop) add({ level: 'warning', what: 'drop', message: 'voltage drop not calculated (cable size or length missing)' });
      w.vd = w.drop && n.vd.pct !== null ? n.vd.pct + w.drop.pct : null;
      if (w.drop && n.vd.pct === null && n.incomers) add({ level: 'warning', what: 'drop', message: `voltage drop does not include the supply to ${n.tag}, whose cable size or length is missing` });
      const shown = w.vd ?? w.drop?.pct ?? null;
      if (shown !== null && shown > w.limit + EPS) add({ level: 'check', what: 'drop', message: `voltage drop ${f1(shown)} % is over the limit of ${w.limit} %` });
      if (w.drop) w.dropWork = [...w.drop.work, n.vd.pct === null ? `Drop up to ${n.tag} is not known` : `Up to ${n.tag} ${f2(n.vd.pct)} % + this cable ${f2(w.drop.pct)} % = ${f2(w.vd)} % (limit ${w.limit} %)`];
    }
    // an inverter in parallel is on the board while the main supply is, so its breaker sees the board's fault level
    for (const x of n.sources) breaking(x.findings, x.tag, x.s.breaker, x.s.parallel ? n.fault : isNum(x.faultKA) ? { kA: x.faultKA, exact: true } : null, x.s);
    if (n.board.mainSwitch.type !== 'Switch') breaking(n.findings, `${n.tag} main switch`, n.board.mainSwitch, n.fault);
    // tags used twice on one board
    const twice = (what, tags) => { const seen = new Set(); for (const t of tags) { const k = String(t || '').trim(); if (!k) continue; if (seen.has(k)) finding(n.findings, n.tag, { level: 'error', message: `${what} ${k} is used twice` }); seen.add(k); } };
    twice('Load tag', n.ways.filter((w) => w.f.kind !== 'spare').map((w) => w.tag));
    twice('Breaker tag', [...n.ways.map((w) => w.f.breaker.tag), ...n.sources.map((x) => x.s.breaker.tag), ...(pos(n.board.mainSwitch.In) ? [n.board.mainSwitch.tag] : []), ...(n.board.changeover.mode !== 'none' ? [n.board.changeover.tag] : [])]);
    twice('Cable tag', [...n.ways.filter((w) => w.f.kind !== 'spare').map((w) => w.f.cable.tag), ...n.sources.map((x) => x.s.cable.tag)]);
    if (!n.ways.length) finding(n.findings, n.tag, { level: 'warning', message: 'has no outgoing ways' });
  }
  const st = new Set();
  for (const x of sources) { if (x.tag && st.has(x.tag)) errors.push(`Source tag ${x.tag} is used twice`); st.add(x.tag); }
  if (!boards.length) errors.push('No board yet');

  const nodes = [...top];
  return { project, sld, sources, boards: nodes, byId: B, errors: [...new Set(errors)], warnings: [...new Set(warnings)], cables: cablesOfSld(sources, nodes), boq: (boardId) => boardBoq(project, B.get(boardId), itemFinder(project, lib)) };
}

/** Every power cable: [{c, from, to, load, amps, drop, boardId}]. */
function cablesOfSld(sources, nodes) {
  const out = [];
  for (const n of nodes) {
    for (const x of n.sources) out.push({ c: x.s.cable, from: x.tag, to: n.tag, load: x.s.name || '', amps: x.s.parallel ? x.In : n.total.amps, drop: x.drop?.pct ?? null, boardId: n.board.id });
    for (const w of n.ways) if (w.f.kind !== 'spare') out.push({ c: w.f.cable, from: n.tag, to: w.tag, load: w.f.description || w.child?.board.name || '', amps: w.load.missing.length ? null : w.load.cableAmps, drop: w.drop?.pct ?? null, boardId: n.board.id });
  }
  return out;
}

/** BOQ of one board: its supplies, switchgear, ways and the cables that leave or feed it from a source. */
function boardBoq(project, n, finder) {
  const { add, addItem, finish } = boqBook(finder);
  const part = (itemId, description, qty, by) => (itemId ? addItem(itemId, qty, by) : add(`text:${description}`, { itemId: null, manufacturer: '', partNumber: '', description: `${description} (choose from catalogue)`, unit: 'each', unresolved: true }, qty, by));
  const brk = (b, phases, by) => { if (pos(b.In)) part(b.itemId, `${b.type} ${ratingText(b)} A${pos(b.Icu) ? `, ${b.Icu} kA` : ''}, ${phases === 1 ? 'single-phase' : '3-phase'}`, 1, by); };
  const cab = (c, by) => {
    const m = isNum(c.lengthM) ? c.lengthM * Math.max(1, Number(c.runs) || 1) : null;
    if (c.itemId && m !== null) addItem(c.itemId, m, by);
    else add(`cable:${by}`, { itemId: c.itemId || null, description: `Cable ${by} ${c.type} ${cableSize(c) || '?'} mm² ${c.material}${c.itemId ? '' : ' (choose the catalogue item)'}`, unit: 'm', unresolved: !c.itemId, noLength: m === null }, m ?? 0, by);
  };
  const b = n.board;
  if (b.enclosureItemId) addItem(b.enclosureItemId, 1, b.tag);
  for (const x of n.sources) { if (x.s.itemId) addItem(x.s.itemId, 1, x.tag); brk(x.s.breaker, x.s.phases, x.s.breaker.tag || x.tag); cab(x.s.cable, x.s.cable.tag || x.tag); }
  if (b.changeover.mode !== 'none') part(b.changeover.itemId, `${b.changeover.mode === 'auto' ? 'Automatic' : 'Manual'} changeover ${b.changeover.In ?? '?'} A`, 1, b.changeover.tag || b.tag);
  brk(b.mainSwitch, n.phases, b.mainSwitch.tag || b.tag);
  if (b.meter) part('', 'Energy meter', 1, b.tag);
  const STARTER = { DOL: 'DOL starter', SD: 'Star-delta starter', SS: 'Soft starter', VFD: 'Variable frequency drive' };
  for (const w of n.ways) {
    const by = w.f.breaker.tag || w.label;
    brk(w.f.breaker, w.f.phases, by);
    if (w.f.kind === 'spare') continue;
    if (w.f.starter) part(w.f.starterItemId, `${STARTER[w.f.starter]}${pos(w.f.load) ? ` for ${w.f.load} ${w.f.unit}` : ''}`, 1, w.tag);
    cab(w.f.cable, w.f.cable.tag || w.label);
  }
  return finish(b.manualLines);
}
