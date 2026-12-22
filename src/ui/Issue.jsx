// Issue: redline PDF and as-built reissue from the same marks.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { app, useApp, commit, getFile, putFile, toast } from './state.js';
import { buildIssuePdf, sheetLabel } from '../export/issue.js';
import { issueBlockers, nextRevisionCode, todayISO, fileName, newId, formatDate } from '../core/model.js';
import { downloadBytes } from '../storage/besfile.js';
import { pdfjs } from '../pdf/pdf.js';
import { Modal, confirmBox } from './common.jsx';

const assetCache = {};
async function asset(name) {
  if (!assetCache[name]) {
    assetCache[name] = fetch(`${import.meta.env.BASE_URL}static/${name}`).then((r) => {
      if (!r.ok) throw new Error(`Missing app file ${name}. Reload BES while online once.`);
      return r.arrayBuffer();
    }).then((b) => new Uint8Array(b));
  }
  return assetCache[name];
}

export async function issueAssets() {
  return {
    regularFont: await asset('DejaVuSansCondensed.ttf'),
    boldFont: await asset('DejaVuSansCondensed-Bold.ttf'),
    builtin: (n) => asset(n),
    file: (id) => getFile(id),
  };
}

export function Issue() {
  const project = useApp((s) => s.project);
  const visible = project.sheets.filter((s) => !s.hidden);
  const pendingBySheet = useMemo(() => {
    const m = {};
    for (const c of project.changes) if (!c.revisionId) m[c.sheetId] = (m[c.sheetId] || 0) + 1;
    return m;
  }, [project.changes]);
  const [selected, setSelected] = useState(() => new Set(visible.filter((s) => pendingBySheet[s.id]).map((s) => s.id)));
  const prevCodes = [...project.sets.map((s) => s.originalRev).filter(Boolean), ...project.revisions.map((r) => r.code)];
  const [rev, setRev] = useState({ code: nextRevisionCode(prevCodes), date: todayISO(), by: project.meta.markedBy || '', description: '' });
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);

  const ids = visible.filter((s) => selected.has(s.id)).map((s) => s.id);
  const blockers = issueBlockers(project, ids);
  const warnings = [];
  if (!ids.length) blockers.push('Select at least one sheet');
  if (!rev.code.trim()) blockers.push('Revision code is empty');
  if (project.revisions.some((r) => r.code === rev.code.trim())) blockers.push(`Revision ${rev.code} was already issued; use a new code`);
  if (!rev.by.trim()) warnings.push('"By" is empty');
  for (const id of ids) {
    const s = project.sheets.find((x) => x.id === id);
    if (!s.page && !s.structure) warnings.push(`${sheetLabel(s)}: no structure or page number; set them in Sheets so locations read properly`);
    if (!pendingBySheet[id]) warnings.push(`${sheetLabel(s)}: no pending changes (it will be reissued with its existing revisions)`);
  }
  if (!project.meta.client) warnings.push('Project client ("Updated for") is empty; set it in Project');

  const sheetDescriptions = () => {
    const d = {};
    for (const id of ids) {
      const list = project.changes.filter((c) => c.sheetId === id && !c.revisionId).sort((a, b) => a.number - b.number).map((c) => c.description.trim().replace(/\.$/, ''));
      d[id] = list.length ? `As-built: ${list.join('; ')}.` : (rev.description || 'Reissued.');
    }
    return d;
  };
  const revision = () => ({ ...rev, code: rev.code.trim(), sheetDescriptions: sheetDescriptions(), description: rev.description || 'As-built update' });

  const build = async (kind) => buildIssuePdf({ project: app.project, sheetIds: ids, kind, revision: revision(), assets: await issueAssets() });

  const doPreview = async (kind) => {
    setBusy(`Building ${kind === 'asbuilt' ? 'as-built' : 'redline'} preview…`);
    try { setPreview({ kind, bytes: await build(kind) }); } catch (e) { toast(`Preview failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };

  const set0 = project.sets.find((s) => s.id === project.sheets.find((x) => x.id === ids[0])?.setId);
  const docName = set0?.docNumber || project.meta.number || 'drawing';

  const issueRedline = async () => {
    setBusy('Building redline PDF…');
    try {
      const bytes = await build('redline');
      const name = fileName(project.settings.fileNamePattern, { doc: docName, rev: rev.code, kind: 'REDLINE' });
      downloadBytes(bytes, name, 'application/pdf');
      toast(`Redline PDF saved as ${name}`, 'ok');
    } catch (e) { toast(`Redline failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };

  const issueAsBuilt = async () => {
    const ok = await confirmBox({ title: `Issue revision ${rev.code}`, message: `This builds the redline and the as-built PDFs for ${ids.length} sheet(s) and locks revision ${rev.code}.\nIssued changes can no longer be edited; later corrections go in a new revision.`, okLabel: `Issue revision ${rev.code}` });
    if (!ok) return;
    setBusy('Building as-built and redline PDFs…');
    try {
      const r = revision();
      const red = await buildIssuePdf({ project: app.project, sheetIds: ids, kind: 'redline', revision: r, assets: await issueAssets() });
      const asb = await buildIssuePdf({ project: app.project, sheetIds: ids, kind: 'asbuilt', revision: r, assets: await issueAssets() });
      const redName = fileName(project.settings.fileNamePattern, { doc: docName, rev: r.code, kind: 'REDLINE' });
      const asbName = fileName(project.settings.fileNamePattern, { doc: docName, rev: r.code, kind: 'AS-BUILT' });
      const f1 = await putFile(red), f2 = await putFile(asb);
      commit((p) => {
        const revId = newId('rev');
        p.revisions.push({ id: revId, code: r.code, date: r.date, by: r.by, description: r.description, sheetIds: ids, sheetDescriptions: r.sheetDescriptions, issuedAt: new Date().toISOString(), outputs: [{ fileId: f1.id, name: redName, kind: 'redline' }, { fileId: f2.id, name: asbName, kind: 'asbuilt' }] });
        for (const c of p.changes) if (ids.includes(c.sheetId) && !c.revisionId) { c.revisionId = revId; c.status = 'incorporated'; }
        for (const f of [{ id: f1.id, name: redName, size: red.length }, { id: f2.id, name: asbName, size: asb.length }]) {
          if (!p.files.some((x) => x.id === f.id)) p.files.push({ id: f.id, name: f.name, mime: 'application/pdf', size: f.size, kind: 'output' });
        }
      });
      downloadBytes(asb, asbName, 'application/pdf');
      setTimeout(() => downloadBytes(red, redName, 'application/pdf'), 400);
      toast(`Revision ${r.code} issued: ${asbName} and ${redName}. Save the project file (Ctrl+S) to keep a copy.`, 'ok', 9000);
      setRev({ code: nextRevisionCode([...prevCodes, r.code]), date: todayISO(), by: rev.by, description: '' });
    } catch (e) {
      toast(`Issue failed, nothing was locked: ${e.message}`, 'error', 0);
    } finally { setBusy(''); }
  };

  return (
    <div class="page issue">
      <h2>Issue</h2>
      <div class="issue-grid">
        <section class="card">
          <h3>Sheets</h3>
          <div class="row"><button class="small" onClick={() => setSelected(new Set(visible.filter((s) => pendingBySheet[s.id]).map((s) => s.id)))}>Sheets with changes</button><button class="small" onClick={() => setSelected(new Set(visible.map((s) => s.id)))}>All</button><button class="small" onClick={() => setSelected(new Set())}>None</button></div>
          <div class="sheet-pick">
            {visible.map((s) => (
              <label class="pick"><input type="checkbox" checked={selected.has(s.id)} onChange={(e) => { const n = new Set(selected); e.currentTarget.checked ? n.add(s.id) : n.delete(s.id); setSelected(n); }} />
                <span>{sheetLabel(s)}</span><span class="muted small">{s.title}</span>{pendingBySheet[s.id] ? <span class="tag">{pendingBySheet[s.id]} change(s)</span> : null}
              </label>
            ))}
          </div>
        </section>
        <section class="card">
          <h3>Revision</h3>
          <div class="grid2">
            <label class="field"><span>Revision code</span><input value={rev.code} onInput={(e) => setRev({ ...rev, code: e.currentTarget.value })} /></label>
            <label class="field"><span>Date</span><input type="date" value={rev.date} onChange={(e) => setRev({ ...rev, date: e.currentTarget.value })} /></label>
            <label class="field"><span>By (initials)</span><input value={rev.by} onInput={(e) => setRev({ ...rev, by: e.currentTarget.value })} /></label>
            <label class="field"><span>Description (optional)</span><input value={rev.description} placeholder="As-built update" onInput={(e) => setRev({ ...rev, description: e.currentTarget.value })} /></label>
          </div>
          <p class="small muted">Each sheet's revision row is written from its own changes, for example "{Object.values(sheetDescriptions())[0] || 'As-built: …'}"</p>
          <h3>Output</h3>
          <div class="grid2">
            <label class="field"><span>Sheet size</span><select value={project.settings.outputSize} onChange={(e) => commit((p) => { p.settings.outputSize = e.currentTarget.value; })}><option value="original">Same as original</option><option value="A3">A3</option></select></label>
            <label class="field"><span>Delta shows</span><select value={project.settings.deltaLabel} onChange={(e) => commit((p) => { p.settings.deltaLabel = e.currentTarget.value; })}><option value="revision">Revision code</option><option value="change">Change number</option></select></label>
            <label class="field"><span><input type="checkbox" checked={project.settings.keepCloudsOnAsBuilt} onChange={(e) => commit((p) => { p.settings.keepCloudsOnAsBuilt = e.currentTarget.checked; })} /> Keep clouds on the as-built</span></label>
          </div>
        </section>
      </div>

      {blockers.length > 0 && <div class="errorbox"><b>Fix before issue:</b><ul>{blockers.map((b) => <li>{b}</li>)}</ul></div>}
      {warnings.length > 0 && <div class="warnbox"><b>Check:</b><ul>{warnings.map((b) => <li>{b}</li>)}</ul></div>}

      <div class="row actions">
        <button disabled={!!busy || !ids.length} onClick={() => doPreview('redline')}>Preview redline</button>
        <button disabled={!!busy || !ids.length} onClick={() => doPreview('asbuilt')}>Preview as-built</button>
        <span class="grow" />
        <button disabled={!!busy || blockers.length > 0} onClick={issueRedline} title="Download the redline PDF without locking anything">Download redline only</button>
        <button class="primary" disabled={!!busy || blockers.length > 0} onClick={issueAsBuilt}>Issue revision {rev.code || '…'}</button>
      </div>
      {busy && <div class="busy">{busy}</div>}

      <History project={project} />
      {preview && <Preview data={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function History({ project }) {
  if (!project.revisions.length) return null;
  return (
    <section class="card">
      <h3>Issued revisions</h3>
      <table class="register">
        <thead><tr><th>Rev</th><th>Date</th><th>By</th><th>Sheets</th><th>Files</th></tr></thead>
        <tbody>
          {project.revisions.slice().reverse().map((r) => (
            <tr>
              <td><b>{r.code}</b></td><td>{formatDate(r.date)}</td><td>{r.by}</td><td>{r.sheetIds.length}</td>
              <td class="row">{(r.outputs || []).map((o) => <button class="small" onClick={async () => { try { downloadBytes(await getFile(o.fileId), o.name, 'application/pdf'); } catch (e) { toast(e.message, 'error'); } }}>{o.kind === 'asbuilt' ? 'As-built PDF' : 'Redline PDF'}</button>)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function Preview({ data, onClose, title }) {
  const [doc, setDoc] = useState(null);
  const [n, setN] = useState(1);
  const canvas = useRef();
  useEffect(() => {
    const task = pdfjs.getDocument({ data: data.bytes.slice(0), isEvalSupported: false, enableScripting: false, verbosity: 0 });
    task.promise.then(setDoc).catch((e) => toast(e.message, 'error'));
    return () => { task.destroy(); };
  }, [data]);
  useEffect(() => {
    if (!doc) return;
    let task;
    (async () => {
      const page = await doc.getPage(n);
      const w = Math.min(window.innerWidth - 120, 1400);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (w / base.width) * Math.min(2, window.devicePixelRatio || 1) });
      const c = canvas.current;
      c.width = vp.width; c.height = vp.height;
      c.style.width = `${w}px`; c.style.height = `${(w / base.width) * base.height}px`;
      task = page.render({ canvasContext: c.getContext('2d'), canvas: c, viewport: vp });
      await task.promise;
    })().catch(() => {});
    return () => task?.cancel();
  }, [doc, n]);
  return (
    <Modal title={title || `${data.kind === 'asbuilt' ? 'As-built' : 'Redline'} preview`} wide onClose={onClose}
      actions={<><button disabled={n <= 1} onClick={() => setN(n - 1)}>◀</button><span>Page {n} of {doc?.numPages || '…'}</span><button disabled={!doc || n >= doc.numPages} onClick={() => setN(n + 1)}>▶</button><button onClick={onClose}>Close</button></>}>
      <canvas ref={canvas} class="preview-canvas" />
    </Modal>
  );
}
