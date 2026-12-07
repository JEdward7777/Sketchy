import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { type Agent, FAKER_LINE, closeAll, drag, lastState, openAgent, roles, skipBriefing, startGame } from './fairness-helpers';
import { spoken, stubSpeech } from './narrator-helpers';
import { sweepDrawLayout } from './draw-sweep';
import { createRoom, join, shot } from './round-helpers';

/**
 * Phase 14 (decision 0032), the second family playtest:
 * - 14.2: the name screen's "Show on a TV" opens `/display/<code>` and
 *   never creates a player or stores a token;
 * - 14.4: the read-aloud button, the same markup for faker and agent,
 *   speaking each one's own card on that phone only, sending nothing;
 * - 14.5: the host removes a connected agent mid-draw (a double tap never
 *   confirms); a non-faker's round goes on, the faker's is scrubbed
 *   (decision 0033); the removed phone stops, stays stopped across a
 *   reload, and offers Rejoin;
 * - 14.6: tapping the header's room code shows the code and join QR;
 * - 14.7: "Leave this mission" on the final results;
 * - 14.1 / 14.4 / O-28: the draw screen (host and agent) swept over a grid
 *   of viewports with every category (nine inks, one read-aloud copy,
 *   nothing overflowing).
 */

/** Every category in the deck, for the layout sweep (the longest word, not the longest name, squeezes most). */
const CATEGORIES = (() => {
  const deck = JSON.parse(readFileSync(new URL('../../data/words.json', import.meta.url), 'utf8')) as { difficulties: Record<string, { category: string }[]> };
  return [...new Set(Object.values(deck.difficulties).flat().map((e) => e.category))];
})();

const tokenOf = (page: Page, code: string) => page.evaluate((c) => localStorage.getItem(`sketchy:token:${c}`), code);
const intentCount = (a: Agent) => a.frames.sent.filter((m) => m.type !== 'ping').length;

test('14.2: landing → room code → name screen → "Show on a TV" opens the display without taking a seat', async ({ browser }) => {
  const host = await openAgent(browser, 'Host', 'red');
  const tv = await openAgent(browser, 'TV', 'blue');
  try {
    const code = await createRoom(host.page);
    await join(host.page, host.name, host.color);
    await tv.page.goto('/');
    await tv.page.locator('input[name="code"]').fill(code.toLowerCase());
    await tv.page.getByRole('button', { name: 'Join room' }).click();
    await expect(tv.page.getByTestId('join-form')).toBeVisible();
    await tv.page.getByTestId('show-on-tv').scrollIntoViewIfNeeded();
    await shot(tv.page, '14-join-show-on-tv');
    await tv.page.getByTestId('show-on-tv-btn').click();
    await expect(tv.page).toHaveURL(new RegExp(`/display/${code}$`));
    await expect(tv.page.getByTestId('display-roster')).toBeVisible();
    await expect(tv.page.getByTestId('display-roster').locator('li')).toHaveCount(1);
    // No join ever left the TV, it holds no token, and the room still has one agent.
    expect(tv.frames.sent.filter((m) => m.type === 'join' || m.type === 'rejoin' || m.type === 'rejoinAs')).toEqual([]);
    expect(await tokenOf(tv.page, code)).toBeNull();
    expect(lastState(host.frames).players).toHaveLength(1);
    expect(tv.frames.sent.filter((m) => m.type === 'hello').at(-1)).toMatchObject({ display: true });
  } finally {
    await closeAll([host, tv]);
  }
});

