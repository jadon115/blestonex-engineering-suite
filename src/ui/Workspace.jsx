// Markup workspace: the sheet, the red layer, tools, snapping, and the change list.
import { useEffect, useMemo, useRef, useState, useCallback } from 'preact/hooks';
import { app, useApp, commit, setUi, undo, redo, getFile, toast } from './state.js';
import { loadPdf, analysePage, renderRegion } from '../pdf/pdf.js';
import { buildSnapIndex, snapPoint } from '../core/snap.js';
import { sheetPrimitives, markBBox, translateMark, markCentre, markHomePoints, strikeTextRects, DEFAULT_TEXT_SIZE } from '../core/marks.js';
import { TREATMENTS, newId, nextChangeNumber, locationOf, changeKind, todayISO, nextRevisionCode } from '../core/model.js';
import { normRect, rectContains, distToSegment, dist, ortho, rectsIntersect, bboxOfPoints } from '../core/geometry.js';
import { symbolsFor, SYMBOL_GROUPS, builtinSymbol } from '../library/symbols.js';
import { useLib, getStore } from './libstate.js';
import { SymbolIcon } from './library/bits.jsx';
import { Prims, askText, TextInput, confirmBox } from './common.jsx';
import { sheetLabel } from '../export/issue.js';

export const TOOLS = [
  { id: 'select', key: 'v', label: 'Select / move', icon: '➤' },
  { id: 'cloud', key: 'c', label: 'Revision cloud (starts a change)', icon: '☁' },
  { id: 'line', key: 'l', label: 'Line / polyline', icon: '╱' },
  { id: 'wire', key: 'w', label: 'New wire (with wire number)', icon: '⌇' },
  { id: 'symbol', key: 's', label: 'Symbol stamp', icon: '⊕' },
  { id: 'text', key: 't', label: 'Text', icon: 'T' },
  { id: 'dimension', key: 'd', label: 'Dimension', icon: '↔' },
  { id: 'strike', key: 'k', label: 'Strike-out (delete)', icon: 'S̶' },
  { id: 'crossout', key: 'x', label: 'Cross-out area (delete)', icon: '☒' },
  { id: 'callout', key: 'o', label: 'Callout with leader', icon: '↖' },
  { id: 'mask', key: 'm', label: 'White mask (as-built only)', icon: '▭' },
  { id: 'measure', key: 'u', label: 'Measure / calibrate scale', icon: '📏' },
];

export const PHRASES = ['As found', 'Wire no. changed', 'Core colour changed', 'Terminal spare', 'Removed', 'Added', 'Not installed', 'Verify at next shutdown'];

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
const sheetCache = new Map(); // sheetId -> {snap, items}

export function Workspace() {
  const project = useApp((s) => s.project);
  const ui = useApp((s) => s.ui);
  const visible = project.sheets.filter((s) => !s.hidden);
  const sheet = project.sheets.find((s) => s.id === ui.sheetId) || visible[0];

  useEffect(() => { if (sheet && sheet.id !== ui.sheetId) setUi({ sheetId: sheet.id }); }, [sheet?.id]);

  if (!sheet) return <div class="empty-state"><h2>No sheets yet</h2><p>Import the client's drawing in <b>Sheets</b> first.</p></div>;
  return (
    <div class={`workspace ${ui.siteMode ? 'site' : ''}`}>
      <Toolbar ui={ui} />
      <div class="ws-center">
        <SheetBar project={project} sheet={sheet} ui={ui} visible={visible} />
        <Canvas project={project} sheet={sheet} ui={ui} />
      </div>
      <SidePanel project={project} sheet={sheet} ui={ui} />
    </div>
  );
}

function Toolbar({ ui }) {
  return (
    <div class="toolbar" role="toolbar" aria-label="Markup tools">
      {TOOLS.map((t) => (
        <button class={`tool ${ui.tool === t.id ? 'on' : ''}`} title={`${t.label} (${t.key.toUpperCase()})`} aria-label={t.label} onClick={() => setUi({ tool: t.id, draft: null })} data-tool={t.id}>
          <span class="ti">{t.icon}</span><span class="tl">{t.label.split(' (')[0]}</span>
        </button>
      ))}
      {ui.tool === 'symbol' && (
        <SymbolPicker ui={ui} />
      )}
    </div>
  );
}

/** Symbols available to stamp: the project's standard (IEC or ANSI) plus the person's own library symbols. */
function stampSymbols(standard) {
  const st = getStore();
  return symbolsFor(standard || 'iec', st ? [...st.lib.symbols.values()] : []);
}

function SymbolPicker({ ui }) {
  useLib();
  const std = useApp((s) => s.project?.settings?.symbolStandard || 'iec');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const all = stampSymbols(std);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((s) => (!group || s.group === group) && words.every((w) => `${s.name} ${s.id} ${s.ref || ''}`.toLowerCase().includes(w)));
  const groups = [...new Set([...SYMBOL_GROUPS, ...all.map((s) => s.group).filter(Boolean)])];
  return (
    <div class="symbols stamp-gallery" data-testid="stamp-gallery">
      <div class="row">
        <input type="search" placeholder={`Search ${std === 'ansi' ? 'ANSI' : 'IEC'} symbols…`} value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Search symbols" />
        <select value={group} onChange={(e) => setGroup(e.currentTarget.value)} aria-label="Symbol group"><option value="">All</option>{groups.map((g) => <option>{g}</option>)}</select>
      </div>
      <div class="stamp-list">
        {shown.map((s) => <button class={`stampbtn ${ui.symbolId === s.id ? 'on' : ''}`} onClick={() => setUi({ symbolId: s.id })} title={s.name} data-sym={s.id}><SymbolIcon sym={s} size={28} /><span>{s.name}</span></button>)}
        {!shown.length && <span class="small muted">No symbol matches.</span>}
      </div>
    </div>
  );
}

