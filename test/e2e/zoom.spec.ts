import { expect, test, type BrowserContextOptions, type Page } from '@playwright/test';
import { closeAgent, closeAll, DARK_MS, drag, lastState, roles, startGame, type Agent } from './fairness-helpers';
import { stubSpeech } from './narrator-helpers';
import { createRoom, join, shot } from './round-helpers';
import { ZOOM_SIZES, pinchBlockers, zoomSweep } from './zoom-helpers';

/**
 * Stage 14.9 (owner report 2026-12-07): "the screen was completely blank"
 * on a laptop and a tablet after someone zoomed in, with no way back.
 * Browser zoom and a tablet's page zoom shrink the CSS viewport
 * (`ZOOM_SIZES`: laptop and tablet screens at 150–500%), which tipped the
 * big-screen display (and the draw screen) into fixed one-viewport layouts
 * that clipped everything but a sliver and could not scroll.
 *
 * Every screen a laptop player, a phone player resized the same way and
 * the display show, in every phase, is swept over `ZOOM_SIZES`: its primary
 * content and controls must be on screen or reachable by scrolling the way
 * a person would (`reachProblem`: a wheel never moves an `overflow: hidden`
 * box). Every screen also lets a pinch through everywhere but the draw
 * canvas (`pinchBlockers`), so a tablet zoomed in on one screen can zoom
 * back out on the next.
 */

test.setTimeout(420_000);

const LAPTOP: BrowserContextOptions = { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false };
const LAPTOP_VIEW = LAPTOP.viewport!;
/** The three smallest sizes, for phases too short to sweep twice (the 5 s unmask beat). */
const SMALLEST = [...ZOOM_SIZES].sort((a, b) => a.width * a.height - b.width * b.height).slice(0, 3);

/**
 * Short windows under 401 px wide, which take the portrait column (review
 * round 1): 400×360 fits it (also in DRAW_SWEEP); these two cannot, so the
 * draw screen must at least scroll to Done.
 */
const TIGHT_DRAW = [
  { width: 360, height: 300, label: 'split screen' },
  { width: 380, height: 250, label: 'split screen' },
];

const id = (t: string) => `[data-testid="${t}"]`;

async function phaseIs(a: Agent, name: string, timeout = 30_000): Promise<void> {
  await expect.poll(() => lastState(a.frames).phase.name, { timeout }).toBe(name);
}

/** Collects every problem, so one run reports every blank screen at once instead of the first. */
class Report {
  readonly problems: string[] = [];
  async sweep(page: Page, label: string, primary: readonly string[], restore: { width: number; height: number }, sizes = ZOOM_SIZES): Promise<void> {
    const found = await zoomSweep(page, label, primary.map((p) => (/^[a-z-]+$/.test(p) ? id(p) : p)), restore, sizes);
    // And a pinch can zoom back out from anywhere but the draw canvas (8.4).
    for (const b of await pinchBlockers(page)) found.push(`${label}: a pinch is refused on ${b}`);
    for (const f of found) console.log(f);
    this.problems.push(...found);
  }
  check(): void {
    expect(this.problems, `screens with nothing reachable at a zoomed-in size:\n${this.problems.join('\n')}`).toEqual([]);
  }
}

