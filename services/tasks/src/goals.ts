import { ChecklistStep, EarlierGoal, GoalQuestion, Lesson, lessonLimits, PastMove, RecentJob, recentLimits, ScreenMove, screenLimits, TaskMove, unfinishedLimit, type ConfirmDecision, type Effect, type MoveOutcome, type MoveStatus, type MoveTarget, type Task } from "@venom/contracts";
import type { DeviceRef } from "@venom/db";
import type { Sql } from "postgres";
import { refuseTasks } from "./errors.ts";
import { openTaskStatuses } from "./machine.ts";
import { audit, holdActiveSlot, loadTasks, settle, taskColumns, taskRow, type Actor, type Db, type TaskRow } from "./tasks.ts";

export type Verdict = "go" | "ask" | "refuse";

export interface Proposal {
  readonly intent: string;
  readonly seen: string;
  readonly move: ScreenMove;
  readonly effects: readonly Effect[];
  readonly verdict: Verdict;
  readonly detail: string | null;
  readonly target?: MoveTarget | null;
}

export interface MoveChange {
  readonly move: TaskMove;
  readonly task: Task;
}

export interface OpenGoal {
  readonly task: Task;
  readonly asking: TaskMove | null;
  readonly said: string | null;
}

export type GoalEnd = "completed" | "failed" | "cancelled";

export interface Resumable {
  readonly id: string;
  readonly goal: string;
  readonly title: string | null;
}

export interface Carried {
  readonly goal: string;
  readonly title: string | null;
  readonly checklist: ChecklistStep[];
  readonly moves: PastMove[];
  readonly said: string[];
}

export interface Goals {
  begin(device: DeviceRef, targetId: string, goal: string, requestId: string, direct?: boolean, spoken?: boolean, job?: boolean): Promise<Task>;
  open(accountId: string): Promise<OpenGoal | null>;
  state(accountId: string, taskId: string): Promise<Task | null>;
  move(accountId: string, moveId: string): Promise<TaskMove | null>;
  list(accountId: string, taskId: string): Promise<TaskMove[] | null>;
  history(accountId: string, taskId: string): Promise<PastMove[]>;
  earlier(accountId: string, taskId: string): Promise<EarlierGoal | null>;
  unfinished(accountId: string, taskId: string): Promise<EarlierGoal[]>;
  recent(accountId: string, taskId: string): Promise<RecentJob[]>;
  lessons(accountId: string, taskId: string): Promise<Lesson[]>;
  learn(accountId: string, taskId: string, way: string | null, failed: readonly string[]): Promise<boolean>;
  resumable(accountId: string): Promise<Resumable[]>;
  carried(accountId: string, taskId: string): Promise<Carried | null>;
  propose(accountId: string, taskId: string, proposal: Proposal, requestId: string): Promise<MoveChange | null>;
  answer(device: DeviceRef, taskId: string, moveId: string, decision: ConfirmDecision, requestId: string): Promise<MoveChange>;
  finish(accountId: string, moveId: string, outcome: MoveOutcome, detail: string, requestId: string): Promise<MoveChange | null>;
  note(accountId: string, moveId: string, words: string): Promise<MoveChange | null>;
  hold(accountId: string, taskId: string, requestId: string): Promise<Task | null>;
  track(accountId: string, taskId: string, checklist: readonly ChecklistStep[], title: string | null): Promise<Task | null>;
  byHeart(accountId: string, taskId: string): Promise<Task | null>;
  ask(accountId: string, taskId: string, question: GoalQuestion | null): Promise<Task | null>;
  carryOn(accountId: string, taskId: string, requestId: string): Promise<Task | null>;
  end(accountId: string, taskId: string, status: GoalEnd, result: string, requestId: string, brief?: string | null): Promise<Task | null>;
}

interface MoveRow {
  readonly id: string;
  readonly task_id: string;
  readonly number: number;
  readonly intent: string;
  readonly seen: string;
  readonly move: Record<string, unknown>;
  readonly effects: Effect[];
  readonly status: MoveStatus;
  readonly detail: string | null;
  readonly created_at: Date;
  readonly finished_at: Date | null;
}

const moveColumns = "id, task_id, number, intent, seen, move, effects, status, detail, created_at, finished_at";

const resultLimit = 600;
const titleLimit = 60;
const briefLimit = 70;

const earlierMinutes = 15;

