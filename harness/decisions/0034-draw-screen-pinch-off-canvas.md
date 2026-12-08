# 0034 — "No zooming while drawing" means on the canvas; the rest of the draw screen can pinch and scroll

- **Date:** 2026-12-07
- **Status:** accepted (orchestrator under 0021, from the owner's bug report; the owner may override); amends `SPEC.md` §9 "no scrolling or zooming while drawing" and stage 8.4
- **Stage:** 14.9

## Decision
1. The drawing canvas keeps `touch-action: none`: a finger on it only
   draws, never scrolls or zooms.
2. The rest of the draw screen (header, tools, envelope) allows pinch-zoom,
   and the screen scrolls only when its content does not fit the window
   (a zoomed-in browser, a tiny window). At every normal phone, tablet and
   landscape size it still fits exactly and does not scroll.
3. The envelopes allow pinch but not one-finger panning, so the
   hold-to-reveal is never cancelled.

## Why
In the 2026-12-06/07 family games a tablet got stuck zoomed in: the whole
draw screen blocked pinch, so a device that arrived zoomed in could never
zoom back out, and a zoomed laptop clipped Done off a screen that could not
scroll. The spec's intent — a stroke never moves the page — holds, because
touch behavior is fixed by where the finger lands, and that is the canvas.

## Rejected
- Keep pinch blocked on the whole draw screen and reset a stranded zoom in
  script: no reliable way to reset a visual-viewport zoom from a page.

## Revisit if
The owner wants the whole draw screen locked again, or strokes are seen
panning the page on a real phone.
