<div align="center">

<img src=".github/icon.svg" alt="" width="120" height="120" />

# Cockpit

### The driver's view of a spec-driven project.

Read the spec on any branch, see what the tests proved, plan what comes next — and, later, the
metrics that show how it's going.

[![CI](https://img.shields.io/github/actions/workflow/status/novibe-org/cockpit/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/novibe-org/cockpit/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-3b82f6?style=flat-square)](LICENSE)
[![Built with NoVibe](https://img.shields.io/badge/built_with-NoVibe-6e56cf?style=flat-square)](https://github.com/novibe-org/novibe)
<br>
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers_%2B_D1-f38020?style=flat-square&logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers/)
[![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Cucumber](https://img.shields.io/badge/specs-Cucumber-23d96c?style=flat-square&logo=cucumber&logoColor=white)](https://cucumber.io)
[![LikeC4](https://img.shields.io/badge/architecture-LikeC4_%C2%B7_arc42-6e56cf?style=flat-square)](docs/architecture/)

</div>

---

## ✨ What it does

| | |
|---|---|
| **Specification** | the feature files on any branch, straight from GitHub, each as written |
| **Status** | what that branch's latest test run proved, per scenario, feature and epic |
| **Planning** | features dragged into epics and ordered — one planning tool among many |

[`apps/cockpit/README.md`](apps/cockpit/README.md) says how it works and how to run it locally.

## 🔌 Connect a repository

Install the [NoVibe app](https://github.com/apps/novibe-org) on the repositories you want to see,
and sign in at [cockpit.novibe.org](https://cockpit.novibe.org). The cockpit reads the Gherkin
files under `features/` on any branch straight away.

To show what the tests proved, the repository's CI has to leave the results where the cockpit
looks for them:

- **A workflow file named `.github/workflows/ci.yml`**, run on every push to the default branch
  (that run is what the default branch shows) and on pull requests (what their branches show).
- **The BDD runner writes its results as [Cucumber Messages](https://github.com/cucumber/messages)**
  to a file named `messages.ndjson`.
- **That file is uploaded as the artifact `test-results`**, also when tests fail.

```yaml
      - run: npx cucumber-js --format message:messages.ndjson
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: test-results
          path: messages.ndjson
```

[Cucumber-JS](https://github.com/cucumber/cucumber-js) writes Messages with
`--format message:<file>`, and [Cucumber-JVM](https://github.com/cucumber/cucumber-jvm) with the
`message:<file>` plugin. A runner that only writes Cucumber JSON can convert it with
[`@cucumber/json-to-messages`](https://www.npmjs.com/package/@cucumber/json-to-messages). The
cockpit's own [`ci.yml`](.github/workflows/ci.yml) is a full example. Without the workflow, the
cockpit shows the features and says the branch has no test run yet.

## 🧭 Built the NoVibe way

The cockpit is an example implementation of [NoVibe](https://github.com/novibe-org/novibe):
every change went spec → design → tests, and this repository is set up the way a NoVibe project
should be.

| | |
|---|---|
| [`features/`](features/) | the spec, by domain — what the cockpit does |
| [`docs/architecture/`](docs/architecture/) | the C4 model — look at it with `pnpm diagrams` |
| [`docs/adrs/`](docs/adrs/) | the decisions that shaped it |
| [`.githooks/`](.githooks/), [`.gherkin-lintrc`](.gherkin-lintrc) | the guard rails |
| [`.claude/settings.json`](.claude/settings.json) | the NoVibe plugin and the hook that turns the guards on |

Adopting NoVibe? Copy from here.

## 🚀 Develop

Node 22 or newer, pnpm.

```
pnpm install
pnpm test
pnpm dev:cockpit
```
