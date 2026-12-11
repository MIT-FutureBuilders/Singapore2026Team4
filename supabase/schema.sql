-- Tidy Map database. Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- Room photos are never stored here. Storage photos and item memory are only synced when the
-- user turns on "Sync my storage photos and item memory".

-- ---------- profiles (one per user; drives streaks, XP and the friends leaderboard) ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null default 'Tidier' check (char_length(display_name) between 1 and 30),
  invite_code text unique not null default upper(substr(md5(random()::text), 1, 6)),
  xp_total int not null default 0 check (xp_total >= 0),
  week_xp int not null default 0 check (week_xp between 0 and 100000),
  week_start date not null default date_trunc('week', now())::date,
  streak int not null default 0 check (streak >= 0),
  best_streak int not null default 0,
  last_active date,
  mascot_mood text default 'happy',
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "read own profile" on public.profiles for select using (auth.uid() = id);
create policy "update own profile" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "insert own profile" on public.profiles for insert with check (auth.uid() = id);

-- create a profile automatically on sign-up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(split_part(new.raw_user_meta_data->>'full_name', ' ', 1), split_part(new.email, '@', 1), 'Tidier'))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- synced app data (offline-first, last write wins per record) ----------
-- kind: spot | history | correction | settings | memory | training
create table if not exists public.user_data (
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('spot','history','correction','settings','memory','training')),
  local_id text not null,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, local_id)
);
create index if not exists user_data_updated on public.user_data (user_id, updated_at);
alter table public.user_data enable row level security;
create policy "own data only" on public.user_data for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- friends ----------
create table if not exists public.friendships (
  user_id uuid not null references auth.users on delete cascade,
  friend_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
alter table public.friendships enable row level security;
create policy "see own friendships" on public.friendships for select using (auth.uid() = user_id);
create policy "remove own friendships" on public.friendships for delete using (auth.uid() = user_id);

-- Add a friend by their 6-letter invite code. Friendship goes both ways.
create or replace function public.add_friend(code text) returns json
language plpgsql security definer set search_path = public as $$
declare f public.profiles;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select * into f from public.profiles where invite_code = upper(trim(code));
  if f.id is null then return json_build_object('ok', false, 'reason', 'not_found'); end if;
  if f.id = auth.uid() then return json_build_object('ok', false, 'reason', 'self'); end if;
  insert into public.friendships values (auth.uid(), f.id, now()) on conflict do nothing;
  insert into public.friendships values (f.id, auth.uid(), now()) on conflict do nothing;
  return json_build_object('ok', true, 'name', f.display_name);
end $$;

-- Weekly leaderboard: you and your friends, only the public game stats.
create or replace function public.friends_leaderboard() returns table (
  id uuid, display_name text, week_xp int, streak int, is_me boolean
) language sql security definer set search_path = public stable as $$
  select p.id, p.display_name,
         case when p.week_start = date_trunc('week', now())::date then p.week_xp else 0 end,
         case when p.last_active >= current_date - 1 then p.streak else 0 end,
         p.id = auth.uid()
  from public.profiles p
  where p.id = auth.uid() or p.id in (select friend_id from public.friendships where user_id = auth.uid())
  order by 3 desc, 4 desc
  limit 50;
$$;

-- ---------- server-only tables (no client access: RLS on, no policies) ----------
create table if not exists public.scan_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete cascade,
  guest_hash text,
  created_at timestamptz not null default now()
);
create index if not exists scan_log_user_day on public.scan_log (user_id, created_at);
create index if not exists scan_log_guest_day on public.scan_log (guest_hash, created_at);
alter table public.scan_log enable row level security;

create table if not exists public.api_usage (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete set null,
  route text not null,
  model text not null,
  input_tokens int not null,
  output_tokens int not null,
  cost_usd numeric(12,6) not null,
  sent_image boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists api_usage_created on public.api_usage (created_at);
alter table public.api_usage enable row level security;
