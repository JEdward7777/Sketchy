import { expect, test, type Page } from '@playwright/test';
import { closeAll, drag, roles, skipBriefing, startGame, type Agent } from './fairness-helpers';

/**
 * The envelope's shape and the mini letter's placement (stage 13.3, the
 * first family game's O-23 and O-24).
 *
 * - O-23: the flap and the pocket meet with no gap. Sampled from real
 *   screenshots, light and dark, at a portrait, a small and a landscape
 *   phone, on the briefing envelope and on the mini envelope: every point
 *   just above the pocket's V is the flap's colour, every point just below
 *   it the pocket's, and the corners where the flap's edge used to leave a
 *   triangle of letter showing are flap. Held, the folded flap stands on
 *   the envelope's top edge at its full width.
 * - O-24: a held mini envelope's letter, with the deck's longest word and
 *   category, lies wholly inside the viewport, its word wholly inside the
 *   letter with nothing scrolled out of sight, at every listed phone size,
 *   on the draw screen, the "drawing filed" screen and the judging screen.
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
const SHAPE_SIZES = [
  [412, 915],
  [320, 568],
  [844, 390],
] as const;
/** The deck's longest word and longest category (data/words.json), with a little to spare. */
const LONG_WORD = 'first day of school';
const LONG_CATEGORY = 'Events & Holidays';

type Pt = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

/** The RGB of each CSS-pixel point in a screenshot of the viewport. Decoded in the page, so no PNG library is needed. */
async function colorsAt(page: Page, pts: readonly Pt[]): Promise<number[][]> {
  const png = await page.screenshot({ scale: 'css' });
  return page.evaluate(
    async ({ b64, pts }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      const g = canvas.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      return pts.map((p) => Array.from(g.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data.slice(0, 3)));
    },
    { b64: png.toString('base64'), pts },
  );
}

const near = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) <= 14);

/**
 * Where the flap and the pocket meet on a closed envelope, sampled. The
 * pocket's V runs from 30% of the height at the sides to 62% in the
 * middle (game.css). Points sit `d` px either side of it, clear of the
 * seal, the postage stamp and the label; the reference colours come from
 * the middle of the flap and the bottom corner of the pocket.
 */
async function seamProblems(page: Page, box: Box, mini: boolean): Promise<string[]> {
  const d = mini ? 2.5 : 4;
  const at = (fx: number, fy: number, dy = 0): Pt => ({ x: box.x + fx * box.width, y: box.y + fy * box.height + dy });
  const vee = (fx: number) => 0.3 + 0.32 * (1 - Math.abs(fx - 0.5) / 0.5);
  const above: [string, Pt][] = [];
  const below: [string, Pt][] = [];
  for (const fx of [0.04, 0.12, 0.2, 0.3, 0.38]) {
    for (const x of [fx, 1 - fx]) above.push([`above the V at ${x}`, at(x, vee(x), -d)]);
    if (fx <= 0.2) below.push([`below the V at ${fx}`, at(fx, vee(fx), d)]);
  }
  // The corners where the old triangle flap left the letter showing.
  for (const [x, y] of [
    [0.06, 0.18],
    [0.94, 0.18],
    [0.15, 0.3],
    [0.85, 0.3],
  ] as const) {
    above.push([`flap corner at ${x},${y}`, at(x, y)]);
  }
  const refs = [at(0.5, 0.15), at(0.08, 0.82)];
  const colors = await colorsAt(page, [...refs, ...above.map((p) => p[1]), ...below.map((p) => p[1])]);
  const [flap, pocket] = colors as [number[], number[]];
  const out: string[] = [];
  if (near(flap, pocket)) out.push(`flap and pocket references are the same colour ${flap}`);
  above.forEach(([what], i) => {
    const c = colors[2 + i]!;
    if (!near(c, flap)) out.push(`${what}: ${c} is not the flap ${flap}`);
  });
  below.forEach(([what], i) => {
    const c = colors[2 + above.length + i]!;
    if (!near(c, pocket)) out.push(`${what}: ${c} is not the pocket ${pocket}`);
  });
  return out;
}

