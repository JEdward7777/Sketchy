import { describe, expect, it } from 'vitest';
import { projectPublic } from '../../../src/shared/core';
import { BLIP_GRACE_MS, BRIEFING_BEAT_MS } from '../../../src/shared/core/rules';
import { RoomDriver, STROKES } from '../../helpers/room';

/**
 * Decision 0032 item 5 (stage 14.5): the host removes any agent but
 * themselves, connected or not. A removed agent counts as disconnected at
 * once, so no wait counts them: all-locked (0016), all-judged (0013), the
 * pause count (0011). During dealing, briefing or draw the round is
 * scrubbed only when the removed agent is the faker, through the §7
 * faker-disconnect cancel (decision 0033, amends 0032's always-scrub);
 * anyone else's round goes on. Their sockets get the adapter's `kick`.
 */

const pub = (r: RoomDriver) => projectPublic(r.state);
const playerOf = (r: RoomDriver, id: string) => pub(r).players.find((p) => p.id === id)!;

function drawing(n: number, seed = 1) {
  const r = new RoomDriver(seed);
  const ids = r.joinMany(n);
  const host = ids[0]!;
  r.start(host);
  r.advance(BRIEFING_BEAT_MS);
  expect(r.phase).toBe('draw');
  return { r, ids, host };
}

/** A connected non-host, non-faker roster player. */
const bystander = (r: RoomDriver, host: string) => r.state.round!.roster.find((id) => id !== host && id !== r.faker)!;

