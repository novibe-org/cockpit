import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import type { Page } from "playwright";

// The screens a pull request changes, for its review: the screen each scenario ends on, for the
// scenarios whose feature file changed or whose page ran a changed source file. SCREENS_CHANGED
// lists the changed files, relative to the repository; SCREENS_OF names a run's screens.json whose
// scenarios to take again, on the base branch. Neither set, nothing is taken.

const COCKPIT_DIR = join(import.meta.dirname, "..", "..");
const REPOSITORY_DIR = join(COCKPIT_DIR, "..", "..");
const SCREENS_DIR = join(COCKPIT_DIR, "test", "screens");
const ASSETS = join(COCKPIT_DIR, "dist", "assets");
const AT_MOST = 10;

type By = "feature" | "code" | "example";
type Shown = { feature: string; scenario: string; png: string; by: By };
type Taken = Shown & { files: Set<string> };
type Coverage = Awaited<ReturnType<Page["coverage"]["stopJSCoverage"]>>;

const changed = new Set((process.env.SCREENS_CHANGED ?? "").split(/\s+/).filter(Boolean));
const again: Shown[] = process.env.SCREENS_OF
  ? JSON.parse(readFileSync(process.env.SCREENS_OF, "utf8")).shown
  : [];
export const takingScreens = changed.size > 0 || again.length > 0;

const keyOf = (feature: string, scenario: string) => `${feature}\n${scenario}`;
const wanted = new Set(again.map(({ feature, scenario }) => keyOf(feature, scenario)));
const taken: Taken[] = [];
const ranApp = new Set<string>();
const appChanged = [...changed].some((file) => /^apps\/cockpit\/(src\/app|public)\//.test(file));

const maps = new Map<string, TraceMap>();
function mapOf(script: string): TraceMap | undefined {
  if (!maps.has(script)) {
    try {
      maps.set(script, new TraceMap(readFileSync(join(ASSETS, `${script}.map`), "utf8")));
    } catch {
      return undefined;
    }
  }
  return maps.get(script);
}

function lineAndColumn(source: string, offset: number) {
  const before = source.slice(0, offset);
  const line = before.split("\n").length;
  return { line, column: offset - before.lastIndexOf("\n") - 1 };
}

export function filesRun(coverage: Coverage): Set<string> {
  const files = new Set<string>();
  for (const { url, source = "", functions } of coverage) {
    const script = /\/assets\/([^/?]+\.js)/.exec(url)?.[1];
    const map = script && mapOf(script);
    if (!map) continue;
    for (const { ranges } of functions) {
      const [whole] = ranges;
      if (
        !whole ||
        whole.count === 0 ||
        (whole.startOffset === 0 && whole.endOffset >= source.length)
      ) {
        continue;
      }
      const at = originalPositionFor(map, lineAndColumn(source, whole.startOffset));
      if (!at.source) continue;
      files.add(relative(REPOSITORY_DIR, resolve(ASSETS, at.source)));
    }
  }
  return files;
}

export async function watching(page: Page) {
  if (changed.size > 0) await page.coverage.startJSCoverage({ resetOnNavigation: false });
}

export async function ran(page: Page | undefined): Promise<Set<string>> {
  if (changed.size === 0 || !page || page.isClosed()) return new Set();
  return filesRun(await page.coverage.stopJSCoverage());
}

export async function ended(
  page: Page | undefined,
  pickleUri: string,
  scenario: string,
  files: Set<string>,
) {
  if (!takingScreens) return;
  const feature = relative(REPOSITORY_DIR, resolve(COCKPIT_DIR, pickleUri));
  if (files.size > 0) ranApp.add(keyOf(feature, scenario));
  if (!page || page.isClosed()) return;
  const by = changed.has(feature)
    ? "feature"
    : [...files].some((file) => changed.has(file))
      ? "code"
      : appChanged && !taken.some((each) => each.by === "example")
        ? "example"
        : undefined;
  if (!wanted.has(keyOf(feature, scenario)) && !by) return;
  if (taken.some((each) => keyOf(each.feature, each.scenario) === keyOf(feature, scenario))) return;
  mkdirSync(SCREENS_DIR, { recursive: true });
  const png = `${taken.length}.png`;
  await page.screenshot({ path: join(SCREENS_DIR, png), animations: "disabled", caret: "hide" });
  taken.push({ feature, scenario, png, files, by: by ?? "feature" });
}

export function finished() {
  if (!takingScreens) return;
  let shown: Taken[] = taken;
  let global = false;
  if (wanted.size === 0) {
    const byFeature = taken.filter((each) => each.by === "feature");
    const byCode = taken.filter((each) => each.by === "code");
    const example = taken.filter((each) => each.by === "example");
    global = byCode.length > 0 && byCode.length === ranApp.size;
    // a change every screen shows, or one no scenario's code ran (a style, a module's top level)
    const byCodeShown = global ? byCode.slice(0, 1) : byCode.length > 0 ? byCode : example;
    shown = [...byFeature, ...byCodeShown].slice(0, AT_MOST);
  }
  for (const { png } of taken) {
    if (!shown.some((each) => each.png === png)) rmSync(join(SCREENS_DIR, png), { force: true });
  }
  mkdirSync(SCREENS_DIR, { recursive: true });
  const listed: Shown[] = shown.map(({ feature, scenario, png, by }) => ({
    feature,
    scenario,
    png,
    by,
  }));
  const affected = taken.filter((each) => each.by !== "example").length;
  const summary = { affected, global, shown: listed };
  writeFileSync(join(SCREENS_DIR, "screens.json"), JSON.stringify(summary, null, 2));
}
