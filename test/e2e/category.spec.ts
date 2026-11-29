import { expect, test, type Page } from '@playwright/test';
import { closeAll, drag, roles, skipBriefing, startGame, type Agent } from './fairness-helpers';

/**
 * The category badge is never cut short (stage 13.3, after the first
 * family game): the faker plays from it. On every screen that shows it, at
 * every listed phone size (and the display at TV and laptop sizes), with
 * the deck's longest categories swapped in, the badge's name:
 *
 * - is not clipped (scrollWidth ≤ clientWidth, scrollHeight ≤ clientHeight,
 *   for the name and the whole badge), has no ellipsis and no line clamp;
 * - never splits a word across lines, and takes at most two lines;
 * - lies inside the badge, and the badge inside the viewport.
 */

const PHONES = [
  [360, 640],
  [375, 667],
  [390, 844],
  [412, 915],
  [320, 568],
  [568, 320],
  [667, 375],
  [844, 390],
] as const;
const SCREENS = [
  [1920, 1080],
  [1280, 720],
] as const;
/** The longest categories in data/words.json, and the one with the longest single word. */
const CATEGORIES = ['Events & Holidays', 'Weather & Seasons', 'Around the House', 'Activities'];

async function badgeProblems(page: Page, label: string): Promise<string[]> {
  return page.evaluate(
    ({ cats, label }) => {
      const out: string[] = [];
      const badges = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="category"]')).filter((b) => b.getBoundingClientRect().width > 0);
      if (badges.length === 0) return [`${label}: no category badge on screen`];
      for (const cat of cats) {
        for (const badge of badges) badge.querySelector('.category-name')!.textContent = cat;
        for (const badge of badges) {
          const name = badge.querySelector<HTMLElement>('.category-name')!;
          const at = `${label} "${cat}"`;
          const s = getComputedStyle(name);
          if (s.textOverflow === 'ellipsis') out.push(`${at}: ellipsis`);
          const clamp = s.getPropertyValue('-webkit-line-clamp');
          if (clamp && clamp !== 'none') out.push(`${at}: line clamp ${clamp}`);
          if (name.scrollWidth > name.clientWidth + 1) out.push(`${at}: name scrolls sideways ${name.scrollWidth} > ${name.clientWidth}`);
          if (name.scrollHeight > name.clientHeight + 1) out.push(`${at}: name scrolls down ${name.scrollHeight} > ${name.clientHeight}`);
          if (badge.scrollWidth > badge.clientWidth + 1) out.push(`${at}: badge scrolls sideways ${badge.scrollWidth} > ${badge.clientWidth}`);
          const b = badge.getBoundingClientRect();
          const n = name.getBoundingClientRect();
          if (b.left < -0.5 || b.right > innerWidth + 0.5) out.push(`${at}: badge ${Math.round(b.left)}–${Math.round(b.right)} outside the viewport 0–${innerWidth}`);
          if (n.left < b.left - 0.5 || n.right > b.right + 0.5 || n.top < b.top - 0.5 || n.bottom > b.bottom + 0.5) out.push(`${at}: name spills out of the badge`);
          // Every word on one line; at most two lines in all.
          const text = name.firstChild as Text;
          const tops = new Set<number>();
          let i = 0;
          for (const word of cat.split(' ')) {
            const start = text.data.indexOf(word, i);
            i = start + word.length;
            const range = document.createRange();
            range.setStart(text, start);
            range.setEnd(text, i);
            const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
            const lines = new Set(rects.map((r) => Math.round(r.top)));
            if (lines.size > 1) out.push(`${at}: "${word}" split across ${lines.size} lines`);
            for (const t of lines) tops.add(t);
            const whole = range.getBoundingClientRect();
            if (whole.right > n.right + 1 || whole.left < n.left - 1) out.push(`${at}: "${word}" runs past the name's box`);
          }
          if (tops.size > 2) out.push(`${at}: ${tops.size} lines`);
        }
      }
      return out;
    },
    { cats: CATEGORIES, label },
  );
}

async function atSizes(page: Page, where: string, sizes: readonly (readonly [number, number])[] = PHONES): Promise<string[]> {
  const out: string[] = [];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(80);
    out.push(...(await badgeProblems(page, `${where} ${width}×${height}`)));
  }
  await page.setViewportSize({ width: 412, height: 839 });
  return out;
}

test('the category badge is never truncated or split mid-word, on every screen and phone size', async ({ browser }) => {
  test.setTimeout(240_000);
  const { code, agents } = await startGame(browser, ['Ava', 'Bea', 'Cy'], { draw: 120, slide: 3, vote: 60, guess: 60 });
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  try {
    const host = agents[0]!;
    const r = await roles(agents);
    const a: Agent = agents.find((q) => q !== r.faker && q !== host)!;
    const p = a.page;
    const tv = await tvCtx.newPage();
    await tv.goto(`/display/${code.toLowerCase()}`);
    const display = tv.getByTestId('display');
    const problems: string[] = [];

    await expect(p.getByTestId('envelope')).toBeVisible();
    problems.push(...(await atSizes(p, 'briefing')));
    await expect(display).toHaveAttribute('data-phase', 'briefing');
    problems.push(...(await atSizes(tv, 'display briefing', SCREENS)));
    await skipBriefing(host);

    await expect(p.getByTestId('draw-canvas')).toBeVisible({ timeout: 20_000 });
    problems.push(...(await atSizes(p, 'draw')));
    await expect(display).toHaveAttribute('data-phase', 'draw');
    problems.push(...(await atSizes(tv, 'display draw', SCREENS)));

    await drag(p);
    await p.getByTestId('draw-done').click();
    await expect(p.getByTestId('draw-waiting-status')).toBeVisible();
    problems.push(...(await atSizes(p, 'filed')));

    for (const q of agents.filter((x) => x !== a)) {
      await drag(q.page);
      await q.page.getByTestId('draw-done').click();
    }
    await expect(p.getByTestId('evidence')).toHaveAttribute('data-phase', 'slideshow', { timeout: 20_000 });
    problems.push(...(await atSizes(p, 'slideshow')));
    await expect(p.getByTestId('evidence')).toHaveAttribute('data-phase', 'browse', { timeout: 30_000 });
    problems.push(...(await atSizes(p, 'browse')));

    for (const q of agents) {
      const target = q === r.faker ? agents.find((x) => x !== q)! : r.faker!;
      await q.page.locator(`[data-testid="suspect"][data-target="${target.id}"] [data-testid="suspect-vote"]`).click();
      await q.page.getByTestId('lock-in').click();
    }
    await expect(p.getByTestId('unmask')).toBeVisible({ timeout: 20_000 });
    problems.push(...(await atSizes(p, 'unmask')));
    await expect(p.getByTestId('guess')).toBeVisible({ timeout: 20_000 });
    problems.push(...(await atSizes(p, 'guess')));
    problems.push(...(await atSizes(r.faker!.page, 'guess (faker)')));
    await r.faker!.page.getByTestId('guess-input').fill(`${r.word}qq`);
    await r.faker!.page.getByTestId('guess-submit').click();
    await expect(p.getByTestId('judging')).toBeVisible({ timeout: 20_000 });
    problems.push(...(await atSizes(p, 'judging')));

    expect(problems).toEqual([]);
  } finally {
    await tvCtx.close();
    await closeAll(agents);
  }
});
