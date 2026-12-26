// Sheets preview, BOQ and issue for a panel. The screen draws the same primitives the PDF writer draws.
import { useMemo, useState } from 'preact/hooks';
import { app, commit, navigate, toast } from '../state.js';
import { TextInput } from '../common.jsx';
import { NumInput, Money } from '../library/bits.jsx';
import { usePanel, updatePanel, goStep, ItemSelect } from './Panel.jsx';
import { Problems } from './PanelAlloc.jsx';
import { buildPanelSheets, textWidth } from '../../panel/sheets.js';
import { buildPanelPdf, buildBoqPdf, boqTable } from '../../panel/pdf.js';
import { itemsToCopy, fingerprint } from '../../panel/derive.js';
import { snapshotItem } from '../../library/projectUse.js';
import { toCSV } from '../../library/tables.js';
import { formatNGN, isNum } from '../../library/pricing.js';
import { nextRevisionCode, todayISO, newId } from '../../core/model.js';
import { downloadBytes } from '../../storage/besfile.js';
import { issueAssets, Preview } from '../Issue.jsx';

export const sheetSizeOf = (project, panel) => panel.sheetSize || project.settings.sheetSize || 'A4';
export const partyOf = (project) => project.parties.find((p) => p.id === project.meta.issuingPartyId) || project.parties[0];

/** SVG of one generated sheet (mm units). */
export function SheetSvg({ sheet, party }) {
  const logoHref = party?.logo?.kind === 'builtin-pdf' ? `${import.meta.env.BASE_URL}static/blestonex-logo.svg` : null;
  return (
    <svg class="gen-sheet" viewBox={`0 0 ${sheet.W} ${sheet.H}`} data-testid="sheet-svg" data-kind={sheet.kind}>
      <rect x="0" y="0" width={sheet.W} height={sheet.H} fill="#fff" />
      {sheet.prims.map((p) => {
        if (p.type === 'path') return <path d={p.d} fill={p.fill || 'none'} stroke={p.stroke && p.stroke !== 'none' ? p.stroke : 'none'} stroke-width={p.width || 0} stroke-dasharray={p.dash ? p.dash.join(' ') : undefined} stroke-linecap="round" stroke-linejoin="round" />;
        if (p.type === 'text') {
          const est = textWidth(p.text, p.size);
          const fit = p.maxW && est > p.maxW ? { textLength: p.maxW, lengthAdjust: 'spacingAndGlyphs' } : {};
          return <text x={p.x} y={p.y} font-size={p.size} fill={p.color} text-anchor={p.anchor === 'middle' ? 'middle' : p.anchor === 'end' ? 'end' : 'start'} font-weight={p.bold ? 700 : 400} class="mk-text" transform={p.rot ? `rotate(${-p.rot} ${p.x} ${p.y})` : undefined} {...fit}>{p.text}</text>;
        }
        if (p.type === 'logo') return logoHref ? <image href={logoHref} x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="xMidYMid meet" /> : <text x={p.x + p.w / 2} y={p.y + p.h / 2} font-size="2" text-anchor="middle" fill="#999">logo</text>;
        return null;
      })}
    </svg>
  );
}

function revisionsFor(panel, pending) {
  const list = (panel.issues || []).map((i) => ({ code: i.code, date: i.date, by: i.by, description: i.description }));
  if (pending && !list.some((r) => r.code === pending.code)) list.push(pending);
  return list;
}

/** A panel by others has no schematics here. */
function ByOthers({ panel }) {
  return <div class="card" data-testid="by-others"><p><b>{panel.tag} is an existing panel by others</b>, so BES does not draw or issue its schematics.</p><button class="primary" onClick={() => navigate({ tab: 'loop', lstep: 'sheets' })}>Open its loop sheets</button></div>;
}

export function SheetsStep() {
  const { panel } = usePanel();
  return panel.byOthers ? <ByOthers panel={panel} /> : <SheetsView />;
}

export function PanelIssueStep() {
  const { panel } = usePanel();
  return panel.byOthers ? <ByOthers panel={panel} /> : <IssueView key={panel.id} />;
}

