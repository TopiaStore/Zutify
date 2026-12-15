import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import AuthGate from './auth/AuthGate.jsx';
import { registerServiceWorker, setupInstallPrompt } from './lib/pwa.js';

// The full application shell (all panel CSS + app code) is a separate chunk so
// the first paint — the auth card — never blocks on ~60 KiB of unused CSS.
let shellPromise = null;
function loadShell() {
  shellPromise = shellPromise || import('./AppShell.jsx');
  return shellPromise;
}
try {
  const cached = localStorage.getItem('rikimusicfy-auth-session');
  const publicPolicy = localStorage.getItem('rikimusicfy-auth-policy') === 'public';
  if (publicPolicy || (cached && cached.includes('"authenticated":true'))) loadShell();
} catch {                                                                   }
const AppShell = lazy(loadShell);

setupInstallPrompt();
registerServiceWorker();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthGate>
      <Suspense fallback={null}>
        <AppShell />
      </Suspense>
    </AuthGate>
  </React.StrictMode>
);
