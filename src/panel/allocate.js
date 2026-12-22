// Allocation: barrier tags, terminal numbers, PLC / analyser channels and cable pairs for every I/O row
// of a panel. Deterministic: same rows in, same result out. Rows with a locked field keep it; every
// other row is allocated afresh in I/O-list order, so re-allocating after an edit compacts the numbering.
import { createCable, coreColoursFor, nextTag, rowsOf, cablesOf, jbsOf, typicalFor } from './model.js';

/** What a typical needs from an allocation. */
export function needsOf(typ) {
  if (!typ) return { barrier: false, terminals: 0, receiver: false, cable: false, pairs: 0 };
  const keys = new Set((typ.params || []).map((p) => p.key));
  const cableWires = (typ.wires || []).filter((w) => String(w.cable || '').includes('{cable}')).length;
  return {
    barrier: keys.has('barrier'),
    terminals: keys.has('t1') ? (typ.terminals || []).length : 0,
    receiver: keys.has('receiver'),
    cable: keys.has('cable'),
    pairs: keys.has('cable') ? Math.max(1, Math.ceil(cableWires / 2)) : 0,
  };
}

/** Terminals one loop takes in a junction box: its cores, plus one for the screen when the box carries screens through. */
export const jbBlock = (jb, need) => need.pairs * 2 + (jb.screens ? 1 : 0);

/** Typical used by a project: its own copy first, then the library. */
export function getTypical(project, lib, id) {
  if (!id) return null;
  return (project.typicals || []).find((t) => t.id === id) || lib?.typicals?.get?.(id) || null;
}

/** Copy every typical the panel's rows use into the project (snapshot on use). Mutates the draft. */
export function snapshotTypicals(project, panel, lib) {
  if (!Array.isArray(project.typicals)) project.typicals = [];
  for (const row of rowsOf(project, panel.id)) {
    const { typicalId } = typicalFor(panel, row);
    if (!typicalId || project.typicals.some((t) => t.id === typicalId)) continue;
    const t = lib?.typicals?.get?.(typicalId);
    if (t) project.typicals.push(structuredClone(t));
  }
}

const tagNo = (tag) => { const m = /(\d+)\D*$/.exec(tag || ''); return m ? Number(m[1]) : Infinity; };

/**
 * Allocate a panel in place (call on a draft). Returns {errors:[], warnings:[], spares:{strips:{tag:n}}}.
 * lib is used only to find typicals the project has not copied yet.
 */
