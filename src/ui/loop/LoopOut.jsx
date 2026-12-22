// Loop sheets preview and issue. The screen draws the same primitives the PDF writer draws.
import { useMemo, useState } from 'preact/hooks';
import { app, commit, navigate, toast } from '../state.js';
import { TextInput } from '../common.jsx';
import { updatePanel } from '../panel/Panel.jsx';
import { SheetSvg, partyOf } from '../panel/PanelOut.jsx';
import { issueText } from './LoopList.jsx';
import { buildLoopSheets } from '../../loop/sheets.js';
import { loopDocNumber } from '../../loop/derive.js';
import { buildPanelPdf } from '../../panel/pdf.js';
import { nextRevisionCode, todayISO } from '../../core/model.js';
import { downloadBytes } from '../../storage/besfile.js';
import { issueAssets, Preview } from '../Issue.jsx';

const Toggle = ({ checked, onChange, children, ...rest }) => <label class="row small"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} {...rest} /> {children}</label>;

export function LoopSheets({ project, panel, d, loops, size }) {
  const party = partyOf(project);
  const set = useMemo(() => buildLoopSheets(project, d, loops, { size, std: project.settings.symbolStandard, party }), [project, d, loops, size, party]);
  const [at, setAt] = useState(null); // sheet number, so an edit elsewhere keeps the same sheet open
  const i = Math.max(0, at === null ? set.sheets.findIndex((s) => s.kind === 'loop') : set.sheets.findIndex((s) => s.number === at));
  const sheet = set.sheets[i];
  const go = (k) => setAt(set.sheets[k].number);
  const loop = loops.find((l) => l.row.id === sheet?.rowId);
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">Loop sheets <span class="small muted">{set.loopCount} loop(s), {set.sheets.length} sheet(s)</span></h2>
        <label class="row small">Sheet size
          <select value={panel.sheetSize || ''} onChange={(e) => { const v = e.currentTarget.value; updatePanel(panel.id, (pn) => { pn.sheetSize = v; }); }} data-testid="loop-size" aria-label="Sheet size">
            <option value="">Project default ({project.settings.sheetSize || 'A4'})</option><option value="A4">A4 landscape</option><option value="A3">A3 landscape</option>
          </select></label>
        <Toggle checked={project.settings.loopCheckValues !== false} onChange={(on) => commit((p) => { p.settings.loopCheckValues = on; })} data-testid="check-values">Loop check values</Toggle>
        <Toggle checked={panel.screenEarth !== 'none'} onChange={(on) => updatePanel(panel.id, (pn) => { pn.screenEarth = on ? 'panel' : 'none'; })}>Show cable screen, earthed at the panel end</Toggle>
      </div>
      <div class="row wrap sheet-nav">
        <button disabled={i <= 0} onClick={() => go(i - 1)} aria-label="Previous sheet">◀</button>
        <select value={i} onChange={(e) => go(Number(e.currentTarget.value))} aria-label="Sheet" data-testid="loop-pick">
          {set.sheets.map((s, k) => <option value={k}>{s.number}. {s.title}</option>)}
        </select>
        <button disabled={i >= set.sheets.length - 1} onClick={() => go(i + 1)} aria-label="Next sheet">▶</button>
        <span class="grow" />
        <button class="primary" onClick={() => navigate({ lstep: 'lissue' })}>Next: issue →</button>
      </div>
      {loop?.errors.length > 0 && <div class="errorbox small" data-testid="loop-errors"><ul>{loop.errors.map((m) => <li>{m}</li>)}</ul></div>}
      {loop?.warnings.length > 0 && <div class="warnbox small"><ul>{loop.warnings.map((m) => <li>{m}</li>)}</ul></div>}
      <div class="sheet-view">{sheet && <SheetSvg sheet={sheet} party={party} />}</div>
    </>
  );
}

