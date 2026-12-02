alter table tasks
  add column title text check (title is null or char_length(title) between 1 and 60);

grant update (title) on tasks to venom_app;
