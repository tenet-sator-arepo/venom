create table own_rules (
  id uuid primary key default uuidv7(),
  account_id uuid not null references accounts (id),
  words text not null check (char_length(words) between 1 and 300 and words ~ '\S'),
  created_at timestamptz not null default clock_timestamp()
);

create index own_rules_account on own_rules (account_id, created_at);

grant select, insert, delete on own_rules to venom_app;
