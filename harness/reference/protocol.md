# Wire protocol

Skeleton from stage 1.8, game messages from stage 3.1. The code is the
source of truth: `src/shared/protocol.ts` (`ClientMessage`, `GameIntent`,
`ServerMessage`, `PROTOCOL_VERSION`, `parseClientMessage`) and
`src/shared/core/views.ts` (`PublicState`, `PrivateView`). This file records
the rules the types cannot express. Message sketch: `SPEC.md` §14.

## Transport

- One WebSocket per device, at `/ws/<room code>` on the page's own origin
  (`wss:` on `*.workers.dev`). The Worker routes it to that room's `RoomDO`
  (`env.ROOM.getByName(code.toUpperCase())`, so codes are case-insensitive);
  a request without `Upgrade: websocket` gets 426, a path that does not name
  one room gets 404.
- The room accepts the socket with the hibernation API
  (`ctx.acceptWebSocket`), so it may be evicted between messages. Anything
  the room must remember about a socket lives in its serialized attachment
  (at most 16,384 bytes, `reference/budget.md`) or in storage.
- HTTP endpoints live under `/api/*`; unknown ones return
  `404 {"error":"not_found"}` as JSON, never the HTML shell.
- **A room exists only once created** (stage 4.2):
  `POST /api/room` → `201 {"code": "ABCD"}`. The Worker draws a code
  (`randomRoomCode`, stage 2.6) and calls that room's `create(code)`; an
  occupied room answers false and the Worker tries another code, at most
  `ROOM_CREATE_ATTEMPTS` times (decision 0007 item 1), then
  `503 {"error":"no_free_code"}`. Other methods get
  `405 {"error":"method_not_allowed"}`. The room's two seeds are separate
  `crypto.getRandomValues` draws.

## Envelope

Every frame, in both directions, is one UTF-8 JSON object with a string
`type`. Other fields belong to that type; there is no wrapper object.

```
{"type": "<name>", ...fields}
```

- Names use `noun:verb` for intents (`vote:set`, `guess:submit`) and a bare
  noun otherwise (`hello`, `state`, `private`), as in `SPEC.md` §14.
- Binary frames, non-JSON text, and unknown or malformed types are answered
  with `error {code: "bad_message"}`; the socket stays open (except after a
  version-mismatch close, see below).
- A frame longer than `FRAME_MAX_BYTES` UTF-8 bytes (= `STROKES_MAX_BYTES`,
  the stroke safety limit of decision 0009 item 4) is refused before it is
  parsed and answered with `error {code: "too_large"}` (stage 6.4: refused
  whole, never truncated). String fields are at most `FIELD_MAX_LENGTH`
  characters.
- Times are absolute epoch milliseconds from the server clock
  (`serverTime`, deadlines). Clients convert with a measured offset; the
  server never sends countdowns.

## Handshake and protocol version

The first message on every socket is `hello`, carrying the client's protocol
version:

```
client → {"type":"hello","v":2}
server → {"type":"welcome","v":2,"serverTime":<epoch ms>}
```

- `v` is `PROTOCOL_VERSION` in `src/shared/protocol.ts`. Bump it on any
  incompatible change to a message shape.
- After `welcome` the room sends the current `state`, and the socket's own
  `private` if it is already bound (a repeated `hello`). So an unbound
  socket sees the lobby (taken colors, disconnected players for "Rejoin
  as…") before it joins.
- **No such room:** an upgrade to a code nobody created (or one already
  expired and cleared) is accepted, sent `error {code: "no_room"}` and
  closed with `CLOSE_NO_ROOM` (4004) at once, without writing storage or
  arming an alarm (DO test "tells an upgrade to a room nobody created
  no_room …"). It used to be an HTTP 404, but a browser sees a failed
  upgrade only as a failed socket, indistinguishable from a network drop
  (review of unit 4b). A room that is gone by the time the socket's
  `hello` arrives (it expired in between) answers the same way, as expiry
  does for every open socket. The client drops its stored token for that
  code and offers the landing screen **only** on this explicit signal
  (the `no_room` error or close 4004), never on a generic socket failure.
- **Mismatch** (decision 0007 item 8): the room sends
  `error {code: "version"}` and closes the socket with code
  `CLOSE_VERSION_MISMATCH` (4000). The client shows a "new version — reload"
  prompt, updates the service worker and reloads; it keeps its player token,
  so the reload reconnects as the same player.
- A well-formed message other than `hello` sent before a successful `hello`
  gets `error {code: "hello_first"}` (an unreadable frame gets `bad_message`
  instead). After a version mismatch the room has closed the socket, and any
  frames already in flight are ignored without a reply.
- The handshake state is kept in the socket's attachment, so it survives the
  room hibernating (DO-leg test "remembers the handshake across eviction").
- Phase 4 adds identity to the handshake (`join` / `rejoin` with the player
  token, `SPEC.md` §7); it extends this, it does not replace the version check.

### Display sockets (stage 7.11)

```
client → {"type":"hello","v":2,"display":true}
```

A big screen (`SPEC.md` §3: "optional big screen showing the slideshow and
results") says `display: true` in its `hello`. `display` is optional; when
present it must be a boolean (`false` is a plain `hello`), anything else is
`bad_message`.

- It gets exactly what an unbound watcher gets: `welcome`, every `state`,
  and each round's `drawing` frames once, from the slideshow on (also right
  after its `hello` when it opens mid-round). It never gets `private`: it
  is never bound to a player.
- Every game intent from it — `join`, `rejoin` and `rejoinAs` included —
  is refused by the adapter before the reducer sees it, with
  `error {code: "display_only"}`; the socket stays open. `ping` works.
- So it is never a player for anything the reducer counts: presence, the
  `MAX_PLAYERS` cap, the start quorum, `round.done` and `round.locked`
  early ends, judging, the pause below 3 and the 0025 restart (DO tests in
  `test/do/display.test.ts`).
- The flag sticks for the socket's life: a later `hello` without it keeps
  the socket a display. A socket bound to a player, or one with a pending
  "Rejoin as…" (an admission would bind it), cannot become one: its
  `hello {display: true}` is answered `error {code: "already_joined"}` and
  changes nothing (no `welcome`).
- The flag lives in the socket attachment (`display: true`), so it survives
  hibernation like `helloed`.
- A display sees what any device in the room could see without joining;
  nothing secret reaches it (`assertGameSecrecy` treats it as a watcher).
- The client's display is `/display/<code>` (stage 12.4,
  `src/client/screens/display/`): `RoomConnection` with `display: true`
  says it in every `hello`, skips the token rejoin and refuses every
  intent locally (`send` returns false), so it only ever sends `hello`
  and `ping`.
- Reaching it never takes a seat (decision 0032 item 2): besides the
  lobby's "Open on a TV or laptop" link, the join screen (`JoinForm`, shown
  before anyone picks a name) has a "Show on a TV" button that navigates to
  `/display/<code>`. The join screen's socket closes as the room screen
  unmounts; no `join` is sent and no token stored
  (`test/e2e/playtest-two.spec.ts`).

