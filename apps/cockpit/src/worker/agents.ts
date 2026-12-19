import { authorizationErrorRedirect } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { type Change, ChangeSchema } from "../plan";
import type { Env } from "./env";
import { changed, planOf } from "./plan";
import { readerWith } from "./reading";
import { exchanged } from "./session";

type Granted = { token: string; expiresAt: number };

const escaped = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const callbackOf = (request: Request) => new URL("/auth/agent-callback", request.url).toString();

const randomHex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function consentPage(client: string, redirectHost: string, local: boolean, handle: string): string {
  const warning = local
    ? "<p>It answers on this computer: any program here could be listening, whatever it calls itself.</p>"
    : "";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Allow an agent · NoVibe cockpit</title>
    <style>
      :root { color-scheme: light dark; --ink: #121212; --dim: #55555e; --ground: #fff6e5; --panel: #fff; --edge: #121212; --button: #6834d9 }
      @media (prefers-color-scheme: dark) { :root { --ink: #fff6e5; --dim: #b3ab9c; --ground: #121212; --panel: #1c1b19; --edge: #d9cfbb; --button: #9b74f8 } }
      body { margin: 0; padding: 48px 16px; color: var(--ink); font: 15px/1.6 system-ui, sans-serif; background: var(--ground) }
      main { max-width: 460px; margin: 0 auto; padding: 24px; background: var(--panel); border: 3px solid var(--edge); border-radius: 16px; box-shadow: 5px 5px 0 var(--edge) }
      h1 { margin: 0 0 12px; font-size: 20px }
      p { margin: 0 0 12px; color: var(--dim) }
      form { display: flex; gap: 10px; margin-top: 18px }
      button { padding: 8px 16px; font: inherit; font-weight: 600; border: 2px solid var(--edge); border-radius: 12px; cursor: pointer; color: var(--ink); background: var(--panel) }
      button[value="allow"] { color: #fff; background: var(--button) }
    </style>
  </head>
  <body>
    <main>
      <h1>Allow “${escaped(client)}” to plan for you?</h1>
      <p>It may read your roadmap, start epics and put features into them, in the repositories you gave the NoVibe app. You sign in with GitHub next.</p>
      <p>It receives its access at <strong>${escaped(redirectHost)}</strong>.</p>
      ${warning}
      <form method="post">
        <input type="hidden" name="handle" value="${escaped(handle)}" />
        <button type="submit" name="decision" value="allow">Allow</button>
        <button type="submit" name="decision" value="deny">Deny</button>
      </form>
    </main>
  </body>
</html>`;
}

export async function authorizing(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  if (request.method === "GET") {
    const asked = await oauth.parseAuthRequest(request);
    const shown = await oauth.describeConsent(asked);
    const { handle, headers } = await oauth.beginConsent(asked);
    headers.set("content-type", "text/html; charset=utf-8");
    return new Response(
      consentPage(shown.clientName, shown.redirectHost, shown.redirectIsLoopback, handle),
      {
        headers,
      },
    );
  }
  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");
  if (form.get("decision") !== "allow") {
    const denied = await oauth.denyConsent(request, handle);
    denied.headers.set("location", authorizationErrorRedirect(denied.request, "access_denied"));
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const approved = await oauth.approveConsent(request, handle);
  const verifier = randomHex();
  const { state, headers } = await oauth.beginUpstream(approved.request, {
    data: { verifier },
    headers: approved.headers,
  });
  const authorize = new URL("/login/oauth/authorize", env.GITHUB_URL);
  authorize.search = new URLSearchParams({
    client_id: env.GITHUB_APP_CLIENT_ID,
    redirect_uri: callbackOf(request),
    state,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: "S256",
  }).toString();
  headers.set("location", authorize.toString());
  return new Response(null, { status: 302, headers });
}

const UserSchema = z.object({ id: z.number() });

export async function agentSignedIn(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const {
    request: asked,
    data,
    headers,
  } = await oauth.finishUpstream<{ verifier: string }>(request);
  const code = new URL(request.url).searchParams.get("code");
  const token = code && (await exchanged(env, code, callbackOf(request), data.verifier));
  if (!token) {
    headers.set("location", authorizationErrorRedirect(asked, "access_denied"));
    return new Response(null, { status: 302, headers });
  }
  const user = await fetch(new URL("/user", env.GITHUB_API_URL), {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token.token}`,
      "user-agent": "novibe-cockpit",
    },
  });
  const known = UserSchema.safeParse(user.ok ? await user.json() : undefined);
  if (!known.success) {
    headers.set("location", authorizationErrorRedirect(asked, "access_denied"));
    return new Response(null, { status: 302, headers });
  }
  const { id } = known.data;
  const { redirectTo } = await oauth.completeAuthorization({
    request: asked,
    userId: String(id),
    metadata: {},
    scope: asked.scope,
    props: { token: token.token, expiresAt: Date.now() + token.lifetime * 1000 } satisfies Granted,
  });
  headers.set("location", redirectTo);
  return new Response(null, { status: 302, headers });
}

const told = (text: string) => ({ content: [{ type: "text" as const, text }] });
const refused = (text: string) => ({ ...told(text), isError: true });

function roadmapTools(env: Env, granted: Granted): McpServer {
  const server = new McpServer({ name: "NoVibe cockpit", version: "1.0.0" });
  const repository = z
    .string()
    .optional()
    .describe("owner/name; the first repository the NoVibe app grants you when left out");

  const roadmapOf = async (asked: string | undefined) => {
    const reading = await readerWith(env, granted.token, asked, "refused");
    if ("answer" in reading) return { refused: await reading.answer.text() };
    const repository = reading.reader.repository;
    const plan = await planOf(env.PLAN, repository);
    const epics = plan.epics.map(({ title, features }) => ({ title, features }));
    return { repository, ids: plan.epics, roadmap: JSON.stringify({ repository, epics }) };
  };

  // the same checks as a change from the page, then the same rules
  const changedBy = async (repository: string, change: Change) => {
    const checked = ChangeSchema.safeParse(change);
    if (!checked.success) return { refused: checked.error.issues[0]?.message ?? "not a change" };
    return changed(env.PLAN, repository, checked.data);
  };

  server.registerTool(
    "roadmap",
    {
      description: "The roadmap: the epics in order, each with the ids of its features in order.",
      inputSchema: { repository },
    },
    async (args) => {
      const read = await roadmapOf(args.repository);
      return "refused" in read ? refused(read.refused ?? "") : told(read.roadmap);
    },
  );

  server.registerTool(
    "start_epic",
    {
      description: "Start an epic, at the end of the roadmap. Answers the roadmap as changed.",
      inputSchema: { title: z.string().describe("the epic's title, its own"), repository },
    },
    async (args) => {
      const read = await roadmapOf(args.repository);
      if ("refused" in read) return refused(read.refused ?? "");
      const answer = await changedBy(read.repository, {
        change: "start",
        title: args.title,
      });
      if ("refused" in answer) return refused(answer.refused);
      return told((await roadmapOf(read.repository)).roadmap ?? "");
    },
  );

  server.registerTool(
    "put_feature_into_epic",
    {
      description:
        "Put a feature, by the id in its @id tag, into an epic: at its end, or before another of its features. It leaves any epic it was in. Answers the roadmap as changed.",
      inputSchema: {
        feature: z.string().describe("the feature's id"),
        epic: z.string().describe("the epic's title"),
        before: z.string().optional().describe("the id of a feature in that epic"),
        repository,
      },
    },
    async (args) => {
      const read = await roadmapOf(args.repository);
      if ("refused" in read) return refused(read.refused ?? "");
      const epic = read.ids?.find(({ title }) => title.toLowerCase() === args.epic.toLowerCase());
      if (!epic) return refused(`there is no epic "${args.epic}"`);
      const answer = await changedBy(read.repository, {
        change: "pick",
        feature: args.feature,
        epic: epic.id,
        before: args.before,
      });
      if ("refused" in answer) return refused(answer.refused);
      return told((await roadmapOf(read.repository)).roadmap ?? "");
    },
  );
  return server;
}

export const roadmapServer = {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const granted = (context as ExecutionContext & { props: Granted }).props;
    const server = roadmapTools(env, granted);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    return transport.handleRequest(request);
  },
};

// A grant, and every token it gives, ends when the GitHub user access token inside it does.
export function lastingAsItsToken({ props }: { props: Granted }) {
  const left = Math.max(1, Math.floor((props.expiresAt - Date.now()) / 1000));
  return { refreshTokenTTL: left, accessTokenTTL: Math.min(left, 60 * 60) };
}