function SheetBar({ project, sheet, ui, visible }) {
  const idx = visible.findIndex((s) => s.id === sheet.id);
  const go = (d) => { const s = visible[idx + d]; if (s) setUi({ sheetId: s.id, selection: [], draft: null }); };
  return (
    <div class="sheetbar">
      <button onClick={() => go(-1)} disabled={idx <= 0} title="Previous sheet (PgUp)">◀</button>
      <select value={sheet.id} onChange={(e) => setUi({ sheetId: e.currentTarget.value, selection: [], draft: null })} aria-label="Sheet">
        {visible.map((s) => {
          const n = project.changes.filter((c) => c.sheetId === s.id && !c.revisionId).length;
          return <option value={s.id}>{sheetLabel(s)}{s.title ? ` – ${s.title}` : ''}{n ? `  (${n} change${n > 1 ? 's' : ''})` : ''}</option>;
        })}
      </select>
      <button onClick={() => go(1)} disabled={idx >= visible.length - 1} title="Next sheet (PgDn)">▶</button>
      <span class="sep" />
      <label class="tog" title="Snap to the drawing's line ends, intersections and midpoints"><input type="checkbox" checked={ui.snap} onChange={(e) => setUi({ snap: e.currentTarget.checked })} /> Snap {sheet.kind !== 'vector' && ui.snap ? <small>(grid only: scan)</small> : null}</label>
      <label class="tog" title="Grid step in mm on paper (0 = off)">Grid <select value={ui.grid} onChange={(e) => setUi({ grid: Number(e.currentTarget.value) })}>{[0, 1, 2.5, 5].map((g) => <option value={g}>{g ? `${g} mm` : 'off'}</option>)}</select></label>
      <span class="sep" />
      <div class="seg" role="group" aria-label="Preview">
        <button class={ui.preview === 'redline' ? 'on' : ''} onClick={() => setUi({ preview: 'redline' })}>Redline</button>
        <button class={ui.preview === 'asbuilt' ? 'on' : ''} onClick={() => setUi({ preview: 'asbuilt' })} title="Shows exactly what the as-built reissue will look like">As-built preview</button>
      </div>
      <label class="tog"><input type="checkbox" checked={ui.siteMode} onChange={(e) => setUi({ siteMode: e.currentTarget.checked })} /> Site mode</label>
      <span class="grow" />
      <span class="kind" title={sheet.kind === 'vector' ? 'Vector PDF: snapping to the original lines works' : 'Scanned or photo: place marks freehand with grid and ortho (Shift)'}>{sheet.kind === 'vector' ? 'Vector' : sheet.kind === 'blank' ? 'New drawing' : 'Scan / photo'}</span>
    </div>
  );
}

// ---------- canvas ----------

function useSheetBackground(sheet) {
  const [state, setState] = useState({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      try {
        if (sheet.kind === 'blank') { setState({ status: 'ready', kind: 'blank' }); return; }
        const file = app.project.files.find((f) => f.id === sheet.fileId);
        const bytes = await getFile(sheet.fileId);
        if (file.kind === 'pdf') {
          const doc = await loadPdf(file.id, bytes);
          let cache = sheetCache.get(sheet.id);
          if (!cache) {
            const a = await analysePage(doc, sheet.pageIndex, { withSegments: true });
            cache = { snap: a.segments ? buildSnapIndex(a.segments) : null, items: a.items };
            sheetCache.set(sheet.id, cache);
          }
          if (!cancelled) setState({ status: 'ready', kind: 'pdf', doc, snap: cache.snap });
        } else {
          const url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
          if (!cancelled) setState({ status: 'ready', kind: 'image', url });
          else URL.revokeObjectURL(url);
        }
      } catch (e) {
        if (!cancelled) setState({ status: 'error', message: e.message });
      }
    })();
    return () => { cancelled = true; };
  }, [sheet.id, sheet.fileId]);
  useEffect(() => () => { if (state.url) URL.revokeObjectURL(state.url); }, [state.url]);
  return state;
}

