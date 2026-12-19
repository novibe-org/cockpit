import { z } from "zod";
import type { Branches } from "../feature";
import { FEATURE_PATH } from "./parse";
import { type Results, resultsInArtifact } from "./results";

const RESULTS_ARTIFACT = "test-results";
const NEVER_CHANGES = "max-age=31536000, immutable";
const RUNS_A_PAGE = 10;
const BLOBS_A_QUERY = 100;

const BRANCHES = `query Branches($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    refs(refPrefix: "refs/heads/", first: 100, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { name target { ... on Commit { committedDate } } }
    }
  }
}`;

const ShaSchema = z.string().regex(/^[0-9a-f]{40}$/, "not a git sha");

const BranchesPageSchema = z.object({
  data: z.object({
    repository: z.object({
      defaultBranchRef: z.object({ name: z.string() }),
      refs: z.object({
        pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
        nodes: z.array(
          z.object({ name: z.string(), target: z.object({ committedDate: z.string() }) }),
        ),
      }),
    }),
  }),
});

const BlobsSchema = z.object({
  data: z.object({
    repository: z.record(z.string(), z.object({ text: z.string().nullable() })),
  }),
});

const FeatureFilesSchema = z.array(z.object({ path: z.string(), text: z.string() }));

const TreeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.string(), sha: ShaSchema })),
});

const RunsSchema = z.object({
  workflow_runs: z.array(
    z.object({
      id: z.number(),
      head_sha: ShaSchema,
      updated_at: z.string(),
      repository: z.object({ id: z.number() }),
      head_repository: z.object({ id: z.number() }).nullable(),
    }),
  ),
});

const ArtifactsSchema = z.object({
  artifacts: z.array(z.object({ id: z.number(), expired: z.boolean() })),
});

type TestRun = { commit: string; finished: string; results: Results };

export type Reader = { api: string; token: string; repository: string; workflow: string };

const InstallationsSchema = z.object({ installations: z.array(z.object({ id: z.number() })) });

const RepositoriesSchema = z.object({ repositories: z.array(z.object({ full_name: z.string() })) });

const urlOf = (reader: Reader, route: string) =>
  new URL(`/repos/${reader.repository}/${route}`, reader.api);

const headersFor = (token: string, accept: string) => ({
  accept,
  authorization: `Bearer ${token}`,
  "user-agent": "novibe-cockpit",
  "x-github-api-version": "2022-11-28",
});

export class SignedOut extends Error {}

async function asUser(api: string, token: string, route: string): Promise<unknown> {
  const response = await fetch(new URL(route, api), {
    headers: headersFor(token, "application/vnd.github+json"),
  });
  if (response.status === 401) throw new SignedOut();
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${route}`);
  return response.json();
}

const A_PAGE = 100;

async function pagesOf<T>(
  api: string,
  token: string,
  route: string,
  listed: (answer: unknown) => T[],
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const asked = new URLSearchParams({ per_page: String(A_PAGE), page: String(page) });
    const items = listed(await asUser(api, token, `${route}?${asked}`));
    all.push(...items);
    if (items.length < A_PAGE) return all;
  }
}

export async function repositoriesOf(api: string, token: string): Promise<string[]> {
  const installations = await pagesOf(
    api,
    token,
    "/user/installations",
    (answer) => InstallationsSchema.parse(answer).installations,
  );
  const repositories = await Promise.all(
    installations.map(({ id }) =>
      pagesOf(
        api,
        token,
        `/user/installations/${id}/repositories`,
        (answer) => RepositoriesSchema.parse(answer).repositories,
      ),
    ),
  );
  return [...new Set(repositories.flat().map(({ full_name }) => full_name))];
}

async function fromGitHub(
  reader: Reader,
  route: string,
  accept = "application/vnd.github+json",
): Promise<Response> {
  const response = await fetch(urlOf(reader, route), { headers: headersFor(reader.token, accept) });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${route}`);
  return response;
}

