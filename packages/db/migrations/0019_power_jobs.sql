alter table power_ledger
  add column task_id uuid references tasks (id),
  add constraint power_ledger_task_only_on_answers check (task_id is null or kind = 'answer');

create index power_ledger_account_task on power_ledger (account_id, task_id) where task_id is not null;

create table power_owners (
  account_id uuid primary key references accounts (id),
  named_at timestamptz not null default clock_timestamp()
);

grant select, insert on power_owners to venom_app;
