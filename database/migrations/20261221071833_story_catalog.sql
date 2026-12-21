create schema if not exists extensions;
create extension if not exists vector with schema extensions;

create schema if not exists nxt;
revoke all on schema nxt from public;

create table nxt.stories (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 100),
  canonical_url text not null unique check (canonical_url like 'https://%'),
  published_at date not null,
  status text not null default 'draft' check (status in ('draft', 'published')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  excerpt text not null check (length(excerpt) between 40 and 6000),
  embedding extensions.vector(384) not null,
  ingested_at timestamptz not null default now(),
  released_at timestamptz,
  check ((payload ->> 'slug') is not distinct from slug),
  check ((payload -> 'sources' -> 0 ->> 'url') is not distinct from canonical_url),
  check ((status = 'published') = (released_at is not null))
);

alter table nxt.stories enable row level security;
revoke all on nxt.stories from public;
create policy published_story_reads on nxt.stories for select using (status = 'published');

create index stories_published_date on nxt.stories (published_at desc, slug)
  where status = 'published';
create index stories_published_embedding on nxt.stories
  using hnsw (embedding extensions.vector_cosine_ops) where status = 'published';
