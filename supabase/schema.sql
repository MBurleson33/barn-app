-- ============================================================
-- The Jesus Barn — Supabase schema (community app now, website later)
-- Run ONCE in a new, empty Supabase project:
--   Dashboard → SQL Editor → New query → paste this whole file → Run.
-- Fully separate from Still Waters.
-- ============================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------
-- 1. PROFILES + ADMIN CHECK
-- One row per signed-in app user. Cara (and helpers) get is_admin = true.
-- ------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  first_name   text not null default '' check (char_length(first_name) <= 40),
  last_initial text not null default '' check (char_length(last_initial) <= 2),
  town         text not null default '' check (char_length(town) <= 40),
  phone        text not null default '' check (char_length(phone) <= 30),
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- Auto-create a profile when someone signs up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  full_name text := trim(coalesce(
    nullif(new.raw_user_meta_data->>'first_name', ''),
    nullif(new.raw_user_meta_data->>'full_name', ''),
    nullif(new.raw_user_meta_data->>'name', ''), ''));
  parts text[] := regexp_split_to_array(full_name, '\s+');
begin
  if position('@' in full_name) > 0 then parts := array['']; end if;  -- never use an email as a name
  insert into public.profiles (id, first_name, last_initial)
  values (new.id,
          left(coalesce(parts[1], ''), 40),
          case when array_length(parts, 1) > 1 then upper(left(parts[array_length(parts, 1)], 1)) else '' end);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Users can never grant themselves admin
create or replace function public.protect_admin_flag()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() is null in the SQL editor, so the dashboard can still promote admins
  if new.is_admin is distinct from old.is_admin and auth.uid() is not null and not public.is_admin() then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
create trigger profiles_protect_admin before update on public.profiles
  for each row execute function public.protect_admin_flag();