async function askedOfGitHub(reader: Reader, query: string, variables: object): Promise<unknown> {
  const response = await fetch(new URL("/graphql", reader.api), {
    method: "POST",
    headers: {
      ...headersFor(reader.token, "application/json"),
      "content-type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} to a GraphQL query`);
  return response.json();
}

async function neverChanging(
  reader: Reader,
  route: string,
  fetched: () => Promise<BodyInit>,
): Promise<Response> {
  const key = urlOf(reader, route);
  const cache = await caches.open("github");
  const cached = await cache.match(key);
  if (cached) return cached;
  const body = await new Response(await fetched()).arrayBuffer();
  await cache.put(key, new Response(body, { headers: { "cache-control": NEVER_CHANGES } }));
  return new Response(body);
}

const fromGitHubOnce = (reader: Reader, route: string, accept?: string) =>
  neverChanging(reader, route, async () => (await fromGitHub(reader, route, accept)).body ?? "");

export async function branchesOf(reader: Reader): Promise<Branches> {
  const [owner, name] = reader.repository.split("/");
  const listed: { name: string; changed: number }[] = [];
  let byDefault = "";
  let after: string | null = null;
  do {
    const answer = await askedOfGitHub(reader, BRANCHES, { owner, name, after });
    const { defaultBranchRef, refs } = BranchesPageSchema.parse(answer).data.repository;
    byDefault = defaultBranchRef.name;
    for (const { name, target } of refs.nodes) {
      listed.push({ name, changed: Date.parse(target.committedDate) });
    }
    after = refs.pageInfo.hasNextPage ? refs.pageInfo.endCursor : null;
  } while (after);
  const others = listed.filter(({ name }) => name !== byDefault);
  others.sort((one, other) => other.changed - one.changed);
  return { default: byDefault, others: others.map(({ name }) => name) };
}

export async function commitOf(reader: Reader, branch: string): Promise<string> {
  const route = `commits/${encodeURIComponent(branch)}`;
  const answer = await fromGitHub(reader, route, "application/vnd.github.sha");
  return ShaSchema.parse(await answer.text());
}

async function blobsOf(reader: Reader, shas: string[]): Promise<string[]> {
  const [owner, name] = reader.repository.split("/");
  const asked = shas.map((sha, at) => `f${at}: object(oid: "${sha}") { ... on Blob { text } }`);
  const query = `query Blobs($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { ${asked.join(" ")} }
}`;
  const { repository } = BlobsSchema.parse(
    await askedOfGitHub(reader, query, { owner, name }),
  ).data;
  return shas.map((sha, at) => {
    const blob = repository[`f${at}`];
    if (!blob) throw new Error(`GitHub gave no text for the blob ${sha}`);
    return blob.text ?? "";
  });
}

async function featureFilesListedAt(reader: Reader, commit: string): Promise<string> {
  const listing = await fromGitHub(reader, `git/trees/${commit}?recursive=1`);
  const { truncated, tree } = TreeSchema.parse(await listing.json());
  if (truncated) throw new Error(`GitHub truncated the tree of ${commit}`);
  const files = tree.filter(({ type, path }) => type === "blob" && FEATURE_PATH.test(path));
  const texts: string[] = [];
  for (let from = 0; from < files.length; from += BLOBS_A_QUERY) {
    const shas = files.slice(from, from + BLOBS_A_QUERY).map(({ sha }) => sha);
    texts.push(...(await blobsOf(reader, shas)));
  }
  return JSON.stringify(files.map(({ path }, at) => ({ path, text: texts[at] ?? "" })));
}

export async function featureFilesAt(reader: Reader, commit: string) {
  const files = await neverChanging(reader, `feature-files/${commit}`, () =>
    featureFilesListedAt(reader, commit),
  );
  return FeatureFilesSchema.parse(await files.json());
}

export async function latestTestRun(
  reader: Reader,
  branch: string,
  branches: Branches,
): Promise<TestRun | undefined> {
  const finished = new URLSearchParams({
    branch,
    ...(branch === branches.default ? { event: "push" } : {}),
    status: "completed",
    per_page: String(RUNS_A_PAGE),
  });
  const workflow = encodeURIComponent(reader.workflow);
  const route = `actions/workflows/${workflow}/runs?${finished}`;
  const runs = await fetch(urlOf(reader, route), {
    headers: headersFor(reader.token, "application/vnd.github+json"),
  });
  if (runs.status === 404) return undefined;
  if (!runs.ok) throw new Error(`GitHub answered ${runs.status} to ${route}`);
  const run = RunsSchema.parse(await runs.json()).workflow_runs.find(
    ({ repository, head_repository }) => head_repository?.id === repository.id,
  );
  if (!run) return undefined;
  const listed = await fromGitHub(
    reader,
    `actions/runs/${run.id}/artifacts?name=${RESULTS_ARTIFACT}`,
  );
  const { artifacts } = ArtifactsSchema.parse(await listed.json());
  const artifact = artifacts.find(({ expired }) => !expired);
  if (!artifact) return undefined;
  const zip = await fromGitHubOnce(reader, `actions/artifacts/${artifact.id}/zip`);
  const results = resultsInArtifact(await zip.arrayBuffer());
  return results && { commit: run.head_sha, finished: run.updated_at, results };
}
