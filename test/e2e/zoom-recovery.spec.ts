import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { closeAll, startGame } from './fairness-helpers';
import { stubSpeech } from './narrator-helpers';
import { pinchBlockers } from './zoom-helpers';

/**
 * Stage 14.9, the other ways a screen stayed blank:
 * - a tablet pinch-zoomed in on an earlier screen was stranded on the draw
 *   screen, which refused every pinch (`touch-action: none` on all of it):
 *   now only the canvas refuses (`pinchBlockers`; headless Chromium cannot
 *   dispatch a touch pinch), and the envelopes' holds still work by touch;
 * - the app's script failing to load (a stale shell naming a hashed asset
 *   that is gone) left an empty page on every load: index.html's boot
 *   watchdog now shows a notice with a Reload that drops the service worker
 *   and its cache (only when online); a slow download is waited out, and a
 *   stalled one says "Still loading…" with a plain reload;
 * - a render that throws used to unmount the whole app (React's default),
 *   and a reload landed in the same room state: the crash boundary shows a
 *   notice with Reload (caches dropped only when online) and Back to the start.
 */

const TABLET = { viewport: { width: 800, height: 1280 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

/**
 * Records every live `gesture*` / `touch*` listener (added and not removed)
 * with where it sits: `window`, `document`, `html`, `body`, or an
 * element's test id (or tag).
 */
async function recordGestureListeners(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    type Entry = { target: EventTarget; on: string; type: string; fn: unknown; passive: boolean };
    const live: Entry[] = [];
    (window as unknown as { __gestureListeners: Entry[] }).__gestureListeners = live;
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    const where = (t: EventTarget) =>
      t === window ? 'window' : t === document ? 'document' : t === document.documentElement ? 'html' : t === document.body ? 'body' : t instanceof Element ? (t.getAttribute('data-testid') ?? t.tagName.toLowerCase()) : 'other';
    EventTarget.prototype.addEventListener = function (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
      // Playwright's own injected script listens on window for its hit-target checks: not the app's.
      if (/^(gesture|touch)/.test(type) && !String(new Error().stack).includes('InjectedScript')) live.push({ target: this, on: where(this), type, fn, passive: typeof opts === 'object' && opts.passive === true });
      return add.call(this, type, fn, opts);
    };
    EventTarget.prototype.removeEventListener = function (type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions) {
      const i = live.findIndex((e) => e.target === this && e.type === type && e.fn === fn);
      if (i >= 0) live.splice(i, 1);
      return remove.call(this, type, fn, opts);
    };
  });
}
const gestureListeners = (page: Page) =>
  page.evaluate(() => (window as unknown as { __gestureListeners: { on: string; type: string; passive: boolean }[] }).__gestureListeners.map(({ on, type, passive }) => ({ on, type, passive })));

