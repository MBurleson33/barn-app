-- ============================================================
-- Fill in a new member's name from Google / Apple when the provider shares it.
-- Safe to run more than once. (Already included in schema.sql for fresh setups.)
-- ============================================================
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
