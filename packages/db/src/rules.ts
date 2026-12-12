import type { Sql, TransactionSql } from "postgres";
import { OwnRule, ruleLimits } from "@venom/contracts";
import type { DeviceRef } from "./store.ts";

export interface OwnRuleAdded {
  readonly device: DeviceRef;
  readonly requestId: string;
  readonly words: string;
}

export interface OwnRuleRemoved {
  readonly device: DeviceRef;
  readonly requestId: string;
  readonly ruleId: string;
}

export interface OwnRuleStore {
  ownRules(accountId: string): Promise<OwnRule[]>;
  addOwnRule(input: OwnRuleAdded): Promise<OwnRule | null>;
  removeOwnRule(input: OwnRuleRemoved): Promise<boolean>;
}

interface OwnRuleRow {
  id: string;
  words: string;
  created_at: Date;
}

function toRule({ id, words, created_at }: OwnRuleRow): OwnRule {
  return OwnRule.parse({ id, words, created_at: created_at.toISOString() });
}

async function audit(tx: TransactionSql, device: DeviceRef, requestId: string, action: string, ruleId: string): Promise<void> {
  await tx`
    insert into audit_log (account_id, device_id, request_id, actor, action, subject_id, detail)
    values (${device.account_id}, ${device.id}, ${requestId}, 'user', ${action}, ${ruleId}, ${tx.json({})})
  `;
}

export function ownRuleStore(sql: Sql): OwnRuleStore {
  return {
    async ownRules(accountId) {
      const rows = await sql<OwnRuleRow[]>`select id, words, created_at from own_rules where account_id = ${accountId} order by created_at, id`;
      return rows.map(toRule);
    },

    async addOwnRule({ device, requestId, words }) {
      return sql.begin(async (tx) => {
        await tx`select id from accounts where id = ${device.account_id} for update`;
        const [counted] = await tx<{ total: number }[]>`select count(*)::int as total from own_rules where account_id = ${device.account_id}`;
        if ((counted?.total ?? 0) >= ruleLimits.rules) {
          return null;
        }
        const [row] = await tx<OwnRuleRow[]>`
          insert into own_rules (account_id, words) values (${device.account_id}, ${words.trim()})
          returning id, words, created_at
        `;
        if (row === undefined) {
          throw new Error("Rule insert returned no row");
        }
        await audit(tx, device, requestId, "rule.added", row.id);
        return toRule(row);
      });
    },

    async removeOwnRule({ device, requestId, ruleId }) {
      return sql.begin(async (tx) => {
        const removed = await tx`delete from own_rules where id = ${ruleId} and account_id = ${device.account_id}`;
        if (removed.count === 0) {
          return false;
        }
        await audit(tx, device, requestId, "rule.removed", ruleId);
        return true;
      });
    },
  };
}
