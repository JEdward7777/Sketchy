import { expect, test } from '@playwright/test';
import { assertDomSecret } from './fairness-helpers';
import { createRoom, join } from './round-helpers';
import { bareWordLeak, isWholeLiteral } from './secrecy-helpers';

/**
 * O-27: the DOM secrecy scan must not mistake fixed interface text for the
 * word (the ⓘ button's "Rules" when the dealt word is "rule"), and must
 * still catch the word itself. The real deck cannot be forced to deal
 * "rule" under `wrangler dev`, so this runs the scan directly with that
 * word over a real room page, deterministically.
 */

test('bareWordLeak: interface literals a control page shows pass; the word itself never does', () => {
  const control = new Set(['Rules', 'Eraser']);
  expect(bareWordLeak('Rules', 'rule', control)).toBe(false);
  expect(bareWordLeak('Eraser', 'eraser', control)).toBe(false);
  // Without a control page showing it, the same literal still fails.
  expect(bareWordLeak('Rules', 'rule', new Set())).toBe(true);
  // The word as data is no whole literal of the client source: it fails even if a control page showed it.
  expect(bareWordLeak('rule', 'rule', new Set(['rule']))).toBe(true);
  expect(bareWordLeak('Rule', 'rule', new Set(['Rule']))).toBe(true);
});

test('assertDomSecret with the word "rule": the room page passes, and the word injected into it fails', async ({ browser }) => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await createRoom(page);
    await join(page, 'Host', 'red');
    // The ⓘ button is labelled "Rules" on every room screen.
    await expect(page.getByRole('button', { name: 'Rules' })).toBeVisible();
    await assertDomSecret([page], 'rule');
    await page.evaluate(() => {
      const d = document.createElement('div');
      d.textContent = 'rule';
      document.body.appendChild(d);
    });
    let failed = false;
    try {
      await assertDomSecret([page], 'rule');
    } catch {
      failed = true;
    }
    expect(failed, 'the scan catches the bare word').toBe(true);
  } finally {
    await ctx.close();
  }
});

test('a page passed as its own control still fails when it shows the bare word (review round 3)', async ({ browser }) => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await createRoom(page);
    await join(page, 'Host', 'red');
    // "dark" is a deck word and also a whole literal of the client source (a class name, a theme value),
    // so only the control page could excuse it, and this page must not excuse itself.
    expect(isWholeLiteral('dark')).toBe(true);
    await page.evaluate(() => {
      const d = document.createElement('div');
      d.textContent = 'dark';
      document.body.appendChild(d);
    });
    let failed = false;
    try {
      await assertDomSecret([page], 'dark', [page]);
    } catch {
      failed = true;
    }
    expect(failed, 'a page never vouches for its own strings').toBe(true);
  } finally {
    await ctx.close();
  }
});
