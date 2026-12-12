import type { Sql, TransactionSql } from "postgres";
import { Advisor, type AdvisorAdd, type AdvisorKind, advisorLimits } from "@venom/contracts";
import type { DeviceRef } from "./store.ts";

export interface AdvisorAdded {
  readonly device: DeviceRef;
  readonly requestId: string;
  readonly advisor: AdvisorAdd;
}

export interface AdvisorChanged {
  readonly device: DeviceRef;
  readonly requestId: string;
  readonly advisorId: string;
  readonly on?: boolean | undefined;
  readonly place?: number | undefined;
  readonly name?: string | undefined;
  readonly kind?: AdvisorKind | undefined;
  readonly where?: string | undefined;
  readonly browser?: string | null | undefined;
}

export interface AdvisorRemoved {
  readonly device: DeviceRef;
  readonly requestId: string;
  readonly advisorId: string;
}

export interface AdvisorStore {
  advisors(accountId: string): Promise<Advisor[]>;
  addAdvisor(input: AdvisorAdded): Promise<Advisor | null>;
  changeAdvisor(input: AdvisorChanged): Promise<Advisor | null>;
  removeAdvisor(input: AdvisorRemoved): Promise<boolean>;
  advisorAsked(accountId: string, name: string): Promise<boolean>;
  advisorsHelped(accountId: string, names: readonly string[]): Promise<void>;
}

interface AdvisorRow {
  id: string;
  name: string;
  kind: string;
  location: string;
  browser: string | null;
  used: boolean;
  place: number;
  asked: number;
  helped: number;
  created_at: Date;
}

const columns = ["id", "name", "kind", "location", "browser", "used", "place", "asked", "helped", "created_at"];

function toAdvisor({ id, name, kind, location, browser, used, place, asked, helped, created_at }: AdvisorRow): Advisor {
  return Advisor.parse({ id, name, kind, where: location, browser, on: used, place, asked, helped, created_at: created_at.toISOString() });
}

async function ordered(tx: TransactionSql, accountId: string): Promise<AdvisorRow[]> {
  return tx<AdvisorRow[]>`select ${tx(columns)} from advisors where account_id = ${accountId} order by place, created_at for update`;
}

async function renumber(tx: TransactionSql, accountId: string, ids: readonly string[]): Promise<void> {
  for (const [index, id] of ids.entries()) {
    await tx`update advisors set place = ${index + 1} where id = ${id} and account_id = ${accountId} and place <> ${index + 1}`;
  }
}

async function audit(tx: TransactionSql, device: DeviceRef, requestId: string, action: string, advisorId: string, detail: Record<string, unknown> = {}): Promise<void> {
  await tx`
    insert into audit_log (account_id, device_id, request_id, actor, action, subject_id, detail)
    values (${device.account_id}, ${device.id}, ${requestId}, 'user', ${action}, ${advisorId}, ${tx.json(detail as never)})
  `;
}

export function advisorStore(sql: Sql): AdvisorStore {
  return {
    async advisors(accountId) {
      const rows = await sql<AdvisorRow[]>`select ${sql(columns)} from advisors where account_id = ${accountId} order by place, created_at`;
      return rows.map(toAdvisor);
    },

    async addAdvisor({ device, requestId, advisor }) {
      return sql.begin(async (tx) => {
        const all = await ordered(tx, device.account_id);
        if (all.length >= advisorLimits.advisors) {
          return null;
        }
        const [row] = await tx<AdvisorRow[]>`
          insert into advisors (account_id, name, kind, location, browser, place)
          values (${device.account_id}, ${advisor.name}, ${advisor.kind}, ${advisor.where}, ${advisor.browser}, ${all.length + 1})
          returning ${tx(columns)}
        `;
        if (row === undefined) {
          throw new Error("Advisor insert returned no row");
        }
        await audit(tx, device, requestId, "advisor.added", row.id, { kind: row.kind });
        return toAdvisor(row);
      });
    },

    async changeAdvisor({ device, requestId, advisorId, on, place, name, kind, where, browser }) {
      return sql.begin(async (tx) => {
        const all = await ordered(tx, device.account_id);
        const found = all.find((row) => row.id === advisorId);
        if (found === undefined) {
          return null;
        }
        if (on !== undefined && on !== found.used) {
          await tx`update advisors set used = ${on} where id = ${advisorId} and account_id = ${device.account_id}`;
        }
        if (name !== undefined || kind !== undefined || where !== undefined || browser !== undefined) {
          const nextKind = kind ?? found.kind;
          const nextBrowser = nextKind === "app" ? null : browser === undefined ? found.browser : browser;
          await tx`
            update advisors set name = ${name ?? found.name}, kind = ${nextKind}, location = ${where ?? found.location}, browser = ${nextBrowser}
            where id = ${advisorId} and account_id = ${device.account_id}
          `;
        }
        if (place !== undefined) {
          const rest = all.filter((row) => row.id !== advisorId).map((row) => row.id);
          const at = Math.min(Math.max(place, 1), all.length) - 1;
          await renumber(tx, device.account_id, [...rest.slice(0, at), advisorId, ...rest.slice(at)]);
        }
        await audit(tx, device, requestId, "advisor.changed", advisorId, { ...(on === undefined ? {} : { on }), ...(place === undefined ? {} : { place }), ...(name === undefined && kind === undefined && where === undefined && browser === undefined ? {} : { edited: true }) });
        const [row] = await tx<AdvisorRow[]>`select ${tx(columns)} from advisors where id = ${advisorId}`;
        return row === undefined ? null : toAdvisor(row);
      });
    },

    async advisorAsked(accountId, name) {
      const counted = await sql`
        update advisors set asked = asked + 1
        where id = (select id from advisors where account_id = ${accountId} and lower(name) = lower(${name}) order by place limit 1)
      `;
      return counted.count > 0;
    },

    async advisorsHelped(accountId, names) {
      if (names.length === 0) {
        return;
      }
      await sql`
        update advisors set helped = least(helped + 1, asked)
        where account_id = ${accountId} and lower(name) in ${sql(names.map((name) => name.toLowerCase()))}
      `;
    },

    async removeAdvisor({ device, requestId, advisorId }) {
      return sql.begin(async (tx) => {
        const removed = await tx`delete from advisors where id = ${advisorId} and account_id = ${device.account_id}`;
        if (removed.count === 0) {
          return false;
        }
        await renumber(tx, device.account_id, (await ordered(tx, device.account_id)).map((row) => row.id));
        await audit(tx, device, requestId, "advisor.removed", advisorId);
        return true;
      });
    },
  };
}
