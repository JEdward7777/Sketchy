import { expect, type Page } from '@playwright/test';

/**
 * The draw screen's layout swept over a grid of viewports (phase 14 review
 * rounds 6–7): each page given (the host's and an agent's), resized, with
 * every category in the deck injected into the badge in turn, since the
 * longest word, not the longest name, squeezes the row most. It ends the read-aloud placement class of bugs: at every
 * size exactly one copy shows, wholly on screen and clear of every other
 * control, nothing in the top row or the tool rows overflows, the
 * countdown's digits stay inside their pill, Done stays beside Undo, the
 * page never scrolls sideways, and the button costs the canvas nothing.
 */

export const DRAW_SWEEP: readonly { width: number; height: number }[] = [
  // portrait phones and tablets
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 430, height: 932 },
  { width: 500, height: 900 },
  { width: 768, height: 1024 },
  { width: 1024, height: 1366 },
  // square and near-square windows (split screen)
  { width: 340, height: 340 },
  { width: 360, height: 360 },
  { width: 600, height: 600 },
  { width: 421, height: 400 },
  { width: 455, height: 412 },
  { width: 480, height: 420 },
  { width: 481, height: 420 },
  { width: 481, height: 540 },
  // a short window under 401 px wide: the portrait column with tight gaps (14.9)
  { width: 400, height: 360 },
  // short landscape phones
  { width: 568, height: 320 },
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 740, height: 360 },
  { width: 844, height: 390 },
  { width: 915, height: 412 },
  { width: 960, height: 541 },
  // tall landscape: tablets, laptops, a TV
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];

interface Metrics {
  readonly speak: { x: number; y: number; w: number; h: number }[];
  readonly hits: string[];
  readonly overflow: string[];
  readonly countdown: string | null;
  readonly doneVsUndo: number;
  readonly done: { x: number; y: number; w: number; h: number };
  readonly sideScroll: number;
  readonly canvas: { w: number; h: number };
  readonly swatches: { x: number; y: number; w: number; h: number }[];
}

/**
 * For each category: inject it, then read the layout (each read forces a
 * synchronous layout, so no frame needs to pass), once with every
 * read-aloud copy hidden (the canvas baseline) and once as shown.
 */
function measure(page: Page, categories: readonly string[]): Promise<{ category: string; baseline: { w: number; h: number }; m: Metrics }[]> {
  return page.evaluate((cats) => {
    const names = Array.from(document.querySelectorAll('.draw-top .category-name'));
    const original = names.map((n) => n.textContent);
    const hide = document.createElement('style');
    hide.textContent = '[data-testid="read-aloud"]{display:none !important}';
    const one = () => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const speakEls = Array.from(document.querySelectorAll('[data-testid="read-aloud"]')).filter(shown);
    const hits: string[] = [];
    for (const s of speakEls) {
      const a = s.getBoundingClientRect();
      const others = Array.from(document.querySelectorAll('button, [role="radio"], .countdown, .category-badge, .draw-progress, .draw-canvas-box'))
        .filter((o) => o !== s && !o.contains(s) && !s.contains(o) && shown(o));
      for (const o of others) {
        const b = o.getBoundingClientRect();
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 1 && h > 1) hits.push(`${o.getAttribute('data-testid') ?? o.className}`);
      }
    }
    const overflow: string[] = [];
    for (const row of Array.from(document.querySelectorAll('.draw-top, .draw-tools .tool-row'))) {
      for (const el of [row, ...Array.from(row.querySelectorAll('*'))]) {
        if (shown(el) && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) overflow.push(`${el.className || el.tagName} ${el.scrollWidth}>${el.clientWidth}`);
      }
    }
    let countdown: string | null = null;
    const pill = document.querySelector('.draw-top .countdown');
    const value = document.querySelector('.draw-top .countdown-value');
    if (pill && value) {
      const p = pill.getBoundingClientRect();
      const v = value.getBoundingClientRect();
      if (v.left < p.left - 1 || v.right > p.right + 1) countdown = `value ${v.left}–${v.right} outside pill ${p.left}–${p.right}`;
    }
    const undo = document.querySelector('[data-testid="undo"]')!.getBoundingClientRect();
    const done = document.querySelector('[data-testid="draw-done"]')!.getBoundingClientRect();
    const canvas = document.querySelector('[data-testid="draw-canvas"]')!.getBoundingClientRect();
    const swatches = Array.from(document.querySelectorAll('[data-testid^="color-"]')).map(box);
    return {
      speak: speakEls.map(box),
      hits,
      overflow,
      countdown,
      doneVsUndo: Math.abs(done.top - undo.top),
      done: { x: done.x, y: done.y, w: done.width, h: done.height },
      sideScroll: document.documentElement.scrollWidth - innerWidth,
      canvas: { w: canvas.width, h: canvas.height },
      swatches,
    };
    };
    const out = cats.map((category) => {
      for (const n of names) n.textContent = category;
      document.head.appendChild(hide);
      const c = document.querySelector('[data-testid="draw-canvas"]')!.getBoundingClientRect();
      const baseline = { w: c.width, h: c.height };
      hide.remove();
      return { category, baseline, m: one() };
    });
    names.forEach((n, idx) => (n.textContent = original[idx] ?? ''));
    return out;
  }, categories);
}

const settle = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** Sweep each page (on the draw screen) over `DRAW_SWEEP` with every one of `categories` in the badge; leaves them at `restore`. */
export async function sweepDrawLayout(pages: readonly Page[], categories: readonly string[], restore: { width: number; height: number }): Promise<void> {
  for (const [pi, page] of pages.entries()) {
    for (const vp of DRAW_SWEEP) {
      await page.setViewportSize(vp);
      await settle(page);
      for (const { category, baseline, m } of await measure(page, categories)) {
        const at = `${vp.width}×${vp.height}, page ${pi + 1}, "${category}"`;
        expect(m.speak, `one read-aloud copy at ${at}`).toHaveLength(1);
        const s = m.speak[0]!;
        expect(s.x >= 0 && s.y >= 0 && s.x + s.w <= vp.width && s.y + s.h <= vp.height, `read-aloud in view at ${at}: ${JSON.stringify(s)}`).toBe(true);
        expect(m.hits, `read-aloud clear of other controls at ${at}`).toEqual([]);
        expect(m.overflow, `nothing overflows in the top row or tool rows at ${at}`).toEqual([]);
        expect(m.countdown, `countdown digits inside the pill at ${at}`).toBeNull();
        expect(m.doneVsUndo, `Done beside Undo at ${at}`).toBeLessThanOrEqual(1);
        const d = m.done;
        expect(d.x >= 0 && d.y >= 0 && d.x + d.w <= vp.width && d.y + d.h <= vp.height, `Done in view at ${at}: ${JSON.stringify(d)}`).toBe(true);
        expect(m.sideScroll, `no sideways page scroll at ${at}`).toBeLessThanOrEqual(0);
        expect(m.canvas.w, `canvas width at ${at} (without the button: ${baseline.w})`).toBeGreaterThanOrEqual(baseline.w - 1);
        expect(m.canvas.h, `canvas height at ${at} (without the button: ${baseline.h})`).toBeGreaterThanOrEqual(baseline.h - 1);
        for (const [i, b] of m.swatches.entries()) {
          expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= vp.width && b.y + b.h <= vp.height, `swatch ${i + 1} in view at ${at}`).toBe(true);
          expect(b.w, `swatch ${i + 1} width at ${at}`).toBeGreaterThanOrEqual(28);
        }
      }
    }
    await page.setViewportSize(restore);
  }
}
