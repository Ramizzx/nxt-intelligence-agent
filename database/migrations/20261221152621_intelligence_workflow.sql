create table nxt.intelligence_runs (
  id uuid primary key,
  cluster_id bigint not null references nxt.story_clusters(id),
  fingerprint text not null check (length(fingerprint) = 64),
  candidate_title text not null,
  status text not null default 'running' check (status in ('running', 'review', 'withheld', 'ready')),
  reason text not null default '',
  snapshot jsonb not null default '{}' check (jsonb_typeof(snapshot) = 'object'),
  cache_hits integer not null default 0 check (cache_hits >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index intelligence_runs_recent on nxt.intelligence_runs (created_at desc, id desc);
create index intelligence_runs_cluster on nxt.intelligence_runs (cluster_id, created_at desc, id desc);

create table nxt.intelligence_leases (
  cluster_id bigint primary key references nxt.story_clusters(id),
  token uuid not null,
  expires_at timestamptz not null
);

alter table nxt.ingestion_sources add column evidence_role text
  check (evidence_role in ('announcement', 'documentation', 'primary', 'independent_reporting', 'independent_measurement'));
alter table nxt.stories add column intelligence_run_id uuid unique references nxt.intelligence_runs(id);
alter table nxt.intelligence_runs enable row level security;
alter table nxt.intelligence_leases enable row level security;
revoke all on nxt.intelligence_runs, nxt.intelligence_leases from public;

-- Schema used by langgraph-checkpoint-postgres 3.3.0. These are new tables,
-- so the indexes can be built inside the migration transaction.
create schema nxt_checkpoints;
revoke all on schema nxt_checkpoints from public;

create table nxt_checkpoints.checkpoint_migrations (v integer primary key);
create table nxt_checkpoints.checkpoints (
  thread_id text not null,
  checkpoint_ns text not null default '',
  checkpoint_id text not null,
  parent_checkpoint_id text,
  type text,
  checkpoint jsonb not null,
  metadata jsonb not null default '{}',
  primary key (thread_id, checkpoint_ns, checkpoint_id)
);
create table nxt_checkpoints.checkpoint_blobs (
  thread_id text not null,
  checkpoint_ns text not null default '',
  channel text not null,
  version text not null,
  type text not null,
  blob bytea,
  primary key (thread_id, checkpoint_ns, channel, version)
);
create table nxt_checkpoints.checkpoint_writes (
  thread_id text not null,
  checkpoint_ns text not null default '',
  checkpoint_id text not null,
  task_id text not null,
  idx integer not null,
  channel text not null,
  type text,
  blob bytea not null,
  task_path text not null default '',
  primary key (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);
create index checkpoints_thread_id_idx on nxt_checkpoints.checkpoints(thread_id);
create index checkpoint_blobs_thread_id_idx on nxt_checkpoints.checkpoint_blobs(thread_id);
create index checkpoint_writes_thread_id_idx on nxt_checkpoints.checkpoint_writes(thread_id);
insert into nxt_checkpoints.checkpoint_migrations(v) select generate_series(0, 9);

alter table nxt_checkpoints.checkpoint_migrations enable row level security;
alter table nxt_checkpoints.checkpoints enable row level security;
alter table nxt_checkpoints.checkpoint_blobs enable row level security;
alter table nxt_checkpoints.checkpoint_writes enable row level security;
revoke all on all tables in schema nxt_checkpoints from public;
