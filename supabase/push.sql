-- ============================================================
-- Phone notifications: Supabase tells the website's /api/push when
--   • a new gathering is added            → "New gatherings" subscribers
--   • a need is approved                  → "Neighbors in need" subscribers
--   • a new need or wall post comes in    → admins ("Waiting for review")
-- Run once in Supabase → SQL Editor. Safe to run again.
-- ============================================================
create extension if not exists pg_net;

-- Shared key so only this database can call /api/push. Made here; you never type it.
create table if not exists public.push_settings (name text primary key, value text not null);
alter table public.push_settings enable row level security;          -- no policies: app users can't read it
insert into public.push_settings (name, value) values ('hook', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (name) do nothing;

-- Each notification is sent once
create table if not exists public.push_log (key text primary key, sent_at timestamptz not null default now());
alter table public.push_log enable row level security;

grant all on public.push_settings, public.push_log to service_role;
revoke all on public.push_settings, public.push_log from anon, authenticated;

create or replace function public.notify_push() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare k text;
begin
  -- needs: only new submissions and the moment one is approved
  if tg_table_name = 'needs' and tg_op = 'UPDATE' then   -- nested: events/wall rows have no "status" to compare
    if not (new.status = 'approved' and old.status is distinct from 'approved') then
      return new;
    end if;
  end if;
  select value into k from public.push_settings where name = 'hook';
  perform net.http_post(
    url     := 'https://thejesusbarn.org/api/push',
    body    := jsonb_build_object('table', tg_table_name, 'id', new.id, 'key', k),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 8000
  );
  return new;
exception when others then
  return new;  -- a notification problem must never block saving
end $$;
revoke execute on function public.notify_push() from public, anon, authenticated;

drop trigger if exists push_events on public.events;
create trigger push_events after insert on public.events for each row execute function public.notify_push();

drop trigger if exists push_needs on public.needs;
create trigger push_needs after insert or update of status on public.needs for each row execute function public.notify_push();

drop trigger if exists push_wall on public.wall_posts;
create trigger push_wall after insert on public.wall_posts for each row execute function public.notify_push();
