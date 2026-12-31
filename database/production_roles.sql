-- Apply after the schema migrations as the migration owner, once per deployment database.
-- Grant group membership to separate server-only LOGIN roles after running this file.
begin;

create role nxt_api_runtime nologin nosuperuser nocreatedb nocreaterole nobypassrls;
create role nxt_worker_runtime nologin nosuperuser nocreatedb nocreaterole nobypassrls;
grant usage on schema nxt, extensions to nxt_api_runtime, nxt_worker_runtime;
grant usage on schema nxt_checkpoints to nxt_worker_runtime;

grant select on nxt.stories, nxt.radar_entries, nxt.radar_snapshots,
  nxt.ingestion_sources, nxt.ingestion_runs, nxt.ingestion_citations,
  nxt.processing_jobs, nxt.ingestion_errors, nxt.intelligence_runs to nxt_api_runtime;
grant select, insert, update, delete on nxt.ask_conversations, nxt.ask_bookmarks,
  nxt.ask_request_budget, nxt.ask_account_erasure to nxt_api_runtime;

grant select, insert, update, delete on nxt.stories, nxt.radar_entries, nxt.radar_snapshots,
  nxt.ingestion_sources, nxt.ingestion_runs, nxt.ingestion_citations,
  nxt.ingestion_host_budgets, nxt.story_clusters, nxt.articles, nxt.processing_jobs,
  nxt.ingestion_errors, nxt.intelligence_runs, nxt.intelligence_leases to nxt_worker_runtime;
grant usage on all sequences in schema nxt to nxt_worker_runtime;
grant select, insert, update, delete on all tables in schema nxt_checkpoints to nxt_worker_runtime;
grant select (confirmed_at), delete on nxt.ask_account_erasure to nxt_worker_runtime;

-- Keep Ask conversations protected by the existing transaction-scoped owner policies.
create policy prune_confirmed_erasure_reads on nxt.ask_account_erasure
  for select to nxt_worker_runtime using (confirmed_at < now() - interval '24 hours');
create policy prune_confirmed_erasure_deletes on nxt.ask_account_erasure
  for delete to nxt_worker_runtime using (confirmed_at < now() - interval '24 hours');

do $$
declare
  relation regclass;
begin
  foreach relation in array array[
    'nxt.radar_entries', 'nxt.radar_snapshots', 'nxt.ingestion_sources',
    'nxt.ingestion_runs', 'nxt.ingestion_citations', 'nxt.processing_jobs',
    'nxt.ingestion_errors', 'nxt.intelligence_runs'
  ]::regclass[] loop
    execute format('create policy runtime_api_read on %s for select to nxt_api_runtime using (true)', relation);
  end loop;

  foreach relation in array array[
    'nxt.stories', 'nxt.radar_entries', 'nxt.radar_snapshots', 'nxt.ingestion_sources',
    'nxt.ingestion_runs', 'nxt.ingestion_citations', 'nxt.ingestion_host_budgets',
    'nxt.story_clusters', 'nxt.articles', 'nxt.processing_jobs', 'nxt.ingestion_errors',
    'nxt.intelligence_runs', 'nxt.intelligence_leases', 'nxt_checkpoints.checkpoint_migrations',
    'nxt_checkpoints.checkpoints', 'nxt_checkpoints.checkpoint_blobs', 'nxt_checkpoints.checkpoint_writes'
  ]::regclass[] loop
    execute format('create policy runtime_worker_access on %s to nxt_worker_runtime using (true) with check (true)', relation);
  end loop;
end $$;

commit;
