-- =====================================================================
-- Table privileges. New Supabase projects do NOT auto-grant access to tables created in the
-- SQL editor, so every API call fails with "permission denied" (42501) until this runs.
-- Safe to re-run. It is also included at the end of schema.sql for fresh setups.
--
-- GRANT only decides which roles may *attempt* an operation. Row Level Security (the policies
-- in schema.sql) still decides which rows they can touch, so this does not open anything up:
--   anon           read-only, and only the public catalogue (divisions/products/templates/gallery)
--   authenticated  full DML, filtered to their own rows by RLS (admins by is_admin())
--   service_role   server-only key used by webhooks, print generation and admin APIs
-- =====================================================================
grant usage on schema public to anon, authenticated, service_role;

grant select on divisions, products, templates, gallery_items to anon;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

grant usage, select on all sequences in schema public to authenticated, service_role;

-- tables/sequences created later by the same role get the same treatment
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
