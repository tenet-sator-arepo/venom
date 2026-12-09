import {
  defaultEngine,
  EngineId,
  EngineList,
  engines,
  EngineScores,
  PowerHistory,
  powerHistoryLimit,
  PowerStatus,
  powerUnitMicroUsd,
  publicEngine,
  rankScores,
  scoreLimits,
  typicalAnswersPerJob,
  type EngineSpec,
  type TokenUsage,
} from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import type { Sql } from "postgres";
import { refusePower } from "./errors.ts";

export interface PowerOptions {
  readonly sql: Sql;
  readonly freeDailyAnswers?: number;
}

export interface Charge {
  readonly device: DeviceRef;
  readonly requestId: string;
  readonly engine: EngineId;
  readonly model: string | null;
  readonly usage: TokenUsage;
  readonly taskId?: string | null;
}

export interface Grant {
  readonly email: string;
  readonly units: number;
  readonly note: string;
}

export interface Granted {
  readonly accountId: string;
  readonly status: PowerStatus;
}

export type Availability = ReadonlySet<EngineId>;

export interface Power {
  engines(accountId: string, available: Availability): Promise<EngineList>;
  choose(device: DeviceRef, requestId: string, engine: EngineId, available: Availability): Promise<PowerStatus>;
  status(accountId: string): Promise<PowerStatus>;
  admit(accountId: string, available: Availability): Promise<EngineId>;
  charge(charge: Charge): Promise<PowerStatus>;
  grant(grant: Grant): Promise<Granted>;
  history(accountId: string): Promise<PowerHistory>;
  scores(accountId: string, engine: EngineId): Promise<EngineScores>;
  add(device: DeviceRef, requestId: string, units: number): Promise<PowerStatus>;
  name(email: string): Promise<string>;
}

export const defaultFreeDailyAnswers = 30;

const recentAnswersForAverage = 20;

const recentJobsForAverage = 10;

export const ownerNote = "Added by the owner";

interface LedgerRow {
  balance: string;
  free_used: string;
  spent_today: string;
  resets_at: Date;
  average: string | null;
  per_job: string | null;
  owner: boolean;
}

interface ScoreRow {
  model: string;
  jobs: string;
  finished: string;
  moves: string;
  seconds: string;
  cost: string;
}

interface SpendRow {
  kind: "job" | "chat" | "grant";
  title: string;
  engine: string | null;
  answers: string;
  units: string;
  at: Date;
}

interface SpentRow {
  today: string;
  week: string;
}

export function spec(engine: EngineId): EngineSpec {
  return engines[engine];
}

export function unitsFor(engine: EngineSpec, usage: TokenUsage): number {
  if (engine.class === "free") {
    return 0;
  }
  return Math.ceil(usage.cost_micro_usd / powerUnitMicroUsd);
}

