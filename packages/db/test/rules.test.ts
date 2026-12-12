import { ruleLimits } from "@venom/contracts";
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

describe("her own rules, in her own words", () => {
  it("keeps them in the order she wrote them, only for her, and removes one when she asks", async () => {
    const device = await freshDevice();
    const stranger = await freshDevice();
    const email = await store.addOwnRule({ device, requestId: uuidv7(), words: "  Ask me before sending any email to my boss " });
    await store.addOwnRule({ device, requestId: uuidv7(), words: "Never delete anything in Documents without asking me" });

    expect((await store.ownRules(device.account_id)).map((rule) => rule.words)).toEqual(["Ask me before sending any email to my boss", "Never delete anything in Documents without asking me"]);
    expect(await store.ownRules(stranger.account_id)).toEqual([]);
    expect(await store.removeOwnRule({ device: stranger, requestId: uuidv7(), ruleId: email!.id })).toBe(false);
    expect(await store.removeOwnRule({ device, requestId: uuidv7(), ruleId: email!.id })).toBe(true);
    expect((await store.ownRules(device.account_id)).map((rule) => rule.words)).toEqual(["Never delete anything in Documents without asking me"]);
    const [logged] = await owner<{ total: number }[]>`select count(*)::int as total from audit_log where account_id = ${device.account_id} and action like 'rule.%'`;
    expect(logged?.total).toBe(3);
  });

  it(`keeps at most ${ruleLimits.rules} rules`, async () => {
    const device = await freshDevice();
    for (let number = 1; number <= ruleLimits.rules; number += 1) {
      expect(await store.addOwnRule({ device, requestId: uuidv7(), words: `Rule number ${number}` })).not.toBeNull();
    }
    expect(await store.addOwnRule({ device, requestId: uuidv7(), words: "One too many" })).toBeNull();
  });
});
