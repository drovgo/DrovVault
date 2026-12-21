-- DrovVault: one-time grant fix. Run this in Supabase SQL Editor -> Run.
-- (Tables already created by schema.sql; this only gives logged-in users
-- access to their own rows. Row Level Security still protects everyone.)
grant select, insert, update, delete on public.vault_profiles to authenticated;
grant select, insert, update, delete on public.vault_items to authenticated;