test('14.9: on a touch tablet the briefing hold still works by touch, and nothing but the canvas refuses a pinch', async ({ browser }) => {
  test.setTimeout(180_000);
  const { agents } = await startGame(browser, ['Host', 'Tab', 'Cy'], { draw: 120, slide: 1, vote: 30, guess: 10 }, {
    context: (i) => (i === 1 ? TABLET : undefined),
    setup: async (a) => {
      await recordGestureListeners(a.ctx);
      await stubSpeech(a.ctx);
      await a.ctx.addInitScript(() => localStorage.setItem('sketchy:narrator', 'off'));
    },
  });
  const [host, tab] = [agents[0]!, agents[1]!];
  try {
    const page = tab.page;
    const cdp = await tab.ctx.newCDPSession(page);
    // ---- briefing: the envelope (now `touch-action: pinch-zoom`) still opens on a one-finger hold and stays open (8.3.1) ----
    await expect(page.getByTestId('briefing')).toBeVisible({ timeout: 20_000 });
    await host.page.getByTestId('briefing').locator('h2').first().click();
    const env = (await page.getByTestId('envelope').boundingBox())!;
    const at = { x: env.x + env.width / 2, y: env.y + env.height * 0.8 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await expect(page.getByTestId('envelope-line')).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.getByTestId('envelope-line'), 'a held envelope stays open').toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByTestId('envelope-letter')).toHaveCount(0);
    expect(await pinchBlockers(page), 'briefing').toEqual([]);

    // ---- draw: only the canvas refuses a pinch; the mini envelope's hold works by touch too ----
    await host.page.getByTestId('host-continue').click();
    await expect(page.getByTestId('draw')).toBeVisible({ timeout: 20_000 });
    expect(await pinchBlockers(page), 'draw').toEqual([]);
    expect(await page.getByTestId('draw-canvas').evaluate((c) => getComputedStyle(c).touchAction), 'the canvas never pans or zooms (8.4)').toBe('none');
    // WebKit's gesture events (Chromium never fires them, so dispatch them by hand): a document-level
    // `gesturestart` cancel blocks pinch on the whole page in Safari whatever touch-action says (review round 2).
    const live = await gestureListeners(page);
    // Page-level: no gesture listener at all, and no non-passive touchstart / touchmove, the touch events whose cancel stops a pinch
    // (the speech unlock's touchend and React's portal listeners on body cannot).
    const pageLevel = live.filter((l) => ['window', 'document', 'html', 'body'].includes(l.on) && (l.type.startsWith('gesture') || (!l.passive && (l.type === 'touchstart' || l.type === 'touchmove'))));
    expect(pageLevel, 'no page-level gesture or cancelling touch listener during the draw').toEqual([]);
    for (const type of ['touchstart', 'touchmove']) expect(live, `the canvas keeps its non-passive ${type} guard`).toContainEqual({ on: 'draw-canvas', type, passive: false });
    for (const type of ['gesturestart', 'gesturechange']) expect(live.some((l) => l.on === 'draw-canvas' && l.type === type), `the canvas keeps its ${type} guard`).toBe(true);
    const cancelled = await page.evaluate(() => {
      const fire = (t: EventTarget, type: string) => !t.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
      const canvas = document.querySelector('[data-testid="draw-canvas"]')!;
      const top = document.querySelector('[data-testid="category"]')!;
      return { canvas: fire(canvas, 'gesturestart'), top: fire(top, 'gesturestart'), doc: fire(document, 'gesturestart'), change: fire(document, 'gesturechange') };
    });
    expect(cancelled, 'a pinch gesture is cancelled on the canvas only').toEqual({ canvas: true, top: false, doc: false, change: false });
    const mini = (await page.getByTestId('envelope-mini').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: mini.x + mini.width / 2, y: mini.y + mini.height / 2 }] });
    await expect(page.getByTestId('envelope-line')).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByTestId('envelope-letter')).toHaveCount(0);
  } finally {
    await closeAll(agents);
  }
});

/**
 * Counts the page's `caches.delete` calls in localStorage, so the count
 * survives the reload it precedes. (A cache of our own as a marker would
 * not do: the service worker's activate step deletes every cache but its
 * own, whoever reloaded.)
 */
async function countCacheDrops(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    if (typeof CacheStorage === 'undefined') return;
    const del = CacheStorage.prototype.delete;
    CacheStorage.prototype.delete = function (key: string) {
      localStorage.setItem('cache-drops', String(Number(localStorage.getItem('cache-drops') ?? 0) + 1));
      return del.call(this, key);
    };
  });
}
const cacheDrops = (page: Page) => page.evaluate(() => Number(localStorage.getItem('cache-drops') ?? 0));
/** A cache for the Reload to find, so emptying the caches has something to delete. */
const addCache = (page: Page) => page.evaluate(() => caches.open('marker-14-9').then((c) => c.put('/marker', new Response('x'))));
const createButton = (page: Page) => page.getByRole('button', { name: /Create/ });

