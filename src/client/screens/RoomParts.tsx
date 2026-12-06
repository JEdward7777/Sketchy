/**
 * Pieces the lobby and the game screens share: the player list with
 * the host's Remove (§7, any agent but the host since 0032 item 5, behind
 * one confirm tap), the 0010 claim-host control, and the host's
 * admit/decline for mid-round "Rejoin as…" requests (0024).
 */

import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { PublicPlayer, PublicState } from '../../shared/core/views';
import { PlayerChip } from '../components/PlayerChip';
import { Button, Notice, Panel } from '../components/ui';
import { displayUrl, isLoopbackOrigin, joinUrl } from '../lobby/join-url';
import { canClaimHost, canRemove } from '../lobby/lobby-model';
import type { RoomConnection } from '../net/connection';

/** Every agent with presence; `scores` adds each score (greyed with a removed agent's chip, 0019 item 1). */
export function PlayerList({ state, you, conn, scores = false }: { state: PublicState; you: string; conn: RoomConnection; scores?: boolean }) {
  const isHost = state.hostId === you;
  const here = state.players.filter((p) => !p.removed).length;
  return (
    <Panel title={`Agents (${here})`} testId="player-list">
      <ul className="player-list">
        {state.players.map((p) => (
          <li key={p.id}>
            <PlayerChip player={p} isHost={p.id === state.hostId} isYou={p.id === you}>
              {scores ? (
                <span className="chip-score" data-testid="chip-score">
                  {p.score} {p.score === 1 ? 'pt' : 'pts'}
                </span>
              ) : null}
              {isHost && canRemove(p, state.hostId) ? <RemoveButton player={p} conn={conn} /> : null}
            </PlayerChip>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** How long a fresh confirm ignores taps, so the second tap of a double tap never confirms (review round 1). */
export const REMOVE_CONFIRM_ARM_MS = 400;

/**
 * The host's Remove for one agent, behind one confirm tap (0032 item 5):
 * a connected agent can be removed too, so a stray tap must not kick
 * someone mid-drawing. A double tap cannot get through: the actions are
 * right-aligned, so "Keep", last and at least as wide (`.remove-slot`),
 * covers the whole spot the Remove button had, with the confirm to its
 * left; and the confirm ignores taps for `REMOVE_CONFIRM_ARM_MS` after it
 * appears.
 */
export function RemoveButton({ player, conn }: { player: PublicPlayer; conn: RoomConnection }) {
  const [shownAt, setShownAt] = useState<number | null>(null);
  if (shownAt === null) {
    return (
      <Button variant="danger" className="btn-small remove-slot" onClick={() => setShownAt(performance.now())} aria-label={`Remove ${player.name}`} data-testid="remove-ask">
        Remove
      </Button>
    );
  }
  return (
    <span className="row remove-confirm" data-testid="remove-confirm">
      <Button
        variant="danger"
        className="btn-small"
        onClick={() => {
          if (performance.now() - shownAt < REMOVE_CONFIRM_ARM_MS) return;
          conn.send({ type: 'host:remove', playerId: player.id });
          setShownAt(null);
        }}
        aria-label={`Yes, remove ${player.name}`}
        data-testid="remove-yes"
      >
        Remove?
      </Button>
      <Button variant="ghost" className="btn-small remove-slot" onClick={() => setShownAt(null)} aria-label={`Keep ${player.name}`} data-testid="remove-no">
        Keep
      </Button>
    </span>
  );
}

export function ClaimHost({ state, you, conn }: { state: PublicState; you: string; conn: RoomConnection }) {
  if (!canClaimHost(state, you)) return null;
  const host = state.players.find((p) => p.id === state.hostId);
  return (
    <Panel title="The host went dark" testId="claim-host">
      <p className="muted">{host ? `${host.name} lost contact.` : 'Nobody is running this mission.'} Someone has to take charge.</p>
      <Button variant="secondary" wide onClick={() => conn.send({ type: 'host:claim' })}>
        Take over as host
      </Button>
    </Panel>
  );
}

export function RejoinRequests({ state, you, conn }: { state: PublicState; you: string; conn: RoomConnection }) {
  if (state.hostId !== you || state.rejoinRequests.length === 0) return null;
  return (
    <Panel title="Agents asking to come back" testId="rejoin-requests">
      <p className="muted">A new device wants to take over one of these agents. Only say yes if it really is them.</p>
      <ul className="player-list">
        {state.rejoinRequests.map((id) => {
          const p = state.players.find((q) => q.id === id);
          if (!p) return null;
          return (
            <li key={id}>
              <PlayerChip player={p}>
                <Button className="btn-small" variant="secondary" onClick={() => conn.send({ type: 'host:admit', playerId: id, approve: true })}>
                  Let in
                </Button>
                <Button className="btn-small" variant="ghost" onClick={() => conn.send({ type: 'host:admit', playerId: id, approve: false })}>
                  Decline
                </Button>
              </PlayerChip>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function TvGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

export function InvitePanel({ code }: { code: string }) {
  const url = joinUrl(location.origin, code);
  return (
    <Panel title="Recruit agents" testId="invite">
      <div className="qr" data-testid="qr">
        <QRCodeSVG value={url} size={176} marginSize={0} title={`Join room ${code}`} />
      </div>
      <p className="room-code" data-testid="room-code">{code}</p>
      <p className="join-link" data-testid="join-link">{url}</p>
      {/* The optional big screen (12.4): read-only, so opening it never takes anyone's seat. */}
      <a className="display-link" href={displayUrl(location.origin, code)} target="_blank" rel="noopener" data-testid="display-link">
        <TvGlyph />
        Open on a TV or laptop
      </a>
      {isLoopbackOrigin(location.origin) ? (
        <Notice tone="warn" testId="loopback-warning">
          This page is open on {new URL(location.origin).hostname}, which only this computer can reach. Phones scanning
          this code will not find the room. Open the game by this computer's network address (or the deployed site)
          instead.
        </Notice>
      ) : null}
    </Panel>
  );
}
