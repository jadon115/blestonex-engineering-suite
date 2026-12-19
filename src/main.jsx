import { render } from 'preact';
import { App } from './ui/App.jsx';
import { initApp, toast, autosaveNow } from './ui/state.js';
import './styles.css';

window.addEventListener('error', (e) => toast(`Unexpected error: ${e.message}`, 'error', 0));
window.addEventListener('unhandledrejection', (e) => toast(`Unexpected error: ${e.reason?.message || e.reason}`, 'error', 0));

initApp().catch((e) => toast(`Storage unavailable: ${e.message}`, 'error', 0));
render(<App />, document.getElementById('app'));

if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol !== 'file:') {
  // New versions install by themselves and the page reloads once onto them; projects and the library
  // live in IndexedDB and are not touched. Autosave first so nothing typed is lost.
  window.addEventListener('beforeunload', () => { autosaveNow(); });
  import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({
      immediate: true,
      onRegisteredSW(url, reg) {
        if (!reg) return;
        const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
        setInterval(check, 30 * 60 * 1000);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      },
      onOfflineReady() { toast('BES is ready to work offline.', 'ok'); },
    });
  });
}
