# ADR-0005: Access is GitHub's, through the NoVibe app

**Status:** accepted · 2026-12-01 · amends ADR-0001 and ADR-0004

## Context

The cockpit goes online at cockpit.novibe.org. ADR-0001 left it without an access boundary and
reading GitHub with one read-only token, which is fine only on the driver's own machine. Later
slices show several repositories and a backlog across them, and other NoVibe tools will act on
GitHub too.

## Decision

- **One GitHub App for all of NoVibe, the NoVibe app.** People install it on the repositories they
  choose; every NoVibe tool works through it, with the union of the permissions they need.
- **People sign in with GitHub through the app's OAuth web flow**, and the Worker reads GitHub with
  that person's user access token, never a token of its own. GitHub grants such a token only what
  both the app and the person may read, so the cockpit never decides who sees what.
- **The repositories come from the person's installations of the app**, not from configuration.
- **Sessions live in Workers KV**, keyed by a random session id the browser holds in a cookie, each
  with an expiry; the token never reaches the browser.
- **The cache stays shared.** A feature file, by content hash, and a results artifact, by id, are
  looked up only after that person's token has listed them, so the cache serves nothing the person
  could not read.

## Alternatives

- One app per NoVibe tool: each asks only what it needs, but people install several and their
  repositories are chosen again for each.
- An installation token for the Worker: reads what the app may read, whoever asks; the cockpit
  would have to decide who sees what itself.
- Sessions in D1 or in an encrypted cookie: D1 works as well; a cookie cannot be ended on the
  server.

## Consequences

- No token in `.dev.vars`; local runs sign in through the same app, with a callback on localhost.
- The app's permissions grow with every tool, and every installation grants them all.
- A session ended in KV can still be honoured for up to a minute, until the deletion has spread.

Shapes the views `cockpit`, `readFeatures`, `signIn` and `production`.
