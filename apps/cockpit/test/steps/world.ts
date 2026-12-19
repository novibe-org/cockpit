import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import {
  After,
  AfterAll,
  Before,
  BeforeAll,
  setDefaultTimeout,
  setWorldConstructor,
  World,
} from "@cucumber/cucumber";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Browser, type BrowserContext, type Cookie, chromium, type Page } from "playwright";
import { createTestHarness, type TestHarness } from "wrangler";
import type { Change, Plan } from "../../src/plan";
import { epics, picks } from "../../src/worker/tables";
import { resultsArtifact, type Verdict } from "./run";
import { ended, finished, ran, watching } from "./screens";

setDefaultTimeout(60_000);

const COCKPIT_DIR = join(import.meta.dirname, "..", "..");
const GENERATED = join(COCKPIT_DIR, "test", "fixture", "generated");
export const REPOSITORY = "acme/shop";
const REPOSITORY_ID = 1;
const ROUTE = /^\/repos\/([^/]+\/[^/]+)\/(.+)$/;
const TOKEN = "user-access-token-of-the-driver";
const APP_SLUG = "novibe";
const CLIENT_ID = "Iv23novibetest";
const CLIENT_SECRET = "client-secret-of-the-novibe-app";
const CODE = "code-for-the-driver";
const INSTALLATION_ID = 7;
const WORKFLOW = "ci.yml";
const RESULTS_ARTIFACT = "test-results";
const MAIN = "main";
const BLOB_ASKED = /(\w+): object\(oid: "([0-9a-f]{40})"\) \{ \.\.\. on Blob \{ text \} \}/g;
const BRANCHES_ASKED =
  /defaultBranchRef \{ name \}[\s\S]*refs\(refPrefix: "refs\/heads\/"[^)]*\)[\s\S]*committedDate/;

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex");
const blobShaOf = (text: string) => sha1(`blob ${Buffer.byteLength(text)}\0${text}`);

type Branch = { files: Map<string, string>; changed: Date };

type TestRun = {
  id: number;
  branch: string;
  event: "push" | "pull_request";
  commit: string;
  finished: Date;
  verdicts: Map<string, Verdict>;
};

const repositories = new Map<string, Map<string, Branch>>();
const latestRuns = new Map<string, TestRun>();
let runs = 0;
let defaultBranch = MAIN;
let installedOn: string[] = [];
let slowBy = 0;
let github: Server;
let storage: Server;
let storagePort: number;
let cockpit: TestHarness;
let cockpitUrl: URL;
let browser: Browser;

function branchesIn(repository: string): Map<string, Branch> {
  const branches = repositories.get(repository) ?? new Map<string, Branch>();
  repositories.set(repository, branches);
  return branches;
}

function branchNamed(name: string, repository = REPOSITORY): Branch {
  const branches = branchesIn(repository);
  const branch = branches.get(name) ?? {
    files: new Map([["README.md", "# shop\n"]]),
    changed: new Date(),
  };
  branches.set(name, branch);
  return branch;
}

function headOf(name: string, repository = REPOSITORY): string {
  const { files, changed } = branchNamed(name, repository);
  const tree = [...files].map(([path, text]) => `${path} ${blobShaOf(text)}`).sort();
  return sha1(`${repository} ${name} changed at ${changed.toISOString()}\n${tree.join("\n")}`);
}

function directoriesOf(paths: string[]): string[] {
  const directories = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/").slice(0, -1);
    parts.forEach((_, end) => {
      directories.add(parts.slice(0, end + 1).join("/"));
    });
  }
  return [...directories];
}

async function listening(server: Server): Promise<number> {
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return (server.address() as AddressInfo).port;
}

const answerJson = (response: ServerResponse, body: unknown) =>
  response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));

const runWithId = (id: string | undefined) =>
  [...latestRuns.values()].find((each) => String(each.id) === id);

function answerAsStorage(request: IncomingMessage, response: ServerResponse) {
  const [, id] = /^\/(\d+)\.zip$/.exec(request.url ?? "") ?? [];
  const latest = runWithId(id);
  if (!latest || request.headers.authorization) {
    response.writeHead(403).end();
    return;
  }
  const verdictOf = (path: string, scenario: string) => latest.verdicts.get(`${path}\n${scenario}`);
  response
    .writeHead(200, { "content-type": "application/zip" })
    .end(resultsArtifact(branchNamed(latest.branch).files, verdictOf, latest.finished));
}

