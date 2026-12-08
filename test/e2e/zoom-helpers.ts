import type { Locator, Page } from '@playwright/test';

/**
 * Stage 14.9: a zoomed-in screen never goes blank. Browser zoom on a laptop
 * (Ctrl/Cmd +) and a tablet's page zoom shrink the CSS viewport by the zoom
 * factor, so a 1366×768 laptop at 500% lays the page out at 273×154 CSS px.
 * These are the CSS viewports of common laptop and tablet screens at the
 * zoom steps browsers offer.
 */
const zoomed = (w: number, h: number, zoom: number) => ({ width: Math.floor(w / zoom), height: Math.floor(h / zoom), label: `${w}x${h}@${zoom * 100}%` });

export const ZOOM_SIZES: readonly { width: number; height: number; label: string }[] = [
  zoomed(1366, 768, 1.5),
  zoomed(1366, 768, 2),
  zoomed(1366, 768, 3),
  zoomed(1366, 768, 4),
  zoomed(1366, 768, 5),
  zoomed(1920, 1080, 2),
  zoomed(1920, 1080, 3),
  zoomed(1920, 1080, 5),
  zoomed(1280, 800, 2),
  zoomed(1280, 800, 3),
  zoomed(1280, 800, 5),
];

/**
 * Where `el` is on screen: its box cut down by the viewport and by every
 * ancestor that clips (overflow other than visible), whether that part is
 * enough of it (60% of the element, or half the viewport for a big one),
 * and whether the middle of that part is the element itself, not
 * something painted over it. `toward` is the wheel delta that would move
 * it into view; `at` is where to wheel: inside its nearest scroll
 * container when that is on screen, else the middle of the viewport.
 */
function where(el: Element): { ok: boolean; why: string; toward: { x: number; y: number }; at: { x: number; y: number } } {
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const r = el.getBoundingClientRect();
  let left = Math.max(r.left, 0);
  let top = Math.max(r.top, 0);
  let right = Math.min(r.right, vw);
  let bottom = Math.min(r.bottom, vh);
  let scroller: DOMRect | null = null;
  for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
    const s = getComputedStyle(a);
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const b = a.getBoundingClientRect();
    if (!scroller && /auto|scroll/.test(s.overflowX + s.overflowY) && (a.scrollHeight > a.clientHeight || a.scrollWidth > a.clientWidth)) scroller = b;
    left = Math.max(left, b.left);
    top = Math.max(top, b.top);
    right = Math.min(right, b.right);
    bottom = Math.min(bottom, b.bottom);
  }
  const area = r.width * r.height;
  const seen = Math.max(0, right - left) * Math.max(0, bottom - top);
  const toward = {
    x: r.right > vw ? Math.min(r.right - vw + 8, vw * 0.8) : r.left < 0 ? Math.max(r.left - 8, -vw * 0.8) : 0,
    y: r.bottom > vh ? Math.min(r.bottom - vh + 8, vh * 0.8) : r.top < 0 ? Math.max(r.top - 8, -vh * 0.8) : 0,
  };
  // A part of the element that is on screen but clipped by an ancestor: wheel it along that ancestor.
  if (toward.x === 0 && toward.y === 0 && seen < area) toward.y = r.bottom > bottom ? Math.min(r.bottom - bottom + 8, vh * 0.8) : Math.max(r.top - top - 8, -vh * 0.8);
  const at = scroller && scroller.bottom > 0 && scroller.top < vh && scroller.right > 0 && scroller.left < vw
    ? { x: (Math.max(scroller.left, 0) + Math.min(scroller.right, vw)) / 2, y: (Math.max(scroller.top, 0) + Math.min(scroller.bottom, vh)) / 2 }
    : { x: vw / 2, y: vh / 2 };
  if (area === 0) return { ok: false, why: `has no size (${Math.round(r.width)}×${Math.round(r.height)})`, toward, at };
  if (seen < Math.min(area * 0.6, vw * vh * 0.5)) return { ok: false, why: `only ${Math.round((seen / area) * 100)}% on screen`, toward, at };
  // Something painted over all of it (a header, a scrim): probe a 3×3 grid of its visible part; one point of its own is enough.
  if (getComputedStyle(el).pointerEvents !== 'none') {
    let cover: Element | null = null;
    let mine = false;
    for (const fx of [0.2, 0.5, 0.8]) {
      for (const fy of [0.2, 0.5, 0.8]) {
        const hit = document.elementFromPoint(left + (right - left) * fx, top + (bottom - top) * fy);
        if (hit && (el === hit || el.contains(hit))) mine = true;
        else cover ??= hit;
      }
    }
    // Under a sticky header, say: scroll on a little and look again.
    if (!mine && toward.x === 0 && toward.y === 0) toward.y = Math.min(r.height / 2, vh * 0.4);
    if (!mine) return { ok: false, why: `covered by ${cover ? `${cover.tagName.toLowerCase()}.${String(cover.getAttribute('class') ?? '').split(' ')[0]}` : 'nothing'}`, toward, at };
  }
  return { ok: true, why: '', toward, at };
}