## Clock probe

```
client → {"type":"ping","t":<client epoch ms>}
server → {"type":"pong","t":<echoed>,"serverTime":<epoch ms>}
```

The client estimates its offset from the round trip (stage 2.x clock offset).
Each `ping` is a billed inbound message (`reference/budget.md`, symbol `k`),
so probes are a few per connect, never periodic for the whole game.

## Public `state` vs per-socket `private`

The rule that keeps the game fair (`SPEC.md` §14, `harness/AGENTS.md` §5):

- **`state`** is the same for every socket in the room and is broadcast
  whenever it changes. It is built by `projectPublic(state)` (phase 3) and
  **never** contains the secret word or the faker's identity before unmask,
  nor anything from which they can be derived. Tests assert that public state
  is identical whatever the word and faker (stage 3.6).
- **`private`** goes to one socket only, built by `projectPrivate(state,
  playerId)`: the role, plus the word for non-fakers. It is the only message
  that ever carries secret material before unmask, and it is never logged.
- The adapter (`deliver` in `src/worker/room-sockets.ts`) builds the `state` frame once per event
  and sends that one string to every socket that has completed `hello`,
  bound or not, only when it differs from the previous one; `private` goes
  only to the socket whose attachment is bound to that player, only when
  it changed (or the socket was just bound). Per socket the `private` comes
  first, so a joiner learns its id before the `state` that lists it.
  Errors and `rejoin` notices go first of all, to the one socket named.
- **Drawings** ride in neither: they go out once per client per round
  (decisions 0006, 0009) as `drawing` frames, from the slideshow on
  (stage 6.5, decision 0030; "Drawings" below).

## Drawings (stages 6.4, 6.5, decision 0030)