function runsAsked(asked: URLSearchParams) {
  const branch = asked.get("branch") ?? "";
  const latest = latestRuns.get(branch);
  const event = asked.get("event");
  const finished =
    latest &&
    asked.get("status") === "completed" &&
    (branch === defaultBranch ? event === "push" : event === null || event === latest.event);
  if (!finished) return [];
  const repository = { id: REPOSITORY_ID, full_name: REPOSITORY };
  return [
    {
      id: latest.id,
      head_branch: branch,
      head_sha: latest.commit,
      event: latest.event,
      status: "completed",
      updated_at: latest.finished.toISOString(),
      repository,
      head_repository: repository,
    },
  ];
}

function answerAsGraphQL(request: IncomingMessage, response: ServerResponse) {
  let asked = "";
  request.setEncoding("utf8");
  request.on("data", (chunk: string) => {
    asked += chunk;
  });
  request.on("end", async () => {
    await new Promise((later) => setTimeout(later, slowBy));
    const { query = "", variables = {} } = JSON.parse(asked) as {
      query?: string;
      variables?: Record<string, unknown>;
    };
    const branches = repositories.get(`${variables.owner}/${variables.name}`);
    const blobsAsked = [...query.matchAll(BLOB_ASKED)];
    if (branches && blobsAsked.length > 0) {
      const texts = [...branches.values()].flatMap(({ files }) => [...files.values()]);
      const repository = Object.fromEntries(
        blobsAsked.map(([, alias, sha]) => [
          alias,
          { text: texts.find((text) => blobShaOf(text) === sha) },
        ]),
      );
      answerJson(response, { data: { repository } });
      return;
    }
    if (!BRANCHES_ASKED.test(query) || !branches) {
      answerJson(response, {
        data: null,
        errors: [{ message: "not a query the stand-in answers" }],
      });
      return;
    }
    const nodes = [...branches]
      .sort(([one], [other]) => one.localeCompare(other))
      .map(([branch, { changed }]) => ({
        name: branch,
        target: {
          oid: headOf(branch, `${variables.owner}/${variables.name}`),
          committedDate: changed.toISOString(),
        },
      }));
    const pageInfo = { hasNextPage: false, endCursor: null };
    const defaultBranchRef = { name: defaultBranch };
    answerJson(response, { data: { repository: { defaultBranchRef, refs: { pageInfo, nodes } } } });
  });
}

function answerAsAuthorizing(url: URL, response: ServerResponse) {
  const callback = new URL(url.searchParams.get("redirect_uri") ?? "", "http://nowhere.test");
  const state = url.searchParams.get("state");
  if (
    url.searchParams.get("client_id") !== CLIENT_ID ||
    callback.origin !== cockpitUrl.origin ||
    !state
  ) {
    response.writeHead(400).end();
    return;
  }
  callback.search = new URLSearchParams({ code: CODE, state }).toString();
  response.writeHead(302, { location: callback.toString() }).end();
}

function answerAsIssuingTokens(request: IncomingMessage, response: ServerResponse) {
  let asked = "";
  request.setEncoding("utf8");
  request.on("data", (chunk: string) => {
    asked += chunk;
  });
  request.on("end", () => {
    const { client_id, client_secret, code } = JSON.parse(asked) as Record<string, unknown>;
    if (client_id !== CLIENT_ID || client_secret !== CLIENT_SECRET || code !== CODE) {
      answerJson(response, { error: "bad_verification_code" });
      return;
    }
    answerJson(response, { access_token: TOKEN, token_type: "bearer", expires_in: 28800 });
  });
}

