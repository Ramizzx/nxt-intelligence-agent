-- Apply once after production_roles.sql as the migration owner.
-- Set a distinct password for each role and enable LOGIN during deployment.
begin;

create role nxt_api_service nologin inherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role nxt_worker_service nologin inherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant nxt_api_runtime to nxt_api_service;
grant nxt_worker_runtime to nxt_worker_service;

commit;
