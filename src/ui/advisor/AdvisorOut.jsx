// The Advisor's outputs: the estimate BOQ with its branded PDF, and sending rows to SLD and Panel Designer.
import { useMemo, useState } from 'preact/hooks';
import { app, commit, navigate, setUi, toast } from '../state.js';
import { TextInput } from '../common.jsx';
import { SheetSvg, partyOf, BoqView } from '../panel/PanelOut.jsx';
import { buildPanelPdf } from '../../panel/pdf.js';
import { itemsToCopy, derivePanel } from '../../panel/derive.js';
import { panelsOf } from '../../panel/model.js';
import { boardsOf } from '../../sld/model.js';
import { deriveSld } from '../../sld/derive.js';
import { formatNGN } from '../../library/pricing.js';
import { nextRevisionCode, todayISO } from '../../core/model.js';
import { downloadBytes } from '../../storage/besfile.js';
import { issueAssets, Preview } from '../Issue.jsx';
import { keepParts } from '../../advisor/model.js';
import { deriveAdvisor, EXCLUDED } from '../../advisor/derive.js';
import { buildAdvisorSheets, advisorDocNumber, frozenLines, incompleteText } from '../../advisor/sheets.js';
import { planSend, applySend } from '../../advisor/send.js';
import { Errors, goAdvisor } from './Advisor.jsx';

export function EstimateStep({ project, a, d, lib, edit }) {
  const missing = incompleteText(d);
  return (
    <>
      <div class="row wrap"><span class="grow" /><button class="primary" onClick={() => goAdvisor('send')} data-testid="to-send">Next: send to modules →</button></div>
      {missing && <div class="warnbox small" data-testid="incomplete"><b>The total is incomplete.</b> {missing}.</div>}
      <BoqView project={project} assembly={a} lib={lib} boq={d.boq} docNo={advisorDocNumber(project)} edit={edit} pdfButton={false}
        onCopy={(ids) => edit((x, p) => keepParts(p, lib, ids))}
        hint={`An early estimate. ${EXCLUDED} Prices marked "not copied" follow the Library. Copy them, or issue, and they stay fixed in this project.`} />
      <Compare project={project} lib={lib} d={d} />
      <IssueCard project={project} a={a} d={d} lib={lib} edit={edit} />
    </>
  );
}

/** Totals of the detailed BOQs, beside the estimate. They overlap, so they are never added together. */
function Compare({ project, lib, d }) {
  const rows = useMemo(() => {
    const out = panelsOf(project).map((p) => ({ name: `Panel ${p.tag}`, boq: derivePanel(project, p.id, lib).boq }));
    if (project.sld && boardsOf(project).length) { const s = deriveSld(project, lib); for (const b of boardsOf(project)) out.push({ name: `Board ${b.tag}`, boq: s.boq(b.id) }); }
    return out;
  }, [project, lib]);
  if (!rows.length) return null;
  return (
    <div class="card" data-testid="compare"><h4>Detailed BOQs in this project</h4>
      <p class="hint">For comparison. The estimate and these BOQs cover some of the same parts, so do not add them together.</p>
      <table class="small"><thead><tr><th>BOQ</th><th class="num">Lines</th><th class="num">Total NGN</th><th /></tr></thead><tbody>
        <tr><td><b>This estimate</b></td><td class="num">{d.boq.lines.length}</td><td class="num">{formatNGN(d.boq.total)}</td><td class="small warn">{d.boq.unpriced ? `${d.boq.unpriced} without price` : ''}</td></tr>
        {rows.map((r) => <tr><td>{r.name}</td><td class="num">{r.boq.lines.length}</td><td class="num">{formatNGN(r.boq.total)}</td><td class="small warn">{r.boq.unpriced ? `${r.boq.unpriced} without price` : ''}</td></tr>)}
      </tbody></table></div>
  );
}

