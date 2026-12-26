// SLD checks, sheets preview, BOQ and issue. The screen draws the same primitives the PDF writer draws.
import { useMemo, useState } from 'preact/hooks';
import { app, commit, setUi, toast } from '../state.js';
import { TextInput } from '../common.jsx';
import { SheetSvg, partyOf, BoqView } from '../panel/PanelOut.jsx';
import { itemsToCopy } from '../../panel/derive.js';
import { snapshotItem } from '../../library/projectUse.js';
import { buildSldSheets, sldDocNumber, sldSize, cableText } from '../../sld/sheets.js';
import { ratingText, isNum } from '../../sld/model.js';
import { buildPanelPdf } from '../../panel/pdf.js';
import { nextRevisionCode, todayISO } from '../../core/model.js';
import { downloadBytes } from '../../storage/besfile.js';
import { issueAssets, Preview } from '../Issue.jsx';
import { editSld, goSld, BoardPicker, NoBoard, Num, Findings, AcceptField } from './Sld.jsx';

const Messages = ({ d, max = 10 }) => (
  <>
    {!d.errors.length && !d.warnings.length && <div class="okbox small">No problems found.</div>}
    {d.errors.length > 0 && <div class="errorbox small" data-testid="sld-errors"><b>{d.errors.length} problem(s) block issuing</b><ul>{d.errors.slice(0, max).map((e) => <li>{e}</li>)}{d.errors.length > max && <li>… and {d.errors.length - max} more</li>}</ul></div>}
    {d.warnings.length > 0 && <div class="warnbox small" data-testid="sld-warnings"><b>{d.warnings.length} warning(s)</b><ul>{d.warnings.slice(0, max).map((e) => <li>{e}</li>)}{d.warnings.length > max && <li>… and {d.warnings.length - max} more</li>}</ul></div>}
  </>
);

export function ChecksStep({ d, showWork }) {
  if (!d.boards.length) return <NoBoard />;
  const setAccept = (id, v, kinds) => editSld((p) => { const f = p.feeders.find((x) => x.id === id); if (f) { f.accept = v; f.acceptFor = kinds; } });
  return (
    <>
      <h2>Checks</h2>
      <p class="hint">Click a number to see its working. A failed check blocks the issue until you change the entry or type why you accept it; that reason is printed. Not covered: how breakers trip in order (grading), arc flash, the voltage dip when a motor starts, and a full short-circuit study. The fault level here is an estimate at the transformer only.</p>
      <Messages d={d} />
      <div class="card"><h4>Sources</h4><div class="table-wrap"><table class="rowtable small" data-testid="check-sources">
        <thead><tr><th>Source</th><th>Feeds</th><th class="num">Rated</th><th class="num">Loading</th><th class="num">Fault level</th><th>Result</th></tr></thead>
        <tbody>{d.sources.map((x) => (
          <tr><td><b>{x.tag}</b></td><td>{x.board?.tag}</td><td class="num">{isNum(x.In) ? <Num v={x.In} unit="A" onClick={() => showWork(`Rated current of ${x.tag}`, x.work)} /> : ''}</td>
            <td class="num">{isNum(x.loading) ? <Num v={x.loading} digits={0} unit="%" bad={x.loading > 100} onClick={() => showWork(`Loading of ${x.tag}`, x.work)} /> : ''}</td>
            <td class="num">{isNum(x.faultKA) ? <Num v={x.faultKA} unit="kA" onClick={() => showWork(`Fault level at ${x.tag}, estimate`, x.faultWork)} /> : ''}</td>
            <td class="checks"><Findings list={x.findings} />{!x.findings.length && <span class="tag loop-ready">OK</span>}</td></tr>))}</tbody></table></div></div>
      {d.boards.map((n) => (
        <div class="card" data-testid="check-board" data-tag={n.tag}>
          <div class="row wrap"><h3 class="grow">{n.tag} <span class="small muted">{n.board.name}</span></h3>
            <span class="small">Running load <Num v={n.total.P} unit="kW" onClick={() => showWork(`Running load of ${n.tag}`, n.total.work)} /> <Num v={n.total.amps} unit="A" onClick={() => showWork(`Running load of ${n.tag}`, n.total.work)} /></span>
            <button class="small" onClick={() => { setUi({ boardId: n.board.id }); goSld('feeders'); }}>Edit feeder list</button></div>
          <div class="small"><Findings list={n.findings} /></div>
          {n.ways.length > 0 && <div class="table-wrap"><table class="rowtable small">
            <thead><tr><th>Way</th><th>Load</th><th class="num">Load current Ib</th><th>Ib ≤ In ≤ Iz</th><th>Cable</th><th class="num">Voltage drop</th><th>Result</th></tr></thead>
            <tbody>{n.ways.map((w) => {
              const spare = w.f.kind === 'spare', vd = w.vd ?? w.drop?.pct;
              const text = `${w.load?.missing.length || !w.load ? '?' : w.load.amps.toFixed(1)} ≤ ${ratingText(w.f.breaker) || '?'} ≤ ${isNum(w.iz) ? w.iz.toFixed(1) : 'not entered'}`;
              return (
                <tr data-tag={w.tag || 'spare'}><td><b>{spare ? 'Spare' : w.tag || `way ${w.no}`}</b></td><td>{w.f.description || w.child?.board.name}</td>
                  <td class="num">{!spare && <Num v={w.load.missing.length ? null : w.load.amps} unit="A" onClick={() => showWork(`Load current of ${w.tag}`, w.load.work)} />}</td>
                  <td>{!spare && <button class="worknum" onClick={() => showWork(`Breaker and cable of ${w.tag}`, w.protWork)} title="Show the working">{text}</button>}</td>
                  <td class="nowrap">{!spare && cableText(w.f.cable)}</td>
                  <td class="num">{!spare && <Num v={vd} digits={2} unit="%" bad={vd > w.limit} onClick={() => showWork(`Voltage drop of ${w.tag}`, w.dropWork)} />}</td>
                  <td class="checks"><Findings list={w.findings} />{!w.findings.length && !spare && <span class="tag loop-ready">OK</span>}<AcceptField findings={w.findings} owner={w.f} onAccept={(v, kinds) => setAccept(w.f.id, v, kinds)} /></td></tr>
              );
            })}</tbody></table></div>}
        </div>
      ))}
      <div class="row"><span class="grow" /><button class="primary" onClick={() => goSld('sheets')}>Next: sheets →</button></div>
    </>
  );
}