test('14.4–14.7 in one game: read aloud, room-code QR, removing a connected agent mid-draw, Rejoin, Leave at final', async ({ browser }) => {
  test.setTimeout(180_000);
  const { code, agents } = await startGame(browser, ['Host', 'Bea', 'Cal', 'Dee'], { draw: 90, slide: 1, vote: 30, guess: 10 }, { setup: (a) => stubSpeech(a.ctx) });
  const host = agents[0]!;
  try {
    const r = await roles(agents);
    const fakerAgent = r.faker!;

    // ---- 14.4 on the briefing: the same button on every phone; each hears its own card; nothing is sent. ----
    await shot(agents[1]!.page, '14-briefing-read-aloud');
    const markup: string[] = [];
    for (const a of agents) {
      const btn = a.page.locator('[data-testid="read-aloud"]:visible');
      await expect(btn).toBeVisible();
      markup.push(await btn.evaluate((el) => el.outerHTML));
    }
    expect(new Set(markup).size).toBe(1);
    expect(markup[0]).not.toContain(r.word);
    for (const a of agents) {
      const before = intentCount(a);
      await a.page.locator('[data-testid="read-aloud"]:visible').click();
      await expect.poll(async () => (await spoken(a.page)).some((s) => s.text.includes(a === fakerAgent ? FAKER_LINE : `secret word is ${r.word}`))).toBe(true);
      const lines = (await spoken(a.page)).map((s) => s.text);
      if (a === fakerAgent) expect(lines.some((t) => t.toLowerCase().includes(r.word.toLowerCase()))).toBe(false);
      else expect(lines.some((t) => t.includes(FAKER_LINE))).toBe(false);
      await a.page.waitForTimeout(300);
      expect(intentCount(a), `${a.name} sent nothing for read aloud`).toBe(before);
    }

    // ---- 14.6: the room code in the header shows the code and the join QR, the same on every phone. ----
    const bea = agents[1]!;
    await bea.page.getByTestId('header-code').click();
    const dialog = bea.page.getByTestId('code-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('code-dialog-code')).toHaveText(code);
    await expect(dialog.getByTestId('code-dialog-link')).toHaveText(new RegExp(`/join/${code}$`));
    await expect(dialog.getByTestId('code-qr').locator('svg title')).toHaveText(`Join room ${code}`);
    await shot(bea.page, '14-code-dialog');
    await bea.page.getByTestId('code-close').click();
    await expect(dialog).toBeHidden();
    expect(lastState(host.frames).paused).toBeNull();

    // ---- into the draw ----
    await skipBriefing(host);
    for (const a of agents) await expect(a.page.getByTestId('draw')).toBeVisible({ timeout: 30_000 });
    const mini: string[] = [];
    // Two placements on the draw screen (CSS shows one): the same pair of buttons on every phone.
    for (const a of agents) mini.push((await a.page.locator('[data-testid="read-aloud"]').evaluateAll((els) => els.map((e) => e.outerHTML))).join('\n'));
    expect(new Set(mini).size).toBe(1);

    // ---- 14.1 / 14.4 / O-28: the draw screen, the host's and an agent's, over every viewport in draw-sweep.ts with
    // every category: nine inks in view, one read-aloud copy on screen and clear of every control, nothing overflowing. ----
    await shot(bea.page, '14-draw-412x839');
    await sweepDrawLayout([host.page, bea.page], CATEGORIES, { width: 412, height: 839 });

    // ---- 14.5: the host removes a connected agent mid-draw. ----
    const gone = agents.find((a) => a !== host && a !== fakerAgent)!;
    for (const a of agents.filter((x) => x !== gone)) {
      await drag(a.page);
      await a.page.getByTestId('draw-done').click();
    }
    await expect(gone.page.getByTestId('draw')).toBeVisible();
    await host.page.getByTestId('host-menu').click();
    const tools = host.page.getByTestId('host-tools');
    const removes = () => host.frames.sent.filter((m) => m.type === 'host:remove').length;
    // A double tap on Remove never confirms: Keep takes its slot, and the confirm ignores taps at first.
    await tools.getByRole('button', { name: `Remove ${gone.name}` }).dblclick();
    await host.page.waitForTimeout(500);
    expect(removes()).toBe(0);
    if (await tools.getByRole('button', { name: `Keep ${gone.name}` }).isVisible()) await tools.getByRole('button', { name: `Keep ${gone.name}` }).click();
    // Remove, then the confirm at once (inside REMOVE_CONFIRM_ARM_MS): ignored.
    await tools.getByRole('button', { name: `Remove ${gone.name}` }).click();
    await tools.getByRole('button', { name: `Yes, remove ${gone.name}` }).click();
    await host.page.waitForTimeout(100);
    expect(removes()).toBe(0);
    // A deliberate confirm goes through.
    await host.page.waitForTimeout(400);
    await tools.getByRole('button', { name: `Yes, remove ${gone.name}` }).click();
    await expect.poll(removes).toBe(1);
    await host.page.getByTestId('host-menu-close').click();
    await expect(gone.page.getByTestId('removed')).toBeVisible();
    await expect(gone.page.getByTestId('removed')).toContainText('The host removed you from the mission');
    await shot(gone.page, '14-removed');
    // A non-faker removed mid-draw: the round goes on without them (decision 0033); everyone else had filed, so the slideshow starts.
    for (const a of agents.filter((x) => x !== gone)) await expect(a.page.getByTestId('evidence')).toBeVisible({ timeout: 15_000 });
    expect(lastState(host.frames).round!.cards).not.toContain(gone.id);
    // No reconnect on its own, not even after a reload: still the removed panel, and still removed in state.
    const rejoins = () => gone.frames.sent.filter((m) => m.type === 'rejoin').length;
    const sentBefore = rejoins();
    await gone.page.waitForTimeout(4_000);
    await expect(gone.page.getByTestId('removed')).toBeVisible();
    await gone.page.reload();
    await expect(gone.page.getByTestId('removed')).toBeVisible();
    await gone.page.waitForTimeout(2_000);
    await expect(gone.page.getByTestId('removed')).toBeVisible();
    expect(rejoins()).toBe(sentBefore);
    expect(lastState(host.frames).players.find((p) => p.id === gone.id)).toMatchObject({ removed: true, connected: false });
    // Rejoin is the 0019 return.
    await gone.page.getByTestId('removed-rejoin').click();
    await expect(gone.page.getByTestId('removed')).toBeHidden();
    await expect.poll(() => lastState(host.frames).players.find((p) => p.id === gone.id)).toMatchObject({ removed: false, connected: true });

    // ---- 14.7: end the game; a non-host leaves; the host can still play again. ----
    await host.page.getByTestId('host-menu').click();
    await host.page.getByTestId('host-end-ask').click();
    await host.page.getByTestId('host-end').click();
    for (const a of agents) await expect(a.page.getByTestId('final')).toBeVisible({ timeout: 15_000 });
    await shot(host.page, '14-final-host');
    const leaver = agents.find((a) => a !== host)!;
    await leaver.page.getByTestId('final-actions').scrollIntoViewIfNeeded();
    await shot(leaver.page, '14-final-agent');
    await leaver.page.setViewportSize({ width: 740, height: 360 });
    await leaver.page.getByTestId('final-actions').scrollIntoViewIfNeeded();
    await shot(leaver.page, '14-final-agent-landscape');
    await leaver.page.setViewportSize({ width: 412, height: 839 });
    const actions = leaver.page.getByTestId('final-actions');
    await expect(actions.getByTestId('waiting-host')).toBeVisible();
    await actions.getByTestId('leave-mission').click();
    await expect(leaver.page.getByTestId('landing')).toBeVisible();
    await expect(leaver.page).toHaveURL(/\/$/);
    expect(await tokenOf(leaver.page, code)).toBeNull();
    await leaver.page.reload();
    await expect(leaver.page.getByTestId('landing')).toBeVisible();
    // The code entry works, and the old room asks for a name instead of rejoining.
    await leaver.page.locator('input[name="code"]').fill(code);
    await leaver.page.getByRole('button', { name: 'Join room' }).click();
    await expect(leaver.page.getByTestId('join-form')).toBeVisible();
    await expect(host.page.getByTestId('play-again')).toBeVisible();
    await host.page.getByTestId('play-again').click();
    await expect(host.page.getByTestId('lobby')).toBeVisible();
  } finally {
    await closeAll(agents);
  }
});

test('14.5 / 0033: the host removes the connected faker mid-draw and the round is scrubbed', async ({ browser }) => {
  test.setTimeout(120_000);
  // The faker is random and the host cannot be removed: up to 6 rooms until the faker is someone else.
  for (let attempt = 0; attempt < 6; attempt++) {
    const { agents } = await startGame(browser, ['Host', 'Bea', 'Cal', 'Dee'], { draw: 90, slide: 1, vote: 30, guess: 10 });
    const host = agents[0]!;
    try {
      const r = await roles(agents);
      if (r.faker === host) continue;
      const faker = r.faker!;
      await skipBriefing(host);
      for (const a of agents) await expect(a.page.getByTestId('draw')).toBeVisible({ timeout: 30_000 });
      await host.page.getByTestId('host-menu').click();
      const tools = host.page.getByTestId('host-tools');
      await tools.getByRole('button', { name: `Remove ${faker.name}` }).click();
      await host.page.waitForTimeout(450);
      await tools.getByRole('button', { name: `Yes, remove ${faker.name}` }).click();
      await expect(faker.page.getByTestId('removed')).toBeVisible();
      for (const a of agents.filter((x) => x !== faker)) await expect(a.page.getByTestId('scrubbed')).toBeVisible({ timeout: 15_000 });
      return;
    } finally {
      await closeAll(agents);
    }
  }
  throw new Error('the host was the faker in every room');
});