function Canvas({ project, sheet, ui }) {
  const bg = useSheetBackground(sheet);
  const wrap = useRef();
  const baseCanvas = useRef();
  const detailCanvas = useRef();
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState(null); // {zoom, panX, panY}
  const [hover, setHover] = useState(null); // snapped point {x,y,kind}
  const [drag, setDrag] = useState(null); // transient interaction state
  const draft = ui.draft; // in-progress geometry for multi-click tools
  const spaceDown = useRef(false);
  const lastPress = useRef(null); // previous line/wire press, to recognise a double-click

  // container size
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    const z = Math.min((size.w - 40) / sheet.widthPt, (size.h - 40) / sheet.heightPt);
    setView({ zoom: z, panX: (size.w - sheet.widthPt * z) / 2, panY: (size.h - sheet.heightPt * z) / 2 });
  }, [size.w, size.h, sheet.widthPt, sheet.heightPt]);

  useEffect(() => { fit(); }, [sheet.id, size.w > 0 && size.h > 0]);

  // base render (whole page, modest resolution)
  useEffect(() => {
    if (bg.status !== 'ready' || bg.kind !== 'pdf' || !baseCanvas.current) return;
    const ctrl = new AbortController();
    const scale = Math.min(2400 / Math.max(sheet.widthPt, sheet.heightPt), 3);
    renderRegion(bg.doc, sheet.pageIndex, baseCanvas.current, scale, { x: 0, y: 0, w: sheet.widthPt, h: sheet.heightPt }, ctrl.signal).catch(() => {});
    return () => ctrl.abort();
  }, [bg.status, bg.doc, sheet.id]);

  // detail render (visible region at screen resolution), debounced
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    if (bg.status !== 'ready' || bg.kind !== 'pdf' || !view) return;
    const baseScale = Math.min(2400 / Math.max(sheet.widthPt, sheet.heightPt), 3);
    const want = view.zoom * dpr();
    if (want <= baseScale * 1.1) { setDetail(null); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const x0 = Math.max(0, -view.panX / view.zoom), y0 = Math.max(0, -view.panY / view.zoom);
      const x1 = Math.min(sheet.widthPt, (size.w - view.panX) / view.zoom), y1 = Math.min(sheet.heightPt, (size.h - view.panY) / view.zoom);
      if (x1 <= x0 || y1 <= y0) return;
      const region = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      const off = document.createElement('canvas');
      try {
        await renderRegion(bg.doc, sheet.pageIndex, off, want, region, ctrl.signal);
        if (ctrl.signal.aborted || !detailCanvas.current) return;
        const c = detailCanvas.current;
        c.width = off.width; c.height = off.height;
        c.getContext('2d').drawImage(off, 0, 0);
        setDetail({ region, zoom: view.zoom });
      } catch { /* cancelled */ }
    }, 140);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [view, bg.status, size.w, size.h, sheet.id]);

  const toSheet = (e) => {
    const r = wrap.current.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.panX) / view.zoom, y: (e.clientY - r.top - view.panY) / view.zoom };
  };

  const gridPt = ui.grid ? (ui.grid * 72) / 25.4 : 0;
  const pendingChanges = project.changes.filter((c) => c.sheetId === sheet.id && !c.revisionId);
  const issued = new Set(project.changes.filter((c) => c.revisionId).map((c) => c.id));
  const sheetMarks = project.marks.filter((m) => m.sheetId === sheet.id);

  const snap = (p, { from, shift = false } = {}) => {
    let q = p;
    if (from && shift) q = ortho(from, p);
    if (!ui.snap) return { ...q, kind: from && shift ? 'ortho' : 'free' };
    const tol = 9 / view.zoom;
    const own = [];
    for (const m of sheetMarks) {
      if (m.geom.points) own.push(...m.geom.points);
      for (const k of ['p1', 'p2']) if (m.geom[k]) own.push(m.geom[k]);
    }
    const s = snapPoint(bg.snap, q, tol, { grid: gridPt, extraPoints: own });
    if (from && shift && s.kind !== 'end') return { ...ortho(from, s), kind: 'ortho' };
    return s;
  };

  // ---------- creating marks ----------
  const pendingCode = nextRevisionCode([...project.sets.filter((s) => s.id === sheet.setId).map((s) => s.originalRev), ...project.revisions.map((r) => r.code)]);

  function addMark(tool, geom, extra = {}) {
    let created;
    commit((p) => {
      const m = { id: newId('mk'), sheetId: sheet.id, tool, treatment: TREATMENTS[tool][0], geom, createdAt: new Date().toISOString(), ...extra };
      if (m.text === undefined) delete m.text;
      const c = m.tool === 'cloud' ? null : findChangeFor(p, m);
      if (tool === 'cloud') {
        const ch = { id: newId('chg'), number: nextChangeNumber(p), sheetId: sheet.id, description: '', status: 'marked', by: p.meta.markedBy || '', date: todayISO(), revisionId: null };
        p.changes.push(ch);
        m.changeId = ch.id;
        // adopt loose marks inside the new cloud
        for (const o of p.marks) if (o.sheetId === sheet.id && !o.changeId && o.tool !== 'cloud' && rectContains(geom, markHomePoints(o)[0], 1)) o.changeId = ch.id;
      } else if (c) m.changeId = c.id;
      p.marks.push(m);
      created = m;
    });
    setUi({ selection: created ? [created.id] : [], draft: null });
    return created;
  }

  async function finishTwoPoint(tool, p1, p2) {
    if (dist(p1, p2) < 0.5) return;
    if (tool === 'strike') addMark('strike', { p1, p2 }, { maskHeight: 5, maskRects: strikeTextRects(sheetCache.get(sheet.id)?.items, p1, p2) });
    else if (tool === 'dimension') {
      const d = dist(p1, p2);
      const sug = sheet.scale ? `${Math.round(d * sheet.scale.unitsPerPt)}` : '';
      const t = await askText({ title: 'Dimension', label: sheet.scale ? 'Value (calibrated scale, edit if needed)' : 'Value (sheet not calibrated: type the real dimension)', value: sug });
      if (t !== null) addMark('dimension', { p1, p2, offset: -6 }, { text: t, size: DEFAULT_TEXT_SIZE });
    } else if (tool === 'measure') {
      const d = dist(p1, p2);
      const paperMm = (d * 25.4) / 72;
      const real = sheet.scale ? `${(d * sheet.scale.unitsPerPt).toFixed(1)} mm real` : 'not calibrated';
      const t = await askText({ title: 'Measure', label: `Distance: ${paperMm.toFixed(1)} mm on paper, ${real}. To calibrate, type the real length in mm:`, value: '' });
      const v = parseFloat(String(t || '').replace(',', '.'));
      if (t && Number.isFinite(v) && v > 0) {
        commit((p) => { const s = p.sheets.find((x) => x.id === sheet.id); s.scale = { unitsPerPt: v / d, unit: 'mm' }; });
        toast(`Scale calibrated: 1 mm on paper = ${((v / d) * 72 / 25.4).toFixed(2)} mm real`, 'ok');
      }
      setUi({ draft: null });
    }
  }

  // ---------- pointer handling ----------
  const onPointerDown = async (e) => {
    if (!view) return;
    // controls floating over the sheet (zoom buttons, status line) must never place points
    if (e.target.closest?.('button, input, select, .zoom-ctl, .status-line')) return;
    wrap.current.focus();
    const raw = toSheet(e);
    const pan = e.button === 1 || spaceDown.current || (e.button === 0 && ui.tool === 'select' && !hitTest(raw) && !e.shiftKey);
    if (pan) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, v: view });
      return;
    }
    if (e.button !== 0) return;
    const tool = ui.tool;
    // A tap is followed by a simulated mouse press, which would land on a just-opened text box's backdrop and close it.
    if (e.pointerType === 'touch') e.preventDefault();
    const last = draft?.points?.[draft.points.length - 1];
    const p = snap(raw, { from: last || draft?.p1 || draft?.anchor, shift: e.shiftKey });
    if (tool === 'select') {
      const hit = hitTest(raw);
      if (!hit) return;
      if (issued.has(hit.changeId)) { setUi({ selection: [hit.id] }); toast('This mark was issued in an earlier revision and is locked.', 'info'); return; }
      const sel = e.shiftKey ? [...new Set([...ui.selection, hit.id])] : ui.selection.includes(hit.id) ? ui.selection : [hit.id];
      setUi({ selection: sel });
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'move', start: raw, ids: sel, dx: 0, dy: 0 });
      return;
    }
    if (['cloud', 'crossout', 'mask'].includes(tool)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'rect', start: p, cur: p, shift: e.shiftKey });
      return;
    }
    if (tool === 'line' || tool === 'wire') {
      // pointerdown carries no click count (e.detail is always 0), so double-clicks are timed here
      const prev = lastPress.current;
      const slop = e.pointerType === 'touch' ? 20 : 6;
      const isDouble = !!prev && e.timeStamp - prev.t < 450 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= slop;
      lastPress.current = { t: e.timeStamp, x: e.clientX, y: e.clientY };
      if (last && (isDouble || dist(p, last) * view.zoom < 3)) {
        // a second press on the last point ends the line; on the very first point it adds nothing
        if (draft.points.length >= 2) { lastPress.current = null; await finishPolyline(); }
        return;
      }
      const pts = draft?.points ? [...draft.points, p] : [p];
      setUi({ draft: { tool, points: pts } });
      return;
    }
    if (['strike', 'dimension', 'measure'].includes(tool)) {
      if (!draft?.p1) { setUi({ draft: { tool, p1: p } }); return; }
      const p1 = draft.p1;
      setUi({ draft: null });
      await finishTwoPoint(tool, p1, p);
      return;
    }
    if (tool === 'callout') {
      if (!draft?.anchor) { setUi({ draft: { tool, anchor: p } }); return; }
      const anchor = draft.anchor;
      setUi({ draft: null });
      const t = await askText({ title: 'Callout', label: 'Callout text', multiline: true, phrases: PHRASES });
      if (t) addMark('callout', { anchor, at: p }, { text: t, size: DEFAULT_TEXT_SIZE });
      return;
    }
    if (tool === 'text') {
      const t = await askText({ title: 'Text', label: 'Text to add', multiline: true, phrases: PHRASES });
      if (t) addMark('text', { at: p }, { text: t, size: DEFAULT_TEXT_SIZE });
      return;
    }
    if (tool === 'symbol') {
      const std = app.project.settings?.symbolStandard || 'iec';
      const sym = stampSymbols(std).find((s) => s.id === ui.symbolId) || builtinSymbol('terminal', std);
      const t = await askText({ title: `Place ${sym.name}`, label: 'Tag or terminal number (optional)', value: '' });
      // The mark keeps its own copy of the drawing so the project shows it without the library.
      const copy = { name: sym.name, standard: std, paths: structuredClone(sym.paths), label: structuredClone(sym.label || { x: 4, y: 1.5 }) };
      if (t !== null) addMark('symbol', { symbolId: sym.id, sym: copy, at: p, scale: 1, rot: 0 }, { text: t, size: 4.4 });
    }
  };

  function undoPoint() {
    const d = app.ui.draft;
    if (!d?.points) return;
    const pts = d.points.slice(0, -1);
    setUi({ draft: pts.length ? { ...d, points: pts } : null });
  }

  async function finishPolyline() {
    const d = app.ui.draft;
    if (!d?.points || d.points.length < 2) { setUi({ draft: null }); return; }
    const pts = d.points.filter((q, i) => i === 0 || dist(q, d.points[i - 1]) > 0.3);
    if (pts.length < 2) { setUi({ draft: null }); return; }
    if (d.tool === 'wire') {
      const t = await askText({ title: 'New wire', label: 'Wire number or core (optional)', value: '' });
      if (t === null) { setUi({ draft: null }); return; }
      addMark('wire', { points: pts }, { text: t, size: 4.4 });
    } else addMark('line', { points: pts });
  }

  const onPointerMove = (e) => {
    if (!view) return;
    const raw = toSheet(e);
    if (drag?.kind === 'pan') {
      setView({ ...drag.v, panX: drag.v.panX + e.clientX - drag.sx, panY: drag.v.panY + e.clientY - drag.sy });
      return;
    }
    if (drag?.kind === 'move') { setDrag({ ...drag, dx: raw.x - drag.start.x, dy: raw.y - drag.start.y }); return; }
    const last = draft?.points?.[draft.points.length - 1] || draft?.p1 || draft?.anchor;
    const sp = ui.tool === 'select' ? null : snap(raw, { from: last, shift: e.shiftKey });
    setHover(sp);
    if (drag?.kind === 'rect') setDrag({ ...drag, cur: sp || raw });
  };

  const onPointerUp = (e) => {
    if (!drag) return;
    if (drag.kind === 'rect') {
      const r = normRect(drag.start, drag.cur);
      setDrag(null);
      if (r.w < 2 || r.h < 2) return;
      addMark(ui.tool, r);
      return;
    }
    if (drag.kind === 'move') {
      const { ids, dx, dy } = drag;
      setDrag(null);
      if (Math.abs(dx) + Math.abs(dy) < 0.2) return;
      commit((p) => { p.marks = p.marks.map((m) => (ids.includes(m.id) ? reassign(p, translateMark(m, dx, dy)) : m)); });
      return;
    }
    setDrag(null);
  };

  const onWheel = (e) => {
    e.preventDefault();
    if (!view) return;
    const r = wrap.current.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40);
    if (e.ctrlKey || mouseWheel) {
      const factor = Math.exp(-e.deltaY * (e.ctrlKey && !mouseWheel ? 0.01 : 0.0015));
      const z = Math.max(0.05, Math.min(40, view.zoom * factor));
      setView({ zoom: z, panX: mx - ((mx - view.panX) * z) / view.zoom, panY: my - ((my - view.panY) * z) / view.zoom });
    } else {
      setView({ ...view, panX: view.panX - e.deltaX, panY: view.panY - e.deltaY });
    }
  };

  useEffect(() => {
    const el = wrap.current;
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // keyboard
  useEffect(() => {
    const down = async (e) => {
      if (e.target.closest('input, textarea, select, .modal')) return;
      if (e.key === ' ') { spaceDown.current = true; return; }
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (ctrl) return;
      if (e.key === 'Escape') { setUi({ draft: null, selection: [] }); setDrag(null); return; }
      if (e.key === 'Enter' && app.ui.draft?.points) { e.preventDefault(); await finishPolyline(); return; }
      if (e.key === 'Backspace' && app.ui.draft?.points) { e.preventDefault(); undoPoint(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && app.ui.selection.length) { e.preventDefault(); deleteSelection(); return; }
      if (e.key === 'PageDown' || e.key === 'PageUp') {
        const vis = app.project.sheets.filter((s) => !s.hidden);
        const i = vis.findIndex((s) => s.id === app.ui.sheetId) + (e.key === 'PageDown' ? 1 : -1);
        if (vis[i]) setUi({ sheetId: vis[i].id, selection: [], draft: null });
        return;
      }
      if (e.key === 'f' || e.key === 'F' || e.key === 'Home') { fit(); return; }
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t) setUi({ tool: t.id, draft: null });
    };
    const up = (e) => { if (e.key === ' ') spaceDown.current = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [fit]);

  function hitTest(p) {
    if (!view) return null;
    const tol = 6 / view.zoom;
    const cands = sheetMarks.slice().reverse();
    for (const m of cands) {
      const b = markBBox(m);
      if (!rectContains(b, p, tol)) continue;
      if (m.tool === 'line' || m.tool === 'wire') {
        const pts = m.geom.points;
        if (pts.some((q, i) => i > 0 && distToSegment(p, pts[i - 1], q) <= tol)) return m;
        continue;
      }
      if (m.tool === 'strike' || m.tool === 'dimension') { if (distToSegment(p, m.geom.p1, m.geom.p2) <= tol * 1.5) return m; continue; }
      if (m.tool === 'cloud') {
        const g = m.geom; // edge only, so marks inside stay clickable
        const nearEdge = Math.min(Math.abs(p.x - g.x), Math.abs(p.x - g.x - g.w), Math.abs(p.y - g.y), Math.abs(p.y - g.y - g.h)) <= tol * 1.5;
        if (nearEdge) return m;
        continue;
      }
      return m;
    }
    return null;
  }

  // ---------- rendering ----------
  const prims = useMemo(() => {
    const proj = drag?.kind === 'move'
      ? { ...project, marks: project.marks.map((m) => (drag.ids.includes(m.id) ? translateMark(m, drag.dx, drag.dy) : m)) }
      : project;
    return sheetPrimitives(proj, sheet, ui.preview === 'asbuilt' ? 'asbuilt' : 'redline', { pendingRevisionCode: pendingCode, keepClouds: project.settings.keepCloudsOnAsBuilt });
  }, [project, sheet, ui.preview, drag, pendingCode]);

  const selBoxes = ui.selection.map((id) => project.marks.find((m) => m.id === id)).filter(Boolean).map((m) => {
    const moved = drag?.kind === 'move' && drag.ids.includes(m.id) ? translateMark(m, drag.dx, drag.dy) : m;
    return markBBox(moved);
  });

  const cursor = drag?.kind === 'pan' ? 'grabbing' : ui.tool === 'select' ? 'default' : 'crosshair';
  const z = view?.zoom || 1;

  return (
    <div class="canvas-wrap" ref={wrap} tabIndex={0} style={{ cursor }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => setHover(null)}
      onContextMenu={(e) => e.preventDefault()} onDblClick={(e) => e.preventDefault()}>
      {bg.status === 'loading' && <div class="canvas-msg">Loading sheet…</div>}
      {bg.status === 'error' && <div class="canvas-msg error">{bg.message}</div>}
      {view && (
        <>
          <div class="sheet-layer" style={{ transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`, width: `${sheet.widthPt}px`, height: `${sheet.heightPt}px` }}>
            {bg.kind === 'pdf' && <canvas ref={baseCanvas} style={{ width: `${sheet.widthPt}px`, height: `${sheet.heightPt}px` }} />}
            {bg.kind === 'image' && <img src={bg.url} alt="" draggable={false} style={{ width: `${sheet.widthPt}px`, height: `${sheet.heightPt}px` }} />}
            {bg.kind === 'blank' && <div class="blank-sheet" />}
          </div>
          {bg.kind === 'pdf' && (
            <canvas ref={detailCanvas} class="detail" style={detail ? {
              left: `${view.panX + detail.region.x * view.zoom}px`, top: `${view.panY + detail.region.y * view.zoom}px`,
              width: `${detail.region.w * view.zoom}px`, height: `${detail.region.h * view.zoom}px`,
              display: Math.abs(detail.zoom - view.zoom) < 1e-6 ? 'block' : 'none',
            } : { display: 'none' }} />
          )}
          <svg class="overlay" width={size.w} height={size.h}>
            <g transform={`translate(${view.panX} ${view.panY}) scale(${z})`}>
              <Prims prims={prims} />
              {selBoxes.map((b) => <rect x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} class="sel" stroke-width={1 / z} />)}
              <g class="draft"><DraftView ui={ui} drag={drag} hover={hover} z={z} /></g>
              {hover && hover.kind !== 'free' && <SnapMarker p={hover} z={z} />}
            </g>
          </svg>
          <div class="zoom-ctl" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <button onClick={() => setView({ ...view, zoom: view.zoom * 1.25, panX: size.w / 2 - (size.w / 2 - view.panX) * 1.25, panY: size.h / 2 - (size.h / 2 - view.panY) * 1.25 })} title="Zoom in">+</button>
            <button onClick={() => setView({ ...view, zoom: view.zoom / 1.25, panX: size.w / 2 - (size.w / 2 - view.panX) / 1.25, panY: size.h / 2 - (size.h / 2 - view.panY) / 1.25 })} title="Zoom out">−</button>
            <button onClick={fit} title="Fit sheet (F)">⤢</button>
            <span>{Math.round(z * 100)}%</span>
          </div>
          {draft?.points && (
            <div class="draft-ctl" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
              <button class="primary" disabled={draft.points.length < 2} onClick={finishPolyline} title="Enter, or double-click the last point">✓ Finish {draft.tool}</button>
              <button onClick={undoPoint} title="Backspace">Undo point</button>
              <button onClick={() => setUi({ draft: null })} title="Esc">Cancel</button>
            </div>
          )}
          <StatusLine ui={ui} hover={hover} sheet={sheet} />
        </>
      )}
    </div>
  );
}

function StatusLine({ ui, hover, sheet }) {
  const tip = {
    select: 'Click a mark to select, drag to move. Drag empty space to pan. Del deletes.',
    cloud: 'Drag a rectangle around the area that changed. This starts a numbered change.',
    line: 'Click each point. Double-click the last point, press Enter or use Finish line to end. Shift = horizontal/vertical. Backspace removes the last point.',
    wire: 'Click points along the new wire. Double-click the last point, press Enter or use Finish wire to end, then type the wire number.',
    symbol: 'Choose a symbol above, then click where it goes.',
    text: 'Click where the text starts.',
    dimension: 'Click the two ends of the dimension.',
    strike: 'Click both ends of the line through the item to remove. In the as-built the struck text is hidden (or a white band, for lines and symbols).',
    crossout: 'Drag a rectangle over the item to remove. In the as-built it is masked white.',
    callout: 'Click the point the note refers to, then where the text goes.',
    mask: 'Drag a rectangle to hide in the as-built only (it hides everything underneath, lines included).',
    measure: 'Click two points to measure. You can calibrate the scale from a known dimension.',
  }[ui.tool];
  const loc = hover ? `${locationOf(sheet, hover.x)}   x ${(hover.x * 25.4 / 72).toFixed(1)} mm, y ${(hover.y * 25.4 / 72).toFixed(1)} mm${hover.kind && hover.kind !== 'free' ? `   snap: ${hover.kind}` : ''}` : '';
  return <div class="statusline"><span>{tip}</span><span>{loc}</span></div>;
}

function SnapMarker({ p, z }) {
  const s = 5 / z;
  const cls = `snap ${p.kind}`;
  if (p.kind === 'end') return <rect class={cls} x={p.x - s} y={p.y - s} width={2 * s} height={2 * s} stroke-width={1.2 / z} />;
  if (p.kind === 'intersection') return <path class={cls} d={`M ${p.x - s} ${p.y - s} L ${p.x + s} ${p.y + s} M ${p.x + s} ${p.y - s} L ${p.x - s} ${p.y + s}`} stroke-width={1.4 / z} />;
  if (p.kind === 'mid') return <path class={cls} d={`M ${p.x} ${p.y - s} L ${p.x + s} ${p.y + s} L ${p.x - s} ${p.y + s} Z`} stroke-width={1.2 / z} />;
  return <circle class={cls} cx={p.x} cy={p.y} r={s * 0.7} stroke-width={1 / z} />;
}

function DraftView({ ui, drag, hover, z }) {
  const d = ui.draft;
  const style = { stroke: '#D40000', 'stroke-width': 0.7, fill: 'none', 'stroke-dasharray': `${3 / z} ${2 / z}` };
  if (drag?.kind === 'rect') {
    const r = normRect(drag.start, drag.cur);
    return <rect x={r.x} y={r.y} width={r.w} height={r.h} {...style} />;
  }
  if (!d) return null;
  if (d.points) {
    const pts = hover ? [...d.points, hover] : d.points;
    return <polyline points={pts.map((p) => `${p.x},${p.y}`).join(' ')} {...style} />;
  }
  const a = d.p1 || d.anchor;
  if (a && hover) return <line x1={a.x} y1={a.y} x2={hover.x} y2={hover.y} {...style} />;
  return null;
}

// ---------- helpers ----------

function findChange(p, sheetId, pt) {
  const clouds = p.marks.filter((m) => m.sheetId === sheetId && m.tool === 'cloud' && rectContains(m.geom, pt, 1));
  const open = clouds.filter((m) => { const c = p.changes.find((x) => x.id === m.changeId); return c && !c.revisionId; });
  open.sort((a, b) => a.geom.w * a.geom.h - b.geom.w * b.geom.h);
  return open[0] ? p.changes.find((c) => c.id === open[0].changeId) : null;
}

/** The open change whose cloud holds the mark: tried point by point, see markHomePoints. */
function findChangeFor(p, m) {
  for (const pt of markHomePoints(m)) { const c = findChange(p, m.sheetId, pt); if (c) return c; }
  return null;
}

/** After a move, a mark joins whichever change's cloud now contains it (clouds keep their own change). */
function reassign(p, m) {
  if (m.tool === 'cloud') {
    return m;
  }
  if (m.tool === 'strike') {
    // the strike moved: hide whatever text it now runs through
    const items = sheetCache.get(m.sheetId)?.items;
    if (items) m = { ...m, maskRects: strikeTextRects(items, m.geom.p1, m.geom.p2) };
  }
  const c = findChangeFor(p, m);
  return { ...m, changeId: c ? c.id : m.changeId };
}

export function deleteSelection() {
  const ids = new Set(app.ui.selection);
  if (!ids.size) return;
  commit((p) => {
    const issuedC = new Set(p.changes.filter((c) => c.revisionId).map((c) => c.id));
    const del = p.marks.filter((m) => ids.has(m.id) && !issuedC.has(m.changeId));
    const delIds = new Set(del.map((m) => m.id));
    // deleting a cloud deletes its change; its other marks become loose
    for (const m of del) if (m.tool === 'cloud') {
      p.changes = p.changes.filter((c) => c.id !== m.changeId);
      for (const o of p.marks) if (o.changeId === m.changeId && !delIds.has(o.id)) delete o.changeId;
    }
    p.marks = p.marks.filter((m) => !delIds.has(m.id));
  });
  setUi({ selection: [] });
}

function SidePanel({ project, sheet, ui }) {
  const sel = ui.selection.length === 1 ? project.marks.find((m) => m.id === ui.selection[0]) : null;
  const changes = project.changes.filter((c) => c.sheetId === sheet.id).sort((a, b) => a.number - b.number);
  const loose = project.marks.filter((m) => m.sheetId === sheet.id && !m.changeId);
  const issuedIds = new Set(project.changes.filter((c) => c.revisionId).map((c) => c.id));
  return (
    <aside class="sidepanel">
      {sel ? <MarkProps mark={sel} project={project} sheet={sheet} locked={issuedIds.has(sel.changeId)} /> : ui.selection.length > 1 ? (
        <section><h4>{ui.selection.length} marks selected</h4><button class="danger" onClick={deleteSelection}>Delete selected</button></section>
      ) : (
        <section class="muted small"><h4>Sheet</h4>
          <div>{sheetLabel(sheet)}</div>
          <div>{sheet.title}</div>
          <div>Scale: {sheet.scale ? `calibrated (1 mm paper = ${(sheet.scale.unitsPerPt * 72 / 25.4).toFixed(2)} mm)` : 'not to scale'}</div>
        </section>
      )}
      {loose.length > 0 && (
        <section class="warnbox">
          <b>{loose.length} mark(s) not in any change.</b>
          <p class="small">Every mark must sit inside a revision cloud before issue.</p>
          <button onClick={() => cloudAround(sheet.id, loose)}>Cloud them as a new change</button>
        </section>
      )}
      <section>
        <h4>Changes on this sheet</h4>
        {!changes.length && <p class="muted small">Draw a revision cloud (C) around each area that changed.</p>}
        {changes.map((c) => {
          const cloud = project.marks.find((m) => m.changeId === c.id && m.tool === 'cloud');
          const issued = !!c.revisionId;
          return (
            <div class={`chg ${issued ? 'issued' : ''} ${cloud && ui.selection.includes(cloud.id) ? 'on' : ''}`}>
              <div class="chg-head" onClick={() => cloud && setUi({ selection: [cloud.id], tool: 'select' })}>
                <b>#{c.number}</b> <span>{cloud ? locationOf(sheet, markCentre(cloud).x) : ''}</span> <span class="tag">{changeKind(project, c.id)}</span>
                {issued && <span class="tag">rev {project.revisions.find((r) => r.id === c.revisionId)?.code}</span>}
              </div>
              {issued ? <div class="small">{c.description}</div> : (
                <TextInput value={c.description} placeholder="Describe the change (required for issue)" onCommit={(v) => commit((p) => { p.changes.find((x) => x.id === c.id).description = v; })} />
              )}
            </div>
          );
        })}
      </section>
    </aside>
  );
}

function cloudAround(sheetId, marks) {
  const pts = [];
  for (const m of marks) { const b = markBBox(m); pts.push({ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h }); }
  const r = bboxOfPoints(pts, 6);
  commit((p) => {
    const ch = { id: newId('chg'), number: nextChangeNumber(p), sheetId, description: '', status: 'marked', by: p.meta.markedBy || '', date: todayISO(), revisionId: null };
    p.changes.push(ch);
    p.marks.push({ id: newId('mk'), sheetId, tool: 'cloud', treatment: 'note', geom: r, changeId: ch.id, createdAt: new Date().toISOString() });
    const ids = new Set(marks.map((m) => m.id));
    for (const m of p.marks) if (ids.has(m.id)) m.changeId = ch.id;
  });
}

function MarkProps({ mark, project, sheet, locked }) {
  const set = (fn) => commit((p) => { const m = p.marks.find((x) => x.id === mark.id); fn(m, p); });
  const changes = project.changes.filter((c) => c.sheetId === sheet.id && !c.revisionId);
  const toolName = TOOLS.find((t) => t.id === mark.tool)?.label.split(' (')[0] || mark.tool;
  return (
    <section>
      <h4>{toolName}{locked && ' (issued, locked)'}</h4>
      {mark.tool !== 'cloud' && (
        <label class="field"><span>In the as-built</span>
          <select disabled={locked} value={mark.treatment} onChange={(e) => set((m) => { m.treatment = e.currentTarget.value; })}>
            {TREATMENTS[mark.tool].map((t) => <option value={t}>{{ add: 'Add: draw in black', delete: 'Delete: mask white', note: 'Note only: not drawn' }[t]}</option>)}
          </select>
        </label>
      )}
      {'text' in mark && (
        <label class="field"><span>Text</span>
          <TextInput disabled={locked} value={mark.text} onCommit={(v) => set((m) => { m.text = v; })} />
        </label>
      )}
      {['text', 'callout', 'wire', 'symbol', 'dimension'].includes(mark.tool) && (
        <label class="field"><span>Text size (pt)</span>
          <input type="number" min="2" max="30" step="0.5" disabled={locked} value={mark.size || DEFAULT_TEXT_SIZE} onChange={(e) => { const v = parseFloat(e.currentTarget.value); if (v >= 2 && v <= 30) set((m) => { m.size = v; }); }} />
        </label>
      )}
      {mark.tool === 'strike' && mark.maskRects?.length > 0 && (
        <label class="field"><span>In the as-built</span>
          <select disabled={locked} value={mark.maskMode === 'band' ? 'band' : 'text'} onChange={(e) => set((m) => { m.maskMode = e.currentTarget.value; })}>
            <option value="text">Hide the struck text ({mark.maskRects.length} item{mark.maskRects.length > 1 ? 's' : ''})</option>
            <option value="band">Hide a band along the line</option>
          </select>
        </label>
      )}
      {mark.tool === 'strike' && (!(mark.maskRects?.length > 0) || mark.maskMode === 'band') && (
        <label class="field"><span>Mask height in as-built (pt)</span>
          <input type="number" min="1" max="30" step="0.5" disabled={locked} value={mark.maskHeight || 5} onChange={(e) => { const v = parseFloat(e.currentTarget.value); if (v >= 1 && v <= 30) set((m) => { m.maskHeight = v; }); }} />
        </label>
      )}
      {mark.tool === 'symbol' && (
        <label class="field"><span>Rotation</span>
          <select disabled={locked} value={mark.geom.rot || 0} onChange={(e) => set((m) => { m.geom.rot = Number(e.currentTarget.value); })}>{[0, 90, 180, 270].map((r) => <option value={r}>{r}°</option>)}</select>
        </label>
      )}
      {mark.tool !== 'cloud' && (
        <label class="field"><span>Belongs to change</span>
          <select disabled={locked} value={mark.changeId || ''} onChange={(e) => set((m) => { if (e.currentTarget.value) m.changeId = e.currentTarget.value; else delete m.changeId; })}>
            <option value="">(none)</option>
            {changes.map((c) => <option value={c.id}>#{c.number} {c.description?.slice(0, 30)}</option>)}
          </select>
        </label>
      )}
      {!locked && <button class="danger" onClick={async () => { if (mark.tool !== 'cloud' || await confirmBox({ title: 'Delete cloud', message: 'Deleting the cloud deletes its change. Marks inside it are kept but no longer belong to a change.', okLabel: 'Delete', danger: true })) deleteSelection(); }}>Delete</button>}
    </section>
  );
}
