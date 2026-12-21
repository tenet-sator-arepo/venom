import type { SkillDraft, SkillSource } from "@venom/contracts";
import { connect } from "@venom/db";
import { createTestDatabase, insertAccountWithDevice, type TestDatabase } from "@venom/db/testing";
import type { Sql } from "postgres";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSkills, withSource, type Skills } from "../src/index.ts";
import { wordEmbedder, type WordEmbedder } from "../src/testing.ts";

let database: TestDatabase;
let owner: Sql;
let app: Sql;
let embedder: WordEmbedder;
let skills: Skills;
let accountId: string;

beforeAll(async () => {
  database = await createTestDatabase();
  owner = connect(database.migratorUrl, { max: 2 });
  app = connect(database.appUrl, { max: 5 });
});

afterAll(async () => {
  await Promise.all([owner.end(), app.end()]);
  await database.drop();
});

beforeEach(async () => {
  embedder = wordEmbedder();
  skills = createSkills({ sql: app, embedder });
  accountId = (await insertAccountWithDevice(owner)).accountId;
});

const pivot: SkillDraft = { name: "Make a pivot table in Excel", purpose: "Sum sales by region in an Excel sheet.", steps: ["Select the data", "Insert, PivotTable"], tricks: [] };
const video = (ref: string): SkillSource => ({ kind: "video", ref, title: "Pivot tables in 10 minutes" });

describe("skills VENOM keeps", () => {
  it("keeps a new skill with its source and finds it by meaning", async () => {
    const kept = await skills.keep(accountId, uuidv7(), pivot, video("https://youtu.be/pivot1"), null);
    expect(kept?.skill).toMatchObject({ name: "Make a pivot table in Excel", version: 1, sources: [video("https://youtu.be/pivot1")] });

    const near = await skills.near(accountId, "I need the sales summed by region in excel", uuidv7(), 3);
    expect(near.skills.map((skill) => skill.name)).toEqual(["Make a pivot table in Excel"]);
    expect((await skills.near(accountId, "bake a chocolate cake", uuidv7(), 3)).skills).toEqual([]);
  });

  it("grows one skill from a second video instead of keeping a copy", async () => {
    const first = await skills.keep(accountId, uuidv7(), pivot, video("https://youtu.be/pivot1"), null);
    const merged: SkillDraft = { ...pivot, steps: [...pivot.steps, "Drag Region to Rows"], tricks: ["Another source says: use Ctrl+T first"] };
    const grown = await skills.keep(accountId, uuidv7(), merged, video("https://youtu.be/pivot2"), first?.skill.id ?? null);

    expect(grown?.skill).toMatchObject({ id: first?.skill.id, version: 2, steps: merged.steps, tricks: merged.tricks });
    expect(grown?.skill.sources.map((source) => source.ref)).toEqual(["https://youtu.be/pivot1", "https://youtu.be/pivot2"]);
    expect((await skills.list(accountId)).skills).toHaveLength(1);
  });

  it("never grows or removes a skill of another account", async () => {
    const mine = await skills.keep(accountId, uuidv7(), pivot, video("https://youtu.be/pivot1"), null);
    const stranger = (await insertAccountWithDevice(owner)).accountId;

    expect(await skills.keep(stranger, uuidv7(), pivot, video("https://youtu.be/x"), mine?.skill.id ?? null)).toBeNull();
    expect(await skills.remove(stranger, mine?.skill.id ?? "")).toBe(false);
    expect(await skills.remove(accountId, mine?.skill.id ?? "")).toBe(true);
    expect((await skills.list(accountId)).skills).toEqual([]);
  });

  it("still finds a skill by its words while meanings are down", async () => {
    embedder.working = false;
    await skills.keep(accountId, uuidv7(), pivot, video("https://youtu.be/pivot1"), null);
    expect((await skills.near(accountId, "pivot table", uuidv7(), 3)).skills.map((skill) => skill.name)).toEqual(["Make a pivot table in Excel"]);
  });

  it("keeps one source per link, newest last, and at most twelve", () => {
    const many = Array.from({ length: 12 }, (_, index) => video(`https://youtu.be/v${index}`));
    const again = withSource(many, video("https://youtu.be/v3"));
    expect(again).toHaveLength(12);
    expect(again.at(-1)?.ref).toBe("https://youtu.be/v3");
    expect(withSource(many, video("https://youtu.be/new"))[0]?.ref).toBe("https://youtu.be/v1");
  });
});
