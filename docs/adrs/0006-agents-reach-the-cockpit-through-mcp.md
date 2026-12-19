# ADR-0006: Agents reach the cockpit through MCP, with tokens it issues over GitHub's sign-in

**Status:** accepted · 2026-12-19 · amends ADR-0005

## Context

The driver of a big project, a person or an agent, plans from an agent as well as from the cockpit's
page. Agents speak MCP, and MCP's authorization is OAuth 2.1 with the server as the authorization
server. ADR-0005 has people sign in through the NoVibe app's web flow and the Worker read GitHub
with their user access token, never a token of its own; the endpoints the cockpit relies on, such
as a person's installations of the app, answer only the app's own user access tokens.

## Decision

- **An MCP server in the Cockpit Worker**, over Streamable HTTP, next to the app's API: the same
  plan rules and the same reading of GitHub for both.
- **The Worker is the OAuth server for agents**, with Cloudflare's `workers-oauth-provider`, and
  signs the person in through the NoVibe app's web flow, as for the page. The agent holds a token
  the Worker issued; the person's GitHub user access token stays in the Worker, encrypted in the
  grant with that token, so a grant read on its own gives nothing.
- **What an agent may see or change is what its person may,** exactly as on the page: every call
  reads GitHub with that person's user access token.

## Alternatives

- The agent sends a GitHub token itself: only a token of the NoVibe app answers the cockpit's
  questions to GitHub, and no agent holds one.
- A Worker of its own for MCP: a second deploy, and the plan's rules reached over HTTP.

## Consequences

- The Worker issues tokens of its own, to agents; ADR-0005's "never a token of its own" still holds
  for reading GitHub.
- Grants live in their own KV namespace, each with the expiry of the GitHub token inside it.
- The NoVibe app lists the cockpit's callback for agents among its callback URLs.

Shapes the views `context`, `cockpit`, `agentSignIn` and `production`.
