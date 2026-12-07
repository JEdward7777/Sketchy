# 0032 — Second playtest: pink, TV without a seat, read-aloud word, kick anyone, reshow QR, leave at the end

- **Date:** 2026-12-06
- **Status:** accepted (owner request, 2026-12-06 playtest); amends 0009 item 1 (palette), 0019 (who can be removed); item 5 amended by 0033 (scrub only for the faker)
- **Stage:** 14 (from the second family playtest)

## Decision
1. **Pink ink.** The palette gains a pink ink color (`SPEC.md` §9 "about 8
   colors" becomes nine inks plus the eraser). It is appended, so every
   existing color index keeps its meaning.
2. **The TV never takes a seat.** The screen where a player types their
   name (reached once the room code is known) has a "Show on a TV" button
   beside joining, so the TV opens the big-screen display before anyone
   picks a name (owner's choice). Opening it never creates a player.
3. **Find the display blink; keep the light theme.** Played on a
   Chromecast, the white display flickered black now and then. The owner
   asked to keep the display light and to look for a cause in the page
   (remounts, reconnect blanking, update reloads, re-created canvases); if
   none is found, the cast itself is the suspect.
4. **Read the card aloud.** The briefing envelope (and the mini envelope
   held during drawing) has a speaker button beside the card text that
   speaks it on this phone only, for players who cannot read yet. The
   faker's card has the same button in the same place, reading the faker
   card text, so the button never tells anyone apart. It does not send the
   0004 narration signal and does not depend on the narrator toggle.
5. **The host can remove anyone.** The host may remove any agent but
   themselves, connected or not, behind one confirm tap. Removal is the
   0019 removal: they keep their seat, color and score, they stop counting
   for every wait (drawing, voting, judging, presence), and they can come
   back. A removed device that is still connected is told so and stops
   reconnecting on its own; it shows "The host removed you" with a Rejoin
   button, also after a reload. Rejoining is the 0019 return.
   Removing a player who is still connected during the briefing or the
   drawing always scrubs the round like a §7 cancel and starts a new one
   with a fresh random faker, faker or not: otherwise the host could remove
   someone and learn from whether the round went on that they were not the
   faker. Removing an agent who already went dark keeps the 0019/0012 path.
   Pink drawings need a new client, so the protocol version moves to 2.

6. **Reshow the join QR.** Tapping the room code in the header, on any
   screen, opens an overlay with the code large and the join QR. It is
   public, identical for every player, and never pauses or changes the game.

7. **Leave from the final results.** Every player's final results screen
   has a "leave" action, designed into the results layout beside Play
   again, that closes this device's connection, forgets its token for the
   room and returns to the landing page so it can join another code. On the
   server it is an ordinary disconnect.

## Why
The family's second game (2026-12-06): everyone asked for pink; the TV
had to take an identity to get its link; kids too young to read could not
play; and a player whose phone went dark but stayed connected held up every
timer because only disconnected agents could be removed; and latecomers
needed the QR again after the lobby.

## Rejected
- Re-coloring an existing ink to pink: old drawings would change color.
- Scrubbing only when the removed player was the faker: it tells the host
  who was not the faker.
- A one-way kick that bans the device: 0019's "they can come back" stays.
- A dark display: the owner preferred to keep it light.
- Speaking the word through the narrator: the host's narrator is often off
  for others, and the host's device would signal "speaking" to the room.

## Revisit if
Kids abuse Rejoin after a kick, or the flicker persists after the page
fixes (then it is the cast, not the page).
