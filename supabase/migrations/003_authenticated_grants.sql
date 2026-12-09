-- Migration: Grant schema, table, and RPC privileges to the authenticated role
-- Run this in the Supabase Dashboard -> SQL Editor -> New query

grant usage on schema public to authenticated;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update on table public.sessions to authenticated;
grant select, insert, update on table public.messages to authenticated;

grant execute on function public.join_session(uuid) to authenticated;
