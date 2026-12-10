alter table tasks
  add column brief text check (brief is null or char_length(brief) between 1 and 70);

grant update (brief) on tasks to venom_app;
