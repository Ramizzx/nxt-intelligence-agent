create table nxt.radar_entries (
  id text primary key check (length(id) <= 80 and id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind text not null check (kind in ('model', 'tool', 'product')),
  released_on date not null
);

create table nxt.radar_snapshots (
  entry_id text not null references nxt.radar_entries(id) on delete cascade,
  as_of date not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  published_at timestamptz not null default now(),
  primary key (entry_id, as_of),
  check ((payload ->> 'as_of') is not distinct from as_of::text)
);

create index radar_snapshots_recent on nxt.radar_snapshots (as_of desc, entry_id);

alter table nxt.radar_entries enable row level security;
alter table nxt.radar_snapshots enable row level security;
revoke all on nxt.radar_entries, nxt.radar_snapshots from public;