test('14.9: the first screens a fresh visit lands on, and the display lobby, at every zoom', async ({ browser }) => {
  const report = new Report();
  const host = await browser.newContext();
  const laptop = await browser.newContext(LAPTOP);
  const tablet = await browser.newContext({ viewport: { width: 1280, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  try {
    const hp = await host.newPage();
    const code = await createRoom(hp);
    await join(hp, 'Host', 'red');
    for (const [label, ctx] of [['laptop', laptop], ['tablet', tablet]] as const) {
      const page = await ctx.newPage();
      const restore = page.viewportSize()!;
      await page.goto('/');
      await report.sweep(page, `${label} landing`, ['input[name="code"]', 'button:has-text("Join room")', 'button:has-text("Create")'], restore);
      await page.goto(`/join/${code}`);
      await expect(page.getByTestId('join-form')).toBeVisible();
      await report.sweep(page, `${label} join`, ['input[name="name"]', 'button:has-text("Join the mission")', 'show-on-tv-btn'], restore);
      await page.goto(`/display/${code}`);
      await expect(page.getByTestId('display-roster').locator('li')).toHaveCount(1);
      await report.sweep(page, `${label} display lobby`, ['display-title', 'display-qr', 'display-roster', 'display-code'], restore);
      await shot(page, `14.9-display-lobby-${label}`);
    }
    // The host's lobby, and its dialogs, on a phone page zoomed the same way.
    const restore = hp.viewportSize()!;
    await report.sweep(hp, 'host lobby', ['start', 'room-code', 'header-code'], restore);
    await hp.getByTestId('header-code').click();
    await report.sweep(hp, 'host code dialog', ['code-close', 'code-qr'], restore);
    await hp.getByTestId('code-close').click();
    report.check();
  } finally {
    await Promise.all([host, laptop, tablet].map((c) => c.close().catch(() => {})));
  }
});

test('14.9: every phase on a laptop player, a phone player and the display, at every zoom', async ({ browser }) => {
  const report = new Report();
  const { code, agents } = await startGame(
    browser,
    ['Maya', 'Theo', 'Ana', 'Kai'],
    { draw: 150, slide: 6, vote: 150, guess: 120 },
    {
      start: false,
      context: (i) => (i === 1 ? LAPTOP : undefined),
      // Narrator off: nothing speaks over the sweep.
      setup: async (a) => {
        await stubSpeech(a.ctx);
        await a.ctx.addInitScript(() => localStorage.setItem('sketchy:narrator', 'off'));
      },
    },
  );
  const [host, theo] = [agents[0]!, agents[1]!];
  const phone = host.page.viewportSize()!;
  const tvCtx = await browser.newContext(LAPTOP);
  try {
    const tv = await tvCtx.newPage();
    await tv.goto(`/display/${code}`);
    await expect(tv.getByTestId('display-roster').locator('li')).toHaveCount(4);
    const sweepTv = (phase: string, extra: readonly string[], sizes = ZOOM_SIZES) => report.sweep(tv, `display ${phase}`, ['display-title', ...extra], LAPTOP_VIEW, sizes);

    // ---- lobby ----
    await report.sweep(theo.page, 'laptop lobby', ['player-chip', 'header-code'], LAPTOP_VIEW);
    // ---- briefing (the host holds it: a tap on the title) ----
    await host.page.getByTestId('start').click();
    await expect(host.page.getByTestId('briefing')).toBeVisible({ timeout: 20_000 });
    await host.page.getByTestId('briefing').locator('h2').first().click();
    const r1 = await roles(agents);
    await report.sweep(theo.page, 'laptop briefing', ['envelope'], LAPTOP_VIEW);
    await report.sweep(host.page, 'host briefing', ['envelope', 'host-continue'], phone);
    await sweepTv('briefing', ['display-code']);
    await host.page.getByTestId('host-continue').click();

    // ---- draw, its dialogs, and a reload straight into it at the smallest size ----
    await phaseIs(host, 'draw');
    const drawPrimary = ['draw-canvas', 'draw-done', 'undo', 'envelope-mini'];
    await report.sweep(theo.page, 'laptop draw', drawPrimary, LAPTOP_VIEW);
    await report.sweep(agents[2]!.page, 'phone draw', drawPrimary, phone, [...ZOOM_SIZES, ...TIGHT_DRAW]);
    await sweepTv('draw', ['display-agent']);
    await theo.page.getByTestId('rules-open').first().click();
    await report.sweep(theo.page, 'laptop draw rules', ['rules-close', 'rules-scoring'], LAPTOP_VIEW);
    await theo.page.keyboard.press('Escape');
    await theo.page.getByTestId('header-code').click();
    await report.sweep(theo.page, 'laptop draw code dialog', ['code-close', 'code-qr'], LAPTOP_VIEW);
    await theo.page.getByTestId('code-close').click();
    await host.page.getByTestId('host-menu').click();
    await report.sweep(host.page, 'host menu', ['host-menu-close', 'host-end-ask'], phone);
    await host.page.getByTestId('host-menu-close').click();
    await theo.page.setViewportSize(SMALLEST[0]!);
    await theo.page.reload();
    await expect(theo.page.getByTestId('draw')).toBeVisible();
    await report.sweep(theo.page, 'laptop draw after a reload', drawPrimary, LAPTOP_VIEW, SMALLEST);
    for (const p of agents) {
      await drag(p.page);
      await p.page.getByTestId('draw-done').click();
    }

    // ---- slideshow, then browse ----
    await phaseIs(host, 'slideshow');
    await report.sweep(theo.page, 'laptop slideshow', ['slide'], LAPTOP_VIEW);
    await sweepTv('slideshow', ['evidence-card']);
    await phaseIs(host, 'browse', 90_000);
    await report.sweep(theo.page, 'laptop browse', ['browse-card', 'suspect-vote', 'lock-bar'], LAPTOP_VIEW);
    await sweepTv('browse', ['evidence-card']);
    for (const p of agents) {
      const target = p === r1.faker ? agents.find((q) => q !== p)! : r1.faker!;
      await p.page.locator(`[data-testid="suspect"][data-target="${target.id}"] [data-testid="suspect-vote"]`).click();
      await p.page.getByTestId('lock-in').click();
    }

    // ---- unmask (a 5 s beat: the smallest sizes only), guess, judging ----
    await phaseIs(host, 'unmask');
    await report.sweep(theo.page, 'laptop unmask', ['faker-reveal'], LAPTOP_VIEW, SMALLEST);
    await phaseIs(host, 'guess', 10_000);
    const faker = r1.faker!;
    const judge = theo === faker ? agents[2]! : theo;
    await report.sweep(faker.page, `${faker === theo ? 'laptop' : 'phone'} guess (faker)`, ['guess-input', 'guess-submit'], faker === theo ? LAPTOP_VIEW : phone);
    await report.sweep(judge.page, `${judge === theo ? 'laptop' : 'phone'} guess (agent)`, ['guess-waiting'], judge === theo ? LAPTOP_VIEW : phone);
    await sweepTv('guess', []);
    await faker.page.getByTestId('guess-input').fill('zzzz');
    await faker.page.getByTestId('guess-submit').click();
    await phaseIs(host, 'judging');
    await report.sweep(judge.page, `${judge === theo ? 'laptop' : 'phone'} judging`, ['guess-text', 'judge-accept', 'judge-reject'], judge === theo ? LAPTOP_VIEW : phone);
    await sweepTv('judging', ['display-guess']);
    for (const p of agents) if (p !== faker) await p.page.getByTestId('judge-reject').click();

    // ---- round results (the host holds them) ----
    await phaseIs(host, 'results');
    await host.page.getByTestId('results').locator('h2').first().click();
    await report.sweep(theo.page, 'laptop results', ['results-word', 'score-row'], LAPTOP_VIEW);
    await report.sweep(host.page, 'host results', ['results-word', 'host-continue'], phone);
    await sweepTv('results', ['results-word']);
    await host.page.getByTestId('host-continue').click();

    // ---- scrubbed: a faker who is neither the host nor the laptop goes dark ----
    let r = await roles(agents, r1.no);
    while (r.faker === host || r.faker === theo) {
      await host.page.getByTestId('host-continue').click().catch(() => {});
      for (const p of r.seated) {
        await expect(p.page.getByTestId('draw')).toBeVisible({ timeout: 30_000 });
        await drag(p.page);
        await p.page.getByTestId('draw-done').click();
      }
      for (const p of r.seated) {
        await expect(p.page.getByTestId('evidence')).toBeVisible({ timeout: 60_000 });
        const target = p === r.faker ? r.seated.find((q) => q !== p)! : r.faker!;
        await p.page.locator(`[data-testid="suspect"][data-target="${target.id}"] [data-testid="suspect-vote"]`).click();
        await p.page.getByTestId('lock-in').click();
      }
      await phaseIs(host, 'guess', 30_000);
      await r.faker!.page.getByTestId('guess-input').fill('zzzz');
      await r.faker!.page.getByTestId('guess-submit').click();
      await phaseIs(host, 'judging');
      for (const p of r.seated) if (p !== r.faker) await p.page.getByTestId('judge-reject').click();
      await phaseIs(host, 'results');
      await host.page.getByTestId('host-continue').click();
      r = await roles(agents, r.no);
    }
    await closeAgent(r.faker!);
    await phaseIs(host, 'scrubbed', DARK_MS + 15_000);
    await report.sweep(theo.page, 'laptop scrubbed', ['scrubbed-text'], LAPTOP_VIEW);
    await sweepTv('scrubbed', []);

    // ---- pause: another agent goes dark next round, leaving two ----
    const r3 = await roles(agents, r.no);
    const leaving = r3.seated.find((a) => a !== host && a !== theo)!;
    await closeAgent(leaving);
    await expect(host.page.getByTestId('paused')).toBeVisible({ timeout: DARK_MS + 15_000 });
    await report.sweep(theo.page, 'laptop paused', ['paused'], LAPTOP_VIEW);
    await report.sweep(host.page, 'host paused', [`${id('paused')} ${id('host-end-ask')}`], phone);
    // The scrim covers the headline by design: the pause card is what the room reads.
    await report.sweep(tv, 'display paused', ['display-paused', `${id('display-paused')} h2`], LAPTOP_VIEW);

    // ---- final results: the host ends the game from the pause ----
    await host.page.getByTestId('paused').getByTestId('host-end-ask').click();
    await host.page.getByTestId('host-end').click();
    await phaseIs(host, 'final');
    await report.sweep(theo.page, 'laptop final', ['podium', 'leave-mission'], LAPTOP_VIEW);
    await report.sweep(host.page, 'host final', ['podium', 'play-again'], phone);
    await sweepTv('final', ['podium']);
    await shot(tv, '14.9-display-final');
    report.check();
  } finally {
    await tvCtx.close().catch(() => {});
    await closeAll(agents);
  }
});