function IssueCard({ project, a, d, lib, edit }) {
  const { issues } = a, last = issues.at(-1), party = partyOf(project);
  const [rev, setRev] = useState({ code: last ? nextRevisionCode(issues.map((x) => x.code)) : '0', date: todayISO(), by: project.meta.markedBy || '', description: last ? '' : 'First estimate' });
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);
  const [at, setAt] = useState(0);
  const now = useMemo(() => buildAdvisorSheets(project, d, { party }), [project, d, party]);
  const i = Math.min(at, now.sheets.length - 1), docNo = now.docNumber, code = rev.code.trim();
  const blockers = [...d.errors];
  if (!code) blockers.push('Revision code is empty');
  if (issues.some((x) => x.code === code)) blockers.push(`Revision ${code} was already issued; use a new code`);
  if (!rev.date) blockers.push('Date is empty');
  if (!rev.description.trim()) blockers.push('Revision description is empty');
  const pending = { code, date: rev.date, by: rev.by, description: rev.description.trim() };
  const pdfOf = async (p, dd) => buildPanelPdf({ sheets: buildAdvisorSheets(p, dd, { party, pending }).sheets, party, assets: await issueAssets(), title: `${docNo} rev ${code}` });
  const doPreview = async () => { setBusy('Building preview…'); try { setPreview({ kind: 'panel', bytes: await pdfOf(project, d) }); } catch (e) { toast(`Preview failed: ${e.message}`, 'error', 0); } finally { setBusy(''); } };
  const issue = async () => {
    setBusy('Building the PDF…');
    try {
      // prices first: what is printed uses the project's own copies
      const ids = itemsToCopy(d.boq);
      if (ids.length) edit((x, p) => keepParts(p, lib, ids));
      const p0 = app.project, dd = deriveAdvisor(p0, lib), fingerprint = buildAdvisorSheets(p0, dd, { party }).fingerprint;
      const bytes = await pdfOf(p0, dd);
      if (app.project !== p0) throw new Error('the project changed while the PDF was being made; try again');
      commit((p) => {
        p.advisor.issues.push({ ...pending, fingerprint, at: new Date().toISOString(), total: dd.boq.total, unpriced: dd.boq.unpriced, noPart: dd.noPart, lines: frozenLines(dd.boq) });
        if (rev.by) p.meta.markedBy = rev.by;
      });
      downloadBytes(bytes, `${docNo}_${code}_estimate.pdf`, 'application/pdf');
      toast(`Issued ${docNo} rev ${code}. Save the project file (Ctrl+S) to keep the record.`, 'ok', 8000);
      setRev({ code: nextRevisionCode([...issues.map((x) => x.code), code]), date: todayISO(), by: rev.by, description: '' });
    } catch (e) { toast(`Issue failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };
  const F = (label, k, rest) => <label class="field"><span>{label}</span><input value={rev[k]} onInput={(e) => setRev({ ...rev, [k]: e.currentTarget.value })} {...rest} /></label>;
  return (
    <>
      <h2>Issue the estimate</h2>
      {last && <p class="small" data-testid="adv-changed">{last.fingerprint === now.fingerprint ? `Nothing changed since revision ${last.code}.` : `Changed since revision ${last.code} (${last.date}), which came to ${formatNGN(last.total)}.`}</p>}
      <div class="card">
        <div class="grid4">
          {F('Revision', 'code', { 'data-testid': 'arev-code' })}{F('Date', 'date', { type: 'date' })}{F('By', 'by', { 'data-testid': 'arev-by' })}{F('Description', 'description', { 'data-testid': 'arev-desc' })}
          <label class="field"><span>Document number</span><TextInput value={a.docNumber} placeholder={docNo} onCommit={(v) => edit((x) => { x.docNumber = v.trim(); })} aria-label="Document number" /></label>
        </div>
        {blockers.length > 0 && <div class="errorbox small" data-testid="adv-blockers"><b>Cannot issue yet</b><ul>{blockers.slice(0, 10).map((b) => <li>{b}</li>)}{blockers.length > 10 && <li>… and {blockers.length - 10} more</li>}</ul></div>}
        <div class="row wrap">
          <button disabled={!!busy} onClick={doPreview} data-testid="adv-preview">Preview PDF</button>
          <button class="primary" disabled={!!busy || blockers.length > 0} onClick={issue} data-testid="adv-issue">Issue estimate (PDF)</button>
          {busy && <span class="busy">{busy}</span>}
        </div>
        {issues.length > 0 && <table class="small" data-testid="adv-issued"><thead><tr><th>Rev</th><th>Date</th><th>By</th><th>Description</th><th class="num">Total NGN</th></tr></thead><tbody>{[...issues].reverse().map((x) => <tr><td><b>{x.code}</b></td><td>{x.date}</td><td>{x.by}</td><td>{x.description}</td><td class="num">{formatNGN(x.total)}{x.unpriced ? ' (incomplete)' : ''}</td></tr>)}</tbody></table>}
      </div>
      <div class="row wrap sheet-nav"><button disabled={i <= 0} onClick={() => setAt(i - 1)} aria-label="Previous sheet">◀</button>
        <select value={i} onChange={(e) => setAt(Number(e.currentTarget.value))} aria-label="Sheet" data-testid="adv-pick">{now.sheets.map((s, k) => <option value={k}>{s.number}. {s.title}</option>)}</select>
        <button disabled={i >= now.sheets.length - 1} onClick={() => setAt(i + 1)} aria-label="Next sheet">▶</button></div>
      <div class="sheet-view"><SheetSvg sheet={now.sheets[i]} party={party} /></div>
      {preview && <Preview data={preview} title={`${docNo} preview`} onClose={() => setPreview(null)} />}
    </>
  );
}

export function SendStep({ project, d, edit }) {
  const plan = useMemo(() => planSend(project, d), [project, d]);
  const boards = boardsOf(project), panels = panelsOf(project).filter((p) => !p.byOthers);
  const [off, setOff] = useState(new Set()); // rows the user does not want to send
  const [boardId, setBoard] = useState(boards[0]?.id || ''), [panelId, setPanel] = useState(panels[0]?.id || '');
  const want = (list) => new Set(list.filter((x) => x.status === 'new' && !off.has(x.key)).map((x) => x.key));
  const ways = want(plan.ways), signals = want(plan.signals);
  const send = () => {
    const r = edit((x, p) => applySend(p, d, { ways, signals }, { boardId, panelId }));
    if (r.board) { setBoard(r.board.id); setUi({ boardId: r.board.id }); }
    if (r.panel) { setPanel(r.panel.id); setUi({ panelId: r.panel.id }); }
    toast(`Added ${[r.ways && `${r.ways} motor way(s) to ${r.board.tag}`, r.signals && `${r.signals} signal(s) to ${r.panel.tag}`].filter(Boolean).join(' and ')}.`, 'ok', 8000);
  };
  const toggle = (keys, on) => { const n = new Set(off); for (const k of keys) if (on) n.delete(k); else n.add(k); setOff(n); };
  const Table = ({ rows, testid }) => (
    <div class="table-wrap"><table class="rowtable small" data-testid={testid}>
      <thead><tr><th>{rows.some((r) => r.status === 'new') && <input type="checkbox" aria-label="Choose all new rows" checked={rows.every((r) => r.status !== 'new' || !off.has(r.key))} onChange={(e) => toggle(rows.map((r) => r.key), e.currentTarget.checked)} />}</th><th>Tag</th><th>What is sent</th><th>Status</th></tr></thead>
      <tbody>{rows.map((r) => <tr data-tag={r.tag}><td>{r.status === 'new' && <input type="checkbox" aria-label={`Send ${r.tag}`} checked={!off.has(r.key)} onChange={(e) => toggle([r.key], e.currentTarget.checked)} />}</td><td class="nowrap"><b>{r.tag}</b></td><td>{r.text}</td>
        <td>{r.status === 'new' ? <span class="tag new">new</span> : <span class="tag unchanged">already in {r.where || 'the project'}</span>}{r.differs.length > 0 && <span class="warn"> {r.differs.join('; ')}</span>}</td></tr>)}</tbody></table></div>
  );
  return (
    <>
      <h2>Send to modules</h2>
      <p class="hint">Adds the motors to the single-line diagram and the signals to a panel's I/O list. Rows already there are never changed or doubled; if they differ, you see it here and change them in that module.</p>
      <Errors d={d} />
      <div class="card"><div class="row wrap"><h3 class="grow">Motors to the SLD <span class="small muted">{ways.size} new</span></h3>
        <label class="row small">Board <select value={boardId} onChange={(e) => setBoard(e.currentTarget.value)} aria-label="Board" data-testid="send-board"><option value="">New board</option>{boards.map((b) => <option value={b.id}>{b.tag} {b.name}</option>)}</select></label></div>
        <p class="hint">Power factor, efficiency, breaker and cable are left empty for you to fill in there.</p>
        {plan.ways.length ? Table({ rows: plan.ways, testid: 'send-ways' }) : <p class="muted small">No motors in the equipment list.</p>}</div>
      <div class="card"><div class="row wrap"><h3 class="grow">Signals to Panel Designer <span class="small muted">{signals.size} new</span></h3>
        <label class="row small">Panel <select value={panelId} onChange={(e) => setPanel(e.currentTarget.value)} aria-label="Panel" data-testid="send-panel"><option value="">New panel</option>{panels.map((p) => <option value={p.id}>{p.tag} {p.name}</option>)}</select></label></div>
        <p class="hint">Panel Designer then proposes a circuit for each row with that panel's own rules, so check the typicals there. It draws analogue inputs so far; other signals are listed but not drawn.</p>
        {plan.signals.length ? Table({ rows: plan.signals, testid: 'send-signals' }) : <p class="muted small">No signals in the equipment list.</p>}</div>
      <div class="row wrap">
        <button class="primary" disabled={!ways.size && !signals.size} onClick={send} data-testid="send">Send {ways.size + signals.size} row(s)</button>
        <button onClick={() => navigate({ tab: 'sld', sstep: 'feeders' })}>Open the feeder list</button>
        <button onClick={() => navigate({ tab: 'panel', pstep: 'io' })}>Open the I/O list</button>
      </div>
    </>
  );
}
