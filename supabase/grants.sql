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
