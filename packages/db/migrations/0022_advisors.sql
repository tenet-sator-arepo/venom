create table advisors (
  id uuid primary key default uuidv7(),
  account_id uuid not null references accounts (id),
  name text not null check (char_length(name) between 1 and 40 and name ~ '\S'),
  kind text not null check (kind in ('app', 'site')),
  location text not null check (char_length(location) between 1 and 200 and location ~ '\S'),
  browser text check (browser is null or (char_length(browser) between 1 and 60 and browser ~ '\S')),
  used boolean not null default true,
  place integer not null check (place >= 1),
  asked integer not null default 0 check (asked >= 0),
  helped integer not null default 0 check (helped between 0 and asked),
  created_at timestamptz not null default clock_timestamp(),
  constraint advisors_place unique (account_id, place) deferrable initially deferred,
  constraint advisors_browser check ((kind = 'site') = (browser is not null))
);

create index advisors_account on advisors (account_id, place);

grant select, insert, delete on advisors to venom_app;
grant update (used, place, asked, helped) on advisors to venom_app;
