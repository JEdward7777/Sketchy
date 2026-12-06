import { describe, expect, it } from 'vitest';
import { nextDeadline, projectPrivate, projectPublic } from '../../../src/shared/core';
import { RoomDriver } from '../../helpers/room';
import { seededRng } from '../../helpers/seeded-rng';

/**
 * Decision 0032 item 5 refinement (review round 1): removing a connected
 * agent must not tell the room whether they were the faker. Twin rooms get
 * identical public inputs; in A the agent the host removes is the faker, in
 * B someone else is. Public state, the next deadline, every effect and every
 * other agent's private view must match after every step, from the start
 * through the removal (in dealing, briefing, draw, slideshow or browse) to
 * unmask, or through the scrub into the next round. Unlike the 3.6.1 run
 * test, no transition is exempt: the scrub itself must happen in both.
 */

const SEEDS = 80;
const STAGES = ['briefing', 'draw', 'slideshow', 'browse'] as const;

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

describe('removing a connected agent tells nobody whether they were the faker (0032 item 5)', () => {
  it('faker removed vs another agent removed: identical public state, deadlines, effects and other views', () => {
    let compared = 0;
    let scrubbed = 0;
    const at = new Set<string>();
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rng = seededRng(seed * 6007);
      const A = new RoomDriver(seed);
      const B = new RoomDriver(seed);
      const n = 4 + rng.int(3);
      const ids = A.joinMany(n);
      B.joinMany(n);
      const host = ids[0]!;
      for (const d of [A, B]) {
        d.intent(host, { type: 'host:settings', settings: { cycles: 1, timers: 'quick' } });
        d.intent(host, { type: 'host:start' });
      }
      // Who is removed, and who the faker is instead in B: both non-host roster agents.
      const candidates = A.state.round!.roster.filter((id) => id !== host);
      const target = rng.pick(candidates);
      const other = rng.pick(candidates.filter((id) => id !== target));
      A.state = { ...A.state, round: { ...A.state.round!, faker: target } };
      B.state = { ...B.state, round: { ...B.state.round!, faker: other } };
      const skip = new Set([target, other]);
      const stage = rng.pick([...STAGES, 'dealing'] as const);
      const check = (label: string) => {
        compared++;
        expect(snapshot(B, skip), `seed ${seed} ${label}`).toBe(snapshot(A, skip));
      };

      // To the stage without votes, so browse is reached rather than skipped by an all-locked end.
      for (let i = 0; i < 12 && A.state.phase.name !== stage; i++) {
        for (const d of [A, B]) (d.state.phase.name === 'slideshow' ? d.fireNext() : advance(d));
        check(`before removal, ${A.state.phase.name}`);
      }
      expect(A.state.phase.name).toBe(stage);
      at.add(stage);
      for (const d of [A, B]) d.intent(host, { type: 'host:remove', playerId: target });
      check(`removal in ${stage}`);
      if (A.state.phase.name === 'scrubbed') scrubbed++;
      else expect(['slideshow', 'browse', 'unmask']).toContain(A.state.phase.name);

      for (let i = 0; i < 12; i++) {
        const round = A.state.round;
        if (!round || round.unmasked || round.no !== 1) break;
        for (const d of [A, B]) advance(d);
        // Unmask shows the faker by design: the comparison ends there.
        if (A.state.round?.unmasked && A.state.round.no === 1) {
          expect(B.state.phase.name).toBe('unmask');
          break;
        }
        check(`after removal, ${A.state.phase.name}`);
      }
    }
    expect(compared).toBeGreaterThan(SEEDS * 3);
    for (const s of [...STAGES, 'dealing']) expect([...at]).toContain(s);
    expect(scrubbed).toBeGreaterThan(0);
  });
});
