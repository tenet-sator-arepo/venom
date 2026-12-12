import { advisorLimits } from "@venom/contracts";
import type { Sql } from "postgres";
import { v7 as uuidv7 } from "uuid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, createStore, type DeviceRef, type Store } from "../src/index.ts";
import { createTestDatabase, insertAccountWithDevice, type TestDatabase } from "../src/testing.ts";

let database: TestDatabase;
let owner: Sql;
let store: Store;

beforeAll(async () => {
  database = await createTestDatabase();
  owner = connect(database.migratorUrl, { max: 1 });
  store = createStore(database.appUrl);
});

afterAll(async () => {
  await store?.close();
  await owner?.end();
  await database?.drop();
});

async function freshDevice(): Promise<DeviceRef> {
  const account = await insertAccountWithDevice(owner);
  return { id: account.deviceId, account_id: account.accountId };
}

const claude = { name: "My Claude", kind: "app", where: "Claude", browser: null } as const;
const google = { name: "Google", kind: "site", where: "google.com", browser: "Chrome · Slasher" } as const;
const gpt = { name: "ChatGPT", kind: "site", where: "chatgpt.com", browser: "Edge" } as const;

describe("advisors she attaches herself", () => {
  it("keeps them in her order, moves one to any place, pauses one, and renumbers after a removal", async () => {
    const device = await freshDevice();
    const added = [];
    for (const advisor of [claude, google, gpt]) {
      added.push(await store.addAdvisor({ device, requestId: uuidv7(), advisor }));
    }
    const [first, second, third] = added;
    expect((await store.advisors(device.account_id)).map((advisor) => [advisor.name, advisor.place, advisor.on])).toEqual([["My Claude", 1, true], ["Google", 2, true], ["ChatGPT", 3, true]]);

    await store.changeAdvisor({ device, requestId: uuidv7(), advisorId: third!.id, place: 1 });
    await store.changeAdvisor({ device, requestId: uuidv7(), advisorId: second!.id, on: false });
    expect((await store.advisors(device.account_id)).map((advisor) => [advisor.name, advisor.place, advisor.on])).toEqual([["ChatGPT", 1, true], ["My Claude", 2, true], ["Google", 3, false]]);

    expect(await store.removeAdvisor({ device, requestId: uuidv7(), advisorId: first!.id })).toBe(true);
    expect((await store.advisors(device.account_id)).map((advisor) => [advisor.name, advisor.place])).toEqual([["ChatGPT", 1], ["Google", 2]]);
    expect((await store.advisors(device.account_id))[1]).toMatchObject({ where: "google.com", browser: "Chrome · Slasher", asked: 0, helped: 0 });
  });

  it("edits an advisor in place, counts each ask once and a help only up to the asks", async () => {
    const device = await freshDevice();
    const advisor = await store.addAdvisor({ device, requestId: uuidv7(), advisor: { ...claude, where: "called switch on desktop" } });
    const edited = await store.changeAdvisor({ device, requestId: uuidv7(), advisorId: advisor!.id, kind: "site", where: "claude.ai", browser: "Chrome, profile Slasher" });
    expect(edited).toMatchObject({ name: "My Claude", kind: "site", where: "claude.ai", browser: "Chrome, profile Slasher", place: 1 });
    expect(await store.changeAdvisor({ device, requestId: uuidv7(), advisorId: advisor!.id, kind: "app", where: "Claude" })).toMatchObject({ kind: "app", browser: null });

    await store.advisorsHelped(device.account_id, ["my claude"]);
    expect(await store.advisorAsked(device.account_id, "my claude")).toBe(true);
    expect(await store.advisorAsked(device.account_id, "Nobody")).toBe(false);
    await store.advisorsHelped(device.account_id, ["My Claude"]);
    await store.advisorsHelped(device.account_id, ["My Claude"]);
    expect((await store.advisors(device.account_id))[0]).toMatchObject({ asked: 1, helped: 1 });
  });

  it("never shows, changes or removes the advisors of another account", async () => {
    const mine = await freshDevice();
    const theirs = await freshDevice();
    const advisor = await store.addAdvisor({ device: mine, requestId: uuidv7(), advisor: claude });

    expect(await store.advisors(theirs.account_id)).toEqual([]);
    expect(await store.changeAdvisor({ device: theirs, requestId: uuidv7(), advisorId: advisor!.id, on: false })).toBeNull();
    expect(await store.removeAdvisor({ device: theirs, requestId: uuidv7(), advisorId: advisor!.id })).toBe(false);
    expect((await store.advisors(mine.account_id))[0]?.on).toBe(true);
  });

  it("stops at the advisor limit and refuses a website without its browser at the database itself", async () => {
    const device = await freshDevice();
    for (let index = 0; index < advisorLimits.advisors; index += 1) {
      await store.addAdvisor({ device, requestId: uuidv7(), advisor: { ...claude, name: `Helper ${index + 1}` } });
    }
    expect(await store.addAdvisor({ device, requestId: uuidv7(), advisor: claude })).toBeNull();
    await expect(owner`insert into advisors (account_id, name, kind, location, browser, place) values (${device.account_id}, 'Bad', 'site', 'x.com', null, 99)`).rejects.toThrow(/advisors_browser/);
  });
});
