# Open observations

Next free id: **O-30**.

### O-02 — Slideshow could replay each drawing being drawn
**Spotted:** 2026-11-22, stage 0.7
**Why it matters:** with drawings stored as ordered strokes (decision 0009),
the slideshow could animate a drawing stroke by stroke — a possible fun touch,
and a way to see whether someone hesitated.
**Not doing yet because:** not in `SPEC.md`; it changes slideshow timing
(`players × 2 × perSlide`, §8) and needs the owner's say. Idea only.

### O-03 — DO leg prints a `node:inspector` warning on every run
**Spotted:** 2026-11-23, stage 1.6.2
**Why it matters:** `npm run test:do` prints `"node:inspector", required from
…/vitest/dist/chunks/inspector…js, is not available at this Worker's
compatibility date and flags` and `Fallback service failed to fetch module`
twice per run. All tests pass, but noise like this trains readers to skim
past real warnings. Enabling `nodejs_compat` in `wrangler.jsonc` would likely
silence it, at the cost of the production Worker no longer matching what
ships without Node APIs.
**Not doing yet because:** harmless today; worth a look when
`@cloudflare/vitest-plugin` or vitest next upgrades, or if a test-only
compatibility flag proves possible without touching the deployed config.

### O-04 — Random room codes can spell unfortunate words
**Spotted:** 2026-11-23, stage 2.6
**Why it matters:** `generateRoomCode` draws 4 letters uniformly from
`ROOM_CODE_ALPHABET`, which keeps the vowels `A` and `E` (and `Y`), so a code
can spell a rude English word. The game is family-friendly (`SPEC.md` §6:
family-friendly word list; §12: fun for kids).
**Not doing yet because:** §14 only asks for confusables to be excluded;
whether to drop vowels or add a blocklist (and which words) is a product call.
Room creation (4.2, planned) will retry on collision (decision 0007), so a rejected code could reuse that retry.

### O-08 — A host can approve their own "Rejoin as…" (0024 trust limit)
**Spotted:** 2026-11-24, unit 3a review round 2
**Why it matters:** requests are anonymous by design (0024), so a host —
or a faker who claims host while the host is away (0010) — can open a second
device, ask to "Rejoin as…" a dropped agent and approve it, reading the word
(or, as a non-faker host, learning who a dropped faker is). The approval is a
human trust boundary, not a guarantee. During the guess phase this lets a
host-faker read the word through the dropped agent's seat and submit it, so
the guess is accepted automatically.
**Not doing yet because:** 0024 accepts this trade-off. Possible mitigations
for the owner: a public "<name>'s seat moved to a new device" notice on
approval; or forbid a host who is on the round roster from approving.

