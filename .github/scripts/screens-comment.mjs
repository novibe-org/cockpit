// Writes the pull request's comment on the screens it changes: each screen the head run took next
// to the same scenario's screen on the base branch, with the images copied for upload.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [head, base, out, imageUrl] = process.argv.slice(2);
const MARKER = "<!-- screens-changed -->";
const read = (dir) =>
  existsSync(join(dir, "screens.json")) ? JSON.parse(readFileSync(join(dir, "screens.json"), "utf8")) : undefined;
const urlOf = (file) => imageUrl.replace("{file}", file);
const WHY = {
  feature: "its feature file changed",
  code: "it shows a changed source file",
  example: "one example of a change in styles",
};

const after = read(head);
const before = read(base);
mkdirSync(out, { recursive: true });
const lines = [MARKER, "**Screens this pull request changes**", ""];
if (!after || after.shown.length === 0) {
  lines.push("No screen a scenario ends on shows a changed file.");
} else {
  if (after.global) lines.push(`Every screen shows this change; one example of ${after.affected}.`, "");
  else if (after.affected > after.shown.length) {
    lines.push(`${after.affected} scenarios show a changed file; the first ${after.shown.length}:`, "");
  }
  after.shown.forEach(({ feature, scenario, png, by }, at) => {
    const old = before?.shown.find((each) => each.feature === feature && each.scenario === scenario);
    copyFileSync(join(head, png), join(out, `${at}-pr.png`));
    if (old) copyFileSync(join(base, old.png), join(out, `${at}-base.png`));
    lines.push(`**${scenario}** · \`${feature.replace(/^features\//, "")}\` · ${WHY[by]}`, "");
    const cell = (file) => `<img src="${urlOf(file)}" width="${old ? 420 : 640}">`;
    if (old) lines.push("| default branch | this pull request |", "|---|---|", `| ${cell(`${at}-base.png`)} | ${cell(`${at}-pr.png`)} |`, "");
    else lines.push("| this pull request (new) |", "|---|", `| ${cell(`${at}-pr.png`)} |`, "");
  });
}
writeFileSync(join(out, "comment.md"), `${lines.join("\n")}\n`);
