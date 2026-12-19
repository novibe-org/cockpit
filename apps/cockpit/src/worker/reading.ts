import type { ToInstall } from "../plan";
import type { Env } from "./env";
import { type Reader, repositoriesOf, SignedOut } from "./github";

export type Reading = { reader: Reader; repositories: string[] } | { answer: Response };

export const signedOut = () => ({
  answer: Response.json({ error: "not signed in" }, { status: 401 }),
});

export async function readerWith(
  env: Env,
  token: string,
  asked: string | null | undefined,
  otherwise: "the first" | "refused",
): Promise<Reading> {
  let repositories: string[];
  try {
    repositories = await repositoriesOf(env.GITHUB_API_URL, token);
  } catch (failure) {
    if (failure instanceof SignedOut) return signedOut();
    console.error(failure);
    return { answer: Response.json({ error: "could not ask GitHub" }, { status: 502 }) };
  }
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
