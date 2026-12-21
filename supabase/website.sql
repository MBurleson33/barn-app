-- ============================================================
-- The Jesus Barn — tables the WEBSITE needs (run once, after schema.sql)
-- Inventory (inventory.thejesusbarn.org), old homepage signups, and a marker so the
-- one-time copy from Google Sheets can't run twice.
-- Only the website's server (secret key) can read or write these. No policies are
-- created for app members, so Row Level Security blocks everyone else.
-- Safe to run more than once.
-- ============================================================

create table if not exists public.inventory_items (
  id         text primary key default replace(gen_random_uuid()::text, '-', ''),
  name       text not null check (char_length(name) between 1 and 120),
  category   text not null default '' check (char_length(category) <= 60),
  qty        text not null default '1' check (char_length(qty) <= 12),
  location   text not null default '' check (char_length(location) <= 120),
  notes      text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
create unique index if not exists inventory_items_name_key on public.inventory_items (lower(name));

create table if not exists public.inventory_log (
  id         text primary key default replace(gen_random_uuid()::text, '-', ''),
  item_id    text not null references public.inventory_items(id) on delete cascade,
  used_on    date not null default current_date,
  used_by    text not null default '' check (char_length(used_by) <= 80),
  note       text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists inventory_log_item on public.inventory_log (item_id, used_on desc);

create table if not exists public.legacy_signups (   -- the old homepage "Get Involved" form
  id         uuid primary key default gen_random_uuid(),
  name       text not null default '',
  email      text not null default '',
  phone      text not null default '',
  role       text not null default '',
  message    text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.site_migrations (
  key text primary key,
  ran_at timestamptz not null default now(),
  summary jsonb
);

alter table public.inventory_items enable row level security;
alter table public.inventory_log   enable row level security;
alter table public.legacy_signups  enable row level security;
alter table public.site_migrations enable row level security;

-- Admins signed in to the app can see inventory and old signups too (read-only for now).
drop policy if exists "admin read" on public.inventory_items;
drop policy if exists "admin read" on public.inventory_log;
drop policy if exists "admin read" on public.legacy_signups;
create policy "admin read" on public.inventory_items for select to authenticated using (public.is_admin());
create policy "admin read" on public.inventory_log   for select to authenticated using (public.is_admin());
create policy "admin read" on public.legacy_signups  for select to authenticated using (public.is_admin());
grant select on public.inventory_items, public.inventory_log, public.legacy_signups to authenticated;

-- The website's server
grant all on public.inventory_items, public.inventory_log, public.legacy_signups, public.site_migrations to service_role;
