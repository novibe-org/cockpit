import type { Branches, Feature, Run } from "../feature";
import { ChangeSchema, type Planned, type ToInstall } from "../plan";
import type { Env } from "./env";
import {
  branchesOf,
  commitOf,
  featureFilesAt,
  latestTestRun,
  type Reader,
  repositoriesOf,
  SignedOut,
} from "./github";
import { parsed } from "./parse";
import { changed, goneFrom, planOf } from "./plan";
import { signedIn, signingIn, signingOut, tokenOf } from "./session";

type Reading = { reader: Reader; repositories: string[] } | { answer: Response };

async function readerFor(
  request: Request,
  env: Env,
  otherwise: "the first" | "refused",
): Promise<Reading> {
  const signedOut = { answer: Response.json({ error: "not signed in" }, { status: 401 }) };
  const token = await tokenOf(request, env);
  if (!token) return signedOut;
  let repositories: string[];
  try {
    repositories = await repositoriesOf(env.GITHUB_API_URL, token);
  } catch (failure) {
    if (failure instanceof SignedOut) return signedOut;
    console.error(failure);
    return { answer: Response.json({ error: "could not ask GitHub" }, { status: 502 }) };
  }
  const asked = new URL(request.url).searchParams.get("repository");
  const found = repositories.find((each) => each === asked);
  if (asked && !found && otherwise === "refused") {
    const refused = `${asked} can no longer be read`;
    return { answer: Response.json({ refused }, { status: 404 }) };
  }
  const repository = found ?? repositories[0];
  if (!repository) {
    const install = new URL(`/apps/${env.GITHUB_APP_SLUG}/installations/new`, env.GITHUB_URL);
    const answer = { install: install.toString() } satisfies ToInstall;
    return { answer: Response.json(answer, { status: 404 }) };
  }
  const api = env.GITHUB_API_URL;
  return { reader: { api, token, repository, workflow: env.WORKFLOW }, repositories };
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
    branches = await branchesOf(reader);
    branch = asked.get("branch") || branches.default;
    if (branch !== branches.default && !branches.others.includes(branch)) {
      return Response.json({ error: "there is no such branch" }, { status: 404 });
    }
    const commit = await commitOf(reader, branch);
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

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/auth/sign-in") return signingIn(request, env);
    if (pathname === "/auth/callback") return signedIn(request, env);
    if (pathname === "/auth/sign-out" && request.method === "POST") return signingOut(request, env);
    if (pathname === "/api/features") return withThePlan(request, env);
    if (pathname === "/api/plan" && request.method === "POST") return changing(request, env);
    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