export function SldSheetsStep({ project, sld, d }) {
  const party = partyOf(project);
  const set = useMemo(() => buildSldSheets(project, d, { std: project.settings.symbolStandard, party }), [project, d, party]);
  const [at, setAt] = useState(0);
  const i = Math.min(at, set.sheets.length - 1), sheet = set.sheets[i];
  if (!d.boards.length) return <NoBoard />;
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">Sheets <span class="small muted">{set.sheets.length} sheet(s)</span></h2>
        <label class="row small">Sheet size <select value={sldSize(project)} onChange={(e) => { const v = e.currentTarget.value; editSld((p, q) => { q.sheetSize = v; }); }} aria-label="Sheet size" data-testid="sld-size"><option value="A3">A3 landscape</option><option value="A4">A4 landscape</option></select></label>
      </div>
      <div class="row wrap sheet-nav">
        <button disabled={i <= 0} onClick={() => setAt(i - 1)} aria-label="Previous sheet">◀</button>
        <select value={i} onChange={(e) => setAt(Number(e.currentTarget.value))} aria-label="Sheet" data-testid="sld-pick">{set.sheets.map((s, k) => <option value={k}>{s.number}. {s.title}</option>)}</select>
        <button disabled={i >= set.sheets.length - 1} onClick={() => setAt(i + 1)} aria-label="Next sheet">▶</button>
        <span class="grow" />
        <button class="primary" onClick={() => goSld('sissue')}>Next: issue →</button>
      </div>
      {d.errors.length > 0 && <p class="small err">{d.errors.length} problem(s) block issuing: see <button class="small" onClick={() => goSld('checks')}>Checks</button></p>}
      <div class="sheet-view"><SheetSvg sheet={sheet} party={party} /></div>
    </>
  );
}

export function SldBoqStep({ project, sld, lib, d, node }) {
  const boq = useMemo(() => (node ? d.boq(node.board.id) : null), [d, node]);
  if (!node) return <NoBoard />;
  return (
    <>
      <BoardPicker d={d} node={node} />
      <BoqView key={node.board.id} project={project} assembly={node.board} lib={lib} boq={boq} docNo={`${sldDocNumber(project)}-${node.tag.replace(/^\+/, '')}`} lastIssue={sld.issues.at(-1)} hint="Lines come from this board: its sources, breakers, changeover, main switch, starters, and the cables that leave it or feed it from a source. Choose catalogue items under Details in the feeder list to get prices. A panel fed by this board is priced in Panel Designer. Prices are the project's own copies; drawings never show prices." />
    </>
  );
}