function SheetsView() {
  const { project, panel, d } = usePanel();
  const size = sheetSizeOf(project, panel);
  const set = useMemo(() => buildPanelSheets(project, d, { size, std: project.settings.symbolStandard, party: partyOf(project), revisions: revisionsFor(panel) }), [d, size, project.settings.symbolStandard, project.parties, project.meta]);
  const [n, setN] = useState(0);
  const i = Math.min(n, set.sheets.length - 1);
  const sheet = set.sheets[i];
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">Sheets <span class="small muted">{set.sheets.length} sheet(s), {set.perSheet} loops per schematic sheet</span></h2>
        <label class="row small">Sheet size
          <select value={panel.sheetSize || ''} onChange={(e) => updatePanel(panel.id, (pn) => { pn.sheetSize = e.currentTarget.value; })} data-testid="sheet-size" aria-label="Sheet size">
            <option value="">Project default ({project.settings.sheetSize || 'A4'})</option><option value="A4">A4 landscape</option><option value="A3">A3 landscape</option>
          </select></label>
        <label class="row small">Project default
          <select value={project.settings.sheetSize || 'A4'} onChange={(e) => commit((p) => { p.settings.sheetSize = e.currentTarget.value; })} aria-label="Project default sheet size"><option>A4</option><option>A3</option></select></label>
      </div>
      <Problems d={d} max={6} />
      <div class="row wrap sheet-nav">
        <button disabled={i <= 0} onClick={() => setN(i - 1)} aria-label="Previous sheet">◀</button>
        <select value={i} onChange={(e) => setN(Number(e.currentTarget.value))} aria-label="Sheet" data-testid="sheet-pick">
          {set.sheets.map((s, k) => <option value={k}>{s.number}. {s.title}</option>)}
        </select>
        <button disabled={i >= set.sheets.length - 1} onClick={() => setN(i + 1)} aria-label="Next sheet">▶</button>
        <span class="grow" />
        <button class="primary" onClick={() => goStep('pissue')}>Next: issue →</button>
      </div>
      <div class="sheet-view">{sheet && <SheetSvg sheet={sheet} party={partyOf(project)} />}</div>
    </>
  );
}

export function BoqStep() {
  const { project, panel, lib, d } = usePanel();
  const docNo = panel.docNumber || [project.meta.number, panel.tag.replace(/^\+/, ''), 'E'].filter(Boolean).join('-');
  return <BoqView project={project} assembly={panel} lib={lib} boq={d.boq} docNo={docNo} lastIssue={panel.issues?.at(-1)} hint="Lines come from what is placed: typical parts, the terminal block chosen for the panel (with its accessories), receivers, the enclosure and cables by length. Prices are the project's own copies, so a later library change never moves an issued BOQ. The BOQ is a separate PDF: drawings never show prices." />;
}

/**
 * Priced BOQ of a panel or board, with its manual lines and exports. The Advisor shows its estimate here too:
 * edit(fn) changes the owner of the manual lines, onCopy copies prices its own way, pdfButton false = it has its own PDF.
 */
