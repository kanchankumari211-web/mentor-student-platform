-- Migration: Allow session co-participants to view profiles & add atomic join_session RPC
-- Run this in the Supabase Dashboard -> SQL Editor -> New query

drop policy if exists "Session co-participants can view profiles" on public.profiles;
create policy "Session co-participants can view profiles"
  on public.profiles for select
  using (
    exists (
      select 1 from public.sessions s
      where (s.mentor_id = auth.uid() and s.student_id = profiles.id)
         or (s.student_id = auth.uid() and s.mentor_id = profiles.id)
    )
  );

create or replace function public.join_session(p_session_id uuid)
returns public.sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_session public.sessions;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select role into v_role
  from public.profiles
  where id = v_user_id;

  if v_role is distinct from 'student' then
    raise exception 'WRONG_ROLE';
  end if;

  select * into v_session
  from public.sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_session.status = 'ended' then
    raise exception 'SESSION_ENDED';
  end if;

  if v_session.student_id = v_user_id then
    return v_session;
  end if;

  if v_session.student_id is not null then
    raise exception 'SESSION_FULL';
  end if;

  update public.sessions
  set student_id = v_user_id,
      status = 'active'
  where id = p_session_id
  returning * into v_session;

  return v_session;
end;
$$;

grant execute on function public.join_session(uuid) to authenticated;
