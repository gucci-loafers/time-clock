-- Emails last month's punches to everyone who has turned it on in their profile.
-- Run once in Supabase: Dashboard > SQL Editor. Safe to run again.
-- The emails themselves are sent by supabase/functions/monthly-export.

create extension if not exists pg_cron with schema pg_catalog; -- runs jobs on a schedule
create extension if not exists pg_net with schema extensions;  -- lets the job call the function

/* ---------- Settings, one row per user ---------- */

create table if not exists public.auto_exports (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  format text not null default 'xlsx' check (format in ('xlsx', 'csv')),
  time_zone text not null default 'UTC',
  last_sent date -- the last month that was emailed, as its first day
);

alter table public.auto_exports enable row level security;

drop policy if exists "Users see their own setting" on public.auto_exports;
create policy "Users see their own setting" on public.auto_exports
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.auto_exports from public, anon, authenticated;
grant select on public.auto_exports to authenticated;

-- Called by the switch on the profile page
create or replace function public.save_auto_export(p_enabled boolean, p_format text, p_time_zone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not logged in.';
  end if;
  perform now() at time zone p_time_zone; -- fails if the time zone is unknown

  insert into public.auto_exports (user_id, enabled, format, time_zone)
  values (auth.uid(), p_enabled, p_format, p_time_zone)
  on conflict (user_id) do update set
    enabled = excluded.enabled,
    format = excluded.format,
    time_zone = excluded.time_zone;
end;
$$;

/* ---------- Used by the monthly-export function ---------- */

-- A random password shared by the scheduled job and the function, so nobody else can start it.
-- It is made here and never leaves Supabase.
select vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'monthly_export_secret')
where not exists (select 1 from vault.secrets where name = 'monthly_export_secret');

create or replace function public.check_export_secret(p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_secret is null or p_secret is distinct from (
    select decrypted_secret from vault.decrypted_secrets where name = 'monthly_export_secret'
  ) then
    raise exception 'Wrong secret.';
  end if;
end;
$$;

-- Everyone who should get an email for the month, with their finished punches.
-- The month starts and ends at midnight in the user's own time zone.
create or replace function public.get_auto_exports(p_secret text, p_month date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_export_secret(p_secret);

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', a.user_id,
      'email', u.email,
      'format', a.format,
      'time_zone', a.time_zone,
      'shifts', p.shifts
    )), '[]'::jsonb)
    from public.auto_exports a
    join auth.users u on u.id = a.user_id
    cross join lateral (
      select jsonb_agg(jsonb_build_object(
        'started_at', s.started_at,
        'ended_at', s.ended_at,
        'original_started_at', s.original_started_at,
        'original_ended_at', s.original_ended_at
      ) order by s.started_at) as shifts
      from public.shifts s
      where s.user_id = a.user_id
        and s.ended_at is not null
        and s.started_at >= (p_month::timestamp at time zone a.time_zone)
        and s.started_at < ((p_month + interval '1 month') at time zone a.time_zone)
    ) p
    where a.enabled
      and a.last_sent is distinct from p_month
      and u.email_confirmed_at is not null
      and p.shifts is not null
  );
end;
$$;

-- Remembers that the email was sent, so it is not sent twice.
-- A month that has not ended is not remembered, so testing with it is harmless.
create or replace function public.mark_auto_export(p_secret text, p_user_id uuid, p_month date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_export_secret(p_secret);
  update public.auto_exports set last_sent = greatest(last_sent, p_month)
  where user_id = p_user_id and p_month < date_trunc('month', now() at time zone 'UTC');
end;
$$;

/* ---------- The schedule ---------- */

-- Starts the function. Without a date it sends last month.
create or replace function public.send_monthly_exports(p_month date default null)
returns bigint
language sql
security definer
set search_path = ''
as $$
  select net.http_post(
    url := 'https://nhxatxjgtkcqrtyexbkc.supabase.co/functions/v1/monthly-export',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-export-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'monthly_export_secret')
    ),
    body := jsonb_build_object('month', coalesce(
      date_trunc('month', p_month::timestamp),
      date_trunc('month', now() at time zone 'UTC') - interval '1 month'
    )::date),
    timeout_milliseconds := 150000
  );
$$;

-- 12:00 UTC on the 1st (13:00 in Norway), late enough that night shifts from the 31st are finished.
-- It runs again at 13:00 and 14:00 to retry emails that failed. Nobody gets the same month twice.
select cron.schedule('monthly-export', '0 12-14 1 * *', 'select public.send_monthly_exports()');

/* ---------- Who may call what ---------- */

revoke all on function public.save_auto_export(boolean, text, text) from public, anon;
revoke all on function public.check_export_secret(text) from public, anon, authenticated;
revoke all on function public.get_auto_exports(text, date) from public, anon, authenticated;
revoke all on function public.mark_auto_export(text, uuid, date) from public, anon, authenticated;
revoke all on function public.send_monthly_exports(date) from public, anon, authenticated;

grant execute on function public.save_auto_export(boolean, text, text) to authenticated;
grant execute on function public.get_auto_exports(text, date) to service_role;
grant execute on function public.mark_auto_export(text, uuid, date) to service_role;

notify pgrst, 'reload schema';

-- Expected: one row, with active = true
select jobname, schedule, active from cron.job where jobname = 'monthly-export';
