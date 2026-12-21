import { SkillLearned, SkillList } from "@venom/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { learnAs } from "../src/testing.ts";
import { call, createEnvironment, destroyEnvironment, signUpOverHttp, startGateway, type Environment, type RunningGateway } from "./harness.ts";

let environment: Environment;
let gateway: RunningGateway;

beforeAll(async () => {
  environment = await createEnvironment();
  gateway = await startGateway(environment);
});

afterAll(async () => {
  await gateway.stop();
  await destroyEnvironment(environment);
});

const pivot = { name: "Make a pivot table in Excel", purpose: "Sum sales by region in an Excel sheet.", steps: ["Select the data", "Insert, PivotTable"], tricks: [] };
const grown = { ...pivot, steps: [...pivot.steps, "Drag Region to Rows"], tricks: ["Another source says: press Ctrl+T first"] };
const first = { taught: "About: How to make a pivot table in Excel.\nMoments:\n1:05 | seen: Insert, PivotTable", source: { kind: "video", ref: "https://youtu.be/pivot1", title: "Pivot tables in 10 minutes" } };
const second = { taught: "About: Pivot tables by region in Excel.\nMoments:\n2:10 | seen: Drag Region to Rows", source: { kind: "video", ref: "https://youtu.be/pivot2", title: "Excel pivot by region" } };

const learn = async (token: string, body: unknown) => {
  const response = await call(gateway.base, "POST", "/v1/skills/learn", { token, body });
  expect(response.status).toBe(200);
  return SkillLearned.parse(await response.json());
};

describe("skills VENOM learns", () => {
  it("learns a new skill from a video, grows the same skill from the next one, and lists it once", async () => {
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "skills-1@venom.test", "skills secret word");
    gateway.brain.learner = learnAs({ action: "new", to: null, skill: pivot });
    const made = await learn(token, first);
    expect(made).toMatchObject({ action: "new", skill: { name: pivot.name, version: 1 } });
    expect(gateway.brain.taught.at(-1)?.known).toEqual([]);

    gateway.brain.learner = learnAs({ action: "add", to: 1, skill: grown });
    const added = await learn(token, second);
    expect(gateway.brain.taught.at(-1)?.known).toEqual([pivot]);
    expect(added).toMatchObject({ action: "added", skill: { id: made.skill?.id, version: 2, steps: grown.steps, tricks: grown.tricks } });
    expect(added.skill?.sources.map((source) => source.ref)).toEqual(["https://youtu.be/pivot1", "https://youtu.be/pivot2"]);

    const listed = SkillList.parse(await (await call(gateway.base, "GET", "/v1/skills", { token })).json());
    expect(listed.skills.map((skill) => skill.name)).toEqual([pivot.name]);
  });

  it("keeps nothing when a video teaches no skill, and makes a new skill when the brain points at no known one", async () => {
    const { device_token: token } = await signUpOverHttp(gateway.base, environment.mailer, "skills-2@venom.test", "skills secret word");
    gateway.brain.learner = learnAs({ action: "none", to: null, skill: null });
    expect(await learn(token, first)).toEqual({ action: "none", skill: null });

    gateway.brain.learner = learnAs({ action: "add", to: 2, skill: pivot });
    expect(await learn(token, first)).toMatchObject({ action: "new", skill: { version: 1 } });
    expect(SkillList.parse(await (await call(gateway.base, "GET", "/v1/skills", { token })).json()).skills).toHaveLength(1);
  });

  it("removes a skill only for its own account and refuses a stranger", async () => {
    const owner = await signUpOverHttp(gateway.base, environment.mailer, "skills-3@venom.test", "skills secret word");
    const other = await signUpOverHttp(gateway.base, environment.mailer, "skills-4@venom.test", "skills secret word");
    gateway.brain.learner = learnAs({ action: "new", to: null, skill: pivot });
    const made = await learn(owner.device_token, first);

    expect((await call(gateway.base, "POST", "/v1/skills/learn", { body: first })).status).toBe(401);
    expect((await call(gateway.base, "DELETE", `/v1/skills/${made.skill?.id}`, { token: other.device_token })).status).toBe(404);
    expect((await call(gateway.base, "DELETE", `/v1/skills/${made.skill?.id}`, { token: owner.device_token })).status).toBe(204);
    expect(SkillList.parse(await (await call(gateway.base, "GET", "/v1/skills", { token: owner.device_token })).json()).skills).toEqual([]);
  });
});
