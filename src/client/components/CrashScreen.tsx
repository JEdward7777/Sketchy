/**
 * Stage 14.9: never a blank page. Without a boundary, React unmounts the
 * whole app when a render throws, leaving only the page background, and a
 * reload lands in the same room state and throws again: a blank screen
 * that "stays blank". The boundary shows what happened and two ways out:
 * reload with a fresh copy of the app (the service worker and its shell
 * cache dropped when online, `freshReload`), or go back to the landing page.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './ui';

/**
 * Unregister the service worker and empty its caches, then reload: the next
 * load is straight from the network. Offline it only reloads: the cached
 * shell is then the one thing that can still open the app.
 */
export async function freshReload(): Promise<void> {
  if (!navigator.onLine) {
    location.reload();
    return;
  }
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    if ('caches' in window) for (const key of await caches.keys()) await caches.delete(key);
  } catch {
    // Reload anyway: the shell is network-first (sw-policy.ts).
  }
  location.reload();
}

export class CrashBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('render failed', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="screen screen-center" data-testid="crash">
        <section className="panel stack" role="alert">
          <h2 className="panel-title">HQ lost the signal</h2>
          <p className="muted">Something on this screen broke. Reload to get back in; you'll keep your agent.</p>
          <Button wide onClick={() => void freshReload()} data-testid="crash-reload">
            Reload
          </Button>
          <Button wide variant="secondary" onClick={() => location.assign('/')} data-testid="crash-home">
            Back to the start
          </Button>
        </section>
      </main>
    );
  }
}
