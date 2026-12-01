alter table tasks
  add column checklist jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist) = 'array'),
  add column asking jsonb check (asking is null or jsonb_typeof(asking) = 'object');

grant update (checklist, asking) on tasks to venom_app;