export function createPower({ sql, freeDailyAnswers = defaultFreeDailyAnswers }: PowerOptions): Power {
  async function current(accountId: string): Promise<EngineId> {
    const [row] = await sql<{ engine: string }[]>`select engine from engine_choices where account_id = ${accountId}`;
    const parsed = EngineId.safeParse(row?.engine);
    return parsed.success ? parsed.data : defaultEngine;
  }

  async function status(accountId: string): Promise<PowerStatus> {
    const engine = spec(await current(accountId));
    const [row] = await sql<LedgerRow[]>`
      with day as (
        select date_trunc('day', clock_timestamp() at time zone 'UTC') at time zone 'UTC' as starts
      )
      select
        coalesce(sum(ledger.units), 0) as balance,
        count(*) filter (
          where ledger.kind = 'answer' and ledger.engine_class = 'free' and ledger.occurred_at >= day.starts
        ) as free_used,
        coalesce(-sum(ledger.units) filter (where ledger.kind = 'answer' and ledger.occurred_at >= day.starts), 0) as spent_today,
        (select starts from day) + interval '1 day' as resets_at,
        (
          select avg(-recent.units)
          from (
            select units from power_ledger
            where account_id = ${accountId} and kind = 'answer' and engine = ${engine.id} and units < 0
            order by occurred_at desc
            limit ${recentAnswersForAverage}
          ) recent
        ) as average,
        (
          select avg(job.spent)
          from (
            select -sum(units) as spent, max(occurred_at) as last
            from power_ledger
            where account_id = ${accountId} and kind = 'answer' and engine = ${engine.id} and task_id is not null
            group by task_id
            having sum(units) < 0
            order by last desc
            limit ${recentJobsForAverage}
          ) job
        ) as per_job,
        exists (select 1 from power_owners where account_id = ${accountId}) as owner
      from day
      left join power_ledger ledger on ledger.account_id = ${accountId}
      group by day.starts
    `;
    if (row === undefined) {
      throw new Error("Power status query returned no row");
    }

    const balance = Number(row.balance);
    const freeUsed = Number(row.free_used);
    const free = engine.class === "free";
    const perAnswer = Math.max(1, row.average === null ? engine.typical_power : Math.ceil(Number(row.average)));
    const perJob = free ? 0 : Math.max(1, row.per_job === null ? engine.typical_power * typicalAnswersPerJob : Math.ceil(Number(row.per_job)));

    return PowerStatus.parse({
      engine: engine.id,
      engine_class: engine.class,
      balance,
      free_daily_answers: freeDailyAnswers,
      free_used_today: freeUsed,
      free_resets_at: row.resets_at.toISOString(),
      answers_left: free ? Math.max(0, freeDailyAnswers - freeUsed) : Math.max(0, Math.floor(balance / perAnswer)),
      answers_left_exact: free,
      per_job: perJob,
      jobs_left: free ? Math.floor(Math.max(0, freeDailyAnswers - freeUsed) / typicalAnswersPerJob) : Math.max(0, Math.floor(balance / perJob)),
      spent_today: Math.max(0, Number(row.spent_today)),
      owner: row.owner,
    });
  }

  async function account(email: string): Promise<string> {
    const [found] = await sql<{ id: string }[]>`select id from accounts where lower(email) = lower(${email})`;
    if (found === undefined) {
      throw refusePower.unknownEmail();
    }
    return found.id;
  }

  return {
    async engines(accountId, available) {
      return EngineList.parse({
        engines: Object.values(engines)
          .filter((engine) => available.has(engine.id))
          .map(publicEngine),
        current: await current(accountId),
      });
    },

    async choose(device, requestId, engine, available) {
      if (!available.has(engine)) {
        throw refusePower.engineResting(spec(engine));
      }
      await sql.begin(async (tx) => {
        await tx`
          insert into engine_choices (account_id, engine) values (${device.account_id}, ${engine})
          on conflict (account_id) do update set engine = excluded.engine, chosen_at = clock_timestamp()
        `;
        await tx`
          insert into audit_log (account_id, device_id, request_id, actor, action, detail)
          values (${device.account_id}, ${device.id}, ${requestId}, 'user', 'engine.chosen', ${tx.json({ engine })})
        `;
      });
      return status(device.account_id);
    },

    status,

    async admit(accountId, available) {
      const now = await status(accountId);
      const engine = spec(now.engine);
      if (!available.has(engine.id)) {
        throw refusePower.engineResting(engine);
      }
      if (engine.class === "free" && now.free_used_today >= now.free_daily_answers) {
        throw refusePower.freeUsedUp(engine, now.free_daily_answers);
      }
      if (engine.class !== "free" && now.balance <= 0) {
        throw refusePower.noPower(engine);
      }
      return engine.id;
    },

    async charge({ device, requestId, engine, model, usage, taskId = null }) {
      const used = spec(engine);
      await sql`
        insert into power_ledger (
          account_id, kind, units, engine, engine_class, request_id, model, input_tokens, output_tokens, cost_micro_usd, task_id
        )
        values (
          ${device.account_id}, 'answer', ${-unitsFor(used, usage)}, ${used.id}, ${used.class}, ${requestId}, ${model},
          ${usage.input_tokens}, ${usage.output_tokens}, ${usage.cost_micro_usd}, ${taskId}
        )
        on conflict (request_id) do nothing
      `;
      return status(device.account_id);
    },

    async grant({ email, units, note }) {
      if (!Number.isSafeInteger(units) || units <= 0) {
        throw new RangeError("Power to grant must be a whole number above zero.");
      }
      const accountId = await account(email);
      await sql.begin(async (tx) => {
        await tx`insert into power_ledger (account_id, kind, units, note) values (${accountId}, 'grant', ${units}, ${note})`;
        await tx`
          insert into audit_log (account_id, actor, action, detail)
          values (${accountId}, 'system', 'power.granted', ${tx.json({ units, note })})
        `;
      });
      return { accountId, status: await status(accountId) };
    },

    async history(accountId) {
      const [spent] = await sql<SpentRow[]>`
        select
          coalesce(-sum(units) filter (where occurred_at >= date_trunc('day', clock_timestamp() at time zone 'UTC') at time zone 'UTC'), 0) as today,
          coalesce(-sum(units) filter (where occurred_at >= clock_timestamp() - interval '7 days'), 0) as week
        from power_ledger
        where account_id = ${accountId} and kind = 'answer'
      `;
      const rows = await sql<SpendRow[]>`
        select kind, title, engine, answers, units, at from (
          select 'job' as kind, left(coalesce(tasks.title, tasks.request_text), 200) as title,
            (array_agg(ledger.engine order by ledger.occurred_at desc))[1] as engine,
            count(*) as answers, sum(ledger.units) as units, max(ledger.occurred_at) as at
          from power_ledger ledger
          join tasks on tasks.id = ledger.task_id
          where ledger.account_id = ${accountId} and ledger.kind = 'answer'
          group by tasks.id
          union all
          select 'chat', 'Chat', (array_agg(engine order by occurred_at desc))[1], count(*), sum(units), max(occurred_at)
          from power_ledger
          where account_id = ${accountId} and kind = 'answer' and task_id is null
          group by date_trunc('day', occurred_at at time zone 'UTC')
          union all
          select 'grant', note, null, 0, units, occurred_at
          from power_ledger
          where account_id = ${accountId} and kind = 'grant'
        ) items
        order by at desc
        limit ${powerHistoryLimit}
      `;
      return PowerHistory.parse({
        spent_today: Math.max(0, Number(spent?.today ?? 0)),
        spent_week: Math.max(0, Number(spent?.week ?? 0)),
        items: rows.map((row) => ({ kind: row.kind, title: row.title, engine: row.engine, answers: Number(row.answers), units: Number(row.units), at: row.at.toISOString() })),
      });
    },

    async scores(accountId, engine) {
      const rows = await sql<ScoreRow[]>`
        with used as (
          select task_id, model, count(*) as answers, min(occurred_at) as first
          from power_ledger
          where account_id = ${accountId} and engine = ${engine} and kind = 'answer' and task_id is not null and model is not null
            and occurred_at >= clock_timestamp() - make_interval(days => ${scoreLimits.days})
          group by task_id, model
        ),
        led as (
          select distinct on (task_id) task_id, model from used order by task_id, answers desc, first
        )
        select led.model,
          count(*) as jobs,
          count(*) filter (where tasks.status = 'completed') as finished,
          avg((select count(*) from moves where moves.task_id = tasks.id and moves.status = 'done')) as moves,
          avg(extract(epoch from tasks.updated_at - tasks.created_at)) as seconds,
          avg((select coalesce(sum(spent.cost_micro_usd), 0) from power_ledger spent where spent.account_id = ${accountId} and spent.task_id = tasks.id)) as cost
        from led
        join tasks on tasks.id = led.task_id
        where tasks.kind = 'goal' and tasks.status in ('completed', 'failed')
        group by led.model
      `;
      const scores = rows.map((row) => ({
        model: row.model,
        jobs: Number(row.jobs),
        finished: Number(row.finished),
        moves: Math.round(Number(row.moves) * 10) / 10,
        seconds: Math.round(Number(row.seconds)),
        cost_micro_usd: Math.round(Number(row.cost)),
      }));
      return EngineScores.parse({ engine, models: rankScores(engines[engine].models, scores), needed: scoreLimits.needed, days: scoreLimits.days });
    },

    async add(device, requestId, units) {
      await sql.begin(async (tx) => {
        const [owner] = await tx<{ account_id: string }[]>`select account_id from power_owners where account_id = ${device.account_id}`;
        if (owner === undefined) {
          throw refusePower.notOwner();
        }
        await tx`insert into power_ledger (account_id, kind, units, note) values (${device.account_id}, 'grant', ${units}, ${ownerNote})`;
        await tx`
          insert into audit_log (account_id, device_id, request_id, actor, action, detail)
          values (${device.account_id}, ${device.id}, ${requestId}, 'user', 'power.added', ${tx.json({ units })})
        `;
      });
      return status(device.account_id);
    },

    async name(email) {
      const accountId = await account(email);
      await sql`insert into power_owners (account_id) values (${accountId}) on conflict (account_id) do nothing`;
      return accountId;
    },
  };
}
