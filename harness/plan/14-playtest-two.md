# Phase 14 — Second playtest fixes

Findings from the second family game (2026-12-06), decided in 0032.

- `14` active: Second playtest fixes
  - `14.1` done: Pink ink appended to the palette (0032 item 1)
    `#f06292` at index 9 of `PALETTE`; swatches 9 across in portrait, 5 + 4 in short landscape. `measure-strokes.mjs` output unchanged byte for byte.
  - `14.2` done: Big-screen display reachable without a seat, from a "Show on a TV" button on the name screen (0032 item 2)
    `JoinForm` panel "Is this the TV?" navigates to `/display/<code>`; E2E checks no join, no token, roster unchanged.
  - `14.3` done: Display blink: find and fix anything in the page that blanks it; the display stays light (0032 item 3)
    Found: no pre-CSS page background (browser default until the stylesheet loads) and the display body fading in from opacity 0 on every phase change. Fixed both; nothing else in the page blanks it (reconnect keeps the state, canvases repaint in the same frame). A black flash on a cast is likely the cast itself.
  - `14.4` done: Read-aloud button beside the card text on every player's envelope, faker included, identical in markup (0032 item 4)
    `ReadAloud` beside the briefing envelope and the draw/waiting mini envelope (the tool-row copy, at the start of the Undo / Clear / Done row, everywhere except short landscape screens at least 481 px wide, which show the copy beside the mini envelope; swept on the host's and an agent's draw screens over 26 viewports with every category in `test/e2e/draw-sweep.ts`). Review round 7 also fixed O-28: the draw top row never clips (countdown fixed, progress wraps, the category label folds up to 560 px), and tiny portrait windows (340×340, 360×360) keep the Undo / Done row on screen; `cardSpeech` text; no frame sent.
  - `14.5` done: Host removes any agent but themselves; a connected removed device is told, stops auto-reconnecting, and can Rejoin; no wait counts a removed agent (0032 item 5)
    Removal also marks them disconnected; `kick` effect → `error removed` + close 4003; client terminal `removed` with Rejoin, persisted beside the token so a reload stays removed; Remove behind a confirm tap that a double tap cannot pass. `PROTOCOL_VERSION` 2 for the pink index. Decision 0033 (after deploy, replacing review round 1's always-scrub): in dealing/briefing/draw only the faker's removal scrubs the round (the §7 faker-disconnect cancel); anyone else's round goes on; twin test: role-blind from the slideshow on, and before it the twins differ by the scrub alone. Review round 2: removed while connected marks `kicked`; a plain token rejoin is then refused (`removed`) until the Rejoin tap's `rejoin {back: true}`, and "Rejoin as…" a kicked player always needs the host's OK.
  - `14.6` done: Tap the room code on any screen to reshow the code and join QR in an overlay (0032 item 6)
    `RoomCodeButton` in the room header (also inside the folded tools on short landscape), a hold-exempt local dialog.
  - `14.7` done: Leave the room from the final results, designed into the layout, returning to the landing page (0032 item 7)
    "Leave this mission" paired with Play again / the wait notice; `RoomConnection.leave` forgets the token and closes with 1000.
  - `14.8` todo: Owner's: next family game on the deployed build
  - `14.9` done: A zoomed-in screen never goes blank or gets stuck: browser zoom on a laptop and pinch or page zoom on a tablet, on every screen (owner report 2026-12-07)
    Reproduced: browser zoom shrinks the CSS viewport (1366×768 at 200–500% = 683×384 … 273×153), and the display's fixed one-viewport TV layout (`overflow: hidden`) then showed only a sliver of the headline in every phase, with no scroll: blank. It now turns into a scrolling one-column page below 800×480. Also at 400–500%: the draw screen clipped Done and the canvas to 0 (the column now has a `min-content` floor and the screen scrolls past it), and every short-landscape layout's 17rem side column left cards 0 px wide (those layouts now need ≥ 401 px width). Pinch: only the draw canvas refuses one now (was the whole draw screen, the envelopes, the evidence swipe). Never blank either way: a crash boundary (`CrashBoundary`) and index.html's boot watchdog (script failed to load, or DOMContentLoaded without the app starting → "didn't load" with a Reload that drops the service worker and its cache when online; a load still running after 30 s → "Still loading…" with a plain reload). Review round 1: slow loads waited out, offline Reloads keep the cache, 400×360 tightened to fit. Review round 2: `useDrawLock`'s document-level `gesturestart` cancel (WebKit: blocks pinch page-wide) removed; the canvas cancels `gesturestart`/`gesturechange` on itself only. `test/e2e/zoom.spec.ts`, `zoom-recovery.spec.ts`; O-29.

**Verification.** Unit leg: palette constants; removal of a connected
player in the reducer (refused for self, refused for non-host; every wait
— draw, vote, guess/judge, pause count — drops them). DO leg: the removed
socket gets the notice and is closed, and its auto-reconnect does not
reinstate it. E2E leg: the name screen's "Show on a TV" opens `/display/<code>`
without creating a player; the read-aloud button is present with the same
markup for faker and non-faker; the host removes a connected player mid-draw
and the round moves on; tapping the room code mid-round shows the code and
the join QR, the same for every player; (14.9) every phase on a laptop player, a
phone player and the display reachable at browser-zoom viewports, pinch allowed
everywhere but the canvas, a failed script load and a render crash never blank.
14.8 is the owner's and never simulated.