export function LoopIssue({ project, panel, d, loops, size }) {
  const issues = panel.loopIssues || [];
  const last = issues.at(-1);
  const drawable = loops.filter((l) => l.facts);
  const isNew = (l) => !l.last || l.changed;
  const [mode, setMode] = useState(drawable.some(isNew) ? 'new' : 'all');
  const [pick, setPick] = useState(new Set());
  const [rev, setRev] = useState({ code: last ? nextRevisionCode(issues.map((x) => x.code)) : '0', date: todayISO(), by: project.meta.markedBy || '', description: last ? '' : 'First issue' });
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);
  const docNo = loopDocNumber(project, panel);
  const code = rev.code.trim();
  const chosen = drawable.filter((l) => (mode === 'all' ? true : mode === 'new' ? isNew(l) : pick.has(l.row.id)));

  const blockers = [];
  if (!chosen.length) blockers.push(mode === 'new' ? 'No loop is new or changed' : 'No loop is chosen');
  for (const l of chosen) for (const m of l.errors) blockers.push(`${l.row.tag || '(no tag)'}: ${m}`);
  if (!code) blockers.push('Revision code is empty');
  if (issues.some((x) => x.code === code)) blockers.push(`Revision ${code} was already issued; use a new code`);
  if (!rev.date) blockers.push('Date is empty');
  if (!rev.description.trim()) blockers.push('Revision description is empty');
  const warn = [];
  for (const l of chosen) for (const m of l.warnings) warn.push(`${l.row.tag}: ${m}`);
  const left = drawable.filter((l) => l.changed && !chosen.includes(l));
  if (left.length) warn.push(`Changed since their last issue, but not in this one: ${left.map((l) => l.row.tag).join(', ')}`);
  if (!rev.by.trim()) warn.push('"By" is empty');

  const build = async () => {
    const pending = { code, date: rev.date, by: rev.by, description: rev.description.trim() };
    const set = buildLoopSheets(project, d, loops, { size, std: project.settings.symbolStandard, party: partyOf(project), pending, rowIds: new Set(chosen.map((l) => l.row.id)) });
    return buildPanelPdf({ sheets: set.sheets, party: partyOf(project), assets: await issueAssets(), title: `${docNo} rev ${code}` });
  };
  const doPreview = async () => { setBusy('Building preview…'); try { setPreview({ kind: 'panel', bytes: await build() }); } catch (e) { toast(`Preview failed: ${e.message}`, 'error', 0); } finally { setBusy(''); } };
  const issue = async () => {
    setBusy('Building loop sheets PDF…');
    try {
      const bytes = await build();
      if (app.project !== project) throw new Error('the project changed while the PDF was being made; try again');
      commit((p) => {
        const pn = p.assemblies.find((a) => a.id === panel.id);
        pn.loopIssues = [...(pn.loopIssues || []), { code, date: rev.date, by: rev.by, description: rev.description.trim(), rowIds: chosen.map((l) => l.row.id), fingerprints: Object.fromEntries(chosen.map((l) => [l.row.id, l.fingerprint])), at: new Date().toISOString() }];
        // every loop keeps the number the issued index gave it, also those not in this issue
        for (const l of drawable) { const r = p.ioPoints.find((x) => x.id === l.row.id); r.detail = { ...(r.detail || {}), sheetNo: l.no }; }
        if (rev.by) p.meta.markedBy = rev.by;
      });
      downloadBytes(bytes, `${docNo}_${code}_loops.pdf`, 'application/pdf');
      toast(`Issued ${chosen.length} loop(s) of ${docNo} as rev ${code}. Save the project file (Ctrl+S) to keep the record.`, 'ok', 8000);
      setRev({ code: nextRevisionCode([...issues.map((x) => x.code), code]), date: todayISO(), by: rev.by, description: '' });
      setPick(new Set());
    } catch (e) { toast(`Issue failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };
  const F = (label, k, rest) => <label class="field"><span>{label}</span><input value={rev[k]} onInput={(e) => setRev({ ...rev, [k]: e.currentTarget.value })} {...rest} /></label>;
  const nNew = drawable.filter(isNew).length;
  return (
    <>
      <h2>Issue loop sheets</h2>
      <div class="card">
        <div class="row wrap" role="radiogroup" aria-label="Loops to issue">
          {[['new', `New or changed (${nNew})`], ['all', `All (${drawable.length})`], ['pick', 'Choose loops']].map(([id, label]) => <label class="row small"><input type="radio" name="loop-mode" checked={mode === id} onChange={() => setMode(id)} data-testid={`mode-${id}`} /> {label}</label>)}
        </div>
        {mode === 'pick' && <div class="row wrap small loop-choice">{drawable.map((l) => <label class="row"><input type="checkbox" checked={pick.has(l.row.id)} onChange={() => { const n = new Set(pick); if (n.has(l.row.id)) n.delete(l.row.id); else n.add(l.row.id); setPick(n); }} aria-label={`Issue ${l.row.tag}`} /> {l.row.tag} <span class="muted">{issueText(l)}</span></label>)}</div>}
        <div class="grid4">
          {F('Revision', 'code', { 'data-testid': 'lrev-code' })}
          {F('Date', 'date', { type: 'date' })}
          {F('By', 'by', { 'data-testid': 'lrev-by' })}
          {F('Description', 'description', { 'data-testid': 'lrev-desc' })}
          <label class="field"><span>Drawing number</span><TextInput value={panel.loopDocNumber} placeholder={docNo} onCommit={(v) => updatePanel(panel.id, (pn) => { pn.loopDocNumber = v.trim(); })} aria-label="Loop drawing number" /></label>
        </div>
        <p class="small muted">{chosen.length} loop(s) on {size} landscape, one per sheet, with the loop index, junction box terminal plans and field cables. Issued by {partyOf(project)?.name || '(no profile)'} (change in Project). Each loop sheet shows only its own revisions.</p>
        {blockers.length > 0 && <div class="errorbox small" data-testid="loop-blockers"><b>Cannot issue yet</b><ul>{blockers.slice(0, 10).map((b) => <li>{b}</li>)}{blockers.length > 10 && <li>… and {blockers.length - 10} more</li>}</ul></div>}
        {warn.length > 0 && <div class="warnbox small"><b>Warnings</b><ul>{warn.slice(0, 8).map((b) => <li>{b}</li>)}{warn.length > 8 && <li>… and {warn.length - 8} more</li>}</ul></div>}
        <div class="row wrap">
          <button disabled={!!busy || !chosen.length} onClick={doPreview} data-testid="loop-preview">Preview PDF</button>
          <button class="primary" disabled={!!busy || blockers.length > 0} onClick={issue} data-testid="loop-issue">Issue loop sheets (PDF)</button>
          {busy && <span class="busy">{busy}</span>}
        </div>
      </div>
      {issues.length > 0 && <div class="card"><h4>Issued revisions</h4><div class="table-wrap"><table class="small" data-testid="loop-issued"><thead><tr><th>Rev</th><th>Date</th><th>By</th><th>Description</th><th>Loops</th></tr></thead><tbody>{[...issues].reverse().map((x) => <tr><td><b>{x.code}</b></td><td>{x.date}</td><td>{x.by}</td><td>{x.description}</td><td>{x.rowIds.map((id) => project.ioPoints.find((r) => r.id === id)?.tag || '(deleted)').join(', ')}</td></tr>)}</tbody></table></div></div>}
      {preview && <Preview data={preview} title={`${docNo} preview`} onClose={() => setPreview(null)} />}
    </>
  );
}
