import { describe, expect, it } from 'vitest';
import { nextDeadline, projectPrivate, projectPublic } from '../../../src/shared/core';
import { cancelRound } from '../../../src/shared/core/round';
import type { Effect } from '../../../src/shared/core/io';
import { RoomDriver } from '../../helpers/room';
import { seededRng, type TestRng } from '../../helpers/seeded-rng';

/**
 * What removing an agent tells the room about the faker (0032 item 5,
 * decision 0033). Twin rooms get identical public inputs; in A the agent
 * the host removes is the faker, in B another non-host agent is.
 * - From the slideshow on, nothing tells them apart: public state, the next
 *   deadline, every effect and every other agent's private view match after
 *   every step until unmask, with no exempt transition.
 * - Before the slideshow (dealing, briefing, draw), 0033 scrubs the round
 *   only for the faker, which the owner accepts tells the host the removed
 *   agent was not the faker. The twins must differ by that scrub and
 *   nothing else: A equals B's state with the §7 cancel (`cancelRound`)
 *   applied, its effects are B's plus the cancel's `clearDrawings`, and
 *   every agent's view, the removed one's included, matches.
 */

const SEEDS = 80;

function snapshot(r: RoomDriver, skip: ReadonlySet<string>): string {
  const views: Record<string, unknown> = {};
  for (const p of r.state.players) if (!skip.has(p.id)) views[p.id] = projectPrivate(r.state, p.id);
  return JSON.stringify({ pub: projectPublic(r.state), deadline: nextDeadline(r.state), fx: r.last, views });
}

/** One step of an honest round, the same in both twins: whatever the phase waits for. */
function advance(r: RoomDriver): void {
  switch (r.state.phase.name) {
    case 'dealing':
      r.deal();
      return;
    case 'draw':
      if (r.state.round!.roster.some((id) => r.state.players.find((p) => p.id === id)!.presence.connected && !(id in r.state.round!.drawings))) {
        r.drawAll();
        return;
      }
      r.fireNext();
      return;
    case 'slideshow':
    case 'browse':
      if (r.state.round!.locked.length === 0) {
        r.voteAll();
        return;
      }
      r.fireNext();
      return;
    default:
      r.fireNext();
  }
}

/** Twin rooms of 5–6 agents (so a removal never pauses) in round 1's dealing, with A's faker `target` and B's `other`. */
function twins(seed: number, rng: TestRng) {
  const A = new RoomDriver(seed);
  const B = new RoomDriver(seed);
  const n = 5 + rng.int(2);
  const ids = A.joinMany(n);
  B.joinMany(n);
  const host = ids[0]!;
  for (const d of [A, B]) {
    d.intent(host, { type: 'host:settings', settings: { cycles: 1, timers: 'quick' } });
    d.intent(host, { type: 'host:start' });
  }
  const candidates = A.state.round!.roster.filter((id) => id !== host);
  const target = rng.pick(candidates);
  const other = rng.pick(candidates.filter((id) => id !== target));
  A.state = { ...A.state, round: { ...A.state.round!, faker: target } };
  B.state = { ...B.state, round: { ...B.state.round!, faker: other } };
  return { A, B, host, target, other, skip: new Set([target, other]) };
}

/** Both twins to `stage` without votes (so browse is reached, not skipped by an all-locked end), compared at every step. */
function toStage(A: RoomDriver, B: RoomDriver, stage: string, check: (label: string) => void): void {
  for (let i = 0; i < 12 && A.state.phase.name !== stage; i++) {
    for (const d of [A, B]) (d.state.phase.name === 'slideshow' ? d.fireNext() : advance(d));
    check(`before removal, ${A.state.phase.name}`);
  }
  expect(A.state.phase.name).toBe(stage);
}

describe('removing an agent and the faker secret (0032 item 5, 0033)', () => {
  it('from the slideshow on, faker removed vs another agent removed: identical until unmask', () => {
    let compared = 0;
    const at = new Set<string>();
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rng = seededRng(seed * 6007);
      const { A, B, host, target, skip } = twins(seed, rng);
      const check = (label: string) => {
        compared++;
        expect(snapshot(B, skip), `seed ${seed} ${label}`).toBe(snapshot(A, skip));
      };
      const stage = rng.pick(['slideshow', 'browse'] as const);
      toStage(A, B, stage, check);
      at.add(stage);
      for (const d of [A, B]) d.intent(host, { type: 'host:remove', playerId: target });
      check(`removal in ${stage}`);
      for (let i = 0; i < 12; i++) {
        for (const d of [A, B]) advance(d);
        // Unmask shows the faker by design: the comparison ends there.
        if (A.state.round?.unmasked) {
          expect(B.state.phase.name).toBe('unmask');
          break;
        }
        check(`after removal, ${A.state.phase.name}`);
      }
    }
    expect(compared).toBeGreaterThan(SEEDS * 3);
    expect([...at].sort()).toEqual(['browse', 'slideshow']);
  });

  it('before the slideshow, the twins differ by the scrub alone (0033)', () => {
    const at = new Set<string>();
    const dropCancel = (fx: readonly Effect[]) => fx.filter((e) => e.type !== 'clearDrawings');
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rng = seededRng(seed * 7919);
      const { A, B, host, target, skip } = twins(seed, rng);
      const check = (label: string) => expect(snapshot(B, skip), `seed ${seed} ${label}`).toBe(snapshot(A, skip));
      const stage = rng.pick(['dealing', 'briefing', 'draw'] as const);
      toStage(A, B, stage, check);
      at.add(stage);
      const now = A.now;
      for (const d of [A, B]) d.intent(host, { type: 'host:remove', playerId: target });
      expect(A.state.phase.name, `seed ${seed}: the faker removed scrubs`).toBe('scrubbed');
      expect(B.state.phase.name, `seed ${seed}: another agent removed does not`).toBe(stage);
      // A is exactly B with the §7 cancel applied: same players, presence, roster, deadlines otherwise.
      const fx: Effect[] = [];
      const expected = cancelRound({ ...B.state, round: { ...B.state.round!, faker: target } }, now, fx);
      expect(JSON.stringify(projectPublic(A.state)), `seed ${seed} public`).toBe(JSON.stringify(projectPublic(expected)));
      expect(nextDeadline(A.state)).toBe(nextDeadline(expected));
      // Every view, the removed agent's and B's faker's included: `expected` has A's faker.
      for (const p of A.state.players) {
        expect(JSON.stringify(projectPrivate(A.state, p.id)), `seed ${seed} view of ${p.id}`).toBe(JSON.stringify(projectPrivate(expected, p.id)));
      }
      // Effects: B's, plus only the cancel's clearDrawings.
      expect(JSON.stringify(dropCancel(A.last)), `seed ${seed} effects`).toBe(JSON.stringify(B.last));
      expect(A.last.filter((e) => e.type === 'clearDrawings')).toEqual(fx);
    }
    expect([...at].sort()).toEqual(['briefing', 'dealing', 'draw']);
  });
});