/**
 * Whether a player can get `el` on screen the way a person would: it is
 * visible now, or wheeling the page (or the scroll container under the
 * pointer) brings it into view. A wheel never moves an `overflow: hidden`
 * box, so content clipped by one fails, as it would for the player.
 * Scroll positions are put back afterwards. Returns null or the problem.
 */
export async function reachProblem(page: Page, el: Locator): Promise<string | null> {
  const n = await el.count();
  if (n === 0) return 'missing';
  const first = el.first();
  if (!(await first.isVisible())) return 'not rendered';
  let last = '';
  for (let i = 0; i < 16; i++) {
    const w = await first.evaluate(where);
    if (w.ok) return null;
    last = w.why;
    if (w.toward.x === 0 && w.toward.y === 0) return last;
    const before = await first.evaluate((e) => JSON.stringify(e.getBoundingClientRect()));
    await page.mouse.move(w.at.x, w.at.y);
    await page.mouse.wheel(w.toward.x, w.toward.y);
    await page.waitForTimeout(60);
    if ((await first.evaluate((e) => JSON.stringify(e.getBoundingClientRect()))) === before) return `${last}, and scrolling does not move it`;
  }
  return last;
}

/** Scroll every scroller back to the top-left, so one check's scrolling never helps the next. */
export async function resetScroll(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const e of [document.documentElement, ...Array.from(document.querySelectorAll('*'))]) if (e.scrollTop || e.scrollLeft) e.scrollTo(0, 0);
  });
}

/**
 * Every selector in `primary` reachable on `page` at every size in
 * `sizes`; returns the problems as "label size: selector: why". The page is
 * put back to `restore`.
 */
export async function zoomSweep(page: Page, label: string, primary: readonly string[], restore: { width: number; height: number }, sizes = ZOOM_SIZES): Promise<string[]> {
  const out: string[] = [];
  for (const s of sizes) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(120);
    for (const sel of primary) {
      await resetScroll(page);
      const p = await reachProblem(page, page.locator(sel));
      if (!p) continue;
      out.push(`${label} ${s.label} (${s.width}×${s.height}): ${sel}: ${p}`);
      // For whoever fixes it: what the player saw, when ZOOM_SHOTS names a directory.
      if (process.env.ZOOM_SHOTS) await page.screenshot({ path: `${process.env.ZOOM_SHOTS}/${label.replace(/\W+/g, '-')}-${s.width}x${s.height}.png` });
    }
  }
  await resetScroll(page);
  await page.setViewportSize(restore);
  return out;
}

/**
 * Elements where a two-finger pinch would be refused: the browser zooms
 * only if every box from the touched element up to the root allows it, so
 * an element is a blocker when it or an ancestor has a `touch-action` that
 * leaves out pinch-zoom (`none`, or pan values alone). The draw canvas is
 * the one place that must refuse (8.4). Headless Chromium cannot dispatch
 * a touch pinch (`Input.synthesizePinchGesture` with touch does nothing),
 * so the rule the browser applies is checked instead. Returns a
 * description of each distinct blocking box.
 */
export async function pinchBlockers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const allows = (v: string) => v === 'auto' || v === 'manipulation' || v.includes('pinch-zoom');
    const out = new Set<string>();
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (el.closest('.draw-canvas')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      for (let a: Element | null = el; a; a = a.parentElement) {
        const v = getComputedStyle(a).touchAction;
        if (!allows(v)) {
          out.add(`${a.tagName.toLowerCase()}.${String(a.getAttribute('class') ?? '').split(' ')[0]} (touch-action: ${v})`);
          break;
        }
      }
    }
    return [...out];
  });
}