describe('removing a connected agent (0032 item 5)', () => {
  it('works for a connected agent: removed and disconnected at once, with a kick for their sockets', () => {
    const r = new RoomDriver();
    const [host, b] = r.joinMany(3);
    const fx = r.intent(host!, { type: 'host:remove', playerId: b! });
    expect(r.errors()).toEqual([]);
    expect(fx).toContainEqual({ type: 'kick', player: b });
    expect(playerOf(r, b!)).toMatchObject({ removed: true, connected: false });
  });

  it('is refused for the host themselves and for anyone but the host', () => {
    const r = new RoomDriver();
    const [host, b, c] = r.joinMany(3);
    r.intent(host!, { type: 'host:remove', playerId: host! });
    expect(r.errors()).toEqual(['not_removable']);
    r.intent(b!, { type: 'host:remove', playerId: c! });
    expect(r.errors()).toEqual(['not_host']);
    expect(pub(r).players.every((p) => !p.removed && p.connected)).toBe(true);
  });

  it('refuses a frame the removed device still sends, and the token rejoin brings them back (0019)', () => {
    const r = new RoomDriver();
    const [host, b] = r.joinMany(3);
    r.intent(host!, { type: 'host:remove', playerId: b! });
    r.intent(b!, { type: 'host:claim' });
    expect(r.errors()).toEqual(['removed']);
    const token = r.state.players.find((p) => p.id === b)!.token;
    // The device's automatic token rejoin does not undo the removal...
    r.step({ kind: 'intent', conn: 'again', player: null, intent: { type: 'rejoin', token } });
    expect(r.errors()).toEqual(['removed']);
    expect(playerOf(r, b!)).toMatchObject({ removed: true, connected: false });
    // ...only the deliberate Rejoin (`back: true`) does (0019 return).
    r.step({ kind: 'intent', conn: 'again', player: null, intent: { type: 'rejoin', token, back: true } });
    expect(playerOf(r, b!)).toMatchObject({ removed: false, connected: true });
    expect(r.state.players.find((p) => p.id === b)!.kicked).toBeUndefined();
  });

  it('removed inside the blip grace (no socket hears the kick): a later token rejoin is refused until `back` (review round 2)', () => {
    const r = new RoomDriver();
    const [host, b] = r.joinMany(4);
    r.offline(b!); // the phone slept: socket gone, still `connected` for the grace
    expect(playerOf(r, b!).connected).toBe(true);
    r.intent(host!, { type: 'host:remove', playerId: b! });
    expect(playerOf(r, b!)).toMatchObject({ removed: true, connected: false });
    const token = r.state.players.find((p) => p.id === b)!.token;
    r.advance(BLIP_GRACE_MS * 2);
    r.step({ kind: 'intent', conn: 'woke', player: null, intent: { type: 'rejoin', token } });
    expect(r.errors()).toEqual(['removed']);
    expect(r.last.some((e) => e.type === 'bind')).toBe(false);
    expect(playerOf(r, b!)).toMatchObject({ removed: true, connected: false });
    r.step({ kind: 'intent', conn: 'woke', player: null, intent: { type: 'rejoin', token, back: true } });
    expect(r.last).toContainEqual({ type: 'bind', conn: 'woke', player: b });
    expect(playerOf(r, b!)).toMatchObject({ removed: false, connected: true });
  });

  it('removed while disconnected keeps the 0019 automatic return by token', () => {
    const r = new RoomDriver();
    const [host, b] = r.joinMany(4);
    r.offline(b!);
    r.advance(BLIP_GRACE_MS);
    r.intent(host!, { type: 'host:remove', playerId: b! });
    const token = r.state.players.find((p) => p.id === b)!.token;
    r.step({ kind: 'intent', conn: 'back', player: null, intent: { type: 'rejoin', token } });
    expect(r.errors()).toEqual([]);
    expect(playerOf(r, b!)).toMatchObject({ removed: false, connected: true });
  });

  it('"Rejoin as…" a kicked agent always waits for the host, between rounds too; the host\'s OK reinstates them', () => {
    const r = new RoomDriver();
    const [host, b] = r.joinMany(4);
    r.intent(host!, { type: 'host:remove', playerId: b! });
    expect(r.phase).toBe('lobby');
    const fx = r.step({ kind: 'intent', conn: 'phone2', player: null, intent: { type: 'rejoinAs', playerId: b! }, mintedToken: 'fresh' });
    expect(fx).toEqual([{ type: 'send', conn: 'phone2', msg: { type: 'rejoin', playerId: b, status: 'pending' } }]);
    expect(pub(r).rejoinRequests).toEqual([b]);
    expect(playerOf(r, b!).removed).toBe(true);
    // Settling between rounds does not admit it on its own.
    r.step({ kind: 'tick' });
    expect(pub(r).rejoinRequests).toEqual([b]);
    r.intent(host!, { type: 'host:admit', playerId: b!, approve: true });
    expect(playerOf(r, b!)).toMatchObject({ removed: false, connected: true });
    expect(r.state.players.find((p) => p.id === b)!.kicked).toBeUndefined();
  });

  it('mid-draw, a connected non-faker removed: the round goes on, and if they were the last drawer out the draw ends at once (0033)', () => {
    const { r, host } = drawing(5);
    const gone = bystander(r, host);
    for (const id of r.state.round!.roster.filter((id) => id !== gone)) r.intent(id, { type: 'draw:done', strokes: STROKES });
    expect(r.phase).toBe('draw'); // still waiting on `gone`
    const fx = r.intent(host, { type: 'host:remove', playerId: gone });
    expect(fx.some((e) => e.type === 'clearDrawings')).toBe(false);
    expect(r.phase).toBe('slideshow');
    // Removed before the slideshow: no card, so no vote target (0007 item 7, 0019 item 5).
    expect(pub(r).round!.cards).not.toContain(gone);
    expect(pub(r).round!.cards).toHaveLength(4);
  });

  it('in the briefing, a non-faker removed leaves the round going; the faker removed scrubs it (0033)', () => {
    const r = new RoomDriver(3);
    const [host] = r.joinMany(4);
    r.start(host!);
    expect(r.phase).toBe('briefing');
    r.intent(host!, { type: 'host:remove', playerId: bystander(r, host!) });
    expect(r.phase).toBe('briefing');
    expect(r.faker).not.toBe(host);
    const progress = r.state.progress;
    const fx = r.intent(host!, { type: 'host:remove', playerId: r.faker });
    expect(r.phase).toBe('scrubbed');
    expect(fx).toContainEqual({ type: 'clearDrawings', roundNo: 1 });
    expect(r.state.progress).toEqual(progress); // not counted (§7 cancel)
  });

  it('the faker removed while the round is paused: the cancel waits behind the pause, as for a faker who went dark (0033, 0011 item 4)', () => {
    let ctx = drawing(5, 4);
    for (let seed = 5; ctx.r.faker === ctx.host; seed++) ctx = drawing(5, seed);
    const { r, host } = ctx;
    const others = r.state.round!.roster.filter((id) => id !== host && id !== r.faker);
    for (const id of others) r.offline(id);
    r.advance(BLIP_GRACE_MS);
    expect(pub(r).paused).not.toBeNull();
    r.intent(host, { type: 'host:remove', playerId: r.faker });
    expect(r.phase).toBe('draw');
    expect(pub(r).paused).not.toBeNull();
    // Two agents return: 3 are active, the pause lifts, and the deferred cancel scrubs the round.
    r.online(others[0]!);
    expect(r.phase).toBe('draw');
    r.online(others[1]!);
    expect(r.phase).toBe('scrubbed');
  });

  it('an already-disconnected agent removed mid-draw changes nothing about the round (0012 made it public)', () => {
    const { r, host } = drawing(5);
    const gone = bystander(r, host);
    r.offline(gone);
    r.advance(BLIP_GRACE_MS);
    expect(r.phase).toBe('draw');
    r.intent(host, { type: 'host:remove', playerId: gone });
    expect(r.phase).toBe('draw');
    r.drawAll();
    expect(r.phase).toBe('slideshow');
  });

  it('a waiting late joiner removed mid-draw scrubs nothing', () => {
    const { r, host } = drawing(4);
    const late = r.join('Late', 'sky');
    r.intent(host, { type: 'host:remove', playerId: late });
    expect(r.phase).toBe('draw');
    expect(playerOf(r, late)).toMatchObject({ removed: true, connected: false });
  });

  it('voting: ends once every remaining agent has locked (0016)', () => {
    const { r, host } = drawing(5);
    r.drawAll();
    expect(r.phase).toBe('slideshow');
    const gone = bystander(r, host);
    for (const id of r.state.round!.roster.filter((id) => id !== gone)) {
      r.intent(id, { type: 'vote:set', targetId: r.nextCard(id) === id ? r.nextCard(r.nextCard(id)) : r.nextCard(id) });
      r.intent(id, { type: 'vote:lock' });
    }
    expect(r.phase).not.toBe('unmask');
    r.intent(host, { type: 'host:remove', playerId: gone });
    expect(r.phase).toBe('unmask');
  });

  it('judging: ends once every remaining non-faker has judged (0013)', () => {
    const { r, host } = drawing(5);
    r.drawAll();
    r.voteAll();
    r.fireNext();
    expect(r.phase).toBe('guess');
    r.intent(r.faker, { type: 'guess:submit', text: 'parasol' });
    expect(r.phase).toBe('judging');
    const gone = bystander(r, host);
    for (const id of r.state.round!.roster.filter((id) => id !== gone && id !== r.faker)) r.intent(id, { type: 'guess:judge', accept: false });
    expect(r.phase).toBe('judging');
    r.intent(host, { type: 'host:remove', playerId: gone });
    expect(r.phase).toBe('results');
  });

  it('the faker removed during the draw scrubs the round, as a faker who went dark (§7, 0012)', () => {
    // The host cannot be removed: take the first seed whose faker is someone else.
    let ctx = drawing(5, 1);
    for (let seed = 2; ctx.r.faker === ctx.host; seed++) ctx = drawing(5, seed);
    const { r, host } = ctx;
    const faker = r.faker;
    r.intent(host, { type: 'host:remove', playerId: faker });
    expect(r.phase).toBe('scrubbed');
  });

  it('the pause count drops them: removing one of three in the slideshow pauses the round (0011)', () => {
    const { r, host } = drawing(3);
    r.drawAll();
    expect(r.phase).toBe('slideshow');
    r.intent(host, { type: 'host:remove', playerId: r.state.round!.roster.find((id) => id !== host)! });
    expect(pub(r).paused).not.toBeNull();
  });
});
