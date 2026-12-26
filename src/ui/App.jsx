import { useEffect, useState } from 'preact/hooks';
import { app, useApp, navigate, undo, redo, saveProjectFile, closeProject, openProject, newProject, listProjects, deleteProject, importBesBytes, toast, autosaveNow } from './state.js';
import { Workspace } from './Workspace.jsx';
import { Sheets } from './Sheets.jsx';
import { Register } from './Register.jsx';
import { Issue } from './Issue.jsx';
import { ProjectSettings } from './ProjectSettings.jsx';
import { Library } from './library/Library.jsx';
import { PanelDesigner, PANEL_STEPS } from './panel/Panel.jsx';
import { Loops, LOOP_STEPS } from './loop/Loops.jsx';
import { Sld, SLD_STEPS } from './sld/Sld.jsx';
import { Advisor, ADVISOR_STEPS } from './advisor/Advisor.jsx';
import { Modal, confirmBox, choiceBox } from './common.jsx';
import { pickFiles } from '../storage/besfile.js';

const MODULES = [
  { id: 'redline', label: 'Redline & As-built', ready: true },
  { id: 'panel', label: 'Panel Designer', ready: true },
  { id: 'loop', label: 'Loops', ready: true },
  { id: 'sld', label: 'SLD', ready: true },
  { id: 'advisor', label: 'Project Advisor', ready: true },
  { id: 'library', label: 'Library', ready: true },
];

const TABS = [
  { id: 'sheets', label: 'Sheets' },
  { id: 'markup', label: 'Markup' },
  { id: 'register', label: 'Change register' },
  { id: 'issue', label: 'Issue' },
  { id: 'project', label: 'Project' },
];

