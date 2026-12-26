import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

/** Standalone (on-device) mode: the Android build loads index.html from file://, and ?local=1 forces it in a browser. */
function isLocalMode(): boolean {
  return location.protocol === 'file:' || new URLSearchParams(location.search).has('local');
}

async function boot() {
  if (isLocalMode()) {
    const { installLocalApi } = await import('./local/localApi');
    installLocalApi();
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
