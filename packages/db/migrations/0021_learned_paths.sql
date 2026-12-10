alter table howtos drop constraint howtos_learned_check;
alter table howtos add constraint howtos_learned_check check (learned in ('show', 'tell', 'job', 'self'));
grant update (task_id, app, seconds, learned) on howtos to venom_app;

alter table howto_runs add column replay boolean not null default true;

alter table tasks add column by_heart integer not null default 0 check (by_heart >= 0);
grant update (by_heart) on tasks to venom_app;