export function App() {
  const route = useApp((s) => s.route);
  const project = useApp((s) => s.project);
  const toasts = useApp((s) => s.toasts);

  useEffect(() => {
    const k = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (app.project) saveProjectFile({ saveAs: e.shiftKey }); return; }
      // undo in the modules made of forms (the drawing workspace and the Library handle their own)
      const key = e.key.toLowerCase(), typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName);
      if (!(e.ctrlKey || e.metaKey) || (key !== 'z' && key !== 'y') || typing || document.querySelector('.modal-back')) return;
      if (!app.project || app.route.screen !== 'project' || !PROJECT_MODULES[app.route.tab]) return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redo(); else undo();
    };
    window.addEventListener('keydown', k);
    const vis = () => { if (document.visibilityState === 'hidden') autosaveNow(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('keydown', k); document.removeEventListener('visibilitychange', vis); };
  }, []);

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand" onClick={() => project && closeProject()} title="All projects">
          <img src={`${import.meta.env.BASE_URL}static/blestonex-logo.svg`} alt="" class="logo" />
          <div><b>Blestonex Engineering Suite</b><small>offline</small></div>
        </div>
        <nav class="modules" aria-label="Modules">
          {MODULES.map((m) => m.ready
            ? <button class={`module on ${currentModule(route) === m.id ? 'current' : ''}`} data-module={m.id} onClick={() => openModule(m.id, project)}>{m.label}</button>
            : <span class="module soon" title="Planned: built in a later step">{m.label}<small> soon</small></span>)}
        </nav>
        <span class="grow" />
        {project && route.screen !== 'library' && <SaveStatus />}
      </header>
      {route.screen === 'library' ? <Library /> : route.screen === 'home' || !project ? <Home /> : (
        <>
          <div class="projbar">
            <b class="projname">{project.meta.number} {project.meta.name}</b>
            {route.tab === 'panel' ? (
              <nav class="tabs" role="tablist" aria-label="Panel Designer steps">
                {PANEL_STEPS.map((t, i) => <button role="tab" aria-selected={(route.pstep || 'panels') === t.id} class={(route.pstep || 'panels') === t.id ? 'on' : ''} onClick={() => navigate({ tab: 'panel', pstep: t.id })} data-pstep={t.id}><small class="stepno">{i + 1}</small> {t.label}</button>)}
                <button role="tab" aria-selected={false} onClick={() => navigate({ tab: 'project' })}>Project</button>
              </nav>
            ) : route.tab === 'loop' ? (
              <nav class="tabs" role="tablist" aria-label="Loops steps">
                {LOOP_STEPS.map((t, i) => <button role="tab" aria-selected={(route.lstep || 'list') === t.id} class={(route.lstep || 'list') === t.id ? 'on' : ''} onClick={() => navigate({ tab: 'loop', lstep: t.id })} data-lstep={t.id}><small class="stepno">{i + 1}</small> {t.label}</button>)}
                <button role="tab" aria-selected={false} onClick={() => navigate({ tab: 'project' })}>Project</button>
              </nav>
            ) : route.tab === 'sld' ? (
              <nav class="tabs" role="tablist" aria-label="SLD steps">
                {SLD_STEPS.map((t, i) => <button role="tab" aria-selected={(route.sstep || 'supply') === t.id} class={(route.sstep || 'supply') === t.id ? 'on' : ''} onClick={() => navigate({ tab: 'sld', sstep: t.id })} data-sstep={t.id}><small class="stepno">{i + 1}</small> {t.label}</button>)}
                <button role="tab" aria-selected={false} onClick={() => navigate({ tab: 'project' })}>Project</button>
              </nav>
            ) : route.tab === 'advisor' ? (
              <nav class="tabs" role="tablist" aria-label="Project Advisor steps">
                {ADVISOR_STEPS.map((t, i) => <button role="tab" aria-selected={(route.astep || 'questions') === t.id} class={(route.astep || 'questions') === t.id ? 'on' : ''} onClick={() => navigate({ tab: 'advisor', astep: t.id })} data-astep={t.id}><small class="stepno">{i + 1}</small> {t.label}</button>)}
                <button role="tab" aria-selected={false} onClick={() => navigate({ tab: 'project' })}>Project</button>
              </nav>
            ) : (
              <nav class="tabs" role="tablist">
                {TABS.map((t) => <button role="tab" aria-selected={route.tab === t.id} class={route.tab === t.id ? 'on' : ''} onClick={() => navigate({ tab: t.id })}>{t.label}{t.id === 'register' ? <CountBadge /> : null}</button>)}
              </nav>
            )}
          </div>
          <main class={`main tab-${route.tab}`}>
            {route.tab === 'sheets' && <Sheets />}
            {route.tab === 'markup' && <Workspace />}
            {route.tab === 'register' && <Register />}
            {route.tab === 'issue' && <Issue />}
            {route.tab === 'project' && <ProjectSettings />}
            {route.tab === 'panel' && <PanelDesigner />}
            {route.tab === 'loop' && <Loops />}
            {route.tab === 'sld' && <Sld />}
            {route.tab === 'advisor' && <Advisor />}
          </main>
        </>
      )}
      <div class="toasts" aria-live="polite">{toasts.map((t) => <div class={`toast ${t.kind}`} onClick={() => { app.toasts = app.toasts.filter((x) => x.id !== t.id); navigate({}); t.onClick?.(); }} role={t.onClick ? 'button' : undefined} data-testid={t.onClick ? 'toast-action' : undefined}>{t.message}</div>)}</div>
    </div>
  );
}

function currentModule(route) {
  if (route.screen === 'library') return 'library';
  if (route.screen === 'project' && PROJECT_MODULES[route.tab]) return route.tab;
  return 'redline';
}

// modules with their own tab inside a project, and what they are called in a sentence
const PROJECT_MODULES = { panel: 'Panel Designer works', loop: 'Loops work', sld: 'the SLD works', advisor: 'the Advisor works' };

function openModule(id, project) {
  if (id === 'library') { navigate({ screen: 'library' }); return; }
  if (!project) { navigate({ screen: 'home', pendingModule: id }); if (PROJECT_MODULES[id]) toast(`Open or create a project first; ${PROJECT_MODULES[id]} inside a project.`, 'info'); return; }
  if (PROJECT_MODULES[id]) navigate({ screen: 'project', tab: id });
  else navigate({ screen: 'project', tab: PROJECT_MODULES[app.route.tab] ? 'sheets' : app.route.tab });
}

function CountBadge() {
  const n = useApp((s) => s.project.changes.filter((c) => !c.revisionId).length);
  return n ? <span class="badge">{n}</span> : null;
}

