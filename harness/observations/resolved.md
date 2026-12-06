# Resolved observations

### O-28 — The draw screen's countdown digits clip at about 500 px portrait
**Spotted:** 2026-12-06, phase 14 review round 5 (screenshot at 500×900)
**Why it matters:** between the 420 px rule that hides `.draw-progress`
and the width where the top row has room, the row holds a full-size
category ("CATEGORY Activities"), "0 of 4 filed", the countdown and the
mini envelope without wrapping; at 500×900 the countdown pill is squeezed
and "1:29" is cut at both edges. Not caused by phase 14 (the read-aloud
button is in the tool row on every portrait screen now) and not checked by
any layout test at that width.
**Not doing yet because:** out of phase 14's scope; a fix would hide
`.draw-progress` or use the compact category tab up to about 560 px, with
a countdown-not-clipped assertion added to the layout E2E.
**Outcome:** fixed in phase 14 review round 7 (2026-12-06), recorded under
stage 14.4. The draw screen's countdown never shrinks; the progress wraps
onto two short lines ("2 of 4" / "filed") instead of squeezing the row;
up to 560 px the category's label folds into the folder tab so its longest
word fits. `test/e2e/draw-sweep.ts` now sweeps every category in the deck
on the host's and an agent's draw screens over 26 viewports (430×932,
412×915, 481×540, 500×900 and 340×340 included); with the fix removed it
fails at 430×932, 481×540 and 500×900.

