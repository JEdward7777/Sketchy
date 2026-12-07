/**
 * Decision 0032 item 5 (stage 14.5) through real sockets: the host removes
 * an agent who is still connected. Their socket is told `removed` and
 * closed with `CLOSE_REMOVED`; mid-draw the round goes on without them, or
 * is scrubbed if they were the faker (decision 0033); nothing but their own
 * deliberate token rejoin (the Rejoin button, `back: true`) brings them back.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CLOSE_REMOVED } from '../../src/shared/protocol';
import { setWordSourceForTests } from '../../src/worker/words';
import { failOnRoomErrors, openSockets, resetClock, type Socket } from './helpers';
import { type Game, close, dealt, newGame, send, start, sync } from './game-helpers';
import { assertGameSecrecy } from './game-secrecy';
import { privates, strokesFor } from './round-helpers';

failOnRoomErrors();

afterEach(() => {
  resetClock();
  setWordSourceForTests(null);
});

/** Start a game of `n` and move it into the draw; returns the faker's index. */
async function toDraw(game: Game): Promise<number> {
  await start(game);
  let st = await dealt(game);
  const no = st.round!.no;
  const all = game.ids.map((_, i) => i);
  for (const i of all) await sync(game, [i]);
  const faker = all.find((i) => privates(game.sockets[i]!).findLast((v) => v.round?.no === no)?.round?.role === 'faker')!;
  const entry = game.dealt.at(-1)!;
  game.truth.set(no, { word: entry.word, alt: entry.alt, faker: game.ids[faker]!, roster: [...st.round!.roster], unmasked: false });
  send(game, game.host, { type: 'host:next', seq: st.seq });
  st = await sync(game, [game.host]);
  expect(st.phase.name).toBe('draw');
  return faker;
}

/** A new socket for player `i` rejoining by token; 'back' once a private view arrives, else the error code. */
async function tokenRejoin(game: Game, i: number, back: boolean): Promise<string> {
  const [s] = await openSockets(game.code, 1);
  game.opened.push({ socket: s!, id: game.ids[i]! });
  s!.send(back ? { type: 'rejoin', token: game.you[i]!.token, back: true } : { type: 'rejoin', token: game.you[i]!.token });
  const m = await s!.next((x) => x.type === 'private' || x.type === 'error');
  if (m.type === 'private') {
    game.sockets[i] = s as Socket;
    return 'back';
  }
  s!.ws.close(1000, 'refused');
  return m.type === 'error' ? m.code : m.type;
}

describe('removing a connected agent (0032 item 5)', () => {
  it('mid-draw: the socket is told and closed, the draw ends without them, and only their deliberate rejoin returns them', async () => {
    const game = await newGame(4);
    const faker = await toDraw(game);
    const x = game.ids.map((_, i) => i).find((i) => i !== game.host && i !== faker)!;
    const kicked = game.sockets[x]!;
    const others = game.ids.map((_, i) => i).filter((i) => i !== x);
    for (const i of others) send(game, i, { type: 'draw:done', strokes: strokesFor(i) });
    expect((await sync(game, others)).phase.name).toBe('draw'); // still waiting on x, who is connected

    send(game, game.host, { type: 'host:remove', playerId: game.ids[x]! });
    expect(await kicked.nextError()).toBe('removed');
    expect((await kicked.nextClose()).code).toBe(CLOSE_REMOVED);
    let st = await sync(game, [game.host]);
    // No alarm fired: everyone else had filed, so removing the last drawer ends the draw at once (0033: no scrub for a non-faker).
    expect(st.phase.name).toBe('slideshow');
    expect(st.players[x]).toMatchObject({ removed: true, connected: false });
    expect(st.round!.cards).not.toContain(game.ids[x]);

    // A socket that opens without a token (what a client that does not
    // auto-rejoin leaves behind) is a guest: nothing reinstates x.
    const [guest] = await openSockets(game.code, 1);
    game.opened.push({ socket: guest!, id: null });
    st = await sync(game);
    expect(st.players[x]).toMatchObject({ removed: true, connected: false });

    // The device's automatic token rejoin is refused; the Rejoin button (`back: true`) is the 0019 return.
    expect(await tokenRejoin(game, x, false)).toBe('removed');
    expect((await sync(game)).players[x]).toMatchObject({ removed: true, connected: false });
    expect(await tokenRejoin(game, x, true)).toBe('back');
    st = await sync(game, [x]);
    expect(st.players[x]).toMatchObject({ removed: false, connected: true });
    assertGameSecrecy(game.opened, game.you.map((y) => y.token), game.truth);
  });

  it('removing the connected faker mid-draw scrubs the round, as a faker who went dark (§7, 0012, 0033)', async () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const game = await newGame(4);
      const faker = await toDraw(game);
      if (faker === game.host) continue; // the host cannot be removed; the faker is random, try another room
      send(game, game.host, { type: 'host:remove', playerId: game.ids[faker]! });
      expect(await game.sockets[faker]!.nextError()).toBe('removed');
      const st = await sync(game, [game.host]);
      expect(st.phase.name).toBe('scrubbed');
      return;
    }
    throw new Error('the host was the faker in every room');
  });

  it('removed inside the blip grace: the kick reaches no socket, yet the phone that wakes and rejoins by token stays removed until Rejoin (review round 2)', async () => {
    const game = await newGame(4);
    await start(game);
    await dealt(game);
    const x = 1;
    await close(game, x); // the phone sleeps: no socket, still connected for the grace
    expect((await sync(game)).players[x]!.connected).toBe(true);
    send(game, game.host, { type: 'host:remove', playerId: game.ids[x]! });
    expect((await sync(game, [game.host])).players[x]).toMatchObject({ removed: true, connected: false });
    // It wakes: the automatic reconnect sends a plain token rejoin, which is refused.
    expect(await tokenRejoin(game, x, false)).toBe('removed');
    expect((await sync(game)).players[x]).toMatchObject({ removed: true, connected: false });
    expect(await tokenRejoin(game, x, true)).toBe('back');
    expect((await sync(game, [x])).players[x]).toMatchObject({ removed: false, connected: true });
  });
});