test('14.9: the app script failing to load shows a notice whose Reload recovers, dropping the caches only when online', async ({ browser }) => {
  // Online: the Reload starts from a clean slate (no service worker, no caches).
  const online = await browser.newContext();
  await countCacheDrops(online);
  try {
    const page = await online.newPage();
    // A stale shell naming a hashed asset that is gone: every /assets/ script 404s.
    await page.route('**/assets/*.js', (r) => r.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    await expect(page.locator('#boot-fail'), 'the failed script shows the notice at once, not after the watchdog').toBeVisible({ timeout: 5_000 });
    await expect(page.locator('#boot-fail .boot-failed')).toContainText("Sketchy didn't load");
    await expect(page.locator('#boot-fail .boot-slow')).toBeHidden();
    await addCache(page);
    // The asset is back (a fresh shell): Reload recovers.
    await page.unroute('**/assets/*.js');
    await page.locator('#boot-reload').click();
    await expect(createButton(page)).toBeVisible();
    await expect(page.locator('#boot-fail')).toBeHidden();
    expect(await cacheDrops(page), 'online, Reload empties the caches').toBeGreaterThan(0);
  } finally {
    await online.close();
  }
  // Offline: the same Reload keeps every cache (the offline shell is the only way back in).
  const offline = await browser.newContext();
  await countCacheDrops(offline);
  try {
    const page = await offline.newPage();
    await page.route('**/assets/*.js', (r) => r.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    await expect(page.locator('#boot-fail')).toBeVisible({ timeout: 5_000 });
    await addCache(page);
    await offline.setOffline(true);
    await page.locator('#boot-reload').click();
    await page.waitForTimeout(500);
    await offline.setOffline(false);
    await page.unroute('**/assets/*.js');
    await page.goto('/');
    await expect(createButton(page)).toBeVisible();
    expect(await cacheDrops(page), 'offline, Reload keeps the caches').toBe(0);
  } finally {
    await offline.close();
  }
});

test('14.9: a slow first load is never called a failure; a stalled one says "Still loading…" and its Reload keeps the caches', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctx = await browser.newContext();
  await countCacheDrops(ctx);
  try {
    // Slow: the bundle takes 12 s, past the watchdog's 10 s check. No failure notice at any point; the app boots.
    const page = await ctx.newPage();
    await page.route('**/assets/*.js', async (r) => {
      await new Promise((res) => setTimeout(res, 12_000));
      await r.continue();
    });
    const start = Date.now();
    await page.goto('/', { waitUntil: 'commit' });
    while (!(await createButton(page).isVisible())) {
      expect(await page.locator('#boot-fail').isVisible(), `no notice ${Date.now() - start} ms into a slow load`).toBe(false);
      expect(Date.now() - start, 'the slow load boots').toBeLessThan(25_000);
      await page.waitForTimeout(250);
    }
    expect(Date.now() - start).toBeGreaterThan(11_000);
  } finally {
    await ctx.close();
  }
  // Stalled: the bundle never arrives. After BOOT_STALL_MS (30 s) the page says so, as a wait, not a failure.
  // A new context: the first one now has a service worker serving the bundle from its cache, past any route.
  const ctx2 = await browser.newContext();
  await countCacheDrops(ctx2);
  try {
    const stalled = await ctx2.newPage();
    // Held, never answered.
    await stalled.route('**/assets/*.js', () => {});
    await stalled.goto('/', { waitUntil: 'commit' });
    await addCache(stalled);
    const stallAt = Date.now();
    await expect(stalled.locator('#boot-fail .boot-slow')).toBeVisible({ timeout: 40_000 });
    expect(Date.now() - stallAt, 'only after BOOT_STALL_MS').toBeGreaterThan(25_000);
    await expect(stalled.locator('#boot-fail .boot-slow')).toContainText('Still loading');
    await expect(stalled.locator('#boot-fail .boot-failed')).toBeHidden();
    await stalled.unroute('**/assets/*.js');
    // The page is still loading (its bundle held), so a click would wait on it: press the button from inside.
    await stalled.evaluate(() => document.getElementById('boot-reload')!.click());
    await expect(createButton(stalled)).toBeVisible();
    expect(await cacheDrops(stalled), 'the stall\'s Reload keeps the caches').toBe(0);
  } finally {
    await ctx2.close();
  }
});

test('14.9: a screen that fails to render shows the crash notice, never a blank page; its Reload keeps the caches offline', async ({ browser }) => {
  const ctx = await browser.newContext();
  try {
    await countCacheDrops(ctx);
    const page = await ctx.newPage();
    let broke = false;
    // A room state the client cannot render (the roster missing): the stand-in for any render bug.
    await page.routeWebSocket(/\/ws/, (ws) => {
      const server = ws.connectToServer();
      server.onMessage((raw) => {
        const msg = JSON.parse(String(raw)) as { type: string; state?: Record<string, unknown> };
        if (msg.type === 'state' && msg.state && !broke) {
          broke = true;
          msg.state.players = null;
          ws.send(JSON.stringify(msg));
          return;
        }
        ws.send(raw);
      });
    });
    const crash = async () => {
      broke = false;
      await page.goto('/');
      await createButton(page).click();
      await expect(page.getByTestId('crash')).toBeVisible();
      await expect(page.getByTestId('crash-reload')).toBeVisible();
      expect(broke).toBe(true);
    };
    await crash();
    // Back to the start works from it.
    await page.getByTestId('crash-home').click();
    await expect(createButton(page)).toBeVisible();

    // Offline, Reload only reloads: the caches survive.
    await crash();
    await addCache(page);
    await ctx.setOffline(true);
    await page.getByTestId('crash-reload').click();
    await page.waitForTimeout(500);
    await ctx.setOffline(false);
    await page.goto('/');
    expect(await cacheDrops(page), 'offline, the crash Reload keeps the caches').toBe(0);
    // Online, it empties them.
    await crash();
    await Promise.all([page.waitForEvent('load'), page.getByTestId('crash-reload').click()]);
    expect(await cacheDrops(page), 'online, the crash Reload empties the caches').toBeGreaterThan(0);
  } finally {
    await ctx.close();
  }
});