const recentMinutes = 45;

const unfinishedHours = 24;

const endedWords: Record<string, string> = {
  completed: "It finished.",
  failed: "It did not work.",
  cancelled: "It was cancelled.",
  stopped: "The user stopped it.",
};

interface EndedRow {
  readonly request_text: string;
  readonly status: string;
  readonly result: string | null;
  readonly title: string | null;
}

function endedGoal(row: EndedRow): EarlierGoal {
  return EarlierGoal.parse({ goal: row.request_text, result: clip(row.result ?? endedWords[row.status] ?? "It ended.", resultLimit), title: row.title });
}

function toMove(row: MoveRow): TaskMove {
  return TaskMove.parse({
    id: row.id,
    task_id: row.task_id,
    number: row.number,
    intent: row.intent,
    seen: row.seen,
    move: ScreenMove.parse(row.move),
    effects: row.effects,
    status: row.status,
    detail: row.detail,
    created_at: row.created_at.toISOString(),
    finished_at: row.finished_at?.toISOString() ?? null,
  });
}

function clip(text: string, limit: number): string {
  const clean = text.trim();
  return clean.length <= limit ? clean : `${clean.slice(0, limit - 1)}…`;
}

async function loaded(db: Db, accountId: string, taskId: string): Promise<Task> {
  const task = await settle(db, accountId, taskId);
  if (task === null) {
    throw refuseTasks.taskNotFound();
  }
  return task;
}

async function moveRow(db: Db, accountId: string, moveId: string, lock = false): Promise<MoveRow | null> {
  const [row] = await db.unsafe<MoveRow[]>(`select ${moveColumns} from moves where id = $1 and account_id = $2${lock ? " for update" : ""}`, [moveId, accountId]);
  return row ?? null;
}

