-- Один проход 10.12.2026 08:00 Europe/Moscow, только парк «Империя»:
-- условие «6% смена» / «8% смена» → 3%, затем списание 1500 ₽ тем, у кого в итоге 3%.
-- До 08:00 функция выходит без записи. Секрет задания отдельный и не включает другие cron.
-- Интерсити 2 и объекты i2_* не меняются.

create table if not exists public.imperia_flat_charge_jobs (
  job_key text primary key,
  report jsonb,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.imperia_flat_charge_log (
  job_key text not null,
  driver_id text not null,
  driver_name text,
  phone text,
  from_percent int,
  switched boolean not null default false,
  percent_ok boolean not null default false,
  charge_ok boolean not null default false,
  skip_reason text,
  error text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (job_key, driver_id)
);

alter table public.imperia_flat_charge_jobs enable row level security;
alter table public.imperia_flat_charge_log enable row level security;

revoke all on public.imperia_flat_charge_jobs from public, anon, authenticated;
revoke all on public.imperia_flat_charge_log from public, anon, authenticated;
grant select, insert, update, delete on public.imperia_flat_charge_jobs to service_role;
grant select, insert, update, delete on public.imperia_flat_charge_log to service_role;

create or replace function public.imperia_put_setting(p_key text, p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_key is distinct from 'imperia_morning_flat_secret' then
    raise exception 'key not allowed';
  end if;
  if p_value is null or length(btrim(p_value)) < 8 then
    raise exception 'empty';
  end if;
  insert into private.settings (key, value)
  values (p_key, btrim(p_value))
  on conflict (key) do update set value = excluded.value;
end;
$$;

revoke all on function public.imperia_put_setting(text, text) from public, anon, authenticated;
grant execute on function public.imperia_put_setting(text, text) to service_role;

create or replace function public.imperia_flat_claim(
  p_job text,
  p_driver text,
  p_name text,
  p_phone text,
  p_from_percent int
)
returns table(
  percent_ok boolean,
  charge_ok boolean,
  claimed boolean,
  skip_reason text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_percent boolean;
  v_charge boolean;
  v_skip text;
begin
  insert into public.imperia_flat_charge_log (job_key, driver_id, driver_name, phone, from_percent)
  values (p_job, p_driver, p_name, p_phone, p_from_percent)
  on conflict (job_key, driver_id) do nothing;

  update public.imperia_flat_charge_log as l
  set claimed_at = now(),
      driver_name = coalesce(p_name, l.driver_name),
      phone = coalesce(p_phone, l.phone)
  where l.job_key = p_job
    and l.driver_id = p_driver
    and l.skip_reason is null
    and not l.charge_ok
    and (l.claimed_at is null or l.claimed_at < now() - interval '8 minutes')
  returning l.percent_ok, l.charge_ok, l.skip_reason into v_percent, v_charge, v_skip;

  if found then
    return query select v_percent, v_charge, true, v_skip;
    return;
  end if;

  select l.percent_ok, l.charge_ok, l.skip_reason
  into v_percent, v_charge, v_skip
  from public.imperia_flat_charge_log as l
  where l.job_key = p_job and l.driver_id = p_driver;

  return query select coalesce(v_percent, false), coalesce(v_charge, false), false, v_skip;
end;
$$;

revoke all on function public.imperia_flat_claim(text, text, text, text, int) from public, anon, authenticated;
grant execute on function public.imperia_flat_claim(text, text, text, text, int) to service_role;

create or replace function private.run_imperia_morning_flat()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  select value into base from private.settings where key = 'imperia_bot_fn_url';
  select value into secret from private.settings where key = 'imperia_morning_flat_secret';
  if base is null or base = '' or secret is null or secret = '' then
    return;
  end if;
  perform net.http_post(
    url := rtrim(base, '/') || '?task=morning_flat',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-imperia-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

create or replace function public.imperia_unschedule_morning_flat()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  jid bigint;
begin
  for jid in
    select jobid from cron.job where jobname = 'imperia-morning-flat-2026-12-10'
  loop
    perform cron.unschedule(jid);
  end loop;
end;
$$;

revoke all on function public.imperia_unschedule_morning_flat() from public, anon, authenticated;
grant execute on function public.imperia_unschedule_morning_flat() to service_role;

-- 08:00–08:55 Europe/Moscow = 05:00–05:55 UTC, только 10 декабря 2026.
select cron.unschedule(jobid)
from cron.job
where jobname = 'imperia-morning-flat-2026-12-10';

select cron.schedule(
  'imperia-morning-flat-2026-12-10',
  '*/5 5 10 12 *',
  'select private.run_imperia_morning_flat()'
);
