// Entry point of the hosted preview build: start the in-browser API, then the app.
import { createRoot } from 'react-dom/client';
import App from '../App';
import { setLocalBackend } from '../lib/api';
import '../styles.css';
import { handle, startLocalServer } from './localServer';

async function start() {
  await startLocalServer();
  setLocalBackend(handle);
  createRoot(document.getElementById('root')!).render(<App />);
}

start().catch((e) => {
  const el = document.getElementById('root');
  if (el) el.textContent = `SaafStop could not start in this browser: ${e instanceof Error ? e.message : String(e)}`;
});