export function allocatePanel(project, panelId, lib) {
  const panel = project.assemblies.find((a) => a.id === panelId);
  const report = { errors: [], warnings: [], spares: { strips: {} }, created: [] };
  if (!panel) { report.errors.push('Panel not found'); return report; }
  snapshotTypicals(project, panel, lib);
  const rows = rowsOf(project, panelId);
  const info = new Map(rows.map((r) => {
    const { typicalId } = typicalFor(panel, r);
    const typ = getTypical(project, lib, typicalId);
    return [r.id, { typ, need: needsOf(typ) }];
  }));
  const locked = (r, f) => !!r.locks?.[f];

  // ---- barriers ----
  const takenB = new Map();
  for (const r of rows) {
    if (!info.get(r.id).need.barrier || !locked(r, 'barrier') || !r.alloc?.barrier) continue;
    if (takenB.has(r.alloc.barrier)) report.errors.push(`Barrier ${r.alloc.barrier} is locked on both ${takenB.get(r.alloc.barrier)} and ${r.tag}`);
    takenB.set(r.alloc.barrier, r.tag);
  }
  const taken = new Set(takenB.keys());
  for (const r of rows) {
    r.alloc = r.alloc || {};
    if (!info.get(r.id).need.barrier) { delete r.alloc.barrier; continue; }
    if (panel.byOthers || (locked(r, 'barrier') && r.alloc.barrier)) continue; // an existing panel is typed, never invented
    r.alloc.barrier = nextTag(panel.barrierPrefix || '-T', panel.barrierStart, taken);
    taken.add(r.alloc.barrier);
  }

  // ---- terminals (numeric, contiguous block per row on its signal's strip) ----
  const used = new Map(); // strip -> Map(number -> row tag)
  const useT = (strip, n, tag) => { if (!used.has(strip)) used.set(strip, new Map()); const m = used.get(strip); if (m.has(n)) return m.get(n); m.set(n, tag); return null; };
  for (const r of rows) {
    const n = info.get(r.id).need.terminals;
    if (!n || !locked(r, 'terminals')) continue;
    const t1 = Number(r.alloc.t1);
    if (!r.alloc.strip || !Number.isInteger(t1) || t1 < 1) { report.errors.push(`${r.tag}: locked terminals have no valid strip and number`); continue; }
    for (let k = 0; k < n; k++) { const clash = useT(r.alloc.strip, t1 + k, r.tag); if (clash) report.errors.push(`Terminal ${r.alloc.strip}:${t1 + k} is used by both ${clash} and ${r.tag}`); }
  }
  for (const r of rows) {
    const n = info.get(r.id).need.terminals;
    if (!n) { delete r.alloc.strip; delete r.alloc.t1; continue; }
    if (panel.byOthers || locked(r, 'terminals')) continue;
    const st = panel.strips?.[r.signal] || { tag: '-X1', start: 1 };
    const strip = st.tag || '-X1';
    if (!used.has(strip)) used.set(strip, new Map());
    const m = used.get(strip);
    let t = Math.max(1, Number(st.start) || 1);
    for (;;) { let free = true; for (let k = 0; k < n; k++) if (m.has(t + k)) { free = false; break; } if (free) break; t++; }
    for (let k = 0; k < n; k++) m.set(t + k, r.tag);
    r.alloc.strip = strip; r.alloc.t1 = t;
  }
  for (const [strip, m] of used) report.spares.strips[strip] = Math.ceil((m.size * (Number(panel.sparePct) || 0)) / 100);

  // ---- receiver channels ----
  const rxs = panel.receivers || [];
  const chUsed = new Map(); // receiverId -> Map(channel -> tag)
  const rxOk = (rx, ch) => Number.isInteger(ch) && ch >= rx.firstChannel && ch < rx.firstChannel + rx.channels;
  for (const r of rows) {
    if (!info.get(r.id).need.receiver || !locked(r, 'receiver')) continue;
    const rx = rxs.find((x) => x.id === r.alloc.receiverId);
    const ch = Number(r.alloc.channel);
    if (!rx) { report.errors.push(`${r.tag}: the locked receiver no longer exists`); continue; }
    if (!rxOk(rx, ch)) { report.errors.push(`${r.tag}: channel ${r.alloc.channel} does not exist on ${rx.tag} (channels ${rx.firstChannel} to ${rx.firstChannel + rx.channels - 1})`); continue; }
    if (!chUsed.has(rx.id)) chUsed.set(rx.id, new Map());
    const m = chUsed.get(rx.id);
    if (m.has(ch)) report.errors.push(`${rx.tag} channel ${ch} is used by both ${m.get(ch)} and ${r.tag}`);
    m.set(ch, r.tag);
  }
  const short = new Map(); // "kind signal" -> count
  for (const r of rows) {
    if (!info.get(r.id).need.receiver) { delete r.alloc.receiverId; delete r.alloc.channel; continue; }
    if (panel.byOthers || locked(r, 'receiver')) continue;
    delete r.alloc.receiverId; delete r.alloc.channel;
    const kind = r.receiverKind || 'plc';
    for (const rx of rxs) {
      if ((rx.kind || 'plc') !== kind || rx.signal !== r.signal) continue;
      if (!chUsed.has(rx.id)) chUsed.set(rx.id, new Map());
      const m = chUsed.get(rx.id);
      let ch = null;
      for (let c = rx.firstChannel; c < rx.firstChannel + rx.channels; c++) if (!m.has(c)) { ch = c; break; }
      if (ch === null) continue;
      m.set(ch, r.tag);
      r.alloc.receiverId = rx.id; r.alloc.channel = ch;
      break;
    }
    if (r.alloc.receiverId === undefined) { const k = `${kind === 'plc' ? 'PLC card' : 'analyser'} ${r.signal}`; short.set(k, (short.get(k) || 0) + 1); }
  }
  for (const [k, n] of short) {
    const [kind, sig] = [k.slice(0, k.lastIndexOf(' ')), k.slice(k.lastIndexOf(' ') + 1)];
    report.errors.push(`Not enough ${sig} channels: ${n} more needed on a ${kind}. Add a card or channels in Panels.`);
  }
  // spare channels per kind+signal
  const groups = new Map();
  for (const rx of rxs) {
    const k = `${rx.kind || 'plc'}|${rx.signal}`;
    const g = groups.get(k) || { total: 0, used: 0, kind: rx.kind || 'plc', signal: rx.signal };
    g.total += rx.channels; g.used += chUsed.get(rx.id)?.size || 0;
    groups.set(k, g);
  }
  if (!panel.byOthers) for (const g of groups.values()) {
    const want = Math.ceil((g.used * (Number(panel.sparePct) || 0)) / 100);
    if (g.used && g.total - g.used < want) report.warnings.push(`Only ${g.total - g.used} spare ${g.signal} channel(s) on ${g.kind === 'plc' ? 'PLC cards' : 'analysers'}; ${panel.sparePct}% spare needs ${want}`);
  }

  // ---- cables and pairs ----
  // Cables made by an earlier Allocate are dropped (unless a locked row still uses them) and made again.
  const lockedCableIds = new Set(rows.filter((r) => locked(r, 'cable') && r.alloc.cableId).map((r) => r.alloc.cableId));
  project.cables = project.cables.filter((c) => c.assemblyId !== panelId || !c.auto || lockedCableIds.has(c.id));
  const pairUse = new Map(); // cableId -> Map(pair -> tag)
  const cableEx = new Map(); // cableId -> does it carry Ex i loops (never mixed with others in one cable)
  const pairsOf = (c) => Math.floor((Number(c.cores) || 0) / 2);
  for (const r of rows) {
    const need = info.get(r.id).need;
    if (!need.cable || !locked(r, 'cable')) continue;
    const c = project.cables.find((x) => x.id === r.alloc.cableId);
    const p = Number(r.alloc.pair);
    if (!c) { report.errors.push(`${r.tag}: the locked cable no longer exists`); continue; }
    for (let k = 0; k < need.pairs; k++) {
      if (!(Number.isInteger(p) && p + k < pairsOf(c) && p >= 0)) { report.errors.push(`${r.tag}: pair ${p + k + 1} does not exist in ${c.tag} (${c.cores} cores)`); break; }
      if (!pairUse.has(c.id)) pairUse.set(c.id, new Map());
      const m = pairUse.get(c.id);
      if (m.has(p + k)) report.errors.push(`${c.tag} pair ${p + k + 1} is used by both ${m.get(p + k)} and ${r.tag}`);
      m.set(p + k, r.tag);
      cableEx.set(c.id, !!r.ex);
    }
  }
  const jbs = jbsOf(project, panelId);
  const jbOf = (r) => (r.jbId ? jbs.find((j) => j.id === r.jbId) || null : null);
  const cableTags = () => new Set(cablesOf(project, panelId).map((c) => c.tag));
  const freePairs = (c, n) => {
    const m = pairUse.get(c.id) || new Map();
    const out = [];
    for (let p = 0; p < pairsOf(c) && out.length < n; p++) if (!m.has(p)) out.push(p);
    return out.length === n ? out : null;
  };
  for (const r of rows) {
    const need = info.get(r.id).need;
    if (!need.cable) { delete r.alloc.cableId; delete r.alloc.pair; continue; }
    if (locked(r, 'cable')) continue;
    delete r.alloc.cableId; delete r.alloc.pair;
    const loc = String(r.fieldLocation || '').trim();
    const jb = jbOf(r);
    let cable = null, pairs = null;
    if (loc || jb) {
      const fits = (c) => !c.spurFor && (cableEx.get(c.id) ?? !!r.ex) === !!r.ex && (jb ? c.jbId === jb.id : !c.jbId && String(c.to || '').trim().toLowerCase() === loc.toLowerCase());
      const cands = cablesOf(project, panelId).filter(fits).sort((a, b) => tagNo(a.tag) - tagNo(b.tag));
      for (const c of cands) { const fp = freePairs(c, need.pairs); if (fp && fp.every((p, i) => i === 0 || p === fp[i - 1] + 1)) { cable = c; pairs = fp; break; } }
    }
    if (!cable) {
      const spec = loc || jb ? panel.multiCable : panel.singleCable;
      const cores = Math.max(Number(spec?.cores) || 2, need.pairs * 2);
      cable = createCable({ assemblyId: panelId, tag: nextTag(panel.cablePrefix || '-W', panel.cableStart, cableTags()), type: spec?.type || '', cores, mm2: spec?.mm2 ?? null, coreColours: coreColoursFor(cores), from: panel.tag, to: jb ? jb.tag : loc || r.tag, itemId: spec?.itemId || '', auto: true, jbId: jb?.id || '' });
      project.cables.push(cable);
      report.created.push(cable.tag);
      pairs = freePairs(cable, need.pairs);
    }
    if (!pairUse.has(cable.id)) pairUse.set(cable.id, new Map());
    for (const p of pairs) pairUse.get(cable.id).set(p, r.tag);
    cableEx.set(cable.id, !!r.ex);
    r.alloc.cableId = cable.id; r.alloc.pair = pairs[0];
  }

  // ---- junction boxes: a short cable per instrument and a block of box terminals per loop ----
  const viaJb = rows.filter((r) => {
    if (r.jbId && !jbOf(r)) report.errors.push(`${r.tag}: its junction box no longer exists`);
    if (info.get(r.id).need.cable && jbOf(r)) return true;
    delete r.alloc.spurId; delete r.alloc.jt1;
    return false;
  });
  for (const r of viaJb) {
    const jb = jbOf(r), need = info.get(r.id).need;
    let spur = cablesOf(project, panelId).find((c) => c.spurFor === r.id); // one edited by hand is kept
    if (!spur) {
      const spec = panel.singleCable;
      const cores = Math.max(Number(spec?.cores) || 2, need.pairs * 2);
      spur = createCable({ assemblyId: panelId, tag: nextTag(panel.cablePrefix || '-W', panel.spurStart ?? 101, cableTags()), type: spec?.type || '', cores, mm2: spec?.mm2 ?? null, coreColours: coreColoursFor(cores), from: jb.tag, to: r.tag, itemId: spec?.itemId || '', auto: true, spurFor: r.id });
      project.cables.push(spur);
      report.created.push(spur.tag);
    }
    pairUse.set(spur.id, new Map([[0, r.tag]]));
    r.alloc.spurId = spur.id;
  }
  for (const jb of jbs) {
    const mine = viaJb.filter((r) => r.jbId === jb.id);
    const size = (r) => jbBlock(jb, info.get(r.id).need);
    const usedJ = new Map(); // number -> tag
    for (const r of mine) {
      if (!locked(r, 'jb')) continue;
      const t = Number(r.alloc.jt1);
      if (!Number.isInteger(t) || t < 1) { report.errors.push(`${r.tag}: the locked terminal in ${jb.tag} is not a valid number`); continue; }
      for (let k = 0; k < size(r); k++) { if (usedJ.has(t + k)) report.errors.push(`Terminal ${jb.strip}:${t + k} is used by both ${usedJ.get(t + k)} and ${r.tag}`); else usedJ.set(t + k, r.tag); }
    }
    for (const r of mine) {
      if (locked(r, 'jb')) continue;
      let t = Math.max(1, Number(jb.start) || 1);
      const free = (from) => { for (let k = 0; k < size(r); k++) if (usedJ.has(from + k)) return false; return true; };
      while (!free(t)) t++;
      for (let k = 0; k < size(r); k++) usedJ.set(t + k, r.tag);
      r.alloc.jt1 = t;
    }
  }
  for (const c of cablesOf(project, panelId)) {
    if (!pairUse.get(c.id)?.size && !c.auto) report.warnings.push(`Cable ${c.tag} is not used by any loop`);
  }
  return report;
}

/** Set a field by hand and lock it. field: barrier | terminals | receiver | cable | jb. Mutates the row. */
export function setLocked(row, field, values) {
  row.alloc = { ...(row.alloc || {}), ...values };
  row.locks = { ...(row.locks || {}), [field]: true };
}

export function unlock(row, field) {
  const l = { ...(row.locks || {}) };
  if (field) delete l[field]; else for (const k of Object.keys(l)) delete l[k];
  row.locks = l;
}