export function SldIssueStep({ project, sld, lib, d }) {
  const { issues } = sld, last = issues.at(-1), party = partyOf(project), std = project.settings.symbolStandard;
  const [rev, setRev] = useState({ code: last ? nextRevisionCode(issues.map((x) => x.code)) : '0', date: todayISO(), by: project.meta.markedBy || '', description: last ? '' : 'First issue' });
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);
  const now = useMemo(() => buildSldSheets(project, d, { std, party }), [project, d, party]);
  const docNo = now.docNumber, code = rev.code.trim();
  const blockers = [...d.errors];
  if (!code) blockers.push('Revision code is empty');
  if (issues.some((x) => x.code === code)) blockers.push(`Revision ${code} was already issued; use a new code`);
  if (!rev.date) blockers.push('Date is empty');
  if (!rev.description.trim()) blockers.push('Revision description is empty');
  const warn = [...d.warnings, ...(rev.by.trim() ? [] : ['"By" is empty'])];
  const unchanged = last && last.fingerprint === now.fingerprint;
  const pending = { code, date: rev.date, by: rev.by, description: rev.description.trim() };
  const build = async () => {
    const set = buildSldSheets(project, d, { std, party, pending });
    return buildPanelPdf({ sheets: set.sheets, party, assets: await issueAssets(), title: `${docNo} rev ${code}` });
  };
  const doPreview = async () => { setBusy('Building preview…'); try { setPreview({ kind: 'panel', bytes: await build() }); } catch (e) { toast(`Preview failed: ${e.message}`, 'error', 0); } finally { setBusy(''); } };
  const issue = async () => {
    setBusy('Building drawings PDF…');
    try {
      const bytes = await build();
      if (app.project !== project) throw new Error('the project changed while the PDF was being made; try again');
      const toCopy = new Set(d.boards.flatMap((n) => itemsToCopy(d.boq(n.board.id))));
      commit((p) => {
        // prices too: the BOQ of this revision uses the project's own copies
        for (const id of toCopy) { const it = lib?.items.get(id); if (it && !p.catalogue.some((c) => c.id === id)) p.catalogue.push(snapshotItem(it, lib)); }
        p.sld.issues.push({ ...pending, fingerprint: now.fingerprint, at: new Date().toISOString() });
        if (rev.by) p.meta.markedBy = rev.by;
      });
      downloadBytes(bytes, `${docNo}_${code}_SLD.pdf`, 'application/pdf');
      toast(`Issued ${docNo} rev ${code}. Save the project file (Ctrl+S) to keep the record.`, 'ok', 8000);
      setRev({ code: nextRevisionCode([...issues.map((x) => x.code), code]), date: todayISO(), by: rev.by, description: '' });
    } catch (e) { toast(`Issue failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };
  const F = (label, k, rest) => <label class="field"><span>{label}</span><input value={rev[k]} onInput={(e) => setRev({ ...rev, [k]: e.currentTarget.value })} {...rest} /></label>;
  return (
    <>
      <h2>Issue the single-line diagram</h2>
      {unchanged && <div class="warnbox small" data-testid="sld-unchanged">Nothing on the drawings changed since revision {last.code}. Issue again only if you mean to.</div>}
      {last && !unchanged && <p class="small" data-testid="sld-changed">Changed since revision {last.code} ({last.date}).</p>}
      <div class="card">
        <div class="grid4">
          {F('Revision', 'code', { 'data-testid': 'srev-code' })}
          {F('Date', 'date', { type: 'date' })}
          {F('By', 'by', { 'data-testid': 'srev-by' })}
          {F('Description', 'description', { 'data-testid': 'srev-desc' })}
          <label class="field"><span>Drawing number</span><TextInput value={sld.docNumber} placeholder={docNo} onCommit={(v) => editSld((p, q) => { q.docNumber = v.trim(); })} aria-label="SLD drawing number" /></label>
          <label class="field"><span>Title (empty = project name)</span><TextInput value={sld.title} onCommit={(v) => editSld((p, q) => { q.title = v.trim(); })} aria-label="SLD title" /></label>
        </div>
        <p class="small muted">{now.sheets.length} sheet(s), {sldSize(project)} landscape, issued by {party?.name || '(no profile)'} (change in Project). The revision table on the drawings lists every issued revision.</p>
        {blockers.length > 0 && <div class="errorbox small" data-testid="sld-blockers"><b>Cannot issue yet</b><ul>{blockers.slice(0, 10).map((b) => <li>{b}</li>)}{blockers.length > 10 && <li>… and {blockers.length - 10} more</li>}</ul></div>}
        {warn.length > 0 && <div class="warnbox small"><b>Warnings</b><ul>{warn.slice(0, 8).map((b) => <li>{b}</li>)}{warn.length > 8 && <li>… and {warn.length - 8} more</li>}</ul></div>}
        <div class="row wrap">
          <button disabled={!!busy || !d.boards.length} onClick={doPreview} data-testid="sld-preview">Preview PDF</button>
          <button class="primary" disabled={!!busy || blockers.length > 0} onClick={issue} data-testid="sld-issue">Issue drawings (PDF)</button>
          <button disabled={!!busy} onClick={() => goSld('boq')}>BOQ…</button>
          {busy && <span class="busy">{busy}</span>}
        </div>
      </div>
      {issues.length > 0 && <div class="card"><h4>Issued revisions</h4><table class="small" data-testid="sld-issued"><thead><tr><th>Rev</th><th>Date</th><th>By</th><th>Description</th></tr></thead><tbody>{[...issues].reverse().map((x) => <tr><td><b>{x.code}</b></td><td>{x.date}</td><td>{x.by}</td><td>{x.description}</td></tr>)}</tbody></table></div>}
      {preview && <Preview data={preview} title={`${docNo} preview`} onClose={() => setPreview(null)} />}
    </>
  );
}