function answerAsGitHub(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? "/", "http://github.test");
  if (request.method === "GET" && url.pathname === "/login/oauth/authorize") {
    answerAsAuthorizing(url, response);
    return;
  }
  if (request.method === "POST" && url.pathname === "/login/oauth/access_token") {
    answerAsIssuingTokens(request, response);
    return;
  }
  if (request.headers.authorization !== `Bearer ${TOKEN}`) {
    response.writeHead(401).end();
    return;
  }
  if (request.method === "POST" && url.pathname === "/graphql") {
    answerAsGraphQL(request, response);
    return;
  }
  if (url.pathname === "/user") {
    answerJson(response, { login: "driver-1", id: 7001 });
    return;
  }
  if (url.pathname === "/user/installations") {
    const installations = installedOn.length ? [{ id: INSTALLATION_ID, app_slug: APP_SLUG }] : [];
    answerJson(response, { total_count: installations.length, installations });
    return;
  }
  if (url.pathname === `/user/installations/${INSTALLATION_ID}/repositories`) {
    const repositories = installedOn.map((full_name) => ({ full_name }));
    answerJson(response, { total_count: repositories.length, repositories });
    return;
  }
  const [, repository = "", route = ""] = ROUTE.exec(url.pathname) ?? [];
  const heads = [...branchesIn(repository).keys()].map((name) => ({
    name,
    sha: headOf(name, repository),
  }));
  const [, commit] = /^git\/trees\/([0-9a-f]{40})$/.exec(route) ?? [];
  const head = heads.find(({ sha }) => sha === commit);
  if (head) {
    const { files } = branchNamed(head.name, repository);
    const tree = [
      ...directoriesOf([...files.keys()]).map((path) => ({
        path,
        type: "tree",
        sha: sha1(`tree ${path}`),
      })),
      ...[...files].map(([path, text]) => ({ path, type: "blob", sha: blobShaOf(text) })),
    ];
    answerJson(response, { sha: sha1(`tree of ${head.sha}`), tree, truncated: false });
    return;
  }
  if (route === `actions/workflows/${WORKFLOW}/runs` && repository !== REPOSITORY) {
    response.writeHead(404).end();
    return;
  }
  if (route === `actions/workflows/${WORKFLOW}/runs`) {
    const workflow_runs = runsAsked(url.searchParams);
    answerJson(response, { total_count: workflow_runs.length, workflow_runs });
    return;
  }
  const [, listedFor] = /^actions\/runs\/(\d+)\/artifacts$/.exec(route) ?? [];
  const listedRun = runWithId(listedFor);
  if (listedRun) {
    const named = url.searchParams.get("name") === RESULTS_ARTIFACT;
    const artifacts = named ? [{ id: listedRun.id, name: RESULTS_ARTIFACT, expired: false }] : [];
    answerJson(response, { total_count: artifacts.length, artifacts });
    return;
  }
  const [, zipped] = /^actions\/artifacts\/(\d+)\/zip$/.exec(route) ?? [];
  const zippedRun = runWithId(zipped);
  if (zippedRun) {
    const location = `http://127.0.0.1:${storagePort}/${zippedRun.id}.zip`;
    response.writeHead(302, { location }).end();
    return;
  }
  response.writeHead(404).end();
}

BeforeAll(async () => {
  github = createServer(answerAsGitHub);
  storage = createServer(answerAsStorage);
  const port = await listening(github);
  storagePort = await listening(storage);
  mkdirSync(GENERATED, { recursive: true });
  const config = join(GENERATED, "wrangler.jsonc");
  writeFileSync(
    config,
    JSON.stringify({
      name: "novibe-cockpit-test",
      main: join(COCKPIT_DIR, "src", "worker", "index.ts"),
      compatibility_date: "2026-07-01",
      assets: {
        directory: join(COCKPIT_DIR, "dist"),
        not_found_handling: "single-page-application",
        run_worker_first: ["/api/*", "/auth/*", "/mcp", "/authorize", "/oauth/*", "/.well-known/*"],
      },
      d1_databases: [
        {
          binding: "PLAN",
          database_name: "novibe-cockpit-plan",
          migrations_dir: join(COCKPIT_DIR, "migrations"),
        },
      ],
      kv_namespaces: [
        { binding: "SESSIONS", id: "novibe-cockpit-sessions" },
        { binding: "OAUTH_KV", id: "novibe-cockpit-grants" },
      ],
      vars: {
        GITHUB_URL: `http://127.0.0.1:${port}`,
        GITHUB_API_URL: `http://127.0.0.1:${port}`,
        GITHUB_APP_SLUG: APP_SLUG,
        GITHUB_APP_CLIENT_ID: CLIENT_ID,
        GITHUB_APP_CLIENT_SECRET: CLIENT_SECRET,
        WORKFLOW,
      },
    }),
  );
  cockpit = createTestHarness({ workers: [{ configPath: config }] });
  ({ url: cockpitUrl } = await cockpit.listen());
  await cockpit.getWorker().applyD1Migrations("PLAN");
  browser = await chromium.launch();
});

AfterAll(async () => {
  finished();
  await Promise.all([
    browser?.close(),
    cockpit?.close(),
    ...[github, storage].map(
      (server) => new Promise((closed) => (server ? server.close(closed) : closed(undefined))),
    ),
  ]);
});

