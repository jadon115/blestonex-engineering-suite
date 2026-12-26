// Issue: redline PDF and as-built reissue from the same marks.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { app, useApp, commit, getFile, putFile, toast } from './state.js';
import { buildIssuePdf, projectAtRevision, sheetLabel } from '../export/issue.js';
import { issueBlockers, nextRevisionCode, todayISO, fileName, newId, formatDate } from '../core/model.js';
import { downloadBytes } from '../storage/besfile.js';
import { pdfjs } from '../pdf/pdf.js';
import { Modal, confirmBox } from './common.jsx';

const KIND = {
  redline: { name: 'Redline', file: 'REDLINE' },
  asbuilt: { name: 'As-built', file: 'AS-BUILT' },
  corrected: { name: 'Corrected drawing', file: 'CORRECTED' },
};
const docNameFor = (project, sheetId) => project.sets.find((s) => s.id === project.sheets.find((x) => x.id === sheetId)?.setId)?.docNumber || project.meta.number || 'drawing';
const outName = (project, sheetIds, code, kind) => fileName(project.settings.fileNamePattern, { doc: docNameFor(project, sheetIds[0]), rev: code, kind: KIND[kind].file });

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
    setBusy(`Building ${KIND[kind].name.toLowerCase()} preview…`);
    try { setPreview({ kind, bytes: await build(kind) }); } catch (e) { toast(`Preview failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };

  const issueRedline = async () => {
    setBusy('Building redline PDF…');
    try {
      const bytes = await build('redline');
      const name = outName(project, ids, rev.code, 'redline');
      downloadBytes(bytes, name, 'application/pdf');
      toast(`Redline PDF saved as ${name}`, 'ok');
    } catch (e) { toast(`Redline failed: ${e.message}`, 'error', 0); } finally { setBusy(''); }
  };

  const issueAsBuilt = async () => {
    const kinds = ['asbuilt', 'redline', ...(project.settings.correctedCopy ? ['corrected'] : [])];
    const ok = await confirmBox({ title: `Issue revision ${rev.code}`, message: `This builds the redline and the as-built PDFs${kinds.includes('corrected') ? ', plus the corrected drawing without the side panel,' : ''} for ${ids.length} sheet(s) and locks revision ${rev.code}.\nIssued changes can no longer be edited; later corrections go in a new revision.`, okLabel: `Issue revision ${rev.code}` });
    if (!ok) return;
    setBusy('Building as-built and redline PDFs…');
    try {
      const r = revision();
      const outs = [];
      for (const kind of kinds) {
        const bytes = await buildIssuePdf({ project: app.project, sheetIds: ids, kind, revision: r, assets: await issueAssets() });
        outs.push({ kind, bytes, name: outName(project, ids, r.code, kind), fileId: (await putFile(bytes)).id });
      }
      commit((p) => {
        const revId = newId('rev');
        p.revisions.push({ id: revId, code: r.code, date: r.date, by: r.by, description: r.description, sheetIds: ids, sheetDescriptions: r.sheetDescriptions, issuedAt: new Date().toISOString(), outputs: outs.map(({ fileId, name, kind }) => ({ fileId, name, kind })) });
        for (const c of p.changes) if (ids.includes(c.sheetId) && !c.revisionId) { c.revisionId = revId; c.status = 'incorporated'; }
        for (const o of outs) addOutputFile(p, o);
      });
      outs.forEach((o, i) => setTimeout(() => downloadBytes(o.bytes, o.name, 'application/pdf'), i * 400));
      toast(`Revision ${r.code} issued: ${outs.map((o) => o.name).join(', ')}. Save the project file (Ctrl+S) to keep a copy.`, 'ok', 9000);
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
            <label class="field"><span><input type="checkbox" checked={!!project.settings.correctedCopy} onChange={(e) => commit((p) => { p.settings.correctedCopy = e.currentTarget.checked; })} /> Also save the corrected drawing alone (no side panel)</span></label>
          </div>
        </section>
      </div>

      {blockers.length > 0 && <div class="errorbox"><b>Fix before issue:</b><ul>{blockers.map((b) => <li>{b}</li>)}</ul></div>}
      {warnings.length > 0 && <div class="warnbox"><b>Check:</b><ul>{warnings.map((b) => <li>{b}</li>)}</ul></div>}

      <div class="row actions">
        <button disabled={!!busy || !ids.length} onClick={() => doPreview('redline')}>Preview redline</button>
        <button disabled={!!busy || !ids.length} onClick={() => doPreview('asbuilt')}>Preview as-built</button>
        <button disabled={!!busy || !ids.length} onClick={() => doPreview('corrected')} title="The corrected drawing alone: full size, no side panel, triangles or clouds">Preview corrected drawing</button>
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

function addOutputFile(p, o) {
  if (!p.files.some((x) => x.id === o.fileId)) p.files.push({ id: o.fileId, name: o.name, mime: 'application/pdf', size: o.bytes.length, kind: 'output' });
}

/** Makes the corrected drawing for a revision issued without one, and keeps it with that revision. */
async function makeCorrected(rev) {
  const project = app.project;
  const bytes = await buildIssuePdf({ project: projectAtRevision(project, rev.id), sheetIds: rev.sheetIds, kind: 'corrected', revision: rev, assets: await issueAssets() });
  const o = { kind: 'corrected', bytes, name: outName(project, rev.sheetIds, rev.code, 'corrected'), fileId: (await putFile(bytes)).id };
  commit((p) => {
    const r = p.revisions.find((x) => x.id === rev.id);
    r.outputs = [...(r.outputs || []), { fileId: o.fileId, name: o.name, kind: o.kind }];
    addOutputFile(p, o);
  });
  downloadBytes(bytes, o.name, 'application/pdf');
}

function History({ project }) {
  const [making, setMaking] = useState(null);
  const make = async (r) => {
    setMaking(r.id);
    try { await makeCorrected(r); } catch (e) { toast(`Corrected drawing failed: ${e.message}`, 'error', 0); } finally { setMaking(null); }
  };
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
              <td class="row">{(r.outputs || []).map((o) => <button class="small" onClick={async () => { try { downloadBytes(await getFile(o.fileId), o.name, 'application/pdf'); } catch (e) { toast(e.message, 'error'); } }}>{KIND[o.kind]?.name || 'Redline'} PDF</button>)}
                {!(r.outputs || []).some((o) => o.kind === 'corrected') && <button class="small" disabled={!!making} title="Make the corrected drawing alone: full size, no side panel" onClick={() => make(r)}>{making === r.id ? 'Making…' : 'Make corrected drawing PDF'}</button>}</td>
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
    <Modal title={title || `${KIND[data.kind]?.name || 'Redline'} preview`} wide onClose={onClose}
      actions={<><button disabled={n <= 1} onClick={() => setN(n - 1)}>◀</button><span>Page {n} of {doc?.numPages || '…'}</span><button disabled={!doc || n >= doc.numPages} onClick={() => setN(n + 1)}>▶</button><button onClick={onClose}>Close</button></>}>
      <canvas ref={canvas} class="preview-canvas" />
    </Modal>
  );
}
