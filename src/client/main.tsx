import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CrashBoundary } from './components/CrashScreen';
import { speech } from './narrator/speech';
import { registerServiceWorker } from './register-sw';
import './styles.css';

// The app is running: index.html's boot watchdog (14.9) stands down.
(window as Window & { sketchyBooted?: () => void }).sketchyBooted?.();

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
createRoot(root).render(
  <StrictMode>
    <CrashBoundary>
      <App />
    </CrashBoundary>
  </StrictMode>,
);
registerServiceWorker();
// Listen for the first tap from the start, so the Create or Join tap unlocks speech on iOS (12.1.3).
speech();
