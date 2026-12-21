create table nxt.ingestion_sources (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  publisher text not null,
  connector text not null,
  enabled boolean not null default false,
  is_primary boolean not null default false,
  priority smallint not null default 50 check (priority between 0 and 100),
  interval_seconds integer not null check (interval_seconds >= 60),
  endpoint text not null,
  permission jsonb,
  next_run_at timestamptz not null default now(),
  next_request_at timestamptz not null default now(),
  last_success_at timestamptz,
  etag text,
  last_modified text,
  check (not enabled or permission is not null)
);

create table nxt.ingestion_host_budgets (
  host text primary key,
  next_request_at timestamptz not null default now()
);

create table nxt.story_clusters (
  id bigint generated always as identity primary key,
  lead_article_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table nxt.articles (
  id bigint generated always as identity primary key,
  cluster_id bigint not null references nxt.story_clusters(id),
  source_id text not null references nxt.ingestion_sources(id),
  duplicate_of bigint references nxt.articles(id),
  canonical_url text not null unique check (canonical_url like 'https://%'),
  title text not null check (length(title) between 1 and 220),
  title_key text not null check (length(title_key) between 1 and 440),
  publisher text not null,
  author text check (length(author) <= 180),
  published_at timestamptz not null,
  language text not null check (language ~ '^[a-z]{2,3}$'),
  category text not null,
  kind text not null,
  excerpt text not null default '' check (length(excerpt) <= 500),
  model_allowed boolean not null default false,
  embedding extensions.vector(384),
  embedding_space text,
  created_at timestamptz not null default now(),
  check ((embedding is null) = (embedding_space is null))
);

alter table nxt.story_clusters add constraint story_clusters_lead
  foreign key (lead_article_id) references nxt.articles(id) on delete set null;

create table nxt.ingestion_citations (
  source_id text not null references nxt.ingestion_sources(id),
  external_id text not null,
  article_id bigint not null references nxt.articles(id),
  publisher text not null,
  title text not null,
  url text not null check (url like 'https://%'),
  published_at timestamptz not null,
  author text check (length(author) <= 180),
  first_seen_at timestamptz not null default now(),
  primary key (source_id, external_id)
);

create table nxt.ingestion_runs (
  id bigint generated always as identity primary key,
  source_id text not null references nxt.ingestion_sources(id),
  trigger_kind text not null check (trigger_kind in ('scheduled', 'manual', 'replay')),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'partial', 'failed')),
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  discovered integer not null default 0 check (discovered >= 0),
  collected integer not null default 0 check (collected >= 0),
  duplicates integer not null default 0 check (duplicates >= 0),
  rejected integer not null default 0 check (rejected >= 0),
  check ((finished_at is null) = (status in ('queued', 'running')))
);

create table nxt.processing_jobs (
  id bigint generated always as identity primary key,
  run_id bigint not null references nxt.ingestion_runs(id),
  kind text not null check (kind in ('fetch', 'article', 'draft')),
  job_key text not null,
  payload jsonb not null default '{}'::jsonb,
  state text not null default 'queued'
    check (state in ('queued', 'running', 'retry', 'succeeded', 'dead')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  replay_of bigint references nxt.processing_jobs(id),
  finished_at timestamptz,
  unique (run_id, kind, job_key),
  check ((state = 'running') = (lease_until is not null and lease_token is not null)),
  check ((state in ('succeeded', 'dead')) = (finished_at is not null))
);

create table nxt.ingestion_errors (
  id bigint generated always as identity primary key,
  job_id bigint not null references nxt.processing_jobs(id),
  attempt integer not null,
  code text not null,
  detail text not null,
  recorded_at timestamptz not null default now(),
  dead boolean not null,
  unique (job_id, attempt)
);

create unique index ingestion_runs_open_source on nxt.ingestion_runs (source_id)
  where finished_at is null;
create index ingestion_runs_recent on nxt.ingestion_runs (queued_at desc, id desc);
create index ingestion_runs_source_recent on nxt.ingestion_runs (source_id, queued_at desc, id desc);
create index ingestion_sources_due on nxt.ingestion_sources (next_run_at) where enabled;
create index processing_jobs_ready on nxt.processing_jobs (available_at, id)
  where state in ('queued', 'retry');
create index processing_jobs_expired on nxt.processing_jobs (lease_until) where state = 'running';
create index ingestion_errors_recent on nxt.ingestion_errors (recorded_at desc, id desc);
create index articles_cluster on nxt.articles (cluster_id);
create index articles_title_window on nxt.articles (title_key, published_at)
  where duplicate_of is null;
create index articles_embedding_window on nxt.articles (embedding_space, category, published_at)
  where duplicate_of is null and embedding is not null;
create index articles_semantic on nxt.articles using hnsw (embedding extensions.vector_cosine_ops)
  where duplicate_of is null and embedding is not null;
create index ingestion_citations_article on nxt.ingestion_citations (article_id);

alter table nxt.ingestion_sources enable row level security;
alter table nxt.ingestion_host_budgets enable row level security;
alter table nxt.ingestion_runs enable row level security;
alter table nxt.story_clusters enable row level security;
alter table nxt.articles enable row level security;
alter table nxt.ingestion_citations enable row level security;
alter table nxt.processing_jobs enable row level security;
alter table nxt.ingestion_errors enable row level security;
revoke all on nxt.ingestion_sources, nxt.ingestion_host_budgets, nxt.ingestion_runs, nxt.story_clusters, nxt.articles,
  nxt.ingestion_citations, nxt.processing_jobs, nxt.ingestion_errors from public;