/** The seam, light and dark, with motion reduced so the idle nudge never tilts the envelope mid-sample. */
async function shapeProblems(page: Page, testId: 'envelope' | 'envelope-mini', label: string): Promise<string[]> {
  const out: string[] = [];
  const env = page.getByTestId(testId);
  await env.scrollIntoViewIfNeeded();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.waitForTimeout(150);
    const box = (await env.boundingBox())!;
    out.push(...(await seamProblems(page, box, testId === 'envelope-mini')).map((p) => `${label} ${colorScheme}: ${p}`));
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  return out;
}

/** Held, the folded flap stands on the envelope's top edge at its full width, flap-coloured out to the sides. */
async function openFlapProblems(page: Page, label: string): Promise<string[]> {
  const env = page.getByTestId('envelope');
  await env.scrollIntoViewIfNeeded();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const box = (await env.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.85);
  await page.mouse.down();
  await expect(page.getByTestId('envelope-line')).toBeVisible();
  await page.waitForTimeout(500);
  const out = await page.evaluate(() => {
    const e = document.querySelector('[data-testid="envelope"]')!.getBoundingClientRect();
    const f = document.querySelector('[data-testid="envelope"] .envelope-flap')!.getBoundingClientRect();
    const o: string[] = [];
    if (Math.abs(f.left - e.left) > 1 || Math.abs(f.right - e.right) > 1) o.push(`open flap spans ${f.left}–${f.right}, envelope ${e.left}–${e.right}`);
    if (Math.abs(f.bottom - e.top) > 1) o.push(`open flap ends at ${f.bottom}, envelope top at ${e.top}`);
    return o;
  });
  // Beside the letter (7%–93% of the width), the folded flap's sides rise well above the top edge.
  const pts = [0.03, 0.97].map((fx) => ({ x: box.x + fx * box.width, y: box.y - 0.2 * box.height }));
  const flapColor = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--envelope-flap)';
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return (c.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  });
  const colors = await colorsAt(page, pts);
  colors.forEach((c, i) => {
    if (!near(c, flapColor)) out.push(`beside the letter at ${i ? 'right' : 'left'}: ${c} is not the flap ${flapColor}`);
  });
  await page.mouse.up();
  await expect(page.getByTestId('envelope-letter')).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  return out.map((p) => `${label}: ${p}`);
}

/**
 * Hold the mini envelope, swap in the longest word and category, and
 * measure: the letter inside the viewport, the word inside the letter,
 * nothing scrolled or clipped. Returns the problems, then lets go.
 */
