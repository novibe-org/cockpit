import { Given, Then, When } from "@cucumber/cucumber";
import { expect } from "expect";
import type { CockpitWorld } from "./world";
import { featureFile } from "./written";

const TITLES: Record<string, string> = {
  "acme/shop": "Paying with a saved card",
  "acme/warehouse": "Counting the stock",
};

function holdTheirFeatures(world: CockpitWorld) {
  world.holdsIn(
    "acme/shop",
    "features/payments/pay.feature",
    featureFile({ title: TITLES["acme/shop"] ?? "", id: "pay" }),
  );
  world.holdsIn(
    "acme/warehouse",
    "features/stock/count.feature",
    featureFile({ title: TITLES["acme/warehouse"] ?? "", id: "count" }),
  );
}

async function choose(world: CockpitWorld, repository: string) {
  world.installed(["acme/shop", "acme/warehouse"]);
  holdTheirFeatures(world);
  await world.signIn();
  const page = world.page();
  await page.getByRole("button", { name: /^Repository / }).click();
  await page.getByRole("menuitem", { name: repository }).click();
  await page
    .getByText(TITLES[repository] ?? "")
    .first()
    .waitFor();
}

async function featuresOf(world: CockpitWorld, repository: string) {
  const page = world.page();
  await page.getByRole("banner").getByText(repository, { exact: true }).waitFor();
  await page
    .getByText(TITLES[repository] ?? "")
    .first()
    .waitFor();
}

Given(
  "the NoVibe app is installed on {string} and {string}, both of which I can read",
  function (this: CockpitWorld, one: string, other: string) {
    this.installed([one, other]);
    holdTheirFeatures(this);
  },
);

Given(
  "I chose {string} in the cockpit on my laptop",
  async function (this: CockpitWorld, repository: string) {
    await choose(this, repository);
  },
);

Given(
  "I chose {string} on my laptop, and since then the NoVibe app is installed only on {string}",
  async function (this: CockpitWorld, chosen: string, left: string) {
    await choose(this, chosen);
    this.installed([left]);
  },
);

When("I open the cockpit there again the next day", async function (this: CockpitWorld) {
  await this.openAgain();
});

Then(
  "I can choose between {string} and {string}",
  async function (this: CockpitWorld, one: string, other: string) {
    const page = this.page();
    await page.getByRole("button", { name: /^Repository / }).click();
    await page.getByRole("menuitem", { name: one }).waitFor();
    await page.getByRole("menuitem", { name: other }).waitFor();
  },
);

Then("I see the features of {string}", async function (this: CockpitWorld, repository: string) {
  await featuresOf(this, repository);
});

Then(
  "I see the features of {string}, and nothing of {string}",
  async function (this: CockpitWorld, repository: string, gone: string) {
    await featuresOf(this, repository);
    const page = this.page();
    expect(await page.getByText(gone).count()).toBe(0);
    expect(await page.getByText(TITLES[gone] ?? "").count()).toBe(0);
  },
);

Given(
  "I see the plan of {string}, and the NoVibe app is then removed from it",
  async function (this: CockpitWorld, repository: string) {
    await choose(this, repository);
    this.installed(["acme/shop", "acme/warehouse"].filter((each) => each !== repository));
  },
);

When(
  "I start the epic {string} on the page still open",
  async function (this: CockpitWorld, title: string) {
    const page = this.page();
    await page.getByRole("textbox", { name: "Epic title" }).fill(title);
    await page.getByRole("button", { name: "Start epic" }).click();
  },
);

Then(
  "I am told {string} can no longer be read, and {string} has no epic {string}",
  async function (this: CockpitWorld, gone: string, other: string, title: string) {
    const told = this.page().getByRole("alert");
    await told.waitFor();
    expect(await told.textContent()).toContain(`${gone} can no longer be read`);
    expect(await this.epicsOf(other)).not.toContain(title);
  },
);