**Intake.** `draw:done {strokes}` (table below). A frame over
`FRAME_MAX_BYTES` (= `STROKES_MAX_BYTES` = 1,000,000 bytes, decision
0031: set by the 128 MB isolate, not storage) gets
`error {code: "too_large"}` before it is parsed (`parseClientFrame`);
a frame of exactly `FRAME_MAX_BYTES` is accepted (DO test "a frame of
exactly FRAME_MAX_BYTES …"). Anything under it that `decodeStrokes`
accepts (`validateWireStrokes`, in place: the stored strokes reuse the
parsed point arrays) is stored whole in **one** `drawings` row: the
stored JSON is never longer than the frame, so a row is far under the
8 MB value limit and no drawing is chunked (decision 0022's 180 s Custom
cap needs about 418 KB, budget.md). There is no cap on
strokes or points. Rows are deleted when the next round starts, when a
round is cancelled (§7), and on Play again (`clearDrawings`).

**Delivery.** One frame per card holder who submitted:

```
server → {"type":"drawing","roundNo":<round.no>,"playerId":"p3","strokes":[{"c":1,"s":0,"p":[x,y,...]},...]}
```

- **Never before the slideshow starts.** `publicDrawings(state)`
  (`src/shared/core/project.ts`) is null until `round.cards` is set, so
  in dealing, briefing and draw (and after a cancel, or a `host:end`
  before the slideshow) no drawing frame, size or count goes out; a
  socket that reconnects mid-draw gets none (DO tests). During the draw
  only `round.done` (who has submitted) is public.
- **When.** In the event that starts the slideshow (the last connected
  roster player's `draw:done`, or the alarm at `closesAt`), right after
  that event's `state` frame, to every live socket that has completed
  `hello`, bound or not (from the slideshow on the drawings are as public
  as `state`). In card order (`round.cards`), skipping cards with no
  drawing: a card in `round.cards` but not in `round.done` gets no frame
  and shows "went dark" (§7).
- **Once per socket per round.** The socket's attachment records
  `drawingsRound`, so the later events of the round (every vote) send
  nothing again, also across hibernation. A socket opened later (a
  reconnect, an observer) gets the round's frames right after its
  `welcome` and `state` (and `private`), in slideshow, browse, unmask,
  guess, judging, round results, and final results if the round reached
  its slideshow. A repeated `hello` on the same socket does not resend.
- **Frame size.** At most one stored drawing plus the envelope (under
  `STROKES_MAX_BYTES` + 100 bytes); one per card, so neither a frame nor
  the room's memory scales with the round.
- The adapter frames the stored JSON text without parsing it again
  (`drawingFrame` in `src/worker/room-drawings.ts`), only when some live
  socket still needs the round, and card by card: one row read, framed,
  sent to every socket that needs it, then dropped, so it holds one
  drawing at a time.
- No HTTP endpoint serves drawings (decision 0030 rejects
  `GET /api/room/:code/drawing/:id`: a Worker and a DO request per
  drawing per client).

- A `drawing` frame may repeat for the same `(roundNo, playerId)` (e.g. a
  storage read failed partway through a delivery and the next event resends
  every card). The client treats a repeat as a replacement, never a second
  card.

## Game intents (stage 3.1)

`parseClientMessage` checks structure only; the reducer (`src/shared/core`)
decides everything else and answers a refused intent with `error` to the
sending socket only.

| Intent | Who | Notes |
|---|---|---|
| `join {name, color, icon}` | unbound socket | `color` from `PLAYER_COLORS`, unique in the room, removed players' colors stay reserved (0019); `icon` from `SPY_ICONS`; name trimmed, 1–`NAME_MAX_LENGTH`. Refused at `MAX_PLAYERS`, counting removed players and waiting late joiners. The adapter mints the token (CSPRNG) and passes it as `mintedToken`. |
| `rejoin {token, back?}` | unbound socket | Same player, same score (§7); a removed player is reinstated (0019), except one removed while connected (`kicked`, 0032 item 5): their rejoin needs `back: true`, which the client sends only from its Rejoin tap, and without it is answered `error {code: "removed"}` and changes nothing. `back` is optional and, when present, must be `true`. |
| `rejoinAs {playerId}` | unbound socket | Only a player with `connected: false` in public state (§7). The adapter mints a token for it, as for `join`. Between rounds (lobby, scrubbed, round results, final results) it binds at once, unless the player was removed while connected (`kicked`): that always becomes a request the host must OK, between rounds too, and is never turned into a rejoin by the round ending; during a round (dealing through judging) it only asks the host and the socket is told `rejoin {status: "pending"}` (decision 0024). Every success rotates the player's token to the minted one, so an earlier device's token stops working. |
| `host:settings {settings}` | host, lobby | Partial: `difficulty`, `cycles` (1–3), `timers` (`quick`/`normal`/`relaxed`/`custom`), `custom` (validated with the 0022 bounds). |
| `host:start` | host, lobby | Needs `MIN_PLAYERS` active players (0011 item 1). |
| `host:next {seq}` | host | Continue now (0004 rule 4): the briefing → draw; round results → next round, or final results once `totalRounds` rounds are complete (0020 item 2); final results → **Play again** (lobby, 0014 item 2). Elsewhere `wrong_phase`; while paused `paused`. `seq` is the `PublicState.seq` the tap was made in; any other `seq` is ignored silently, so a duplicate continue never skips a phase (rule 6). |
| `host:hold` | host | Briefing and round results. A tap anywhere on the host's screen except Continue (0004 rule 3) — **not** a press on the briefing envelope (0017). Pushes the fill start to `HOLD_REARM_MS` after the tap. Ignored from anyone else and while paused. Holds and narration survive a reload inside the blip grace; they end when the host is disconnected (the grace ran out, 0012 item 2) or the role moves (0010). The fill then starts at the beat's own start if no hold or narration had moved it, otherwise at the release instant, so the continue deadline is never before the release (0004 rule 5). Clients should throttle it (0004 "Revisit if"). |
| `host:narration {speaking}` | host | Briefing and round results. The host's narrator started/stopped (0004 rule 2). The fill waits while speaking, capped server-side at `NARRATION_CAP_MS` after the start; a host going offline counts as stopped (rule 5). |
| `host:remove {playerId}` | host | Any player but the host, connected or not (0032 item 5, was disconnected only); keeps token, seat, color, score (0019); a connected one is told `removed` and their socket closed with 4003; during dealing, briefing or draw the round is scrubbed only if they are the faker (decision 0033). |
| `host:claim` | any player | Only while the host has `connected: false` (0010). First accepted claim wins. |
| `host:admit {playerId, approve}` | host | Approve or decline the pending "Rejoin as…" for `playerId` (0024 item 2). |
| `draw:done {strokes}` | roster player, draw | Wire strokes (`src/shared/stroke-codec.ts`), validated by `decodeStrokes`; accepted strictly before `closesAt` (at `closesAt` the draw has closed). One per player per round. |
| `host:end` | host | Final results now, from any phase but the lobby and final results, also while paused (0011 item 3). A round not yet scored is dropped: no points, and it reveals nothing still secret (no faker before unmask, no word before the guess resolved). |
| `vote:set {targetId}` | roster player, slideshow or browse | Select or change a suspect: any card holder (`round.cards`) but yourself (0015, 0019 item 5). Refused once locked. |
| `vote:lock` | roster player, slideshow or browse | Lock the selection; final (§4). Needs a selection. When every connected roster player has locked, voting ends at once, mid-slideshow included (0016). A selection still unlocked when voting ends counts as cast (§4). |
| `guess:submit {text}` | the faker, guess phase | Once. Trimmed, whitespace collapsed; empty after normalization is refused. Matching the word or an `alt` after normalization (`guessMatches`, §4) is accepted at once; anything else opens judging. |
| `guess:judge {accept}` | roster non-faker, judging | One final tap (0013 item 4). Judging ends at its deadline or once every connected roster non-faker has judged; whoever judged counts, a tie (0–0 included) accepts (0013). |

The narrator's lines themselves are client-side (§10); only the host's
"speaking" signal reaches the server.

## Public `state` (stage 3.4)

`PublicState` (`src/shared/core/views.ts`) carries: room code, phase with its
public times, `seq`, `hostId`, players (id, name, color, icon, `connected`,
`removed`, `seated`, score), settings, `progress {completed, total}`, the
round (`no`, `roster`, `category`, `done`), and `paused`.

- `round.no` is **room-wide**: every round started in this room, cancelled
  ones and earlier games included, never reset by Play again (0027 item 4,
  `RoomState.nextRoundNo`). `dealWord.roundNo`, `wordDealt.roundNo` and
  drawing keys use it, so a late deal from a previous game is ignored. The
  per-game count is `progress.completed`.

- `connected` flips to false only once a socket close outlasts
  `BLIP_GRACE_MS` (0012 item 2); the grace is identical for every player, so
  it says nothing about who the faker is. A rejoin during the grace never
  shows as a disconnect.
- Phase times: briefing `continueAt` and `fillFrom` (the host's fill runs
  from `fillFrom` to `continueAt`; `hostSpeaking` while the narrator holds
  it); draw `endsAt` (the countdown) and `closesAt = endsAt +
  DRAW_SUBMIT_GRACE_MS` (submissions accepted strictly before it; a timed-out draw
  ends there); `scrubbed.endsAt` (the "Mission scrubbed" beat after a
  faker-disconnect cancel, §7, 0012 item 3).
- `paused {since}` (0011): every phase time is frozen. Clients show
  `time − since` as the time left; on resume the room re-arms each time from
  the resume instant plus that remainder.
  Blip graces are presence, not game timers: they keep running during a
  pause, so a host who drops while paused becomes claimable (0010). A faker
  whose grace ran out during the pause is cancelled (§7) on resume.
  If a round has been paused for at least `RESTART_WAIT_MS` and seated plus
  waiting players **with an open socket** number 3 or more, the round goes
  to `scrubbed` (decisions 0023 item 1, 0025 item 1) and the next round
  seats everyone; a seated player's return before then resumes the round.
  The restart instant (`since + RESTART_WAIT_MS`) is one of the room's
  deadlines and does not depend on the faker.
  Between rounds (scrubbed, round results) waiting players count toward
  the 3, so a newcomer lifts the pause and is seated by the next round; no
  restart applies there.
  **Where no pause starts (decision 0027):** unmask, guess and judging (the
  round runs to results on its timers; absent judges abstain, an absent
  faker's guess is wrong; a drop below 3 pauses at round results instead),
  the round results of the game's last round, and final results. So no
  0023/0025 restart can scrub a round whose votes are in.
  **A round never starts with fewer than 3 connected, non-removed players**
  (seated or waiting): round results that open with fewer pause at once
  (the pause is checked again after the judging early end), and if the
  results continue or scrubbed beat is reached anyway, the room pauses that
  phase instead of starting the round. A round with fewer would announce
  its faker when only one candidate is left.
- `rejoinRequests`: players a device has asked to "Rejoin as…" mid-round,
  in room order, never which socket asked (0024 item 4).
- `dealing`: a round has started and the word is on its way; no times.
- `slideshow {startsAt, perSlideMs, endsAt}`: slide `i` shows from
  `startsAt + i × perSlideMs` over `round.cards`, two passes;
  `endsAt = startsAt + cards × 2 × perSlideMs` (§8). There are no per-slide
  messages. The room cuts it short when everyone connected has locked
  (0016).
- `browse {endsAt}`: free browse, `endsAt` = slideshow end + vote timer.
- `unmask {endsAt}`: `UNMASK_BEAT_MS` with the faker shown, then `guess`.
- `guess {endsAt}`: the guess timer; `judging {endsAt}`: the guess timer
  again from the submission (0013 item 1).
- `results {continueAt, fillFrom, hostSpeaking}`: round results with the
  same 0004 continue as the briefing, `RESULTS_BEAT_MS` of fill.
- `final {standings}`: every non-removed player as `{id, score, place}`,
  highest first, shared placement (1, 1, 3; 0007 item 4), ties in room
  order. No deadline. Removed players keep their (greyed) score in
  `players` but have no place.
- `round` also carries, as the round goes on: `cards` (slideshow order:
  the roster minus anyone removed before the slideshow, drawn from a
  separate RNG stream, 0007 items 2 and 7; null before), `votes`
  (voter → target, live and public, §4) and `locked`, `faker` (null until
  unmask), `guess` (the faker's text once submitted), `judged` (who has
  judged, not how), and `result` once the guess resolves: `{word, correct,
  verdict: auto|judged|none, accepts, rejects, points, tally, faker:
  {undetected, guess, framing}}` (§5 via `scoreRound`). The word is public
  only inside `result`.
- Secrecy (stage 3.6): before unmask nothing in `state` depends on the
  faker, the word (beyond its category) or the faker RNG; from unmask until
  the guess resolves nothing depends on the word.

## "Rejoin as…" during a round (decision 0024)

The requesting socket stays unbound, so it gets no `private` view, until the
host sends `host:admit {approve: true}`; it is told
`rejoin {playerId, status}`: `pending` on asking, `declined` by the host,
`cancelled` when the request lapses. A request lapses when the player comes
back by token (or any presence event) and is dropped when its socket closes
or joins another way. When the round ends (back between rounds) with the
player still disconnected, the request turns into an immediate rejoin. A
request for the host's own seat, or one made while no host is connected,
waits for the round to end or for a claimed host (0010).

## Private view (stage 3.4)

`private {view}` with `view = {you: {id, token}, round}`. `round` is
`{no, category, role: "agent", word}` for a roster non-faker,
`{no, category, role: "faker"}` for the faker, from the briefing until the
guess resolves (through judging; the faker never gets the word here), and
null for a waiting late joiner, while dealing, after a cancel, in the lobby,
and from round results on (the word is then public in `round.result`). The adapter sends it
to each bound socket whenever it changes.

## Reducer contract for the adapter (phase 4)

`reduce(state, input, now, entropy) → {state, effects}`; `nextDeadline(state)` is
the instant to arm the one alarm for (null after expiry).

- **Creating a room:** `createRoom(code, seed, now, orderSeed)`. Both seeds
  come from the CSPRNG (`crypto.getRandomValues`), **independently**:
  `seed` starts the faker/Mixed-bag generator, `orderSeed` the public
  slideshow-order generator.
- **Entropy on every call:** `entropy` is a fresh unsigned 32-bit value
  from the CSPRNG for **every** `reduce` call (ticks included), never
  reused and never derived from room state. The reducer folds it into both
  generators (`rngAbsorb`, an fmix32 avalanche; the order stream gets a
  separately mixed copy) before doing anything else, so every random choice
  comes from a state holding 32 bits no client has seen. Without it, the
  fakers revealed at each unmask would let a client brute-force the 32-bit
  generator and predict later fakers (observation O-10). Out-of-range
  entropy throws.

- **Inputs:** `intent {conn, player, intent, mintedToken?}` (`player` from
  the socket attachment, null before joining; `mintedToken` for `join` and
  `rejoinAs`); `connClosed {conn}` when a socket that is not bound to a
  player closes (drops its pending "Rejoin as…"); `presence {player,
  connected}` when a player's first socket opens or last socket closes
  without an intent; `tick` when the alarm fires; `wordDealt {roundNo,
  entry, repeat?}` answering `dealWord` (`repeat`: decision 0028); `drawingStored {key}` answering
  `storeDrawing`.
- **Effects:** `send {conn, msg}` (errors), `bind {conn, player}`,
  `dealWord {roundNo, difficulty, exclude}`, `storeDrawing {key, strokes}`,
  `clearDrawings {roundNo}`, `kick {player}` (0032 item 5), `expireRoom`.
- Every call first fires whatever is due at `now`, so an intent that beats a
  late alarm sees the same history.
- **Activity (§14 expiry):** only what players do keeps a room alive: an
  `intent` (from any socket) and `presence {connected: true}`. `wordDealt`,
  `drawingStored`, `connClosed`, `presence {connected: false}` and `tick`
  leave `lastActivityAt` alone (`isActivity` in `reduce.ts`), so a room
  stuck re-dealing, or left with sockets that only close, expires
  `ROOM_EXPIRY_MS` after the last player action.
- **Ordering:** the adapter must deliver `connClosed` for a socket before any
  later input, or an admission could bind a socket that is already gone. The
  reducer applies `connClosed` before firing overdue deadlines.
- If overdue deadlines fired at the start of a step bind the sending socket
  (a pending "Rejoin as…" admitted because the round ended), an intent sent
  as unbound counts as from that player: player intents act as them, and
  `join`/`rejoin`/`rejoinAs` get `already_joined`. The adapter records the
  `bind` effect in the socket attachment as usual.
- `presence {connected: true}` for a removed player is ignored; a removed
  player returns only through `rejoin` or `rejoinAs` (0019).
- `host:remove` (0032 item 5) marks the player removed **and** disconnected
  at once (`online: false, connected: false`, no blip grace), so every wait
  that reads `connected` stops counting them in the same step, and emits
  `kick {player}`. A player intent from a removed player (a frame already
  in flight from the kicked socket) is refused with `removed`.
- Removal and the faker (decision 0033, amends 0032's review-round-1
  always-scrub): during dealing, briefing or draw the round is scrubbed only
  when the removed player is the faker, through the ordinary §7
  faker-disconnect cancel in `settle` (removal marks them disconnected; a
  cancel waiting behind a pause waits as for a faker who went dark).
  Removing anyone else, connected or not, lets the round go on without
  them; if they were the last drawer out, the draw ends at once. The owner
  accepts that this tells the host a removed player was not the faker. From
  the slideshow on removal stays role-blind until unmask, and before the
  slideshow the faker's and a non-faker's removal differ by the scrub alone
  (`test/unit/core/secrecy-remove.test.ts` compares twin rooms).
- **Removed while connected (review round 2):** the kick reaches only a
  live socket. A player inside the blip grace, or a sleeping phone's
  half-open socket, never hears it. So `remove` records `kicked` on the
  player (never public) when they were connected or online, and `rejoin`
  without `back: true` for a kicked player is answered `removed`: the
  device lands on its removed screen and writes its marker instead of
  silently coming back. `bindAndConnect` clears `kicked` with `removed`,
  reached only by `rejoin {back: true}` or the host's OK to a "Rejoin
  as…". A player removed while disconnected keeps the 0019 automatic return.
- The client keeps a `removed` marker beside the token (`token-store.ts`):
  a reload of a removed device opens on the "removed" screen without
  connecting; only Rejoin clears it (and a new token or a cleared one).
- The faker is picked from every `connected` roster player, those inside the
  blip grace included (0020 item 1, 0025 item 2).
- The `dealing` phase has no deadline: if the deal fails the adapter must
  retry it (observation O-07).

## The adapter as built (stage 4.1, unit 4a)

`src/worker/room-do.ts`, with `room-store.ts` (SQLite), `room-sockets.ts` (reconcile, binds, delivery), `room-policy.ts` (frames, backoff, logging, fault seam), `sockets.ts`
(attachments), `random.ts` (CSPRNG), `words.ts` (word source) and
`create-room.ts`.

- **Every event** (an intent, a socket close or error, the alarm, a dealt
  word) loads the stored state, turns the event into reducer inputs, and
  calls `reduce` once per input with a fresh `randomU32()` as entropy.
  Effects outside the state (`bind`, `storeDrawing`, `clearDrawings`,
  `send`) are only collected during the loop, then committed in this
  order: drawing rows and the new state in one `transactionSync`; then the
  binds into socket attachments (closing replaced sockets); then the
  frames; then the `kick`s (every live socket bound to a removed player
  gets `error {code: "removed"}` and is closed with `CLOSE_REMOVED`, 4003);
  then the alarm, `armAlarm([nextDeadline(state),
  pendingDeal.retryAt])`. An event that throws before the commit leaves
  storage and every attachment as they were (DO tests "a throw before
  commit …"). `hello` and `ping` do not touch the reducer.
- **After a failed event** the alarm is re-armed from the stored state. A
  failed *alarm* event re-arms no sooner than `FAILED_ALARM_RETRY_MS`
  (60 s) after it, so a deadline that keeps throwing is retried once a
  minute instead of in a loop, and once the stored state is past its §14
  expiry the adapter clears the room itself. Handlers never let an
  exception reach the runtime, so the runtime's own alarm retries do not
  apply.
  A dealt word is its own event: if it fails, it re-arms from storage
  itself and does not fail the event that asked for it, which had already
  committed.
- A `bind` replaces a player's older socket only when the bound socket is
  still live, so a socket that closed while its `rejoin` was handled
  cannot kick the player's live one.
- **Storage:** one `room` row holds the reducer state and the pending deal
  as JSON (one row written per handled event); `drawings` holds one row
  per stored drawing, keyed by `drawingKey`, with its round number for
  `clearDrawings`. All values are bound parameters.
- **Attachment** (survives hibernation): `{conn, helloed, player,
  closed?, drawingsRound?, display?}` (`drawingsRound`: the round whose drawings
  this socket has been sent, stage 6.5; `display`: a display socket, stage 7.11). `conn` is a CSPRNG id, never sent to a client. A `bind`
  effect sets `player`.
- **Presence (4.1.2):** a player is online while a live socket (open, not
  being closed by the room) is bound to them. Each event first compares
  the live sockets with the state (`reconcile`): `connClosed` for every
  "Rejoin as…" request whose socket is no longer live, then `presence` for
  any player whose online flag differs. So a restart that dropped sockets
  without close events is corrected on the next event, and a vanished
  requester can neither block others (`rejoin_pending`) nor be admitted at
  the round's end with a token nobody holds. On `webSocketClose`/`webSocketError` the inputs are
  `connClosed {conn}` first, then that comparison (which reports the
  player offline if this was their last socket). A socket that never
  finished `hello` is ignored on close.
- **One socket per player:** when a `bind` gives a player a second live
  socket, the older one is sent `error {code: "replaced"}` and closed with
  `CLOSE_REPLACED` (4001); it stops counting toward presence at once, so
  its close is not a disconnect.
- **Tokens:** `mintToken()` (128 CSPRNG bits, base64url) for every `join`
  and `rejoinAs` intent, passed as `mintedToken`. A token reaches a client
  only inside its own player's `private`.
- **Dealing (O-07):** a `dealWord` effect is stored as the pending deal
  `{roundNo, difficulty, exclude, attempts, retryAt}`, saved, and then
  requested from `wordSource()`; the answer comes back as a new event
  (`wordDealt`), so an awaited RPC (phase 5) cannot interleave with a stale
  state. Every ask without a usable word (the source threw, or the reducer
  asked again because the word was used, §6) adds one to `attempts`, and
  the alarm retries at `now + dealBackoff(attempts)` =
  `min(DEAL_RETRY_MS × 2^attempts, DEAL_RETRY_MAX_MS)` (2 s doubling, cap
  5 min). One event calls the source at most `MAX_DEALS_PER_EVENT` (2)
  times. Leaving `dealing` for that round (host:end, a cancel) drops the
  pending deal. Dealing is not player activity, so a room stuck dealing
  still expires (below).
  The source is the global deck (phase 5, below): `wordSource(env)` in
  `words.ts` calls `env.DECK.getByName(DECK_NAME).deal(difficulty,
  exclude)` over RPC, after the asking step has committed.
- **The global deck (phase 5, `deck-do.ts`, `src/shared/deck.ts`):**
  one `DeckDO` under the fixed name `DECK_NAME` (`"global"`). Per
  difficulty, `deck_order {ord}` holds the current shuffle as a
  JSON list of word indices and `deck_pos {pos, shuffles}` the next
  position; the order is cached in memory per instance, so a deal reads
  one row and upserts one row, and a reshuffle upserts one more. Each
  shuffle is `shuffledOrder` (Fisher–Yates) with **every swap drawn from
  `crypto.getRandomValues`** (`randomBelow`, rejection-sampled, so no
  modulo bias), never from a seed: an order derived from a 32-bit seed
  can be brute-forced from about six consecutive words a player has
  seen, revealing later rooms' secret words (phase 5 review). Tests
  script the swaps with `setDeckRandomForTests`. `deal(difficulty,
  exclude)` walks the order from `pos`, skipping words in `exclude`
  (skipped words are used up for everyone in that shuffle), and when the
  order runs out, or none is stored, or the stored one is not a
  permutation of the current words.json count (`isOrder`), reshuffles. The walk is bounded by
  `2 × count + 1` steps. `deal` has no `await`, so concurrent calls from
  several rooms run one after another and never share a word within one
  shuffle. `data/words.json` is bundled and checked once per instance by
  `parseWordList` (no word or alt that normalizes to nothing, no answer
  shared by two entries after `normalizeGuess`, a category on every
  entry, no difficulty empty); a bad file makes every deal throw,
  which the room treats as a failed deal.
  **Every word excluded** (decision 0028): the deck deals the next word of
  its order anyway and answers `{entry, repeat: true}`; the room passes
  `wordDealt {repeat: true}` and the reducer takes the used word instead
  of asking again, so the round starts at once rather than retrying until
  expiry. Without `repeat` a used word is re-dealt as before (§6).
- **Expiry (4.7):** an `expireRoom` effect sends every live socket
  `error {code: "no_room"}`, closes it with 4004, deletes the alarm and
  `deleteAll()`s storage, so the code is free for `create` again. Reads
  never recreate the tables, so late close events leave the room empty.
- A failed event is logged as `room event failed: <name>: <message>`
  (`describeError`); a `SyntaxError`'s message is withheld because
  `JSON.parse` can quote the stored JSON. No state, word or token is ever
  logged. The DO leg fails
  any test during which that log appears (`failOnRoomErrors`).

## Errors

`error {code, message}`. `code` is the stable, machine-readable part; clients
switch on it. `message` is for logs and is not shown to players verbatim.

| code | Meaning | Socket |
|---|---|---|
| `version` | protocol version mismatch | closed, 4000 |
| `bad_message` | frame is not a known, well-formed message | stays open |
| `too_large` | frame over `FRAME_MAX_BYTES` (the 0009 safety limit), refused unread | stays open |
| `hello_first` | a well-formed message arrived before a successful `hello` | stays open |
| `no_room` | the room was never created or has expired | closed, 4004 |
| `replaced` | a newer socket took over this player | closed, 4001 |
| `removed` | the host removed this socket's player (0032 item 5); also the answer to any intent a removed player still sends, and to a plain `rejoin` for a player removed while connected | after `host:remove`, the `kick` closes it with 4003 (the client does not reconnect on its own: its token rejoin would undo the removal; its Rejoin button sends `rejoin {back: true}`, the 0019 return). The refusals (a stray intent, a plain `rejoin`) leave the socket open: the client treats `removed` as final and closes it itself (`finish`) |
| `display_only` | a game intent (`join` included) from a display socket (7.11) | stays open |

Game errors (socket stays open), from the reducer:

| code | Meaning |
|---|---|
| `join_first` | a player intent from a socket that has not joined |
| `already_joined` | `join`/`rejoin`/`rejoinAs` from a bound socket; also (from the adapter) `hello {display: true}` from a bound socket or one with a pending "Rejoin as…" (7.11) |
| `room_full` | `MAX_PLAYERS` players already (removed and waiting included) |
| `bad_name`, `bad_color`, `bad_icon` | join field outside the allowed set |
| `color_taken` | another player (removed ones included) has that color |
| `unknown_token` | `rejoin` with a token not in this room |
| `not_rejoinable` | `rejoinAs` for a player who is not disconnected |
| `not_host` | host-only intent from another player |
| `wrong_phase` | intent not available in the current phase |
| `paused` | `host:next`, `guess:submit` or `guess:judge` while paused (the guess ones are defensive, 0027 item 3; checked before any other rule, for any sender) |
| `bad_settings` | cycles out of range, or Custom without values |
| `not_enough_players` | `host:start` with fewer than `MIN_PLAYERS` active |
| `not_removable` | `host:remove` of the host themselves, an unknown or an already-removed player (any other player can be removed, connected or not, 0032 item 5) |
| `host_connected` | `host:claim` while the host is connected (or by the host) |
| `rejoin_pending` | `rejoinAs` for a player another socket has already asked for (the same socket asking again replaces its request) |
| `no_request` | `host:admit` for a player nobody asked for |
| `not_in_round` | `draw:done` from a player not on the round roster |
| `already_done` | a second `draw:done` |
| `bad_strokes` | `validateWireStrokes` refused the drawing (its message names the first problem) |
| `bad_target` | `vote:set` for yourself, an unknown player, or a player without a card |
| `vote_locked` | `vote:set`/`vote:lock` after locking |
| `no_vote` | `vote:lock` with nothing selected |
| `not_faker` | `guess:submit` from anyone but the faker |
| `bad_guess` | a guess that is empty after normalization |
| `not_judge` | `guess:judge` from the faker |
| `already_judged` | a second `guess:judge` |

`not_in_round` also answers `vote:*` and `guess:judge` from a player not on
the roster; `wrong_phase` answers any intent outside its phase.

## Messages so far

| Direction | Message | Since |
|---|---|---|
| client → server | `hello {v}` | 1.8 |
| client → server | `ping {t}` | 1.8 |
| server → client | `welcome {v, serverTime}` | 1.8 |
| server → client | `pong {t, serverTime}` | 1.8 |
| server → client | `error {code, message}` | 1.8 |
| client → server | `join`, `rejoin`, `rejoinAs`, `host:settings`, `host:start`, `host:next`, `host:hold`, `host:narration`, `host:remove`, `host:end`, `host:claim`, `draw:done`, `vote:set`, `vote:lock`, `guess:submit`, `guess:judge` | 3.1 (types and parsing; `RoomDO` routes them from phase 4) |
| server → client | `state {state}`, `private {view}` | 3.1 |
| client → server | `host:admit {playerId, approve}` | 3a review (0024) |
| server → client | `rejoin {playerId, status}` | 3a review (0024) |
| HTTP | `POST /api/room` → `201 {code}` (`503 no_free_code`, `500 internal`) | 4.2 |
| HTTP | `/ws/<code>` for a room nobody created → `404 {error: "no_room"}` (4a review); since the 4b review: `101`, then `error no_room` and close 4004 | 4a review, 4b review |
| server → client | `error` codes `no_room` (close 4004), `replaced` (close 4001); `state` (and `private`) right after `welcome` | 4.1, 4a |
| server → client | `drawing {roundNo, playerId, strokes}`; `error` code `too_large` | 6.5, 6.4 |
| client → server | `hello {v, display?}` (display sockets); `error` code `display_only` | 7.11 |
| server → client | `error` code `removed`, close code `CLOSE_REMOVED` (4003) | 14.5 (0032 item 5) |

Unit 3b added no message types: it gave `host:end`, `vote:*` and `guess:*`
their reducer rules, extended `host:next`/`host:hold`/`host:narration` to
round and final results, and added phases and round fields to `state`.

`PROTOCOL_VERSION` stays 1: stage 3.1 only added message types and no
deployed client sends them yet.

Unit 4a (the adapter) also keeps `PROTOCOL_VERSION` at 1: it adds two
error codes, two close codes and the `state` after `welcome`, and no
deployed client speaks the game messages yet.

Phase 6 keeps `PROTOCOL_VERSION` at 1: it adds one server message
(`drawing`) and one error code (`too_large`), and the deployed client
ignores message types it does not know.

Phase 7 keeps `PROTOCOL_VERSION` at 1: `display` is an optional field of
`hello` (a client that omits it is unchanged) and `display_only` one more
error code; no message changed shape. Phase 7 otherwise added nothing to
the wire: unmask through Play again were already in the core (unit 3b) and
are now exercised end to end through sockets (`test/do/game-*.test.ts`).

Phase 14 bumps `PROTOCOL_VERSION` to **2**: the palette gained a ninth ink
(pink, color index 9, decision 0032 item 1), and a page from before it, left
open, decodes a `drawing` frame with the old `decodeStrokes`, refuses index
9 and drops the whole card. On 2 such a page is told `version` at its next
`hello` and shows the reload prompt (0007 item 8). The same bump covers the
new error code (`removed`) and close code (4003), which an older client
would have read as an ordinary drop and rejoined by token.
