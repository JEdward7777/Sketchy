/**
 * Dealing and briefing (stages 8.3, 8.9, `SPEC.md` §4 phase 1): the
 * category in the open, the classified envelope, and the host's 0004
 * continue. Everyone else sees when drawing starts.
 *
 * Every seated player's screen is the same markup whatever their role;
 * only the held envelope differs (8.3, 8.3.3).
 */

import type { PublicState } from '../../../shared/core/views';
import { Notice } from '../../components/ui';
import { errorText } from '../../messages';
import type { RoomConnection, RoomSnapshot } from '../../net/connection';
import { useFlash } from '../use-flash';
import { useHostHold } from '../../game/use-now';
import { AutoContinueButton } from './AutoContinue';
import { Envelope } from './Envelope';
import { ReadAloud } from './ReadAloud';
import { FairnessNotices } from './Fairness';
import { CategoryBadge, Countdown } from './RoundParts';

export function Dealing({ state, you, conn }: { state: PublicState; you: string; conn: RoomConnection }) {
  return (
    <div className="stack round-screen" data-testid="dealing">
      <FairnessNotices state={state} you={you} conn={conn} />
      <h2 className="round-title">Incoming transmission</h2>
      <Notice>HQ is sealing this round's envelopes…</Notice>
    </div>
  );
}

export function Briefing({ state, you, snap, conn }: { state: PublicState; you: string; snap: RoomSnapshot; conn: RoomConnection }) {
  const phase = state.phase;
  const isHost = state.hostId === you;
  const me = state.players.find((p) => p.id === you);
  const seated = state.round?.roster.includes(you) ?? false;
  // The private view belongs to this round only (its `no`); anything else is stale.
  const round = snap.round && snap.round.no === state.round?.no ? snap.round : null;
  const error = useFlash(snap.error);
  useHostHold(isHost && phase.name === 'briefing' && !state.paused, () => conn.send({ type: 'host:hold' }));
  if (phase.name !== 'briefing') return null;

  return (
    <div className="stack round-screen" data-testid="briefing">
      {error ? <Notice tone="error">{errorText(error.code)}</Notice> : null}
      <FairnessNotices state={state} you={you} conn={conn} />
      <div className="round-head">
        <h2 className="round-title">{!seated ? 'The other agents are reading their briefings' : me ? `Agent ${me.name}, your briefing is classified` : 'Your briefing is classified'}</h2>
        <CategoryBadge category={state.round?.category ?? null} />
      </div>
      {seated && round ? (
        <>
          <div className="envelope-stage">
            <Envelope round={round} />
          </div>
          {/* 0032 item 4: the same button for every player, faker included. */}
          <div className="row center-row read-aloud-row">
            <ReadAloud round={round} />
            <span className="muted">Tap to hear your card</span>
          </div>
          <p className="muted center">Press and hold the envelope to read it. Let go and it seals itself.</p>
        </>
      ) : seated ? (
        <Notice>Your envelope is on its way…</Notice>
      ) : null}
      <div data-testid="briefing-footer">
      {isHost ? (
        <AutoContinueButton
          phase={phase}
          seq={state.seq}
          paused={state.paused}
          clock={snap.clock}
          opens={snap.opens}
          label="Start drawing"
          onContinue={(seq) => conn.send({ type: 'host:next', seq })}
        />
      ) : (
        <div className="row center-row">
          <span className="muted">Pens up in</span>
          <Countdown deadline={phase.continueAt} paused={state.paused} clock={snap.clock} label="Drawing starts in" testId="briefing-countdown" />
        </div>
      )}
      </div>
    </div>
  );
}