export class CockpitWorld extends World {
  written: string[] = [];
  picked: string | undefined;
  plan: Plan | undefined;
  feature = "";
  featurePath = "";
  scenario = "";
  shown: string | undefined;
  earlierSession: Cookie | undefined;
  heard: string | undefined;
  refusal: { status: number; challenge: string; body: string } | undefined;
  private agentToken: string | undefined;
  private ran = new Set<string>();
  private signedIn = false;
  private context: BrowserContext | undefined;
  private current: Page | undefined;

  answersSlowly(milliseconds: number) {
    slowBy = milliseconds;
  }

  installed(repositories: string[]) {
    installedOn = repositories;
  }

  installUrl(): string {
    const { port } = github.address() as AddressInfo;
    return `http://127.0.0.1:${port}/apps/${APP_SLUG}/installations/new`;
  }

  holds(path: string, text: string) {
    this.branchHolds(defaultBranch, path, text);
  }

  holdsIn(repository: string, path: string, text: string) {
    const branch = branchNamed(defaultBranch, repository);
    branch.changed = new Date(0);
    branch.files.set(path, text);
  }

  branchHolds(branch: string, path: string, text: string) {
    branchNamed(branch).files.set(path, text);
  }

  branchChanged(branch: string, changed: Date) {
    branchNamed(branch).changed = changed;
  }

  defaultBranchIs(name: string) {
    branchesIn(REPOSITORY).delete(defaultBranch);
    defaultBranch = name;
    branchNamed(name).changed = new Date(0);
  }

  holdsTitled(title: string): boolean {
    const { files } = branchNamed(defaultBranch);
    return [...files.values()].some((text) => text.includes(`\nFeature: ${title}\n`));
  }

  titlesOn(branch: string): string[] {
    const { files } = branchNamed(branch);
    return [...files.values()].flatMap((text) => /\nFeature: (.*)\n/.exec(text)?.slice(1) ?? []);
  }

  noLongerHolds(id: string) {
    const { files } = branchNamed(defaultBranch);
    for (const [path, text] of files) {
      if (text.split("\n", 1)[0]?.split(" ").includes(`@id:${id}`)) files.delete(path);
    }
  }

  testRun(branch = defaultBranch): TestRun {
    const latest = latestRuns.get(branch) ?? {
      id: ++runs,
      branch,
      event: branch === defaultBranch ? "push" : "pull_request",
      commit: headOf(branch),
      finished: new Date(),
      verdicts: new Map(),
    };
    latestRuns.set(branch, latest);
    return latest;
  }

  proved(path: string, scenario: string, verdict: Verdict, branch = defaultBranch) {
    this.testRun(branch).verdicts.set(`${path}\n${scenario}`, verdict);
  }

  ranForAnEarlierCommit() {
    this.testRun().commit = sha1("an earlier commit");
  }

  async change(change: Change): Promise<Plan> {
    await this.signIn();
    const response = await this.page().request.post(new URL("/api/plan", cockpitUrl).toString(), {
      headers: { "content-type": "application/json" },
      data: JSON.stringify(change),
    });
    if (!response.ok()) throw new Error(`the plan answered ${response.status()}`);
    this.plan = (await response.json()) as Plan;
    return this.plan;
  }

  async epicsOf(repository: string): Promise<string[]> {
    const { PLAN } = await cockpit.getWorker<{ PLAN: D1Database }>().getEnv();
    const started = await drizzle(PLAN)
      .select({ title: epics.title })
      .from(epics)
      .where(eq(epics.repository, repository));
    return started.map(({ title }) => title);
  }

