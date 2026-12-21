import { Skill, SkillList, skillLimits, type SkillDraft, type SkillSource, type TokenUsage } from "@venom/contracts";
import type { Sql } from "postgres";
import { closeEnough, nothingUsed, type Embedded, type Embedder } from "./memory.ts";

export interface Kept {
  readonly skill: Skill;
  readonly usage: TokenUsage;
}

export interface Near {
  readonly skills: readonly Skill[];
  readonly usage: TokenUsage;
}

export interface SkillsOptions {
  readonly sql: Sql;
  readonly embedder: Embedder;
  readonly onEmbeddingProblem?: (error: unknown) => void;
}

export interface Skills {
  list(accountId: string): Promise<SkillList>;
  near(accountId: string, text: string, requestId: string, limit: number): Promise<Near>;
  keep(accountId: string, requestId: string, draft: SkillDraft, source: SkillSource, into: string | null): Promise<Kept | null>;
  remove(accountId: string, skillId: string): Promise<boolean>;
}

interface SkillRow {
  id: string;
  name: string;
  purpose: string;
  steps: unknown;
  tricks: unknown;
  sources: unknown;
  version: number;
  created_at: Date;
  updated_at: Date;
}

const queryCharacters = 1000;
const fusion = 60;
const columns = "id, name, purpose, steps, tricks, sources, version, created_at, updated_at";

function toSkill(row: SkillRow): Skill {
  return Skill.parse({ ...row, created_at: row.created_at.toISOString(), updated_at: row.updated_at.toISOString() });
}

function vectorText(vector: readonly number[]): string {
  if (vector.length === 0 || !vector.every(Number.isFinite)) {
    throw new RangeError("An embedding must be a non-empty list of finite numbers.");
  }
  return `[${vector.join(",")}]`;
}

export function withSource(sources: readonly SkillSource[], source: SkillSource): SkillSource[] {
  return [...sources.filter((known) => known.ref !== source.ref), source].slice(-skillLimits.sources);
}

export function createSkills({ sql, embedder, onEmbeddingProblem = () => {} }: SkillsOptions): Skills {
  async function tryEmbed(text: string, requestId: string): Promise<Embedded | null> {
    try {
      const embedded = await embedder.embed([text], requestId);
      return embedded.vectors.length === 1 ? embedded : null;
    } catch (error) {
      onEmbeddingProblem(error);
      return null;
    }
  }

  async function attachVector(id: string, draft: SkillDraft, requestId: string): Promise<TokenUsage> {
    const embedded = await tryEmbed(`${draft.name}. ${draft.purpose}`, requestId);
    const vector = embedded?.vectors[0];
    if (embedded === null || vector === undefined) {
      return nothingUsed;
    }
    await sql`update skills set embedding = ${vectorText(vector)}::vector, embedding_model = ${embedded.model} where id = ${id}`;
    return embedded.usage;
  }

  async function created(accountId: string, draft: SkillDraft, source: SkillSource): Promise<SkillRow | undefined> {
    const [row] = await sql<SkillRow[]>`
      insert into skills (account_id, name, purpose, steps, tricks, sources)
      values (${accountId}, ${draft.name}, ${draft.purpose}, ${sql.json(draft.steps)}, ${sql.json(draft.tricks)}, ${sql.json([source])})
      returning ${sql.unsafe(columns)}
    `;
    return row;
  }

  async function updated(accountId: string, into: string, draft: SkillDraft, source: SkillSource): Promise<SkillRow | undefined> {
    const [known] = await sql<{ sources: unknown }[]>`select sources from skills where id = ${into} and account_id = ${accountId}`;
    if (known === undefined) {
      return undefined;
    }
    const sources = withSource(Skill.shape.sources.parse(known.sources), source);
    const [row] = await sql<SkillRow[]>`
      update skills set
        name = ${draft.name},
        purpose = ${draft.purpose},
        steps = ${sql.json(draft.steps)},
        tricks = ${sql.json(draft.tricks)},
        sources = ${sql.json(sources)},
        version = version + 1,
        updated_at = clock_timestamp(),
        embedding = null,
        embedding_model = null
      where id = ${into} and account_id = ${accountId}
      returning ${sql.unsafe(columns)}
    `;
    return row;
  }

  return {
    async list(accountId) {
      const rows = await sql<SkillRow[]>`
        select ${sql.unsafe(columns)} from skills where account_id = ${accountId}
        order by updated_at desc, id desc
        limit ${skillLimits.skills}
      `;
      return SkillList.parse({ skills: rows.map(toSkill) });
    },

    async near(accountId, text, requestId, limit) {
      const [any] = await sql<{ any: boolean }[]>`select exists (select 1 from skills where account_id = ${accountId}) as any`;
      if (any?.any !== true) {
        return { skills: [], usage: nothingUsed };
      }
      const query = text.slice(0, queryCharacters);
      const embedded = await tryEmbed(query, requestId);
      const vector = embedded?.vectors[0];
      const model = embedded === null || vector === undefined ? null : embedded.model;
      const literal = model === null || vector === undefined ? null : vectorText(vector);
      const rows = await sql<SkillRow[]>`
        with query as (
          select nullif(replace(plainto_tsquery('english', ${query})::text, '&', '|'), '')::tsquery as words
        ),
        candidates as (
          select
            s.id, s.name, s.purpose, s.steps, s.tricks, s.sources, s.version, s.created_at, s.updated_at,
            case when ${model}::text is not null and s.embedding_model = ${model}::text then s.embedding <=> ${literal}::vector end as distance,
            case when query.words is not null and s.words @@ query.words then ts_rank_cd(s.words, query.words) end as rank
          from skills s cross join query
          where s.account_id = ${accountId}
        ),
        relevant as (
          select *,
            row_number() over (order by distance asc nulls last, id) as by_meaning,
            row_number() over (order by rank desc nulls last, id) as by_words
          from candidates
          where distance < ${closeEnough} or rank is not null
        )
        select ${sql.unsafe(columns)} from relevant
        order by
          coalesce(case when distance < ${closeEnough} then 1.0 / (${fusion} + by_meaning) end, 0)
          + coalesce(case when rank is not null then 1.0 / (${fusion} + by_words) end, 0) desc,
          updated_at desc
        limit ${limit}
      `;
      return { skills: rows.map(toSkill), usage: embedded?.usage ?? nothingUsed };
    },

    async keep(accountId, requestId, draft, source, into) {
      const row = into === null ? await created(accountId, draft, source) : await updated(accountId, into, draft, source);
      if (row === undefined) {
        return null;
      }
      const usage = await attachVector(row.id, draft, requestId);
      return { skill: toSkill(row), usage };
    },

    async remove(accountId, skillId) {
      const removed = await sql`delete from skills where id = ${skillId} and account_id = ${accountId}`;
      return removed.count > 0;
    },
  };
}
