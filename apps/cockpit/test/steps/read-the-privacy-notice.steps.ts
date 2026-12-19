import { Then } from "@cucumber/cucumber";
import type { CockpitWorld } from "./world";

Then(
  "they can read what the cockpit keeps about them, without signing in",
  async function (this: CockpitWorld) {
    const page = this.page();
    await page.getByRole("link", { name: "What the cockpit keeps about you" }).click();
    await page.getByRole("heading", { name: "Privacy at the NoVibe Cockpit" }).waitFor();
    await page.getByText("kept on the server for up to 8 hours").waitFor();
  },
);

Then(
  "they can read who runs the cockpit and how to reach them",
  async function (this: CockpitWorld) {
    const page = this.page();
    await page.getByRole("contentinfo").getByRole("link", { name: "Legal notice" }).click();
    await page.getByRole("heading", { name: "Legal notice" }).waitFor();
    await page.getByText("stefan@novibe.org").first().waitFor();
  },
);
