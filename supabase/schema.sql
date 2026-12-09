-- 1-on-1 Mentor–Student Platform: Initial Schema & Row Level Security
-- Run this in the Supabase Dashboard -> SQL Editor -> New query

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null check (role in ('mentor', 'student')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "Session co-participants can view profiles"
  on public.profiles for select
  using (
    exists (
      select 1 from public.sessions s
      where (s.mentor_id = auth.uid() and s.student_id = profiles.id)
         or (s.student_id = auth.uid() and s.mentor_id = profiles.id)
    )
  );

-- Automatically create a profile row when a new user signs up via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  user_role text;
begin
  user_role := coalesce(new.raw_user_meta_data->>'role', 'student');
  if user_role not in ('mentor', 'student') then
    user_role := 'student';
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''),
    user_role
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. SESSIONS
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  mentor_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid references public.profiles(id) on delete set null,
  title text not null default '1-on-1 Mentorship Session',
  invite_code text unique not null,
  status text not null default 'waiting' check (status in ('waiting', 'active', 'ended')),
  language text not null default 'javascript',
  code_content text not null default '',
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists idx_sessions_mentor_id on public.sessions(mentor_id);
create index if not exists idx_sessions_student_id on public.sessions(student_id);

alter table public.sessions enable row level security;

create policy "Session participants can view session"
  on public.sessions for select
  using (auth.uid() = mentor_id or auth.uid() = student_id);

create policy "Mentors can create sessions"
  on public.sessions for insert
  with check (
    auth.uid() = mentor_id
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'mentor'
    )
  );

create policy "Session participants can update session"
  on public.sessions for update
  using (auth.uid() = mentor_id or auth.uid() = student_id)
  with check (auth.uid() = mentor_id or auth.uid() = student_id);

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

-- 3. MESSAGES
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  content text not null,
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_session_created on public.messages(session_id, created_at);

alter table public.messages enable row level security;

create policy "Session participants can view messages"
  on public.messages for select
  using (
    exists (
      select 1 from public.sessions s
      where s.id = messages.session_id
        and (s.mentor_id = auth.uid() or s.student_id = auth.uid())
    )
  );

create policy "Session participants can send messages"
  on public.messages for insert
  with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.sessions s
      where s.id = messages.session_id
        and (s.mentor_id = auth.uid() or s.student_id = auth.uid())
    )
  );
