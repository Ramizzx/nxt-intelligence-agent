alter table nxt.stories
  add column ask_document tsvector generated always as (
    setweight(to_tsvector('english'::regconfig, coalesce(payload ->> 'title', '') || ' ' || replace(slug, '-', ' ')), 'A')
    || setweight(jsonb_to_tsvector('english'::regconfig, coalesce(payload -> 'tags', '[]'::jsonb), '["string"]'::jsonb), 'A')
    || setweight(to_tsvector('english'::regconfig, coalesce(payload ->> 'dek', '')), 'B')
    || setweight(jsonb_to_tsvector('english'::regconfig, coalesce(payload -> 'sections', '{}'::jsonb), '["string"]'::jsonb), 'C')
  ) stored,
  add column ask_embedding extensions.vector(384),
  add column ask_embedding_space text,
  add constraint ask_embedding_has_space check ((ask_embedding is null) = (ask_embedding_space is null));

create index stories_ask_fts on nxt.stories using gin (ask_document) where status = 'published';
create index stories_ask_semantic on nxt.stories
  using hnsw (ask_embedding extensions.vector_cosine_ops)
  where status = 'published' and ask_embedding is not null;
create index ask_ingestion_citations_url on nxt.ingestion_citations (url);

create table nxt.ask_conversations (
  owner uuid not null,
  id uuid not null,
  title text not null check (length(title) between 1 and 100),
  turns jsonb not null check (jsonb_typeof(turns) = 'array' and jsonb_array_length(turns) <= 24),
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);
create index ask_conversations_recent on nxt.ask_conversations (owner, updated_at desc, id);

create table nxt.ask_bookmarks (
  owner uuid not null,
  slug text not null references nxt.stories(slug) on delete cascade,
  primary key (owner, slug)
);
create index ask_bookmarks_story on nxt.ask_bookmarks (slug);

create table nxt.ask_request_budget (
  owner uuid primary key,
  reset_at timestamptz not null,
  used integer not null check (used between 1 and 12)
);

alter table nxt.ask_conversations enable row level security;
alter table nxt.ask_bookmarks enable row level security;
alter table nxt.ask_request_budget enable row level security;
revoke all on nxt.ask_conversations, nxt.ask_bookmarks, nxt.ask_request_budget from public;

create policy ask_conversation_owner on nxt.ask_conversations
  using (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid))
  with check (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid));
create policy ask_bookmark_owner on nxt.ask_bookmarks
  using (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid))
  with check (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid));
create policy ask_budget_owner on nxt.ask_request_budget
  using (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid))
  with check (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid));
