// The Library module: parts and prices, exchange rates, symbols, typicals, company profiles, backup.
import { useEffect } from 'preact/hooks';
import { useLib, libUndo, libRedo, libStatus } from '../libstate.js';
import { useApp, navigate, toast } from '../state.js';
import { Catalogue } from './Catalogue.jsx';
import { Rates } from './Rates.jsx';
import { Symbols } from './Symbols.jsx';
import { Typicals } from './Typicals.jsx';
import { AdvisorRules } from './AdvisorRules.jsx';
import { Branding } from './Branding.jsx';
import { LibFile, backupDue } from './LibFile.jsx';

const SECTIONS = [
  { id: 'catalogue', label: 'Catalogue' },
  { id: 'rates', label: 'Rates & markups' },
  { id: 'symbols', label: 'Symbols' },
  { id: 'typicals', label: 'Typicals' },
  { id: 'advisor', label: 'Advisor' },
  { id: 'branding', label: 'Branding' },
  { id: 'backup', label: 'Backup' },
];

export function Library() {
  const store = useLib();
  const route = useApp((s) => s.route);
  const section = route.libSection || 'catalogue';
  useEffect(() => {
    const k = (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl || e.key.toLowerCase() !== 'z' && e.key.toLowerCase() !== 'y') return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return; // keep text undo in fields
      e.preventDefault();
      const redo = e.key.toLowerCase() === 'y' || e.shiftKey;
      const l = redo ? libRedo() : libUndo();
      if (l) toast(`${redo ? 'Redone' : 'Undone'}: ${l}`, 'info', 2500);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  if (!store) return <div class="page"><p>Loading library…</p></div>;
  const lib = store.lib;
  return (
    <div class="library">
      <div class="projbar">
        <b class="projname">Library</b>
        <nav class="tabs" role="tablist">
          {SECTIONS.map((s) => <button role="tab" aria-selected={section === s.id} class={section === s.id ? 'on' : ''} onClick={() => navigate({ libSection: s.id })}>{s.label}{s.id === 'backup' && backupDue(lib) ? <span class="badge" title="Backup due">!</span> : null}</button>)}
        </nav>
        <span class="grow" />
        <button class="small" disabled={!store.canUndo} title={store.canUndo ? `Undo ${store.undoLabel} (Ctrl+Z)` : 'Nothing to undo'} onClick={() => { const l = libUndo(); if (l) toast(`Undone: ${l}`, 'info', 2500); }} data-testid="lib-undo">Undo</button>
        <button class="small" disabled={!store.canRedo} title="Redo (Ctrl+Y)" onClick={() => { const l = libRedo(); if (l) toast(`Redone: ${l}`, 'info', 2500); }}>Redo</button>
        <span class="small muted" data-testid="lib-save-status">{libStatus.error ? <span class="warn">Save failed: {libStatus.error}</span> : libStatus.saving ? 'Saving…' : 'Saved in this browser'}</span>
      </div>
      <main class={`main lib-${section}`}>
        {section === 'catalogue' && <Catalogue store={store} />}
        {section === 'rates' && <Rates store={store} />}
        {section === 'symbols' && <Symbols store={store} />}
        {section === 'typicals' && <Typicals store={store} />}
        {section === 'advisor' && <AdvisorRules store={store} />}
        {section === 'branding' && <Branding store={store} />}
        {section === 'backup' && <LibFile store={store} />}
      </main>
    </div>
  );
}