export function createGoals({ sql }: { readonly sql: Sql }): Goals {
  const system = (accountId: string): Actor => ({ account_id: accountId, id: null });

  async function change(db: Db, accountId: string, row: MoveRow): Promise<MoveChange> {
    return { move: toMove(row), task: await loaded(db, accountId, row.task_id) };
  }

  return {
    async begin(device, targetId, goal, requestId, direct = false, spoken = false, job = false) {
      return sql.begin(async (tx) => {
        await holdActiveSlot(tx, device.account_id);
        const [task] = await tx.unsafe<TaskRow[]>(
          `insert into tasks (account_id, origin_device_id, target_device_id, request_text, kind, status, direct, spoken, job)
           values ($1, $2, $3, $4, 'goal', 'running', $5, $6, $7)
           returning ${taskColumns}`,
          [device.account_id, device.id, targetId, goal, direct, spoken, job],
        );
        if (task === undefined) {
          throw new Error("Task insert returned no row");
        }
        await audit(tx, device, requestId, "user", "goal.started", task.id, { target: targetId });
        const [created] = await loadTasks(tx, [task]);
        if (created === undefined) {
          throw new Error("Task vanished after insert");
        }
        return created;
      });
    },

    async open(accountId) {
      const [row] = await sql.unsafe<TaskRow[]>(
        `select ${taskColumns} from tasks
         where account_id = $1 and kind = 'goal' and status = any($2::text[])
         order by created_at desc, id desc limit 1`,
        [accountId, [...openTaskStatuses]],
      );
      if (row === undefined) {
        return null;
      }
      const [task] = await loadTasks(sql, [row]);
      const [[asking], [said]] = await Promise.all([
        sql.unsafe<MoveRow[]>(`select ${moveColumns} from moves where task_id = $1 and status = 'asking' order by number desc limit 1`, [row.id]),
        sql.unsafe<{ text: string }[]>(`select text from messages where task_id = $1 and speaker = 'venom' order by created_at desc, id desc limit 1`, [row.id]),
      ]);
      return task === undefined ? null : { task, asking: asking === undefined ? null : toMove(asking), said: said?.text ?? null };
    },

    async state(accountId, taskId) {
      const row = await taskRow(sql, accountId, taskId);
      return row === null ? null : ((await loadTasks(sql, [row]))[0] ?? null);
    },

    async move(accountId, moveId) {
      const row = await moveRow(sql, accountId, moveId);
      return row === null ? null : toMove(row);
    },

    async list(accountId, taskId) {
      const task = await taskRow(sql, accountId, taskId);
      if (task === null) {
        return null;
      }
      const rows = await sql.unsafe<MoveRow[]>(
        `select ${moveColumns} from (
           select * from moves where task_id = $1 and account_id = $2 order by number desc limit $3
         ) recent order by number`,
        [taskId, accountId, screenLimits.moves],
      );
      return rows.map(toMove);
    },

    async history(accountId, taskId) {
      const rows = await sql.unsafe<MoveRow[]>(
        `select ${moveColumns} from (
           select * from moves
           where task_id = $1 and account_id = $2 and status not in ('asking', 'running')
           order by number desc limit $3
         ) recent order by number`,
        [taskId, accountId, screenLimits.moves],
      );
      return rows.map((row) => {
        const move = toMove(row);
        return PastMove.parse({
          intent: move.intent,
          move: move.move,
          outcome: move.status,
          detail: move.detail ?? "No detail was given.",
          seen: move.seen,
        });
      });
    },

    async earlier(accountId, taskId) {
      const [row] = await sql<EndedRow[]>`
        select request_text, status, result, title from tasks
        where account_id = ${accountId} and kind = 'goal' and id <> ${taskId}
          and status in ('completed', 'failed', 'cancelled', 'stopped')
          and updated_at > clock_timestamp() - make_interval(mins => ${earlierMinutes})
        order by updated_at desc, id desc
        limit 1
      `;
      return row === undefined ? null : endedGoal(row);
    },

    async unfinished(accountId, taskId) {
      const rows = await sql<EndedRow[]>`
        select request_text, status, result, title from tasks
        where account_id = ${accountId} and kind = 'goal' and id <> ${taskId}
          and status in ('failed', 'cancelled', 'stopped')
          and updated_at > clock_timestamp() - make_interval(hours => ${unfinishedHours})
        order by updated_at desc, id desc
        limit ${unfinishedLimit}
      `;
      return rows.map(endedGoal);
    },

    async recent(accountId, taskId) {
      const rows = await sql<(EndedRow & { did: string[] })[]>`
        select request_text, status, result, title, array(
          select intent from (
            select intent, number from moves
            where task_id = tasks.id and status = 'done'
            order by number desc limit ${recentLimits.did}
          ) made order by number
        ) as did from tasks
        where account_id = ${accountId} and kind = 'goal' and id <> ${taskId}
          and status in ('completed', 'failed', 'cancelled', 'stopped')
          and updated_at > clock_timestamp() - make_interval(mins => ${recentMinutes})
        order by updated_at desc, id desc
        limit ${recentLimits.jobs}
      `;
      return rows.reverse().map((row) => RecentJob.parse({ goal: row.request_text, result: clip(row.result ?? endedWords[row.status] ?? "It ended.", recentLimits.result), did: row.did }));
    },

    async lessons(accountId, taskId) {
      const rows = await sql<{ request_text: string; status: string; lesson: { way?: unknown; failed?: unknown } }[]>`
        select request_text, status, lesson from tasks
        where account_id = ${accountId} and kind = 'goal' and id <> ${taskId} and lesson is not null
          and status in ('completed', 'failed', 'cancelled', 'stopped')
        order by updated_at desc, id desc
        limit ${lessonLimits.lessons}
      `;
      return rows.flatMap((row) => {
        const parsed = Lesson.safeParse({ goal: row.request_text, worked: row.status === "completed", way: row.lesson.way ?? null, failed: row.lesson.failed ?? [] });
        return parsed.success ? [parsed.data] : [];
      });
    },

    async learn(accountId, taskId, way, failed) {
      if (way === null && failed.length === 0) {
        return false;
      }
      const lesson = { way, failed: [...new Set(failed)].slice(-lessonLimits.failed) };
      const learned = await sql`
        update tasks set lesson = ${sql.json(lesson)}
        where id = ${taskId} and account_id = ${accountId} and kind = 'goal'
      `;
      return learned.count > 0;
    },

    async resumable(accountId) {
      const rows = await sql<{ id: string; request_text: string; title: string | null }[]>`
        select id, request_text, title from tasks
        where account_id = ${accountId} and kind = 'goal'
          and status in ('failed', 'cancelled', 'stopped')
          and updated_at > clock_timestamp() - make_interval(hours => ${unfinishedHours})
        order by updated_at desc, id desc
        limit ${unfinishedLimit}
      `;
      return rows.map((row) => ({ id: row.id, goal: row.request_text, title: row.title }));
    },

    async carried(accountId, taskId) {
      const [task] = await sql<{ request_text: string; title: string | null; checklist: unknown; created_at: Date; updated_at: Date }[]>`
        select request_text, title, checklist, created_at, updated_at from tasks
        where id = ${taskId} and account_id = ${accountId} and kind = 'goal'
      `;
      if (task === undefined) {
        return null;
      }
      const [moves, said] = await Promise.all([
        this.history(accountId, taskId),
        sql<{ text: string }[]>`
          select text from (
            select text, created_at, id from messages
            where account_id = ${accountId} and speaker = 'user' and created_at > ${task.created_at} and created_at <= ${task.updated_at}
              and not exists (
                select 1 from tasks other
                where other.account_id = ${accountId} and other.kind = 'goal' and other.id <> ${taskId}
                  and other.request_text = messages.text and other.created_at between messages.created_at and messages.created_at + interval '5 minutes'
              )
            order by created_at desc, id desc limit ${screenLimits.guidance}
          ) recent order by created_at, id
        `,
      ]);
      return { goal: task.request_text, title: task.title, checklist: ChecklistStep.array().parse(task.checklist ?? []), moves, said: said.map((row) => row.text) };
    },

    async propose(accountId, taskId, { intent, seen, move, effects, verdict, detail, target = null }, requestId) {
      return sql.begin(async (tx) => {
        const task = await taskRow(tx, accountId, taskId, true);
        if (task === null || task.kind !== "goal" || task.status !== "running") {
          return null;
        }
        const status: MoveStatus = verdict === "go" ? "running" : verdict === "ask" ? "asking" : "refused";
        const [row] = await tx.unsafe<MoveRow[]>(
          `insert into moves (task_id, account_id, number, intent, seen, move, effects, status, detail, target, asked_at, started_at, finished_at)
           values (
             $1, $2, (select coalesce(max(number), 0) + 1 from moves where task_id = $1), $3, $4, $5::jsonb, $6::text[], $7, $8, $9::jsonb,
             case when $7 = 'asking' then clock_timestamp() end,
             case when $7 = 'running' then clock_timestamp() end,
             case when $7 = 'refused' then clock_timestamp() end
           )
           returning ${moveColumns}`,
          [taskId, accountId, clip(intent, screenLimits.intent), clip(seen, screenLimits.seen), sql.json(move), [...effects], status, detail === null ? null : clip(detail, screenLimits.detail), target === null ? null : sql.json(target)],
        );
        if (row === undefined) {
          throw new Error("Move insert returned no row");
        }
        if (status === "asking") {
          await tx`update tasks set status = 'awaiting_confirmation', updated_at = clock_timestamp() where id = ${taskId}`;
          await audit(tx, system(accountId), requestId, "system", "confirmation.asked", row.id, { move: row.number });
        } else {
          await audit(tx, system(accountId), requestId, "venom", status === "running" ? "move.started" : "move.refused", row.id, { move: row.number, action: move.name });
        }
        return change(tx, accountId, row);
      });
    },

    async answer(device, taskId, moveId, decision, requestId) {
      return sql.begin(async (tx) => {
        const task = await taskRow(tx, device.account_id, taskId, true);
        const row = await moveRow(tx, device.account_id, moveId, true);
        if (task === null || row === null || row.task_id !== taskId) {
          throw refuseTasks.moveNotFound();
        }
        if (row.status !== "asking" || task.status !== "awaiting_confirmation") {
          throw refuseTasks.noLongerWaiting();
        }
        const approved = decision === "approve";
        const [answered] = await tx.unsafe<MoveRow[]>(
          `update moves
           set status = $2, answered_at = clock_timestamp(), answered_by = $3,
               started_at = case when $2 = 'running' then clock_timestamp() end,
               finished_at = case when $2 = 'declined' then clock_timestamp() end,
               detail = case when $2 = 'declined' then 'You said no, so this move never ran.' end
           where id = $1
           returning ${moveColumns}`,
          [moveId, approved ? "running" : "declined", device.id],
        );
        if (answered === undefined) {
          throw refuseTasks.moveNotFound();
        }
        await tx.unsafe(
          `update tasks set status = $2, result = $3, updated_at = clock_timestamp() where id = $1`,
          [taskId, approved ? "running" : "cancelled", approved ? null : "Cancelled because you said no to a move."],
        );
        await audit(tx, device, requestId, "user", "confirmation.answered", moveId, { decision, move: row.number });
        return change(tx, device.account_id, answered);
      });
    },

    async finish(accountId, moveId, outcome, detail, requestId) {
      return sql.begin(async (tx) => {
        const [row] = await tx.unsafe<MoveRow[]>(
          `update moves set status = $3, detail = $4, finished_at = clock_timestamp()
           where id = $1 and account_id = $2 and status = 'running'
           returning ${moveColumns}`,
          [moveId, accountId, outcome, clip(detail, screenLimits.detail)],
        );
        if (row === undefined) {
          return null;
        }
        await audit(tx, system(accountId), requestId, "venom", "move.finished", moveId, { move: row.number, outcome });
        return change(tx, accountId, row);
      });
    },

    async note(accountId, moveId, words) {
      return sql.begin(async (tx) => {
        const [row] = await tx.unsafe<MoveRow[]>(
          `update moves set detail = left(concat_ws(' ', detail, $3::text), $4)
           where id = $1 and account_id = $2 and status = 'done'
           returning ${moveColumns}`,
          [moveId, accountId, words, screenLimits.detail],
        );
        return row === undefined ? null : change(tx, accountId, row);
      });
    },

    async hold(accountId, taskId, requestId) {
      return sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          update tasks set status = 'awaiting_confirmation', updated_at = clock_timestamp()
          where id = ${taskId} and account_id = ${accountId} and kind = 'goal' and status = 'running'
          returning id
        `;
        if (row === undefined) {
          return null;
        }
        await audit(tx, system(accountId), requestId, "system", "goal.waiting", taskId);
        return settle(tx, accountId, taskId);
      });
    },

    async track(accountId, taskId, checklist, title) {
      const steps = ChecklistStep.array().parse(checklist);
      const named = title === null ? null : clip(title.trim(), titleLimit);
      return sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          update tasks set checklist = ${tx.json(steps)}, title = coalesce(${named === "" ? null : named}, title), updated_at = clock_timestamp()
          where id = ${taskId} and account_id = ${accountId} and kind = 'goal' and status = any(${openTaskStatuses})
          returning id
        `;
        return row === undefined ? null : settle(tx, accountId, taskId);
      });
    },

    async ask(accountId, taskId, question) {
      const asking = question === null ? null : GoalQuestion.parse(question);
      return sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          update tasks set asking = ${asking === null ? null : tx.json(asking)}, updated_at = clock_timestamp()
          where id = ${taskId} and account_id = ${accountId} and kind = 'goal'
          returning id
        `;
        return row === undefined ? null : settle(tx, accountId, taskId);
      });
    },

    async carryOn(accountId, taskId, requestId) {
      return sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          update tasks set status = 'running', updated_at = clock_timestamp()
          where id = ${taskId} and account_id = ${accountId} and kind = 'goal' and status = 'awaiting_confirmation'
            and not exists (select 1 from moves where task_id = ${taskId} and status = 'asking')
          returning id
        `;
        if (row === undefined) {
          return null;
        }
        await audit(tx, system(accountId), requestId, "system", "goal.carried_on", taskId);
        return settle(tx, accountId, taskId);
      });
    },

    async byHeart(accountId, taskId) {
      return sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          update tasks set by_heart = by_heart + 1
          where id = ${taskId} and account_id = ${accountId} and kind = 'goal' and status = any(${openTaskStatuses})
          returning id
        `;
        return row === undefined ? null : settle(tx, accountId, taskId);
      });
    },

    async end(accountId, taskId, status, result, requestId, brief = null) {
      const headline = brief === null || brief.trim().length === 0 ? null : clip(brief.trim().replace(/[.!]+$/u, ""), briefLimit);
      return sql.begin(async (tx) => {
        const [row] = await tx<{ id: string }[]>`
          update tasks set status = ${status}, result = ${clip(result, resultLimit)}, brief = ${headline}, asking = null, updated_at = clock_timestamp()
          where id = ${taskId} and account_id = ${accountId} and kind = 'goal' and status = any(${openTaskStatuses})
          returning id
        `;
        if (row === undefined) {
          return null;
        }
        await audit(tx, system(accountId), requestId, "venom", `goal.${status}`, taskId);
        return settle(tx, accountId, taskId);
      });
    },
  };
}
