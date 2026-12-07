# 0033 — Removing a player scrubs the round only if they are the faker

- **Date:** 2026-12-06
- **Status:** accepted (owner's choice); amends 0032 item 5
- **Stage:** 14.5

## Decision
When the host removes a player during dealing, the briefing or the drawing,
the round is scrubbed (a §7 cancel, then a new round with a fresh faker) only
if the removed player is the faker. Removing anyone else lets the round go
on without them. This holds whether the removed player was connected or not.
Everything else in 0032 item 5 stands (anyone but the host can be removed;
a player removed while connected stays out until they tap Rejoin).

## Why
The owner would rather not lose a round's drawings every time a dark player
is removed. The cost is accepted: the host can learn that a removed player
was not the faker when the round goes on.

## Rejected
- 0032's "always scrub when a connected player is removed": hides the faker
  from a probing host, but throws away the round every time.

## Revisit if
Hosts use removal to probe for the faker in practice.