-- ------------------------------------------------------------
-- 2. ANNOUNCEMENT BANNER (site gold bar + app banner)
-- ------------------------------------------------------------
create table public.announcements (
  id          uuid primary key default gen_random_uuid(),
  text        text not null check (char_length(text) <= 200),
  link_label  text,
  link_target text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 3. COMMUNITY WALL (site /wall + app Wall tab)
-- Anyone can submit; only approved/featured posts are visible.
-- The public reads through wall_feed, which hides names on anonymous posts.
-- ------------------------------------------------------------
create type public.wall_kind   as enum ('encouragement', 'prayer', 'praise', 'story');
create type public.wall_status as enum ('pending', 'approved', 'featured', 'rejected');

create table public.wall_posts (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid references public.profiles(id) on delete set null, -- null = posted from website
  name        text not null check (char_length(name) between 1 and 60),
  location    text check (char_length(location) <= 60),
  message     text not null check (char_length(message) between 1 and 400),
  kind        public.wall_kind not null default 'encouragement',
  anonymous   boolean not null default false,
  status      public.wall_status not null default 'pending',
  answered_at timestamptz,          -- prayer marked answered by its author
  created_at  timestamptz not null default now()
);

create table public.prayer_taps (
  post_id    uuid references public.wall_posts(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Public feed. Runs as the view owner so the real name of an anonymous
-- poster is never readable by the public; filtered to approved posts.
create view public.wall_feed as
select p.id, p.author_id, p.kind, p.message, p.location, p.status, p.answered_at, p.created_at,
       case when p.anonymous then 'Anonymous' else p.name end as display_name,
       (select count(*) from public.prayer_taps t where t.post_id = p.id)::int as prayed_count
from public.wall_posts p
where p.status in ('approved', 'featured');

-- Author marks their own prayer request as answered
create or replace function public.mark_prayer_answered(p_post uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.wall_posts set answered_at = now()
  where id = p_post and author_id = auth.uid() and kind = 'prayer' and answered_at is null;
end $$;

-- Admin moderation queue (includes real names)
create or replace function public.admin_wall(p_status public.wall_status)
returns setof public.wall_posts language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return query select * from public.wall_posts where status = p_status order by created_at desc limit 200;
end $$;

create or replace function public.admin_wall_posts(p_ids uuid[])
returns setof public.wall_posts language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return query select * from public.wall_posts where id = any(p_ids);
end $$;

-- ------------------------------------------------------------
-- 4. BLESSING FUND NEEDS (site /needs + app Care tab)
-- Public table holds ONLY what the wall shows (first name + description).
-- Everything private lives in need_private, readable by admins only.
-- ------------------------------------------------------------
create type public.need_status as enum ('pending', 'approved', 'met', 'rejected');

create table public.needs (
  id            uuid primary key default gen_random_uuid(),
  first_name    text not null check (char_length(first_name) between 1 and 40),
  description   text not null check (char_length(description) between 1 and 240),
  status        public.need_status not null default 'pending',
  is_meal_train boolean not null default false,
  created_at    timestamptz not null default now(),
  met_at        timestamptz
);

create table public.need_private (
  need_id          uuid primary key references public.needs(id) on delete cascade,
  submitter_name   text not null,
  submitter_phone  text not null,
  submitter_email  text not null,
  their_last_name  text not null,
  their_phone      text,
  their_email      text,
  situation        text not null check (char_length(situation) <= 1000),
  prayer           text check (char_length(prayer) <= 600)
);

-- "I can help with this" — the team still coordinates privately
create table public.need_offers (
  id         uuid primary key default gen_random_uuid(),
  need_id    uuid not null references public.needs(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete set null,
  name       text not null check (char_length(name) between 1 and 80),
  phone      text check (char_length(phone) <= 30),
  how        text check (char_length(how) <= 500),
  handled    boolean not null default false,
  created_at timestamptz not null default now()
);

-- Meal train nights for needs where is_meal_train = true
create table public.meal_slots (
  id         uuid primary key default gen_random_uuid(),
  need_id    uuid not null references public.needs(id) on delete cascade,
  night      date not null,
  taken_by   uuid references public.profiles(id) on delete set null,
  unique (need_id, night)
);

create or replace function public.claim_meal_slot(p_slot uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  update public.meal_slots set taken_by = auth.uid() where id = p_slot and taken_by is null;
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function public.release_meal_slot(p_slot uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.meal_slots set taken_by = null where id = p_slot and taken_by = auth.uid();
end $$;

-- One call from the nomination form writes both rows (works without login)
create or replace function public.submit_need(
  p_submitter_name text, p_submitter_phone text, p_submitter_email text,
  p_first_name text, p_last_name text, p_their_phone text, p_their_email text,
  p_description text, p_situation text, p_prayer text
) returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  insert into public.needs (first_name, description)
  values (trim(p_first_name), trim(p_description)) returning id into new_id;
  insert into public.need_private (need_id, submitter_name, submitter_phone, submitter_email,
    their_last_name, their_phone, their_email, situation, prayer)
  values (new_id, p_submitter_name, p_submitter_phone, p_submitter_email,
    p_last_name, p_their_phone, p_their_email, p_situation, p_prayer);
  return new_id;
end $$;

-- ------------------------------------------------------------
-- 5. EVENTS + RSVPS
-- ------------------------------------------------------------
create table public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 80),
  category    text,                 -- e.g. 'Faith & Encouragement'
  description text check (char_length(description) <= 1000),
  location    text not null default 'The Barn',
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  allow_dish  boolean not null default false,  -- shows "Bringing a dish"
  created_at  timestamptz not null default now()
);

create table public.rsvps (
  event_id   uuid references public.events(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  bringing   text check (char_length(bringing) <= 80),
  guests     int not null default 0 check (guests between 0 and 20),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- ------------------------------------------------------------
-- 6. VOLUNTEERS + SHIFTS (site heart form + app Serve tab)
-- ------------------------------------------------------------
create table public.volunteers (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references public.profiles(id) on delete set null,
  name         text not null,
  phone        text not null,
  email        text not null,
  address      text, city text, zip text,
  contact_pref text[],
  best_time    text,
  story        text, church text, scripture text, why text,
  ideas        text, concerns text, prayer text,
  serve_areas  text[],
  other        text,
  status       text not null default 'new',   -- new / contacted / active
  created_at   timestamptz not null default now()
);

create table public.shifts (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid references public.events(id) on delete cascade,
  team       text not null check (char_length(team) between 1 and 60),
  starts_at  timestamptz not null,
  spots      int not null default 1 check (spots between 1 and 100),
  notes      text,
  created_at timestamptz not null default now()
);

create table public.shift_signups (
  shift_id   uuid references public.shifts(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (shift_id, user_id)
);

-- Stop sign-ups once a shift is full (locks the shift row so two people can't grab the last spot)
create or replace function public.enforce_shift_capacity()
returns trigger language plpgsql security definer set search_path = public as $$
declare cap int;
begin
  select spots into cap from public.shifts where id = new.shift_id for update;
  if (select count(*) from public.shift_signups where shift_id = new.shift_id) >= cap then
    raise exception 'This shift is full';
  end if;
  return new;
end $$;
create trigger shift_capacity before insert on public.shift_signups
  for each row execute function public.enforce_shift_capacity();

-- ------------------------------------------------------------
-- 7. CONTACT, MODERATION (reports + blocks), PUSH
-- ------------------------------------------------------------
create table public.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  email      text not null,
  message    text not null check (char_length(message) <= 2000),
  handled    boolean not null default false,
  created_at timestamptz not null default now()
);

-- App Store / Play rules for user posts: report + block
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid references public.wall_posts(id) on delete cascade,
  need_id     uuid references public.needs(id) on delete cascade,
  reporter_id uuid references public.profiles(id) on delete set null,
  reason      text check (char_length(reason) <= 300),
  handled     boolean not null default false,
  created_at  timestamptz not null default now(),
  check (post_id is not null or need_id is not null)
);

create table public.blocks (
  blocker_id uuid references public.profiles(id) on delete cascade,
  blocked_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table public.push_subscriptions (   -- used once native push is added
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

-- Account deletion from inside the app (required by Apple and Google)
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ============================================================
-- ROW LEVEL SECURITY
-- anon = not signed in (website visitors); authenticated = app users.
-- ============================================================
alter table public.profiles           enable row level security;
alter table public.announcements      enable row level security;
alter table public.wall_posts         enable row level security;
alter table public.prayer_taps        enable row level security;
alter table public.needs              enable row level security;
alter table public.need_private       enable row level security;
alter table public.need_offers        enable row level security;
alter table public.meal_slots         enable row level security;
alter table public.events             enable row level security;
alter table public.rsvps              enable row level security;
alter table public.volunteers         enable row level security;
alter table public.shifts             enable row level security;
alter table public.shift_signups      enable row level security;
alter table public.contact_messages   enable row level security;
alter table public.reports            enable row level security;
alter table public.blocks             enable row level security;
alter table public.push_subscriptions enable row level security;

-- Admins can do everything everywhere
do $$ declare t text; begin
  foreach t in array array['profiles','announcements','wall_posts','prayer_taps','needs',
    'need_private','need_offers','meal_slots','events','rsvps','volunteers','shifts',
    'shift_signups','contact_messages','reports','blocks','push_subscriptions'] loop
    execute format('create policy "admin all" on public.%I for all using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Profiles: you see and edit only your own (admins see everyone via "admin all")
create policy "profiles read"   on public.profiles for select to authenticated using (id = auth.uid());
create policy "profiles update" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Announcements: everyone reads active ones
create policy "announcements read" on public.announcements for select using (active);

-- Wall: anyone submits (always pending); the public reads through wall_feed
create policy "wall submit" on public.wall_posts for insert to anon, authenticated
  with check (status = 'pending' and answered_at is null
              and (author_id is null or author_id = auth.uid()));
create policy "wall read approved" on public.wall_posts for select
  using (status in ('approved','featured'));
-- Hide the real name column from direct reads; admins use admin_wall()
revoke select on public.wall_posts from anon, authenticated;
grant  select (id, author_id, kind, status, answered_at, created_at) on public.wall_posts to anon, authenticated;
grant  select on public.wall_feed to anon, authenticated;

-- Prayer taps: signed-in users tap once, can un-tap; anyone can count
create policy "taps read"   on public.prayer_taps for select using (true);
create policy "taps add"    on public.prayer_taps for insert to authenticated with check (user_id = auth.uid());
create policy "taps remove" on public.prayer_taps for delete to authenticated using (user_id = auth.uid());

-- Needs: everyone reads approved/met; submissions go through submit_need()
create policy "needs read" on public.needs for select using (status in ('approved','met'));
create policy "offers add" on public.need_offers for insert to anon, authenticated
  with check (handled = false and (user_id is null or user_id = auth.uid()));
create policy "meal read"  on public.meal_slots for select to authenticated using (true);

-- Events: everyone reads; RSVPs are yours
create policy "events read" on public.events for select using (true);
create policy "rsvp read"   on public.rsvps for select to authenticated using (true);
create policy "rsvp own"    on public.rsvps for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Volunteers: anyone submits the heart form; only admins read it
create policy "volunteer submit" on public.volunteers for insert to anon, authenticated
  with check (status = 'new' and (user_id is null or user_id = auth.uid()));

-- Shifts: signed-in users see shifts and sign up/cancel themselves
create policy "shifts read"  on public.shifts for select to authenticated using (true);
create policy "signups read" on public.shift_signups for select to authenticated using (true);
create policy "signups own"  on public.shift_signups for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Contact: anyone submits
create policy "contact submit" on public.contact_messages for insert to anon, authenticated
  with check (handled = false);

-- Reports and blocks
create policy "report add" on public.reports for insert to authenticated
  with check (handled = false and reporter_id = auth.uid());
create policy "blocks own" on public.blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

-- Push: your own subscriptions only
create policy "push own" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Function access
revoke execute on function public.admin_wall(public.wall_status) from public, anon;
revoke execute on function public.admin_wall_posts(uuid[])   from public, anon;
grant  execute on function public.admin_wall_posts(uuid[])   to authenticated;
revoke execute on function public.delete_my_account()        from public, anon;
revoke execute on function public.mark_prayer_answered(uuid) from public, anon;
revoke execute on function public.claim_meal_slot(uuid)      from public, anon;
revoke execute on function public.release_meal_slot(uuid)    from public, anon;
grant  execute on function public.admin_wall(public.wall_status) to authenticated;
grant  execute on function public.delete_my_account()        to authenticated;
grant  execute on function public.mark_prayer_answered(uuid) to authenticated;
grant  execute on function public.claim_meal_slot(uuid)      to authenticated;
grant  execute on function public.release_meal_slot(uuid)    to authenticated;
grant  execute on function public.submit_need(text,text,text,text,text,text,text,text,text,text) to anon, authenticated;

-- ============================================================
-- After running: sign in to the app once as Cara (and yourself), then run:
--   update public.profiles set is_admin = true
--   where id = (select id from auth.users where email = 'hello@thejesusbarn.org');
-- ============================================================

-- ============================================================
-- The Jesus Barn — table permissions for the Data API
-- Supabase projects created after May 30, 2026 no longer give the app's roles automatic
-- access to new tables, so these grants say exactly what each role may touch.
-- Row Level Security (in schema.sql) still decides WHICH rows; this decides which tables.
-- Safe to run more than once.
-- ============================================================

-- Signed-in members (admins are members too; RLS limits what each person can do)
grant select, insert, update, delete on
  public.profiles, public.announcements, public.prayer_taps, public.needs, public.need_private,
  public.need_offers, public.meal_slots, public.events, public.rsvps, public.volunteers,
  public.shifts, public.shift_signups, public.contact_messages, public.reports, public.blocks,
  public.push_subscriptions
to authenticated;

-- Wall posts: never a table-wide SELECT, so anonymous authors stay hidden.
-- Reading goes through the column grant in schema.sql, wall_feed, and the admin functions.
grant insert, update, delete on public.wall_posts to authenticated;
grant insert on public.wall_posts to anon;

-- Visitors who aren't signed in: read public content, submit the public forms
grant select on public.announcements, public.events, public.needs, public.prayer_taps to anon;
grant insert on public.need_offers, public.volunteers, public.contact_messages to anon;

-- Views and helpers the security rules rely on
grant select on public.wall_feed to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;

-- Server-side tools (future email webhooks, Edge Functions)
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
