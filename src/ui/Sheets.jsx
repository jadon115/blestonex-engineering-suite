// Sheets: import drawings, describe each drawing set, read title blocks, prepare pages.
import { useEffect, useRef, useState } from 'preact/hooks';
import { app, useApp, commit, getFile, putFile, setUi, navigate, toast } from './state.js';
import { importFiles, applyTemplate, addBlankSheet, PAPER, paperName } from './importer.js';
import { loadPdf, analysePage, renderRegion } from '../pdf/pdf.js';
import { readFields, FIELD_LABELS } from '../core/titleblock.js';
import { normRect, homography, warpPixels } from '../core/geometry.js';
import { Modal, TextInput, confirmBox } from './common.jsx';
import { pickFiles } from '../storage/besfile.js';
import { sheetLabel } from '../export/issue.js';

export function Sheets() {
  const project = useApp((s) => s.project);
  const [busy, setBusy] = useState('');
  const [tplSet, setTplSet] = useState(null);
  const [straighten, setStraighten] = useState(null);
  const [over, setOver] = useState(false);

  const doImport = async (files) => {
    if (!files.length) return;
    setBusy('Importing…');
    try { await importFiles(files, (m) => setBusy(m)); } finally { setBusy(''); }
  };

  return (
    <div class="page sheets"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); doImport([...e.dataTransfer.files]); }}>
      <div class={`dropzone ${over ? 'over' : ''}`}>
        <div>
          <b>Import the client's drawings</b>
          <p class="small muted">PDF (vector from CAD or scanned), JPG or PNG photos. Drag files here or use the button. Each PDF page becomes a sheet.</p>
        </div>
        <div class="row">
          <button class="primary" disabled={!!busy} onClick={async () => doImport(await pickFiles({ accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/*', multiple: true }))}>Import drawings…</button>
          <button disabled={!!busy} onClick={() => addBlankSheet('A3', true)} title="A new page that did not exist before, on the issuing party's title block">Add blank A3 sheet</button>
          <button disabled={!!busy} onClick={() => addBlankSheet('A4', true)}>Add blank A4 sheet</button>
        </div>
        {busy && <div class="busy">{busy}</div>}
      </div>

      {project.sets.map((set) => <SetCard set={set} project={project} onTemplate={() => setTplSet(set)} onStraighten={setStraighten} />)}
      {!project.sets.length && <p class="muted">No drawings yet.</p>}
      {tplSet && <TemplateEditor set={tplSet} onClose={() => setTplSet(null)} />}
      {straighten && <Straighten sheet={straighten} onClose={() => setStraighten(null)} />}
    </div>
  );
}

function SetCard({ set, project, onTemplate, onStraighten }) {
  const sheets = project.sheets.filter((s) => s.setId === set.id);
  const file = project.files.find((f) => f.id === set.fileId);
  const upd = (k) => (v) => commit((p) => { p.sets.find((s) => s.id === set.id)[k] = v; });
  const updSheet = (id, patch) => commit((p) => Object.assign(p.sheets.find((s) => s.id === id), patch));
  const hasChanges = project.changes.some((c) => sheets.some((s) => s.id === c.sheetId));
  const remove = async () => {
    if (hasChanges) { toast('This drawing has changes marked on it. Delete those changes first.', 'warn'); return; }
    if (!(await confirmBox({ title: 'Remove drawing', message: `Remove "${set.name}" and its ${sheets.length} sheet(s) from the project?`, okLabel: 'Remove', danger: true }))) return;
    commit((p) => {
      const ids = new Set(sheets.map((s) => s.id));
      p.sheets = p.sheets.filter((s) => !ids.has(s.id));
      p.marks = p.marks.filter((m) => !ids.has(m.sheetId));
      p.sets = p.sets.filter((s) => s.id !== set.id);
      if (set.fileId && !p.sets.some((s) => s.fileId === set.fileId)) p.files = p.files.filter((f) => f.id !== set.fileId);
    });
  };
  const sizes = [...new Set(sheets.map((s) => `${Math.round(s.widthPt * 25.4 / 72)} × ${Math.round(s.heightPt * 25.4 / 72)} mm${paperName(s.widthPt, s.heightPt) ? ` (${paperName(s.widthPt, s.heightPt)})` : ''}`))];
  return (
    <section class="card setcard">
      <div class="set-head">
        <h3><TextInput value={set.name} onCommit={upd('name')} aria-label="Drawing name" /></h3>
        <span class="muted small">{file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} MB · ` : ''}{sheets.length} sheet(s) · {sizes.join(', ')}</span>
        <span class="grow" />
        {file?.kind === 'pdf' && <button onClick={onTemplate}>{set.template ? 'Edit title-block template' : 'Set up title-block template'}</button>}
        <button class="danger ghost" onClick={remove}>Remove</button>
      </div>
      <div class="grid4">
        <label class="field"><span>Drawing number</span><TextInput value={set.docNumber} onCommit={upd('docNumber')} /></label>
        <label class="field"><span>Original by (maker)</span><TextInput value={set.originalBy} onCommit={upd('originalBy')} placeholder="e.g. the vendor who drew it" /></label>
        <label class="field"><span>Original revision</span><TextInput value={set.originalRev} onCommit={upd('originalRev')} placeholder="e.g. A" /></label>
        <label class="field"><span>Original revision date</span><input type="date" value={set.originalRevDate} onChange={(e) => upd('originalRevDate')(e.currentTarget.value)} /></label>
      </div>
      <div class="table-wrap">
        <table class="sheet-table">
          <thead><tr><th>PDF page</th><th>Structure</th><th>Page</th><th>Title</th><th>Type</th><th title="How the title block appears on the as-built">Title block on as-built</th><th>Hide</th><th /></tr></thead>
          <tbody>
            {sheets.map((s) => (
              <tr class={s.hidden ? 'hidden-row' : ''}>
                <td>{s.kind === 'blank' ? 'new' : s.pageIndex + 1}</td>
                <td><TextInput value={s.structure} onCommit={(v) => updSheet(s.id, { structure: v.replace(/\s+/g, '') })} placeholder="=…" /></td>
                <td><TextInput value={s.page} onCommit={(v) => updSheet(s.id, { page: v })} class="narrow" /></td>
                <td><TextInput value={s.title} onCommit={(v) => updSheet(s.id, { title: v })} /></td>
                <td class="small">{s.kind === 'vector' ? 'Vector' : s.kind === 'blank' ? 'Blank' : 'Scan/photo'}</td>
                <td>
                  <select value={s.kind === 'blank' ? 'new' : s.pageMode} disabled={s.kind === 'blank'} onChange={(e) => updSheet(s.id, { pageMode: e.currentTarget.value })}>
                    <option value="keep">Keep original</option>
                    <option value="rebrand" disabled={!set.template?.fields?.titleBlock}>Re-brand page</option>
                    <option value="new">New drawing</option>
                  </select>
                </td>
                <td><input type="checkbox" checked={s.hidden} onChange={(e) => updSheet(s.id, { hidden: e.currentTarget.checked })} aria-label="Hide sheet" /></td>
                <td class="row">
                  {s.kind === 'raster' && file?.kind === 'image' && <button class="small" onClick={() => onStraighten(s)}>Straighten</button>}
                  <button class="small" onClick={() => { setUi({ sheetId: s.id, selection: [], draft: null }); navigate({ tab: 'markup' }); }}>Mark up</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!set.template && file?.kind === 'pdf' && sheets.length > 1 && <p class="hint">Tip: set up the title-block template once, and BES reads the structure, page and title of all {sheets.length} pages.</p>}
      {sheets.some((s) => s.pageMode === 'rebrand') && !set.template?.fields?.titleBlock && <p class="warn">Re-brand needs the "Whole title block" area in the template.</p>}
    </section>
  );
}

// ---------- title-block template editor ----------

const TPL_KEYS = ['docNumber', 'structure', 'page', 'title', 'titleBlock'];
const TPL_COLORS = { docNumber: '#0a7', structure: '#06c', page: '#c60', title: '#a0a', titleBlock: '#999' };

function TemplateEditor({ set, onClose }) {
  const project = app.project;
  const sheets = project.sheets.filter((s) => s.setId === set.id);
  const [idx, setIdx] = useState(0);
  const sheet = sheets[idx];
  const [fields, setFields] = useState(structuredClone(set.template?.fields || {}));
  const [key, setKey] = useState('docNumber');
  const [items, setItems] = useState([]);
  const [drag, setDrag] = useState(null);
  const canvas = useRef();
  const box = useRef();
  const [scale, setScale] = useState(1);
  const [zoomTb, setZoomTb] = useState(false);
  // visible region of the sheet: whole page, or the bottom strip where title blocks usually are
  const region = zoomTb
    ? { x: 0, y: sheet.heightPt * 0.75, w: sheet.widthPt, h: sheet.heightPt * 0.25 }
    : { x: 0, y: 0, w: sheet.widthPt, h: sheet.heightPt };

  useEffect(() => {
    let off = false;
    const ac = new AbortController();
    (async () => {
      const doc = await loadPdf(set.fileId, await getFile(set.fileId));
      const a = await analysePage(doc, sheet.pageIndex);
      if (off) return;
      setItems(a.items);
      // fit the region inside the dialog both ways, so nothing needs scrolling
      const maxW = Math.min(1400, window.innerWidth - 120);
      const maxH = Math.max(200, window.innerHeight - 330);
      const sc = Math.min(maxW / region.w, maxH / region.h);
      setScale(sc);
      await renderRegion(doc, sheet.pageIndex, canvas.current, sc * Math.min(2, window.devicePixelRatio || 1), region, ac.signal);
      if (off) return;
      canvas.current.style.width = `${region.w * sc}px`;
      canvas.current.style.height = `${region.h * sc}px`;
    })().catch((e) => { if (!off && e?.name !== 'RenderingCancelledException') toast(e.message, 'error'); });
    return () => { off = true; ac.abort(); };
  }, [idx, zoomTb]);

  const pt = (e) => { const r = box.current.getBoundingClientRect(); return { x: region.x + (e.clientX - r.left) / scale, y: region.y + (e.clientY - r.top) / scale }; };
  const preview = readFields(items, { fields });
  const save = async () => {
    commit((p) => { p.sets.find((s) => s.id === set.id).template = { fields }; });
    onClose();
    await applyTemplate(set.id);
  };
  return (
    <Modal title="Title-block template" wide onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button class="primary" onClick={save}>Save and read all {sheets.length} pages</button></>}>
      <p class="small">Pick a field, then drag a box around where it is printed in the title block. Do it once; BES applies it to every page of this drawing.</p>
      <div class="row wrap">
        {TPL_KEYS.map((k) => (
          <button class={`chip ${key === k ? 'on' : ''}`} style={{ borderColor: TPL_COLORS[k] }} onClick={() => setKey(k)}>
            {FIELD_LABELS[k]} {fields[k] ? '✓' : ''}
          </button>
        ))}
        <span class="grow" />
        <label class="small"><input type="checkbox" checked={zoomTb} onChange={(e) => setZoomTb(e.currentTarget.checked)} /> Zoom to title block</label>
        <label class="small">Sample page <select value={idx} onChange={(e) => setIdx(Number(e.currentTarget.value))}>{sheets.map((s, i) => <option value={i}>{i + 1}</option>)}</select></label>
      </div>
      <div class="tpl-box" ref={box}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = pt(e); setDrag({ a: p, b: p }); }}
        onPointerMove={(e) => drag && setDrag({ ...drag, b: pt(e) })}
        onPointerUp={() => { if (drag) { const r = normRect(drag.a, drag.b); if (r.w > 2 && r.h > 2) setFields({ ...fields, [key]: r }); setDrag(null); } }}>
        <canvas ref={canvas} />
        <svg class="tpl-overlay" width={region.w * scale} height={region.h * scale}>
          <g transform={`scale(${scale}) translate(${-region.x} ${-region.y})`}>
            {TPL_KEYS.filter((k) => fields[k]).map((k) => <rect x={fields[k].x} y={fields[k].y} width={fields[k].w} height={fields[k].h} fill={TPL_COLORS[k]} fill-opacity="0.15" stroke={TPL_COLORS[k]} stroke-width={1 / scale} />)}
            {drag && (() => { const r = normRect(drag.a, drag.b); return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={TPL_COLORS[key]} stroke-width={1.5 / scale} />; })()}
          </g>
        </svg>
      </div>
      <div class="tpl-preview">
        <b>Read on this page:</b> Drawing number: <code>{preview.docNumber || '–'}</code> · Structure: <code>{preview.structure || '–'}</code> · Page: <code>{preview.page || '–'}</code> · Title: <code>{preview.title || '–'}</code>
      </div>
    </Modal>
  );
}

// ---------- photo straightening ----------

function Straighten({ sheet, onClose }) {
  const [img, setImg] = useState(null);
  const [corners, setCorners] = useState(null);
  const [paper, setPaper] = useState('A3');
  const [dragI, setDragI] = useState(-1);
  const [busy, setBusy] = useState(false);
  const box = useRef();
  const W = Math.min(900, window.innerWidth - 120);

  useEffect(() => {
    let url;
    (async () => {
      const file = app.project.files.find((f) => f.id === sheet.fileId);
      const bytes = await getFile(sheet.fileId);
      url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
      const im = new Image();
      im.onload = () => {
        setImg(im);
        const iw = im.naturalWidth, ih = im.naturalHeight, m = 0.05;
        setCorners([{ x: iw * m, y: ih * m }, { x: iw * (1 - m), y: ih * m }, { x: iw * (1 - m), y: ih * (1 - m) }, { x: iw * m, y: ih * (1 - m) }]);
      };
      im.src = url;
    })();
    return () => url && URL.revokeObjectURL(url);
  }, []);

  if (!img || !corners) return <Modal title="Straighten photo" onClose={onClose}><p>Loading…</p></Modal>;
  const sc = W / img.naturalWidth;
  const H = img.naturalHeight * sc;
  const toImg = (e) => { const r = box.current.getBoundingClientRect(); return { x: Math.max(0, Math.min(img.naturalWidth, (e.clientX - r.left) / sc)), y: Math.max(0, Math.min(img.naturalHeight, (e.clientY - r.top) / sc)) }; };

  const run = async () => {
    setBusy(true);
    try {
      // work on a copy no larger than 3200 px to stay light on 8 GB laptops
      const k = Math.min(1, 3200 / Math.max(img.naturalWidth, img.naturalHeight));
      const sw = Math.round(img.naturalWidth * k), shh = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = sw; c.height = shh;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, sw, shh);
      const src = ctx.getImageData(0, 0, sw, shh);
      const quad = corners.map((p) => ({ x: p.x * k, y: p.y * k }));
      const topW = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y), leftH = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
      const landscape = topW >= leftH;
      const [L, S] = PAPER[paper];
      const aspect = landscape ? L / S : S / L;
      const outW = Math.round(Math.min(3200, Math.max(topW, leftH * aspect)));
      const outH = Math.round(outW / aspect);
      const dst = [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }];
      const Hinv = homography(dst, quad);
      await new Promise((r) => setTimeout(r, 30));
      const px = warpPixels(src, Hinv, outW, outH);
      const oc = document.createElement('canvas'); oc.width = outW; oc.height = outH;
      oc.getContext('2d').putImageData(new ImageData(px, outW, outH), 0, 0);
      const blob = await new Promise((r) => oc.toBlob(r, 'image/jpeg', 0.9));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const { id } = await putFile(bytes);
      commit((p) => {
        if (!p.files.some((f) => f.id === id)) p.files.push({ id, name: `straightened-${sheet.pageIndex + 1}.jpg`, mime: 'image/jpeg', size: bytes.length, kind: 'image' });
        const s = p.sheets.find((x) => x.id === sheet.id);
        s.sourceFileId = s.sourceFileId || s.fileId;
        s.fileId = id;
        s.widthPt = landscape ? L : S; s.heightPt = landscape ? S : L;
        s.pixel = { w: outW, h: outH };
        const set = p.sets.find((x) => x.id === s.setId);
        if (set && p.sheets.filter((x) => x.setId === set.id).length === 1) set.fileId = id;
      });
      if (app.project.marks.some((m) => m.sheetId === sheet.id)) toast('Marks already on this sheet keep their positions; check them after straightening.', 'warn');
      toast(`Photo straightened to ${paper} ${landscape ? 'landscape' : 'portrait'}.`, 'ok');
      onClose();
    } catch (e) {
      toast(`Straightening failed: ${e.message}`, 'error');
    } finally { setBusy(false); }
  };

  return (
    <Modal title="Straighten photo" wide onClose={onClose} actions={<><label class="small">Paper <select value={paper} onChange={(e) => setPaper(e.currentTarget.value)}>{Object.keys(PAPER).map((k) => <option value={k}>{k}</option>)}</select></label><button onClick={onClose}>Cancel</button><button class="primary" disabled={busy} onClick={run}>{busy ? 'Working…' : 'Straighten'}</button></>}>
      <p class="small">Drag the four corners onto the corners of the drawing's border. The orientation follows the photo.</p>
      <div class="straighten" ref={box} style={{ width: `${W}px`, height: `${H}px` }}
        onPointerMove={(e) => { if (dragI >= 0) { const c = [...corners]; c[dragI] = toImg(e); setCorners(c); } }}
        onPointerUp={() => setDragI(-1)}>
        <img src={img.src} style={{ width: `${W}px`, height: `${H}px` }} draggable={false} alt="" />
        <svg width={W} height={H}>
          <polygon points={corners.map((p) => `${p.x * sc},${p.y * sc}`).join(' ')} fill="rgba(0,102,51,0.12)" stroke="#006633" stroke-width="2" />
          {corners.map((p, i) => <circle cx={p.x * sc} cy={p.y * sc} r="9" class="handle" onPointerDown={(e) => { e.currentTarget.ownerSVGElement.parentElement.setPointerCapture(e.pointerId); setDragI(i); }} />)}
        </svg>
      </div>
    </Modal>
  );
}