export function BoqView({ project, assembly, lib, boq, docNo, lastIssue, hint, edit = (fn) => updatePanel(assembly.id, fn), onCopy, pdfButton = true }) {
  const toCopy = itemsToCopy(boq);
  const copy = () => {
    if (onCopy) onCopy(toCopy);
    else commit((p) => { for (const id of toCopy) { const it = lib?.items.get(id); if (it && !p.catalogue.some((c) => c.id === id)) p.catalogue.push(snapshotItem(it, lib)); } });
    toast(`Copied ${toCopy.length} price(s) into the project`, 'ok');
  };
  const setM = (id, fn) => edit((pn) => { const m = (pn.manualLines || []).find((x) => x.id === id); if (m) fn(m); });
  const addManual = () => edit((pn) => { pn.manualLines = [...(pn.manualLines || []), { id: newId('ml'), itemId: '', description: '', qty: 1, unit: 'each', price: null, reason: '' }]; });
  const csv = () => {
    const rows = [['#', 'Part', 'Description', 'Qty', 'Unit', 'Unit price NGN', 'Amount NGN', 'Used by'], ...boq.lines.map((l, i) => [i + 1, [l.manufacturer, l.partNumber].filter(Boolean).join(' '), l.description, l.qty, l.unit, isNum(l.unitPrice) ? l.unitPrice : '', isNum(l.ext) ? l.ext : '', l.sources.join(', ')]), ['', '', 'TOTAL', '', '', '', boq.total, boq.unpriced ? `${boq.unpriced} line(s) without price not included` : '']];
    downloadBytes(new TextEncoder().encode(toCSV(rows)), `${docNo}_BOQ.csv`, 'text/csv');
  };
  const pdf = async () => {
    try {
      const bytes = await buildBoqPdf({ project, panel: assembly, boq, party: partyOf(project), assets: await issueAssets(), docNumber: docNo, revision: lastIssue || { code: '-', date: todayISO() } });
      downloadBytes(bytes, `${docNo}_BOQ.pdf`, 'application/pdf');
    } catch (e) { toast(`BOQ PDF failed: ${e.message}`, 'error', 0); }
  };
  return (
    <>
      <div class="row wrap">
        <h2 class="grow">BOQ <span class="small muted">{boq.lines.length} line(s)</span></h2>
        {toCopy.length > 0 && <button onClick={copy} data-testid="boq-copy">Copy {toCopy.length} price(s) into the project</button>}
        <button onClick={() => navigate({ tab: 'project' })} title="Project tab: check the library for newer prices">Newer library prices?</button>
        <button onClick={csv} data-testid="boq-csv">Export CSV</button>
        {pdfButton && <button class="primary" onClick={pdf} data-testid="boq-pdf">Export PDF</button>}
      </div>
      <p class="hint">{hint}</p>
      {boq.warnings.length > 0 && <div class="warnbox small"><ul>{boq.warnings.map((w) => <li>{w}</li>)}</ul></div>}
      <div class="table-wrap">
        <table class="rowtable boq" data-testid="boq-table">
          <thead><tr><th>#</th><th>Part</th><th>Description</th><th class="num">Qty</th><th>Unit</th><th class="num">Unit price</th><th class="num">Amount</th><th>Used by</th></tr></thead>
          <tbody>{boq.lines.map((l, i) => (
            <tr class={l.unresolved || !isNum(l.ext) ? 'unpriced' : ''}>
              <td>{i + 1}</td><td class="nowrap">{l.manufacturer} {l.partNumber}</td><td>{l.description}{l.live ? <span class="tag changed">not copied</span> : null}</td>
              <td class="num">{l.qty}</td><td>{l.unit}</td><td class="num"><Money v={l.unitPrice} unpriced="no price" /></td><td class="num"><Money v={l.ext} unpriced="" /></td>
              <td class="small muted">{l.sources.slice(0, 6).join(', ')}{l.sources.length > 6 ? ` +${l.sources.length - 6}` : ''}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr><td colSpan={6} class="num"><b>Total (NGN){boq.unpriced ? `, ${boq.unpriced} line(s) without price not included` : ''}</b></td><td class="num" data-testid="boq-total"><b>{formatNGN(boq.total)}</b></td><td /></tr></tfoot>
        </table>
      </div>
      <div class="card">
        <div class="row"><h3 class="grow">Manual lines</h3><button class="small" onClick={addManual} data-testid="boq-add-manual">Add line</button></div>
        <p class="hint">For anything that is not in the list above (cable ties, labels, labour). Each line needs a reason. A price typed here overrides the catalogue price.</p>
        <table class="rowtable"><thead><tr><th>Catalogue item</th><th>Description</th><th>Qty</th><th>Unit</th><th>Price NGN</th><th>Reason</th><th /></tr></thead>
          <tbody>{(assembly.manualLines || []).map((m) => (
            <tr>
              <td><ItemSelect lib={lib} project={project} value={m.itemId} onChange={(v) => { setM(m.id, (x) => { x.itemId = v; }); const it = lib?.items.get(v); if (it && !project.catalogue.some((c) => c.id === v)) commit((p) => { p.catalogue.push(snapshotItem(it, lib)); }); }} /></td>
              <td><TextInput value={m.description} onCommit={(v) => setM(m.id, (x) => { x.description = v; })} aria-label="Description" /></td>
              <td><NumInput class="narrow" value={m.qty} onCommit={(v) => setM(m.id, (x) => { x.qty = v ?? 0; })} aria-label="Quantity" /></td>
              <td><TextInput class="narrow" value={m.unit} onCommit={(v) => setM(m.id, (x) => { x.unit = v; })} aria-label="Unit" /></td>
              <td><NumInput value={m.price} onCommit={(v) => setM(m.id, (x) => { x.price = v; })} aria-label="Price" /></td>
              <td><TextInput value={m.reason} onCommit={(v) => setM(m.id, (x) => { x.reason = v; })} aria-label="Reason" /></td>
              <td><button class="icon small" onClick={() => edit((pn) => { pn.manualLines = pn.manualLines.filter((x) => x.id !== m.id); })} title="Remove">×</button></td>
            </tr>))}</tbody></table>
      </div>
    </>
  );
}

function IssueView() {
  const { project, panel, lib, d } = usePanel();
  const issues = panel.issues || [];
  const last = issues.at(-1);
  const fp = fingerprint(d);
  const [rev, setRev] = useState({ code: last ? nextRevisionCode(issues.map((x) => x.code)) : '0', date: todayISO(), by: project.meta.markedBy || '', description: last ? '' : 'First issue' });
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);
  const size = sheetSizeOf(project, panel);
  const docNo = panel.docNumber || [project.meta.number, panel.tag.replace(/^\+/, ''), 'E'].filter(Boolean).join('-');
  const blockers = [...d.errors];
  if (!rev.code.trim()) blockers.push('Revision code is empty');
  if (issues.some((x) => x.code === rev.code.trim())) blockers.push(`Revision ${rev.code} was already issued; use a new code`);
  if (!rev.description.trim()) blockers.push('Revision description is empty');
  const warn = [...d.warnings];
  if (!rev.by.trim()) warn.push('"By" is empty');
  const unchanged = last && last.fingerprint === fp;
  const build = async () => {
    const pending = { code: rev.code.trim(), date: rev.date, by: rev.by, description: rev.description };
    const set = buildPanelSheets(app.project, d, { size, std: project.settings.symbolStandard, party: partyOf(project), revisions: revisionsFor(panel, pending), currentRev: pending.code });
    return buildPanelPdf({ sheets: set.sheets, party: partyOf(project), assets: await issueAssets(), title: `${docNo} rev ${pending.code}` });
  };
  const doPreview = async () => { setBusy('Building preview…'); try { setPreview({ kind: 'panel', bytes: await build() }); } catch (e) { toast(`Preview failed: ${e.message}`, 'error', 0); } finally { setBusy(''); } };
  const issue = async () => {
    setBusy('Building drawings PDF…');
    try {
      // prices first: the BOQ issued with this revision uses the project's copies
      const toCopy = itemsToCopy(d.boq);
      if (toCopy.length) commit((p) => { for (const id of toCopy) { const it = lib?.items.get(id); if (it && !p.catalogue.some((c) => c.id === id)) p.catalogue.push(snapshotItem(it, lib)); } });
      const bytes = await build();
      downloadBytes(bytes, `${docNo}_${rev.code.trim()}_drawings.pdf`, 'application/pdf');
      commit((p) => { const pn = p.assemblies.find((a) => a.id === panel.id); pn.issues = [...(pn.issues || []), { code: rev.code.trim(), date: rev.date, by: rev.by, description: rev.description, fingerprint: fp, sheets: null, at: new Date().toISOString() }]; if (rev.by) p.meta.markedBy = rev.by; });
      toast(`Issued ${docNo} rev ${rev.code}. Save the project file (Ctrl+S) to keep the record.`, 'ok', 8000);
      setRev({ code: nextRevisionCode([...issues.map((x) => x.code), rev.code.trim()]), date: todayISO(), by: rev.by, description: '' });
    } catch (e) { toast(`Issue failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };
  return (
    <>
      <h2>Issue drawings</h2>
      {unchanged && <div class="warnbox small" data-testid="issue-unchanged">Nothing on the drawings changed since revision {last.code}. Issue again only if you mean to.</div>}
      {last && !unchanged && <p class="small">Changed since revision {last.code} ({last.date}).</p>}
      <div class="card">
        <div class="grid4">
          <label class="field"><span>Revision</span><input value={rev.code} onInput={(e) => setRev({ ...rev, code: e.currentTarget.value })} data-testid="prev-code" /></label>
          <label class="field"><span>Date</span><input type="date" value={rev.date} onInput={(e) => setRev({ ...rev, date: e.currentTarget.value })} /></label>
          <label class="field"><span>By</span><input value={rev.by} onInput={(e) => setRev({ ...rev, by: e.currentTarget.value })} data-testid="prev-by" /></label>
          <label class="field"><span>Description</span><input value={rev.description} onInput={(e) => setRev({ ...rev, description: e.currentTarget.value })} data-testid="prev-desc" /></label>
        </div>
        <p class="small muted">Drawing number {docNo}, {size} landscape, issued by {partyOf(project)?.name || '(no profile)'} (change in Project). An issued revision is recorded and cannot be issued twice; later changes go into the next revision.</p>
        {blockers.length > 0 && <div class="errorbox small" data-testid="issue-blockers"><b>Cannot issue yet</b><ul>{blockers.slice(0, 10).map((b) => <li>{b}</li>)}{blockers.length > 10 && <li>… and {blockers.length - 10} more</li>}</ul></div>}
        {warn.length > 0 && <div class="warnbox small"><b>Warnings</b><ul>{warn.slice(0, 8).map((b) => <li>{b}</li>)}</ul></div>}
        <div class="row wrap">
          <button disabled={!!busy} onClick={doPreview} data-testid="panel-preview">Preview PDF</button>
          <button class="primary" disabled={!!busy || blockers.length > 0} onClick={issue} data-testid="panel-issue">Issue drawings (PDF)</button>
          <button disabled={!!busy} onClick={() => goStep('boq')}>BOQ…</button>
          {busy && <span class="busy">{busy}</span>}
        </div>
      </div>
      {issues.length > 0 && <div class="card"><h4>Issued revisions</h4><table class="small" data-testid="issued-list"><thead><tr><th>Rev</th><th>Date</th><th>By</th><th>Description</th></tr></thead><tbody>{[...issues].reverse().map((x) => <tr><td><b>{x.code}</b></td><td>{x.date}</td><td>{x.by}</td><td>{x.description}</td></tr>)}</tbody></table></div>}
      {preview && <Preview data={preview} title={`${docNo} preview`} onClose={() => setPreview(null)} />}
    </>
  );
}

