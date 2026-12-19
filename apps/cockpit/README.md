# cockpit

Where the driver chooses a branch, reads its features, sees what its tests proved, and plans them
into epics. Its Worker reads `features/` on the branch shown, the repository's default branch unless
another is chosen, from GitHub's API on every open and parses each file; the app lists them and
shows any one as written, with a link to its file on that branch on GitHub. Only what is pushed
shows.

Only people signed in with GitHub see anything. Signing in runs the NoVibe app's OAuth web flow:
the Worker sends the person to GitHub with a random state, kept in a cookie, checks it on the way
back, exchanges the code for the person's user access token and keeps that token in the `SESSIONS`
KV namespace under a random session id, which the browser holds in an `HttpOnly` cookie. The token
never reaches the browser, and a session ends when the token expires, eight hours at most, or when
the person signs out, which deletes it from `SESSIONS` so an earlier copy of the cookie reads nothing. Every
read of GitHub uses the token of the person asking, so GitHub decides what they may see; the
repositories are those the person's installations of the NoVibe app grant them, every page of
them. With more than one, a menu in the bar chooses which is shown; the Worker shows the one asked
for only if it is among them, and the first otherwise, but refuses a change to the plan of one no
longer among them rather than make it to another. The browser remembers the repository last
shown in `localStorage` and asks for it next time. Without one they
are asked to install the app and choose its repositories. What the cockpit keeps, for how long and
with whom is in the privacy notice, `public/privacy.html`, served at `/privacy` and linked from the
sign-in and the footer; a change to what it keeps changes that notice too. Who runs it is in the
legal notice, `public/legal.html` at `/legal`, linked from the footer.


Agents plan too, over MCP at `/mcp` (Streamable HTTP, stateless): `roadmap` reads the epics in
order with their feature ids, `start_epic` and `put_feature_into_epic` change them, by the same
rules as the page. The Worker is the OAuth 2.1 server MCP asks for, through Cloudflare's
`workers-oauth-provider`: an agent registers, the person allows it on the cockpit's consent page,
then signs in through the NoVibe app as on the page, and the agent gets a token of the cockpit's.
The person's GitHub user access token stays in the grant in the `OAUTH_KV` namespace, encrypted
with that token, and a grant and its tokens end when the GitHub token inside it does.

The branch chooser next to the cockpit's name lists the default branch first, set apart, then every
other branch, the most recently changed first by the date of its head commit. The branch shown is
kept in the page's address, so loading the page again keeps it, and every link in the cockpit
carries it.

What the tests proved comes from the branch's latest finished CI run. CI writes the scenarios'
results in Cucumber Messages to `test/results/messages.ndjson` and uploads the file as the
`test-results` artifact of every run, whether the tests pass or fail. The Worker asks GitHub's
Actions API for the latest finished run of `WORKFLOW` on the branch shown: on the default branch
its latest push run, on any other branch its latest run of either kind, counting only runs whose
head is in this repository. It downloads that run's artifact and marks each scenario as passed,
failed or not run; each feature and each epic shows how many of its scenarios passed. Results from
a run for another commit than the one shown are said to be from an earlier commit.

The repository's default branch and all its branches, each with its head commit and that commit's date, come
from a single query to GitHub's GraphQL API, paged only when a repository has more than 100
branches. The feature files of a commit, fetched in
one GraphQL query of their blobs (a hundred a query), and a results artifact, fetched by its id,
never change, so they go through the Cache API, the files under the commit;
under `wrangler dev` it keeps them in `apps/cockpit/.wrangler/state` between runs. The branches, with
their head commits, and the shown branch's latest finished run are asked of GitHub on every open;
while the app waits for them it says it is reading the branch.

The plan — the epics and the features picked into them, each in the order the driver puts them —
is kept in a D1 database, under the repository the Worker reads, so it outlives a restart and is
the same whichever branch is shown. A feature in an epic that the branch shown does not hold stays
there, marked as not on this branch. The Worker applies one change at a time: starting, renaming,
moving or removing an epic, and picking a feature into one at a chosen place, moving it within it
or taking it out. Drizzle defines the tables in `src/worker/tables.ts`; after changing them, write
the next migration into `migrations/` with `pnpm --filter @novibe/cockpit db:generate`.

## Run it locally

Put the NoVibe app's client secret in `apps/cockpit/.dev.vars`, as in `.dev.vars.example`; the app
lists `http://localhost:8790/auth/callback` among its callback URLs. `GITHUB_APP_CLIENT_ID` and
`GITHUB_APP_SLUG` in `wrangler.jsonc` name the app, and `WORKFLOW` the workflow file whose runs
carry the results. Then, from the root:

```
pnpm install
pnpm dev:cockpit
```

and open `http://localhost:8790` and sign in. `pnpm dev:cockpit` applies any new migrations to the local plan
first; the plan stays in `apps/cockpit/.wrangler/state` between runs.

## Tests

`pnpm test` builds the app and runs `features/access/`, `features/specification/`,
`features/planning/` and `features/status/` through cucumber-js, writing the results to `test/results/messages.ndjson`.
Each run boots the Worker in wrangler's test harness, with a D1 database of its own, against a
stand-in for GitHub that signs the driver in through the OAuth web flow, answers for the NoVibe
app's installations, and serves several branches, each with its own feature files and latest
test run with its results artifact, and drives a real browser with Playwright's Chromium
(`pnpm --filter @novibe/cockpit exec playwright install chromium` from the root, once per machine).
The test run keeps its plan and its cache in memory, apart from what `pnpm dev:cockpit` keeps.
