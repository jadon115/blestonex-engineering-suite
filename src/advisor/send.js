// Project Advisor -> the drawing modules: motors become ways of a board in the SLD, signals become rows of a
// panel's I/O list. Only ever adds: a row that is already there is left exactly as the engineer has it.
import { createPanel, createIoRow, panelsOf, nextTag } from '../panel/model.js';
import { createSld, boardsOf, newBoard, newFeeder } from '../sld/model.js';
import { CATEGORIES, signalTag } from './model.js';

const up = (s) => String(s || '').trim().toUpperCase();
const same = (a, b) => (a === null || a === undefined || a === '' ? null : a) === (b === null || b === undefined || b === '' ? null : b);

/**
 * What sending would do. d: deriveAdvisor() result.
 * Returns {ways, signals}: [{key, tag, text, fields, status: 'new'|'there', where, differs: [text]}]
 */
export function planSend(project, d) {
  const boards = new Map(boardsOf(project).map((b) => [b.id, b])), panels = new Map(panelsOf(project).map((p) => [p.id, p]));
  const link = (list, key, tag) => list.find((x) => x.advisorId === key) || list.find((x) => tag && up(x.tag) === up(tag));
  const ways = [], signals = [];
  for (const r of d.rows) {
    if (!r.type || r.problems.length) continue;
    const { eq } = r, tag = eq.tag.trim();
    if (r.type.category === CATEGORIES[0].id) {
      const fields = { tag, description: eq.description, kind: 'motor', load: eq.kW, unit: 'kW', phases: eq.phases, starter: r.starter, duty: eq.duty, advisorId: eq.id };
      const have = link(project.feeders || [], eq.id, tag);
      const differs = [];
      if (have) {
        if (!same(have.tag, tag)) differs.push(`tag ${have.tag || 'empty'} there, ${tag} here`);
        if (have.unit !== 'kW' || !same(have.load, eq.kW)) differs.push(`${have.load ?? '?'} ${have.unit} there, ${eq.kW} kW here`);
        if (!same(have.starter, r.starter)) differs.push(`starter ${have.starter || 'none'} there, ${r.starter || 'none'} here`);
        if (!same(have.duty, eq.duty)) differs.push(`${have.duty} there, ${eq.duty} here`);
        if (have.phases !== eq.phases) differs.push(`${have.phases}-phase there, ${eq.phases}-phase here`);
      }
      ways.push({ key: eq.id, tag, text: [eq.description, `${eq.kW} kW`, r.starter, eq.duty].filter(Boolean).join(', '), fields, status: have ? 'there' : 'new', where: have ? boards.get(have.boardId)?.tag || '' : '', differs });
    }
    for (const s of eq.signals) {
      const key = `${eq.id}|${s.suffix || ''}`, t = signalTag({ ...eq, tag }, s), analogue = s.signal[0] === 'A';
      const fields = { tag: t, description: [eq.description, s.name].filter(Boolean).join(', '), signal: s.signal, range: analogue ? { low: s.low ?? null, high: s.high ?? null, unit: s.unit || '' } : { low: null, high: null, unit: '' }, wiring: s.wiring || '2-wire', ex: d.answers.hazardous === 'yes' && !!eq.ex, advisorId: key };
      const have = link(project.ioPoints || [], key, t);
      const differs = [];
      if (have) {
        if (!same(have.tag, t)) differs.push(`tag ${have.tag || 'empty'} there, ${t} here`);
        if (have.signal !== s.signal) differs.push(`${have.signal} there, ${s.signal} here`);
        if (!!have.ex !== fields.ex) differs.push(`${have.ex ? 'Ex' : 'not Ex'} there, ${fields.ex ? 'Ex' : 'not Ex'} here`);
      }
      signals.push({ key, tag: t, text: `${s.signal}, ${fields.description}`, fields, status: have ? 'there' : 'new', where: have ? panels.get(have.assemblyId)?.tag || '' : '', differs });
    }
  }
  return { ways, signals };
}

/**
 * Add the chosen new rows. Mutates the project draft. pick: {ways: Set(keys), signals: Set(keys)}.
 * target: {boardId, panelId}, '' = make a new one. Returns {ways, signals, board, panel} for the message.
 */
export function applySend(project, d, pick, target = {}) {
  const plan = planSend(project, d); // worked out again here, so sending twice never doubles a row
  const ways = plan.ways.filter((w) => w.status === 'new' && pick.ways.has(w.key));
  const signals = plan.signals.filter((s) => s.status === 'new' && pick.signals.has(s.key));
  const out = { ways: ways.length, signals: signals.length, board: null, panel: null };
  if (ways.length) {
    project.sld ??= { ...createSld(), ...(Number(d.answers.voltage) > 0 ? { voltage: Number(d.answers.voltage) } : {}) };
    let board = boardsOf(project).find((b) => b.id === target.boardId);
    if (!board) { board = newBoard(project); project.assemblies.push(board); }
    out.board = board;
    for (const w of ways) project.feeders.push(newFeeder(project, board.id, w.fields));
  }
  if (signals.length) {
    let panel = panelsOf(project).find((p) => p.id === target.panelId);
    if (!panel) {
      const eq = d.rows.find((r) => r.type?.category === 'panel')?.eq, taken = new Set(project.assemblies.map((a) => a.tag)), want = eq?.tag.trim();
      panel = createPanel({ tag: want && !taken.has(want) ? want : nextTag('+CP', 1, taken), name: eq?.description || '' });
      project.assemblies.push(panel);
    }
    out.panel = panel;
    for (const s of signals) project.ioPoints.push(createIoRow({ ...s.fields, assemblyId: panel.id }));
  }
  return out;
}
