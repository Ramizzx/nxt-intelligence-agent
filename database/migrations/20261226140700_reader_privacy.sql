create table nxt.ask_account_erasure (
  owner uuid primary key,
  requested_at timestamptz not null default now(),
  confirmed_at timestamptz
);
create index ask_account_erasure_confirmed on nxt.ask_account_erasure (confirmed_at)
  where confirmed_at is not null;
alter table nxt.ask_account_erasure enable row level security;
revoke all on nxt.ask_account_erasure from public;
create policy ask_account_erasure_owner on nxt.ask_account_erasure
  using (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid))
  with check (owner = (select nullif(current_setting('nxt.ask_user', true), '')::uuid));