### O-09 — Graces expiring in the same millisecond settle one at a time
**Spotted:** 2026-11-24, unit 3a review round 4
**Why it matters:** `runDue` fires each due grace and `settle`s after it, in
player order. If two of three seated players drop in the same millisecond,
the outcome depends on order: the faker first → cancel; the other first →
pause (the faker's cancel waits for resume). Workers clocks do not advance
during processing, so simultaneous socket closes can share a timestamp.
Reveals nothing beyond the cancel itself; matches 0011 for drops 1 ms apart.
**Not doing yet because:** harmless; fix by firing every grace due at the
same instant before one `settle` if it ever matters in play.

### O-12 — `POST /api/room` has no rate limit
**Spotted:** 2026-11-26, unit 4a review round 1
**Why it matters:** room creation is unauthenticated. Each call is a Worker
request, a DO request per code tried, and two rows written, and a room
lives 2 h. A script looping on it could spend the free plan's 100,000
daily requests or rows and fill the 160,000-code space (`20^4`), after
which every create returns `503 no_free_code`.
**Not doing yet because:** a family party game is not a target today. A
Workers Rate Limiting binding (`ratelimits` in `wrangler.jsonc`, keyed by
client IP) in front of `POST /api/room` is the likely fix; check it is on
the free plan first.

**Also (phase 6 review):** a socket's every `hello` after the slideshow
starts replays the round's drawings to that new socket (up to `P ×
STROKES_MAX_BYTES` outbound, one drawing in memory at a time). A client
that reconnects in a loop costs free outbound bytes plus one billed
upgrade each; decision 0031's 1 MB limit and card-by-card delivery bound
it. A rate limit here would cover it too.

### O-13 — First room create right after a deploy returned 500
**Spotted:** 2026-11-26, unit 4b deploy
**Why it matters:** the first `POST /api/room` after `wrangler deploy`
answered `{"error":"internal"}` 500; every later create succeeded. Likely
the DO RPC racing the version rollout. A host tapping "Create" at that
moment sees a failure.
**Not doing yet because:** transient and rare; the landing screen could
retry a 500 once before showing an error (cheap; do it with phase 12 polish
or earlier if seen again).

### O-14 — A scripted player can drain the shared deck to learn the word
**Spotted:** 2026-11-27, phase 5 review round 2
**Why it matters:** §6 deals from one shared deck without replacement. Someone
who scripts side rooms can deal through a difficulty (a repeat marks the
shuffle boundary) until one word is left, then start their real game: if they
are the faker they know the word. A partial drain still narrows the
candidates. Needs a script and minutes of quiet traffic; a friends' party
game is unlikely to see it.
**Not doing yet because:** it is the behaviour §6 specifies; the fixes trade
away "every word once per shuffle" (reshuffle when fewer than ~n/2 remain, or
deal with replacement below a threshold). Owner's call; pairs with O-12
(rate-limiting room creation would also slow a drain).

### O-15 — DeckDO tables have no migration; the local dev deck is on an old schema
**Spotted:** 2026-11-26, phase 6 E2E runs
**Why it matters:** `.wrangler/state` holds a `deck_order (difficulty,
count NOT NULL, ord)` table from a phase-5 iteration; the committed code
creates `deck_order (difficulty, ord)` with `CREATE TABLE IF NOT EXISTS`,
which keeps the old table, so every reshuffle's insert fails ("NOT NULL
constraint failed: deck_order.count") and the room retries the deal with
backoff. Locally this made the E2E mid-round "Rejoin as…" test time out
in `dealing` in 2 of 4 runs. The same would happen in production if a
deployed `DeckDO` ever created a table with a different shape, now or
after any later schema change.
**Not doing yet because:** outside phase 6. Fix locally by deleting
`.wrangler/state/v3/do/sketchy-DeckDO` (owner's machine state, not
touched). Check the deployed deck's schema; give `DeckDO` (and `RoomDO`)
a schema version or a shape check that recreates or migrates its tables.
**Update 2026-11-27:** the stale local `.wrangler` DeckDO state was deleted; the
local and deployed schemas now match the code. The open point is only that
future table changes need a schema version or migration.

### O-16 — The draw canvas repaints every stroke on each animation frame
**Spotted:** 2026-11-27, phase 8
**Why it matters:** `DrawCanvas` calls the shared `renderStrokes` over the
whole list (plus the stroke in progress) once per animation frame while a
finger moves. That keeps undo and clear exact and the picture identical to
what other phones draw, but the cost grows with the drawing: a 180 s
Custom scribble could make late strokes lag on a slow phone. Not measured
on a real device.
**Not doing yet because:** needs the owner's real-phone check (8.8) to
show it matters. If it does, cache the finished strokes in an offscreen
canvas and draw only the active stroke over it.

### O-19 — The pause screen blocks voting and drawing while frozen
**Spotted:** 2026-11-27, phase 11
**Why it matters:** the pause screen covers the frozen round and makes it
inert, so nobody can draw, vote or browse cards while paused. The room
itself still accepts votes during a pause (the 0027 open question in
`STATE.md`); the screen is stricter than the server.
**Not doing yet because:** consistent with "the game freezes" (0011); if the
owner answers the 0027 note the other way, the overlay could let browse
through.

### O-22 — The big-screen display never narrates
**Spotted:** 2026-11-27, phase 12 (unit 12b)
**Why it matters:** a TV in the room is the natural speaker for the
narrator (§10), but `/display/<code>` stays silent: the narrator lives on
the host's phone, whose "speaking" signal holds the 0004 continue fill. A
display that also spoke would talk over the host, and it cannot send the
`host:narration` signal (displays send no intents).
**Not doing yet because:** not in `SPEC.md` §3; it needs the owner's call
on who speaks when a TV is present (e.g. the host's phone hands the voice
to the display), which touches the 0004 hold rules.

### O-26 — `connection.ts` and `room-do.ts` are past the 400-line guide
**Spotted:** 2026-12-06, phase 14 (stage 14.5)
**Why it matters:** AGENTS.md §8 asks to split a module before it grows past
about 400 lines. `src/client/net/connection.ts` was 405 lines before phase
14 and gained `comeBack` and `leave`; `src/worker/room-do.ts` was 397 and
gained the `kick` effect's bookkeeping (`wc -l` shows both just over 400).
**Not doing yet because:** splitting either is a refactor with no behavior
change, out of phase 14's scope. Candidates: the identity/rejoin-as
handling out of `RoomConnection`, the effect loop of `RoomDO.step` into a
helper next to `room-sockets.ts`.

### O-29 — No stated browser floor; an older tablet may not run the app
**Spotted:** 2026-12-07, phase 14 (stage 14.9)
**Why it matters:** the owner's tablet showed a blank page on its first
load and on every load after. Stage 14.9 found and fixed the zoom causes,
and a page that fails to start now shows a notice instead of nothing, but
nothing states which browsers Sketchy supports: `vite.config.ts` sets no
`build.target`, the client calls `Array.prototype.at` (`results-model.ts`,
`picker.ts`; Safari 15.4+), and the CSS leans on `dvh`, `:has()` (Safari
15.4+) and container query units (Safari 16+). An iPad stuck on iPadOS 15.x
or older would now get the boot notice or the crash notice rather than a
game.
**Not doing yet because:** unconfirmed which device and browser version the
tablet was; the owner can read it off the tablet (Settings → General →
About) before anyone lowers the build target or adds fallbacks.

