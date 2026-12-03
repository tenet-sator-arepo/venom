alter table moves
  drop constraint moves_seen_check,
  add constraint moves_seen_check check (char_length(seen) between 1 and 1500);