  private async agentSignsIn(): Promise<string> {
    if (this.agentToken) return this.agentToken;
    await this.signIn();
    const page = this.page();
    const back = `http://127.0.0.1:${(github.address() as AddressInfo).port}/agent-callback`;
    const registered = await page.request.post(new URL("/oauth/register", cockpitUrl).toString(), {
      data: { client_name: "An agent", redirect_uris: [back], token_endpoint_auth_method: "none" },
    });
    const { client_id } = (await registered.json()) as { client_id: string };
    const verifier = randomUUID() + randomUUID();
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const authorize = new URL("/authorize", cockpitUrl);
    authorize.search = new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: back,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "the agent's state",
    }).toString();
    await page.goto(authorize.toString());
    await page.getByRole("button", { name: "Allow" }).click();
    await page.waitForURL((address) => address.toString().startsWith(back));
    const code = new URL(page.url()).searchParams.get("code") ?? "";
    const exchanged = await page.request.post(new URL("/oauth/token", cockpitUrl).toString(), {
      form: {
        grant_type: "authorization_code",
        code,
        redirect_uri: back,
        client_id,
        code_verifier: verifier,
      },
    });
    const { access_token } = (await exchanged.json()) as { access_token: string };
    this.agentToken = access_token;
    return access_token;
  }

  async fromAnAgent(tool: string, args: Record<string, string>): Promise<string> {
    const token = await this.agentSignsIn();
    const client = new Client({ name: "an agent", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("/mcp", cockpitUrl), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    const answer = await client.callTool({ name: tool, arguments: args });
    await client.close();
    const [first] = answer.content as { type: string; text: string }[];
    if (answer.isError) throw new Error(`the cockpit refused ${tool}: ${first?.text}`);
    return first?.text ?? "";
  }

  async fromAnAgentNotSignedIn() {
    const answer = await fetch(new URL("/mcp", cockpitUrl), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "roadmap", arguments: {} },
      }),
    });
    return {
      status: answer.status,
      challenge: answer.headers.get("www-authenticate") ?? "",
      body: await answer.text(),
    };
  }

  page(): Page {
    if (!this.current) throw new Error("the cockpit is not open yet");
    return this.current;
  }

  async signIn() {
    if (this.signedIn) return;
    await this.openSignedOut();
    await this.page().getByRole("link", { name: "Sign in with GitHub" }).click();
    await this.page().waitForURL(new URL("/", cockpitUrl).toString());
    this.signedIn = true;
  }

  async openAgain() {
    await this.leave();
    this.current = await this.newPage();
    await this.page().goto(new URL("/", cockpitUrl).toString());
  }

  async signOut() {
    await this.page().getByRole("button", { name: "Sign out" }).click();
    await this.page().getByRole("link", { name: "Sign in with GitHub" }).waitFor();
    this.signedIn = false;
  }

  async session(): Promise<Cookie> {
    const cookies = await this.context?.cookies();
    const session = cookies?.find(({ name }) => name === "__Host-session");
    if (!session) throw new Error("the browser holds no session");
    return session;
  }

  async openWithSession(session: Cookie) {
    await this.close();
    this.context = await browser.newContext();
    await this.context.addCookies([session]);
    this.current = await this.newPage();
    await this.current.goto(new URL("/", cockpitUrl).toString());
  }

  async openSignedOut() {
    this.context ??= await browser.newContext();
    this.current ??= await this.newPage();
    await this.current.goto(new URL("/", cockpitUrl).toString());
  }

  async open() {
    await this.signIn();
    const page = this.page();
    const address = new URL("/", cockpitUrl);
    if (this.shown) address.searchParams.set("branch", this.shown);
    await page.goto(address.toString());
  }

  private async newPage(): Promise<Page> {
    if (!this.context) throw new Error("the browser is not open yet");
    const page = await this.context.newPage();
    await watching(page);
    return page;
  }

  private async leave() {
    for (const file of await ran(this.current)) this.ran.add(file);
    await this.current?.close();
  }

  async end(pickleUri: string, scenario: string) {
    for (const file of await ran(this.current)) this.ran.add(file);
    await ended(this.current, pickleUri, scenario, this.ran);
  }

  async close() {
    for (const file of await ran(this.current)) this.ran.add(file);
    await this.context?.close();
  }

  async restart() {
    await this.close();
    this.context = undefined;
    this.current = undefined;
    this.signedIn = false;
    await cockpit.update((options) => options);
    ({ url: cockpitUrl } = await cockpit.listen());
  }
}

setWorldConstructor(CockpitWorld);

Before(async () => {
  repositories.clear();
  defaultBranch = MAIN;
  installedOn = [REPOSITORY];
  slowBy = 0;
  branchNamed(defaultBranch).changed = new Date(0);
  latestRuns.clear();
  const { PLAN } = await cockpit.getWorker<{ PLAN: D1Database }>().getEnv();
  const plan = drizzle(PLAN);
  await plan.batch([plan.delete(picks), plan.delete(epics)]);
});

After(async function (this: CockpitWorld, { pickle }) {
  await this.end(pickle.uri, pickle.name);
  await this.close();
});
