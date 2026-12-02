import { Given, Then, When } from "@cucumber/cucumber";
import { expect } from "expect";
import type { CockpitWorld } from "./world";
import { featureFile } from "./written";

const TITLE = "Paying with a saved card";

function holdsAFeature(world: CockpitWorld) {
  world.holds(
    "features/payments/pay-with-a-saved-card.feature",
    featureFile({ title: TITLE, id: "pay-with-a-saved-card" }),
  );
}

Given(
  "the NoVibe app is installed on {string}, which I can read",
  function (this: CockpitWorld, repository: string) {
    this.installed([repository]);
    holdsAFeature(this);
  },
);

Given(
  "I can read {string}, and the NoVibe app is installed on no repository",
  function (this: CockpitWorld, _repository: string) {
    this.installed([]);
    holdsAFeature(this);
  },
);

Given("the NoVibe app is installed on {string}", function (this: CockpitWorld, repository: string) {
  this.installed([repository]);
  holdsAFeature(this);
});

When("I sign in with GitHub", async function (this: CockpitWorld) {
  await this.signIn();
});

When("someone opens the cockpit without signing in", async function (this: CockpitWorld) {
  await this.openSignedOut();
});

Then(
  "I see the features on the default branch of {string}",
  async function (this: CockpitWorld, repository: string) {
    const page = this.page();
    await page.getByRole("banner").getByText(repository, { exact: true }).waitFor();
    await page.getByText(TITLE).first().waitFor();
  },
);

Then(
  "I am asked to install the NoVibe app and choose the repositories it may read",
  async function (this: CockpitWorld) {
    const install = this.page().getByRole("link", { name: "Install the NoVibe app" });
    await install.waitFor();
    expect(await install.getAttribute("href")).toBe(this.installUrl());
    await this.page().getByText("choose the repositories it may read").waitFor();
  },
);

Then(
  "they see a way to sign in with GitHub, and none of the features of {string}",
  async function (this: CockpitWorld, repository: string) {
    const page = this.page();
    await page.getByRole("link", { name: "Sign in with GitHub" }).waitFor();
    expect(await page.getByText(TITLE).count()).toBe(0);
    expect(await page.getByText(repository).count()).toBe(0);
  },
);
