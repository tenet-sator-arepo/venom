create table skills (
  id uuid primary key default uuidv7(),
  account_id uuid not null references accounts (id),
  name text not null check (char_length(name) between 1 and 80 and name ~ '\S'),
  purpose text not null check (char_length(purpose) between 1 and 400 and purpose ~ '\S'),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 12),
  tricks jsonb not null default '[]' check (jsonb_typeof(tricks) = 'array' and jsonb_array_length(tricks) <= 10),
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array' and jsonb_array_length(sources) <= 12),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  embedding vector,
  embedding_model text check (char_length(embedding_model) between 1 and 100),
  words tsvector generated always as (to_tsvector('english'::regconfig, name || ' ' || purpose)) stored,
  check ((embedding is null) = (embedding_model is null))
);

create index skills_account_time on skills (account_id, updated_at desc, id desc);
create index skills_words on skills using gin (words);

create function skills_within_limit() returns trigger
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.account_id::text, 5));
  if (select count(*) from skills where account_id = new.account_id) >= 300 then
    raise exception 'skills are full for account %', new.account_id
      using errcode = 'check_violation',
            constraint = 'skills_limit',
            hint = 'Remove a skill before learning more.';
  end if;
  return new;
end;
$$;

create trigger skills_limit
  before insert on skills
  for each row execute function skills_within_limit();

revoke all on function skills_within_limit() from public;

grant select, insert, delete on skills to venom_app;
grant update (name, purpose, steps, tricks, sources, version, updated_at, embedding, embedding_model) on skills to venom_app;
