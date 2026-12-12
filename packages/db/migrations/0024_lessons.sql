alter table tasks add column lesson jsonb check (lesson is null or jsonb_typeof(lesson) = 'object');

grant update (lesson) on tasks to venom_app;