async function miniLetterProblems(page: Page, label: string): Promise<string[]> {
  const mini = page.getByTestId('envelope-mini');
  await mini.scrollIntoViewIfNeeded();
  const m = (await mini.boundingBox())!;
  await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2);
  await page.mouse.down();
  await expect(page.getByTestId('envelope-line')).toBeVisible();
  const out = await page.evaluate(
    ({ word, category }) => {
      const line = document.querySelector('[data-testid="envelope-line"]')!;
      line.textContent = word;
      const cat = document.querySelector('[data-testid="envelope-letter"] .letter-category')!;
      cat.lastChild!.textContent = ` ${category}`;
      const letter = line.closest('.envelope-letter')! as HTMLElement;
      const o: string[] = [];
      const inside = (r: DOMRect, b: { left: number; top: number; right: number; bottom: number }, what: string, of: string) => {
        if (r.left < b.left - 0.5 || r.top < b.top - 0.5 || r.right > b.right + 0.5 || r.bottom > b.bottom + 0.5) {
          o.push(`${what} ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} is not inside ${of} ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
        }
      };
      const vp = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      const l = letter.getBoundingClientRect();
      inside(l, vp, 'letter', 'the viewport');
      const range = document.createRange();
      range.selectNodeContents(line);
      const text = range.getBoundingClientRect();
      inside(text, vp, 'word', 'the viewport');
      inside(text, l, 'word', 'the letter');
      const catBox = cat.getBoundingClientRect();
      inside(catBox, l, 'category', 'the letter');
      if (letter.scrollHeight > letter.clientHeight + 1) o.push(`letter scrolls: ${letter.scrollHeight} > ${letter.clientHeight}`);
      if (line.scrollWidth > line.clientWidth + 1) o.push(`word overflows its line: ${line.scrollWidth} > ${line.clientWidth}`);
      if (text.width < 40 || text.height < 16) o.push(`word too small to read: ${text.width}×${text.height}`);
      return o;
    },
    { word: LONG_WORD, category: LONG_CATEGORY },
  );
  await page.mouse.up();
  await expect(page.getByTestId('envelope-letter')).toHaveCount(0);
  return out.map((p) => `${label}: ${p}`);
}

async function everyPhone(page: Page, where: string): Promise<string[]> {
  const out: string[] = [];
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    out.push(...(await miniLetterProblems(page, `${where} ${width}×${height}`)));
  }
  await page.setViewportSize({ width: 412, height: 839 });
  return out;
}

test('the flap meets the pocket, and a held mini letter stays on screen', async ({ browser }) => {
  test.setTimeout(240_000);
  const { agents } = await startGame(browser, ['Ava', 'Bea', 'Cy'], { draw: 120, slide: 2, vote: 40, guess: 30 });
  try {
    const host = agents[0]!;
    const r = await roles(agents);
    // An agent who is neither the host nor the faker: a judge later.
    const a: Agent = agents.find((q) => q !== r.faker && q !== host)!;
    const p = a.page;

    // ---- O-23: the briefing envelope, closed and held ----
    await expect(p.getByTestId('envelope')).toBeVisible();
    const shape: string[] = [];
    for (const [width, height] of SHAPE_SIZES) {
      await p.setViewportSize({ width, height });
      shape.push(...(await shapeProblems(p, 'envelope', `briefing ${width}×${height}`)));
      shape.push(...(await openFlapProblems(p, `briefing held ${width}×${height}`)));
    }
    await p.setViewportSize({ width: 412, height: 839 });
    expect(shape).toEqual([]);
    await skipBriefing(host);

    // ---- the draw screen: the mini envelope's shape, then its letter ----
    await expect(p.getByTestId('envelope-mini')).toBeVisible({ timeout: 20_000 });
    const mini: string[] = [];
    for (const [width, height] of SHAPE_SIZES) {
      await p.setViewportSize({ width, height });
      mini.push(...(await shapeProblems(p, 'envelope-mini', `mini ${width}×${height}`)));
    }
    expect(mini).toEqual([]);
    expect(await everyPhone(p, 'draw')).toEqual([]);

    // ---- "drawing filed": the same mini, below the done list ----
    await drag(p);
    await p.getByTestId('draw-done').click();
    await expect(p.getByTestId('draw-waiting-status')).toBeVisible();
    expect(await everyPhone(p, 'filed')).toEqual([]);

    // ---- judging: a judge's own envelope ----
    for (const q of agents.filter((x) => x !== a)) {
      await drag(q.page);
      await q.page.getByTestId('draw-done').click();
    }
    for (const q of agents) {
      const target = q === r.faker ? agents.find((x) => x !== q)! : r.faker!;
      await expect(q.page.locator(`[data-testid="suspect"][data-target="${target.id}"] [data-testid="suspect-vote"]`)).toBeVisible({ timeout: 30_000 });
      await q.page.locator(`[data-testid="suspect"][data-target="${target.id}"] [data-testid="suspect-vote"]`).click();
      await q.page.getByTestId('lock-in').click();
    }
    await expect(r.faker!.page.getByTestId('guess-input')).toBeVisible({ timeout: 30_000 });
    await r.faker!.page.getByTestId('guess-input').fill(`${r.word}qq`);
    await r.faker!.page.getByTestId('guess-submit').click();
    await expect(p.getByTestId('judging')).toBeVisible({ timeout: 20_000 });
    expect(await everyPhone(p, 'judging')).toEqual([]);
  } finally {
    await closeAll(agents);
  }
});