function SaveStatus() {
  const status = useApp((s) => s.status);
  const project = useApp((s) => s.project);
  const fileSaved = useApp((s) => s.fileSavedRev);
  const unsavedToFile = fileSaved !== project.updatedAt;
  return (
    <div class="savestatus">
      <span class={`dot ${status}`} title="Autosave in this browser" />
      <span class="small">{status === 'saving' ? 'Saving…' : status === 'error' ? 'Autosave failed' : 'Autosaved'}</span>
      <button class={unsavedToFile ? 'primary' : ''} onClick={() => saveProjectFile()} title="Save the .bes project file to disk (Ctrl+S). Shift+Ctrl+S: save as">{unsavedToFile ? 'Save file (Ctrl+S)' : 'Saved to file ✓'}</button>
    </div>
  );
}

function Home() {
  const [list, setList] = useState(null);
  const [creating, setCreating] = useState(false);
  const persisted = useApp((s) => s.persisted);
  const reload = () => listProjects().then(setList).catch((e) => toast(e.message, 'error'));
  useEffect(() => { reload(); }, []);

  const openBes = async () => {
    const [f] = await pickFiles({ accept: '.bes' });
    if (!f) return;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let r = await importBesBytes(bytes);
      if (r.needsChoice) {
        const mode = await choiceBox({ title: 'Project already here', message: `"${r.project.meta.number} ${r.project.meta.name}" is already in this browser.\nReplace it with the file, or keep both?`, choices: [{ label: 'Cancel', value: null }, { label: 'Keep both (open as copy)', value: 'copy' }, { label: 'Replace with file', value: 'replace', primary: true }] });
        if (!mode) return;
        r = await importBesBytes(bytes, { mode });
      }
      toast(`Opened ${f.name}`, 'ok');
    } catch (e) { toast(e.message, 'error', 0); }
  };

  return (
    <div class="page home">
      <div class="row">
        <h2>Projects</h2><span class="grow" />
        <button onClick={openBes}>Open .bes file…</button>
        <button class="primary" onClick={() => setCreating(true)}>New project</button>
      </div>
      {!persisted && <p class="hint">Tip: install BES (browser menu, "Install app") so the browser keeps its storage. Always keep a saved .bes file as your backup.</p>}
      {list === null ? <p>Loading…</p> : !list.length ? <p class="muted">No projects yet. Create one, or open a .bes file.</p> : (
        <div class="projects">
          {list.map((p) => (
            <div class="card proj" onClick={() => openProject(p.id).catch((e) => toast(e.message, 'error'))}>
              <b>{p.meta.number} {p.meta.name}</b>
              <div class="small muted">{p.meta.client} · {p.sheets} sheet(s) · {p.changes} change(s)</div>
              <div class="small muted">Changed {new Date(p.updatedAt).toLocaleString()}</div>
              {p.fileSaved !== p.updatedAt && <div class="small warn">Newer than the last saved .bes file</div>}
              <button class="danger ghost small" onClick={async (e) => { e.stopPropagation(); if (await confirmBox({ title: 'Delete project', message: `Delete "${p.meta.number} ${p.meta.name}" from this browser? Your saved .bes files are not touched.`, okLabel: 'Delete', danger: true })) { await deleteProject(p.id); reload(); } }}>Delete</button>
            </div>
          ))}
        </div>
      )}
      {creating && <NewProject onClose={() => setCreating(false)} />}
      <p class="small muted about">BES works fully offline. Your drawings and projects stay on this computer. The Redline module annotates and overlays the client's PDF; it does not turn a flat PDF into editable CAD objects.</p>
    </div>
  );
}

function NewProject({ onClose }) {
  const [m, setM] = useState({ number: '', name: '', client: '', site: '' });
  const ok = m.number.trim() || m.name.trim();
  return (
    <Modal title="New project" onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button class="primary" disabled={!ok} onClick={async () => { await newProject(m); onClose(); }}>Create</button></>}>
      {['number', 'name', 'client', 'site'].map((k) => (
        <label class="field"><span>{{ number: 'Project number', name: 'Project name', client: 'Client', site: 'Site' }[k]}</span><input value={m[k]} onInput={(e) => setM({ ...m, [k]: e.currentTarget.value })} /></label>
      ))}
    </Modal>
  );
}