### O-27 — E2E DOM secrecy scan flags the ⓘ button when the word is "rule"
**Spotted:** 2026-12-06, phase 14 review round 1 (full E2E run)
**Why it matters:** `assertDomSecret` (test/e2e/fairness-helpers.ts) fails
any DOM string that `isBareWord` matches, plurals included, with no
exemption for interface text. The deck has the word "rule", and the
rules button's `aria-label="Rules"` (since phase 12) then reads as a leak:
`fairness-drops.spec.ts` 11.7.1 failed once with "DOM shows the word:
Rules" and passed on two reruns (the word is dealt at random). It is a
false positive, not a leak, but it makes the leg flaky for 1 word in 400.
**Not doing yet because:** loosening a secrecy check deserves its own
review. Options: let a bare-word match pass when the string is a whole
literal of the client source *and* the faker's DOM shows it too (as
round.spec.ts already does), or skip "rule"/"rules" in the scripted
deck the E2E uses.
**Outcome:** fixed in phase 14 review round 2 (2026-12-06). A bare-word
match now fails unless the string is fixed interface text, by two tests
together: a whole literal of the client source *and* shown by a control page
that never knew the word (`bareWordLeak` in test/e2e/secrecy-helpers.ts).
`assertDomSecret` takes control pages (the faker's or a waiting late
joiner's) and always adds an unjoined page opened in the same room;
evidence.spec and results.spec use the faker's own strings as the control.
The word rendered from data is never a source literal, so it still fails.
`test/e2e/secrecy-scan.spec.ts` runs the scan with the word "rule" over a
real room page (passes) and with "rule" injected into it (fails).
Review round 3: a page never vouches for itself. Each scanned page's
control is the unjoined guest page plus the other control pages (the
faker's own page in evidence/results gets the guest page only); the same
spec shows a page passed as its own control still fails on "dark".

### O-01 — `plan.mjs --check` does not check that a `dropped` stage has notes
**Spotted:** 2026-11-22, stage 0.7
**Why it matters:** the earlier `plan/README.md` listed "a `dropped` stage has
notes" among the checker rules, but `check` in `scripts/plan.mjs` tests only
duplicates, parentage, done-with-unfinished-children, indentation and the
active-leaf count. A stage can be dropped without saying why and the check
still passes. The rewritten README now calls it a convention.
**Not doing yet because:** `scripts/` is out of scope for phase 0; adding the
check is a small change for phase 1 (1.1 wires `plan:check`).
**Outcome:** fixed in stage 1.1 (2026-11-23). `parse` in `scripts/plan.mjs`
records whether a stage line is followed by indented prose, and `check`
reports a `dropped` stage without it. `plan/README.md` lists it among the
checker rules.

### O-05 — No default difficulty in the spec
**Spotted:** 2026-11-23, stage 3.2
**Why it matters:** `SPEC.md` §6 lets the host pick Concrete, Medium,
Abstract or Mixed but names no default. `DEFAULT_DIFFICULTY` in
`src/shared/core/rules.ts` is `mixed`, chosen without the owner.
**Not doing yet because:** a product call for Joshua; trivially changed.
**Outcome:** resolved by decision 0023 item 2 (2026-11-23): the default is
Mixed; `DEFAULT_DIFFICULTY` in `src/shared/core/rules.ts` cites it.

### O-06 — A paused game cannot be resumed by a waiting late joiner
**Spotted:** 2026-11-23, stage 3.3.2
**Why it matters:** decision 0011 item 1 counts only seated players as
active, and 0020 item 4 seats late joiners (and returning removed players)
only when the next round starts. A round paused with 2 seated players
therefore stays paused however many newcomers arrive, until a seated player
reconnects or the host ends the game (`host:end`, unit 3b). The reducer
implements this literally (`isActive`, `maybeResume`).
**Not doing yet because:** it follows the decisions as written; whether a
paused game should seat newcomers (e.g. cancel and restart the round with
them) is the owner's call.
**Outcome:** resolved by decision 0023 item 1 (2026-11-23): while paused, if
connected seated plus connected waiting players reach `MIN_PLAYERS` and no
seated return has lifted the pause, the round is scrubbed like a §7 cancel
and the next round seats everyone (`maybeRestart` in
`src/shared/core/reduce.ts`; tests in `test/unit/core/restart.test.ts`).

### O-10 — Revealed fakers publish the faker generator's output
**Spotted:** 2026-11-24, unit 3b
**Why it matters:** `rng` (mulberry32) holds 32 bits and advances by a
fixed constant per draw. Each unmask publishes one `pickFaker` output
(`log2(roster)` bits), and words in round results reveal Mixed-bag draws.
Over a long game (e.g. 3 cycles × 10 players) a client could brute-force the
2^32 seeds against the revealed fakers, pin the state, and predict every
later faker — the deduction decision 0020 set out to prevent. Unit 3b kept
the slideshow order (public before unmask, up to ~22 bits a round) off this
generator with a separately seeded `orderRng`, so the leak needs many
unmasks, not one slideshow.
**Was deferred because:** it needs fresh CSPRNG entropy per round, which
only the adapter has: e.g. `wordDealt` (or a new input) carrying entropy
that is mixed into `rng` before the faker is picked, which would move the
pick from `startRound` to the deal. A design change to 3a's round start;
for the orchestrator to schedule (phase 4 adapter work is the natural time).
**Outcome:** fixed in phase 3 unit 3b (2026-11-24) at the coordinator's
request. `reduce(state, input, now, entropy)` takes 32 fresh bits from the
adapter's CSPRNG on every call and folds them into `rng` with `rngAbsorb`
(`mix32(s ^ entropy)`, murmur3's fmix32) and a separately mixed copy into
`orderRng`, before any deadline or input is handled. Revealed outputs can no
longer pin the generator. `test/unit/core/entropy.test.ts` shows the faker
and the card order depend on the call's entropy, that the streams stay
apart, that the mix avalanches and that public state does not change with
it; the property test runs with random entropy per call.

### O-07 — The `dealing` phase has no timeout
**Spotted:** 2026-11-23, stage 3.3.2
**Why it matters:** `startRound` emits `dealWord` and the room waits in
`dealing` until the adapter answers with `wordDealt`; `phaseDeadline` gives
`dealing` no deadline. If the `DeckDO` call fails and the adapter does not
retry, the room sits in `dealing` until the §14 inactivity expiry.
**Not doing yet because:** the retry belongs to the adapter (stages 5.3,
6.1); a reducer-side re-deal deadline is an option if 6.x finds retrying
awkward.
**Update 2026-11-26 (unit 4a):** `RoomDO` now stores the pending deal and
retries it from the alarm every `DEAL_RETRY_MS` until it is answered or the
room leaves `dealing` (DO test "a failed deal is retried from the alarm").
Close this once 5.3 wires `DeckDO` through the same path.
**Outcome:** resolved in phase 5 (2026-11-26). The real `DeckDO` deals
through the same pending-deal path: an RPC failure is retried from the
alarm with `dealBackoff` (unchanged, DO tests "a failed deal is retried
from the alarm" and the backoff tests), and a deck that has nothing left
outside `exclude` answers `repeat: true` instead of failing (decision
0028), so `dealing` ends on the first answer whenever the deck is
reachable (DO test "a room that has used every word of its difficulty
still gets a word, at once").

### O-11 — The stub word source runs out within one long game
**Spotted:** 2026-11-26, unit 4a
**Why it matters:** `stubWordSource` (`src/worker/words.ts`) holds 12
concrete, 12 medium and 7 abstract words. A game that deals more rounds of
one difficulty than that (e.g. 8 abstract rounds) gets only used words: the
reducer re-deals and the round stays in `dealing` until `host:end`. Since
the unit 4a review, retries back off (2 s doubling to 5 min, 2 source calls
per retry) and dealing is not activity, so such a room expires 2 h after
the last player action at a cost of ≤ ~190 rows (`budget.md`); before, it
cost ~10 rows every 2 s and never expired.
**Not doing yet because:** the stub is temporary; phase 5's `DeckDO`
(5.1–5.3) replaces it behind the same `WordSource` interface. Delete this
observation then.
**Outcome:** resolved in phase 5 (2026-11-26). `stubWordSource` is gone;
rooms deal from `DeckDO` over the whole of `data/words.json`, which
honours `exclude` and, if a game ever uses every word of a difficulty,
deals a flagged repeat (decision 0028) rather than leaving the round in
`dealing`.

### O-17 — A client close without a code is never echoed by the room
**Spotted:** 2026-11-27, phase 8 review round 1 (E2E)
**Why it matters:** `RoomDO.webSocketClose` echoes the client's close code
with `ws.close(code, reason)`. A browser `close()` with no code arrives as
1005, which may not be sent, so the echo throws (caught) and the browser's
socket stays in CLOSING without a `close` event. The room still runs
`closed(ws)`, and `RoomConnection` detaches a socket's handlers before it
closes one, so play is unaffected; it only matters to code that waits for
`onclose` after its own code-less `close()` .
**Not doing yet because:** server code is outside phase 8; the fix is to
echo 1000 when the code is 1005 or 1006.
**Outcome:** fixed in phase 8 review round 1 (2026-11-27). `echoCloseCode`
(`src/worker/room-policy.ts`) echoes 1000 and 3000–4999 and answers any
other code with 1000; `RoomDO.webSocketClose` uses it. Unit test in
`test/unit/room-policy.test.ts`; DO tests "answers a code-less client
close …" (fails without the fix) and "echoes an application close code"
in `test/do/room.test.ts`. The E2E's 3001 workaround went back to a plain
`close()`.

### O-21 — The E2E DOM secrecy scan fails when the deck deals "polite"
**Spotted:** 2026-11-27, phase 12 (unit 12a), full E2E run
**Why it matters:** `domStrings` (test/e2e/round-helpers.ts) collects every
attribute value, and several screens carry `aria-live="polite"`. When the
deck deals the word `polite` (data/words.json), `results.spec.ts` reports
"shows the bare word" — a false positive that fails the run by chance
(about 1 in 400 per dealt word). Seen once; the rerun passed.
**Not doing yet because:** test-only, rare; the fix is to skip
`aria-live`/`role`-style enumerated attribute values in `domStrings` (or in
`isBareWord`'s callers), which belongs with whoever next touches the
secrecy helpers.
**Outcome:** fixed in unit 12a review round 1 (2026-11-27). `domStrings` now reads
text nodes, form values and only shown or announced attributes
(`SHOWN_ATTRIBUTES`: aria-label, aria-description, aria-valuetext,
aria-roledescription, aria-placeholder, title, alt, placeholder). The faker's
page also gets `assertFakerDomClean`, a strict scan of every attribute
(`data-*`, `class` included) except HTML/ARIA keyword attributes, in
round.spec, evidence.spec and results.spec.

### O-18 — The host menu is out of reach on short landscape round screens
**Spotted:** 2026-11-27, phase 11
**Why it matters:** the host's game controls (End game, Remove) live in the
room header (`HostMenu`), and the draw, evidence, guess and judging screens
hide the header on a short landscape phone (≤ 540 px tall) to fit the canvas
or card. A host holding the phone sideways must turn it to remove an agent
or end the game mid-round. The pause screen carries both controls itself,
and the round-end screens keep the header, so nothing is stuck.
**Not doing yet because:** a floating control would sit over the canvas or
the cards; worth a look in the phase 12 art pass or after a playtest.
**Outcome:** fixed in unit 12b (stage 12.3, 2026-11-27), together with
O-20. On those screens the room header folds into one floating briefcase
button (`tools-toggle`) at the end of the screen's top row, which keeps a
button's width free for it (polish.css); it opens the Host button, the
narrator toggle, ⓘ and the code. E2E `test/e2e/tools.spec.ts` at 568×320
on draw, slideshow, browse, guess and judging: the button overlaps no
control, card or picture, and the host reaches the host menu and everyone
the rules and the narrator toggle.

### O-20 — The ⓘ and narrator toggle are hidden on short landscape round screens
**Spotted:** 2026-11-27, phase 12 (unit 12a)
**Why it matters:** like O-18, the draw, evidence, guess and judging screens
hide the room header on a short landscape phone (≤ 540 px tall), and the ⓘ
rules button and narrator toggle live in that header. Portrait, the lobby,
briefing, unmask, results, scrubbed, final and the pause screen (which
carries its own pair) all have them.
**Not doing yet because:** same trade-off as O-18 (a floating control would
cover the canvas or the cards); solve both together in the 12.3 art pass or
after a playtest.
**Outcome:** fixed in unit 12b with O-18 (see there).

### O-23 — Envelope flap doesn't match the body's profile
**Spotted:** 2026-11-29, first family game (13.2), reported by Joshua
**Why it matters:** the flap's outline doesn't meet the envelope body, leaving
a triangular gap on the left and right. Either the flap needs a rectangular
section at the top so its edges drop to meet the body, or the body's inner
edge should slope up to the top instead of having a rectangular open section.
**Not doing yet because:** being fixed now (13.3).
**Outcome:** fixed in stage 13.3 (2026-11-29), with the owner's first option.
The flap (`.envelope-flap`, game.css) is now a pentagon on the same box as
the pocket: straight down the sides to 30% of the height, where the
pocket's sides end, then the pocket's own V to 62% (1px past it, so the
two anti-aliased edges never leave a hairline), with its own ink border
and rounded top corners. Held, the hinge corners on both sides of the fold
go square, so the folded flap stands on the envelope's top edge at its
full width with no notch. The mini envelope uses the same shape (its old
shorter 52% flap is gone). The pocket and the held letter are unchanged,
so display.spec's "letter clears the pocket" check still holds. E2E
`test/e2e/envelope.spec.ts` samples screenshots, light and dark, at
412×915, 320×568 and 844×390, on the briefing and the mini envelope:
points just above the V are flap-coloured, just below it pocket-coloured,
and the formerly gappy corners are flap; held, the folded flap's box
matches the envelope's width and top edge and its sides are flap-coloured
beside the letter. It fails on the old code (white letter and the dark
back showing above the V).

### O-24 — Mini envelope's letter pops up half off-screen on phones
**Spotted:** 2026-11-29, first family game (13.2), reported by Joshua
**Why it matters:** after the round starts, holding the small envelope at the
side of the screen opens its letter partly off the edge of a phone screen, so
the word is half cut off.
**Not doing yet because:** being fixed now (13.3).
**Outcome:** fixed in stage 13.3 (2026-11-29). Cause: the mini's letter was
`position: fixed` inside the envelope, and the held envelope's own
`filter: drop-shadow` (art.css) makes it the containing block for fixed
descendants, so the 22rem letter centred on the 4rem tab, wherever the tab
sat. The held mini letter is now portalled to `<body>` (`createPortal` in
`Envelope.tsx`, `.envelope-letter-overlay` in game.css): centred in the
viewport, at most the viewport less 1rem a side in both directions, and
still rendered only while held (the closed markup is unchanged and the
same for every role). E2E `test/e2e/envelope.spec.ts` holds the mini with
the deck's longest word and category swapped in ("first day of school",
"Events & Holidays") at 360×640, 375×667, 390×844, 412×915, 320×568,
568×320, 667×375 and 844×390, on the draw screen, the "drawing filed"
screen and the judging screen: the letter and the word's text box lie
inside the viewport, the word and category inside the letter, nothing
scrolled or overflowing. On the old code it fails on every draw size and
at the landscape sizes of the other two screens.

### O-25 — The category badge truncates or splits mid-word
**Spotted:** 2026-11-29, stage 13.3 (screenshots while fixing O-24)
**Why it matters:** the faker plays from the category. On the draw screen
at 412×915 "Activities" showed as "Activi…", at 320 wide it was cut to
one letter, and judging at 568×320 wrapped it as "Activiti / es".
**Not doing yet because:** fixed in the same pass, at the coordinator's
request.
**Outcome:** fixed in stage 13.3 (2026-11-29). `.category-name` (game.css)
no longer ellipsizes or clamps: it wraps only between words (balanced),
and as a flex item never shrinks below its longest word; the draw row's
badge takes the leftover room but never less than that. The line clamps in
polish.css and display.css are gone. On a narrow portrait phone (≤ 480px)
and a short landscape one, the round screens' top rows show the label as
the folder tab (formerly landscape only) with the name a size down; in the
tightest rows (≤ 340px wide, or short landscape beside the tools button)
the label is visually hidden (still read out), the name drops to
`--text-sm` and the countdown is a size smaller, so the longest categories
fit in two lines; on short landscape the top row keeps at least the tools
button's height, so the vote column never slides up under that button
(tools.spec). E2E `test/e2e/category.spec.ts` swaps in "Events &
Holidays", "Weather & Seasons", "Around the House" and "Activities" on the
briefing, draw, filed, slideshow, browse, unmask, guess (both roles) and
judging screens at the eight phone sizes, and on the display at 1920×1080
and 1280×720: no ellipsis or clamp, name and badge not scrolled, every word
on one line, at most two lines, the name inside the badge and the badge
inside the viewport. It fails on the old CSS on every screen.
