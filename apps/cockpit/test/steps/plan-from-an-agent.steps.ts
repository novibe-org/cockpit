import { Given, Then, When } from "@cucumber/cucumber";
import { expect } from "expect";
import { epicHolding, epicTitlesOn, featuresIn } from "./plan";
import type { CockpitWorld } from "./world";
import { featureFile } from "./written";

When(
  "the driver starts the epic {string} from an agent",
  async function (this: CockpitWorld, title: string) {
    await this.fromAnAgent("start_epic", { title });
  },
);

Then(
  "the cockpit shows {string}, then {string}",
  async function (this: CockpitWorld, first: string, second: string) {
    await this.open();
    await this.page().getByRole("region", { name: second, exact: true }).waitFor();
    expect(await epicTitlesOn(this.page())).toEqual([first, second]);
  },
);

Given(
  "the epic {string}, and the default branch holds {string} with the id {string}",
  async function (this: CockpitWorld, epic: string, title: string, id: string) {
    this.holds(`features/payments/${id}.feature`, featureFile({ title, id }));
    await this.change({ change: "start", title: epic });
  },
);

When(
  "the driver puts {string} into {string} from an agent",
  async function (this: CockpitWorld, feature: string, epic: string) {
    await this.fromAnAgent("put_feature_into_epic", { feature, epic });
  },
);

Then(
  "the cockpit shows {string} in {string}",
  async function (this: CockpitWorld, title: string, epic: string) {
    await this.open();
    await this.page().getByRole("region", { name: epic, exact: true }).waitFor();
    expect(await featuresIn(this.page(), epic)).toEqual([title]);
  },
);

Given(
  "the epic {string} holds {string} and {string}, then the epic {string} holds none",
  async function (this: CockpitWorld, epic: string, one: string, other: string, empty: string) {
    await epicHolding(this, epic, one, other);
    await this.change({ change: "start", title: empty });
  },
);

When("the driver reads the roadmap from an agent", async function (this: CockpitWorld) {
  this.heard = await this.fromAnAgent("roadmap", {});
});

Then(
  "it reads {string} with {string} and {string}, then {string}",
  async function (this: CockpitWorld, epic: string, one: string, other: string, empty: string) {
    const { epics } = JSON.parse(this.heard ?? "{}");
    expect(epics).toEqual([
      { title: epic, features: [one, other] },
      { title: empty, features: [] },
    ]);
  },
);

When("an agent not signed in with GitHub reads the roadmap", async function (this: CockpitWorld) {
  this.refusal = await this.fromAnAgentNotSignedIn();
});

Then(
  "it is told to sign in with GitHub, and hears nothing of {string}",
  async function (this: CockpitWorld, epic: string) {
    const { status, challenge, body } = this.refusal ?? {};
    expect(status).toBe(401);
    expect(challenge).toContain("resource_metadata=");
    expect(body).not.toContain(epic);
  },
);
