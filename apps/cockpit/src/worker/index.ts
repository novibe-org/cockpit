import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import type { Branches, Feature, Run } from "../feature";
import { ChangeSchema, type Planned } from "../plan";
import { agentSignedIn, authorizing, roadmapServer } from "./agents";
import type { Env } from "./env";
import { branchesOf, featureFilesAt, latestTestRun } from "./github";
import { parsed } from "./parse";
import { changed, goneFrom, planOf } from "./plan";
import { type Reading, readerWith, signedOut } from "./reading";
import { signedIn, signingIn, signingOut, tokenOf } from "./session";

async function readerFor(
  request: Request,
  env: Env,
  otherwise: "the first" | "refused",
): Promise<Reading> {
  const token = await tokenOf(request, env);
  if (!token) return signedOut();
  const asked = new URL(request.url).searchParams.get("repository");
  return readerWith(env, token, asked, otherwise);
}

async function withThePlan(request: Request, env: Env): Promise<Response> {
  const reading = await readerFor(request, env, "the first");
  if ("answer" in reading) return reading.answer;
  const { reader, repositories } = reading;
  const asked = new URL(request.url).searchParams;
  let branch: string;
  let branches: Branches;
  let features: Feature[];
  let run: Run | null;
  try {
    let heads: Map<string, string>;
    ({ branches, heads } = await branchesOf(reader));
    branch = asked.get("branch") || branches.default;
    const commit = heads.get(branch);
    if (!commit) return Response.json({ error: "there is no such branch" }, { status: 404 });
    const [files, tested] = await Promise.all([
      featureFilesAt(reader, commit),
      latestTestRun(reader, branch, branches),
    ]);
    features = files.map(({ path, text }) => parsed(path, text, tested?.results));
    run = tested ? { finished: tested.finished, earlier: tested.commit !== commit } : null;
  } catch (failure) {
    console.error(failure);
    return Response.json({ error: "could not read the branch" }, { status: 502 });
  }
  const plan = await planOf(env.PLAN, reader.repository);
  return Response.json({
    repository: reader.repository,
    repositories,
    branch,
    branches,
    features,
    run,
    ...plan,
    gone: goneFrom(plan, features),
  } satisfies Planned);
}

async function changing(request: Request, env: Env): Promise<Response> {
  const reading = await readerFor(request, env, "refused");
  if ("answer" in reading) return reading.answer;
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ refused: "a change is sent as JSON" }, { status: 415 });
  }
  const change = ChangeSchema.safeParse(await request.json().catch(() => undefined));
  if (!change.success) {
    const refused = change.error.issues[0]?.message ?? "not a change";
    return Response.json({ refused }, { status: 400 });
  }
  const answer = await changed(env.PLAN, reading.reader.repository, change.data);
  if ("refused" in answer) {
    return Response.json({ refused: answer.refused }, { status: answer.status });
  }
  return Response.json(answer);
}

export const pages = {
  async fetch(request: Request, env: Env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/authorize") return authorizing(request, env);
    if (pathname === "/auth/agent-callback") return agentSignedIn(request, env);
    return page(request, env);
  },
};

async function page(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/auth/sign-in") return signingIn(request, env);
  if (pathname === "/auth/callback") return signedIn(request, env);
  if (pathname === "/auth/sign-out" && request.method === "POST") return signingOut(request, env);
  if (pathname === "/api/features") return withThePlan(request, env);
  if (pathname === "/api/plan" && request.method === "POST") return changing(request, env);
  return new Response("not found", { status: 404 });
}

const providers = new Map<string, OAuthProvider<Env>>();

// The resource an agent's token is for is this Worker's /mcp, wherever it answers.
function providerAt(origin: string): OAuthProvider<Env> {
  const known = providers.get(origin);
  if (known) return known;
  const provider = new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: roadmapServer,
    defaultHandler: pages,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: ["roadmap"],
    // a grant lasts no longer than the GitHub user access token inside it
    refreshTokenTTL: 8 * 60 * 60,
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
  });
  providers.set(origin, provider);
  return provider;
}

export default {
  fetch(request, env, context) {
    return providerAt(new URL(request.url).origin).fetch(request, env, context);
  },
} satisfies ExportedHandler<Env>;
