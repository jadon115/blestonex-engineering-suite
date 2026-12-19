import { render } from 'preact';
import { App } from './ui/App.jsx';
import { initApp, toast } from './ui/state.js';
import './styles.css';

window.addEventListener('error', (e) => toast(`Unexpected error: ${e.message}`, 'error', 0));
window.addEventListener('unhandledrejection', (e) => toast(`Unexpected error: ${e.reason?.message || e.reason}`, 'error', 0));

initApp().catch((e) => toast(`Storage unavailable: ${e.message}`, 'error', 0));
render(<App />, document.getElementById('app'));

if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol !== 'file:') {
  import('virtual:pwa-register').then(({ registerSW }) => {
    const update = registerSW({
      onNeedRefresh() { toast('A new version of BES is ready. Save your work, then click here to update.', 'info', 0); window.__besUpdate = () => update(true); },
      onOfflineReady() { toast('BES is ready to work offline.', 'ok'); },
    });
  });
}
