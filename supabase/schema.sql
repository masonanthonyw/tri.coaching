-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- Every table has row-level security: athletes see their own data, coaches see linked athletes.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null default '',
  role text not null default 'athlete' check (role in ('athlete', 'coach')),
  ftp int,                    -- bike functional threshold power, watts
  run_ftp int,                -- run power at threshold, watts
  run_threshold_pace int,     -- seconds per mile
  swim_css int,               -- critical swim speed, seconds per 100 yd
  lthr int,                   -- lactate threshold heart rate
  max_hr int,
  created_at timestamptz not null default now()
);

create table public.coach_athletes (
  coach_id uuid not null references public.profiles on delete cascade,
  athlete_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (coach_id, athlete_id)
);

create table public.invites (
  code text primary key,
  coach_id uuid not null references public.profiles on delete cascade,
  used_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles on delete cascade,
  date date not null,
  start_time timestamptz,
  sport text not null check (sport in ('swim','bike','run','strength','mobility','other')),
  title text not null default '',
  duration_s int,             -- timer time
  distance_m real,
  elev_gain_m real,
  avg_hr int, max_hr int,
  avg_power int, max_power int, np int,   -- bike or run power
  avg_cadence int,
  avg_speed real,             -- m/s
  tss real, intensity real,
  tss_method text,            -- power | pace | swim | hr | rpe
  work_kj int, decoupling real,
  peaks jsonb not null default '{}',      -- best averages by window: { power: {5: w, ...}, hr: {...}, speed: {...} }
  source text not null default 'file',
  laps jsonb not null default '[]',
  samples jsonb not null default '[]',    -- downsampled stream for charts
  rpe int, notes text,
  created_at timestamptz not null default now()
);
create index on public.activities (athlete_id, date);

create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles on delete cascade,
  created_by uuid references public.profiles on delete set null,
  date date not null,
  sport text not null check (sport in ('swim','bike','run','brick','strength','mobility','other')),
  title text not null default '',
  description text not null default '',
  planned_duration_min int,
  planned_distance_m real,
  planned_tss real,
  steps jsonb not null default '[]',     -- structured intervals and repeat blocks
  exercises jsonb not null default '[]', -- strength: lifts with sets, reps, weight, rest, tempo
  log jsonb not null default '{}',       -- athlete's set-by-set results
  session_rpe int,
  activity_id uuid references public.activities on delete set null,
  created_at timestamptz not null default now()
);
create index on public.workouts (athlete_id, date);

create table public.library (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles on delete cascade default auth.uid(),
  title text not null,
  sport text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles on delete cascade,
  workout_id uuid references public.workouts on delete cascade,
  activity_id uuid references public.activities on delete cascade,
  author_id uuid not null references public.profiles on delete cascade default auth.uid(),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

-- Create a profile row for every new sign-up (name and role come from the sign-up form).
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          case when new.raw_user_meta_data->>'role' = 'coach' then 'coach' else 'athlete' end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- True when the signed-in user is this athlete, or is their coach.
create function public.can_see(athlete uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select athlete = auth.uid() or exists (
    select 1 from public.coach_athletes where coach_id = auth.uid() and athlete_id = athlete)
$$;

-- Athlete redeems a coach's invite code.
create function public.accept_invite(invite_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select coach_id into c from public.invites where code = upper(invite_code) and used_by is null;
  if c is null then raise exception 'Invite code not found or already used'; end if;
  if c = auth.uid() then raise exception 'You cannot coach yourself'; end if;
  insert into public.coach_athletes (coach_id, athlete_id) values (c, auth.uid()) on conflict do nothing;
  update public.invites set used_by = auth.uid() where code = upper(invite_code);
end $$;

alter table public.profiles enable row level security;
alter table public.coach_athletes enable row level security;
alter table public.invites enable row level security;
alter table public.activities enable row level security;
alter table public.workouts enable row level security;
alter table public.comments enable row level security;
alter table public.library enable row level security;

create policy "see self, my athletes, my coaches" on public.profiles for select using (
  public.can_see(id) or exists (
    select 1 from public.coach_athletes where athlete_id = auth.uid() and coach_id = profiles.id));
create policy "athlete or coach edits thresholds" on public.profiles for update using (public.can_see(id));
-- Role can't be changed after sign-up except by the owner.
create function public.lock_role() returns trigger language plpgsql as $$
begin
  if new.role <> old.role and old.id <> auth.uid() then new.role := old.role; end if;
  return new;
end $$;
create trigger profiles_lock_role before update on public.profiles
  for each row execute function public.lock_role();

create policy "both sides see link" on public.coach_athletes for select
  using (coach_id = auth.uid() or athlete_id = auth.uid());
create policy "either side can unlink" on public.coach_athletes for delete
  using (coach_id = auth.uid() or athlete_id = auth.uid());

create policy "coach manages own invites" on public.invites for all
  using (coach_id = auth.uid()) with check (coach_id = auth.uid()
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'coach'));

create policy "activities" on public.activities for all
  using (public.can_see(athlete_id)) with check (public.can_see(athlete_id));
create policy "workouts" on public.workouts for all
  using (public.can_see(athlete_id)) with check (public.can_see(athlete_id));
create policy "own library" on public.library for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "read comments" on public.comments for select using (public.can_see(athlete_id));
create policy "write own comments" on public.comments for insert
  with check (author_id = auth.uid() and public.can_see(athlete_id));
create policy "delete own comments" on public.comments for delete using (author_id = auth.uid());
