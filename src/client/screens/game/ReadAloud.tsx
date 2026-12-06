/**
 * The read-aloud button beside the envelope (decision 0032 item 4): one
 * tap speaks the card on this phone only, for players who cannot read yet.
 *
 * - It uses the page's speech engine (`narrator/speech.ts`, with its iOS
 *   priming) directly. It sends nothing to the room, so it is not the 0004
 *   narration signal, and it works whether the narrator is on or off.
 * - Secrecy (8.3.3): the markup is the same for every player, faker
 *   included: same label, same place, nothing that depends on the card.
 *   Only the spoken text differs, and it never enters the DOM. Where the
 *   browser has no speech engine it is disabled, which depends on the
 *   device only, never the role.
 * - Exempt from the host's hold taps, like the envelope (0017).
 */

import type { PrivateRound } from '../../../shared/core/views';
import { HOLD_EXEMPT_ATTR } from '../../game/hold-throttle';
import { cardSpeech } from '../../game/envelope-model';
import { speech } from '../../narrator/speech';

const QUIET = { onStart: () => {}, onEnd: () => {} };

/**
 * `place` only picks where CSS shows it on the draw screen (game.css): the
 * top row beside the mini envelope, or the tool row on a narrow portrait
 * phone, where the top row has no room left. Both copies are on every
 * player's draw screen, so the markup stays the same for everyone.
 */
export function ReadAloud({ round, place }: { round: PrivateRound; place?: 'top' | 'tools' }) {
  const supported = speech().supported;
  return (
    <button
      type="button"
      className={`btn btn-secondary icon-btn read-aloud${place ? ` read-aloud-${place}` : ''}`}
      aria-label="Read my card aloud"
      title={supported ? 'Read my card aloud' : 'This browser cannot read aloud'}
      disabled={!supported}
      data-testid="read-aloud"
      onClick={() => speech().say(cardSpeech(round), QUIET)}
      {...{ [HOLD_EXEMPT_ATTR]: '' }}
    >
      <SpeakerGlyph />
    </button>
  );
}

function SpeakerGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" />
    </svg>
  );
}
