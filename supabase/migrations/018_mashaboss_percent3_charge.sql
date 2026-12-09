-- Маша Босс: очередь на 10 декабря 2026, 08:00 МСК.
-- Fleet API не принимает время списания и смены условия работы, поэтому
-- процент 3% и разовое списание 1500 ₽ делает только этот cron.
-- Интерсити 2 (i2-* / intercity2_*) здесь не затрагивается.

create table if not exists public.mb_deferred_fleet_ops (
  op text not null,
  driver_id text not null,
  park_id uuid not null,
  percent_ok boolean not null default false,
  charge_ok boolean not null default false,
  attempts integer not null default 0,
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (op, driver_id)
);

create index if not exists mb_deferred_fleet_ops_pending_idx
  on public.mb_deferred_fleet_ops (park_id, op)
  where percent_ok = false or charge_ok = false;

alter table public.mb_deferred_fleet_ops enable row level security;

drop policy if exists "staff read mb_deferred_fleet_ops" on public.mb_deferred_fleet_ops;
create policy "staff read mb_deferred_fleet_ops" on public.mb_deferred_fleet_ops
  for select to authenticated using (public.is_staff());

insert into private.settings (key, value)
select 'mashaboss_billing_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
where not exists (
  select 1 from private.settings where key = 'mashaboss_billing_secret'
);

create or replace function public.mb_bot_billing_secret()
returns text
language sql stable security definer set search_path = '' as $$
  select value from private.settings where key = 'mashaboss_billing_secret';
$$;

revoke all on function public.mb_bot_billing_secret() from public;
revoke all on function public.mb_bot_billing_secret() from anon;
revoke all on function public.mb_bot_billing_secret() from authenticated;
grant execute on function public.mb_bot_billing_secret() to service_role;

insert into public.mb_deferred_fleet_ops (op, driver_id, park_id)
select
  'percent3_charge1500_20261210',
  d.id,
  d.park_id
from public.drivers d
where d.park_id = '42d1e30f-0b0b-48f5-9135-ec4a825a22b4'
  and d.work_status is distinct from 'fired'
on conflict (op, driver_id) do nothing;

create or replace function private.run_mb_percent3_charge1500() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'mashaboss_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'mashaboss_billing_secret'),
    (select value from private.settings where key = 'mashaboss_bot_webhook_secret'),
    ''
  );
begin
  -- 08:00–10:00 МСК 10 декабря 2026 = 05:00–07:00 UTC. Раньше и позже — ничего не шлём.
  if now() < timestamptz '2026-12-10 05:00:00+00'
     or now() >= timestamptz '2026-12-10 07:00:00+00' then
    return 0;
  end if;
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.mashaboss_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=percent3_charge1500',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-mb-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

create or replace function public.mb_unschedule_percent3_charge() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'mb-percent3-charge-20261210';
end;
$$;

revoke all on function public.mb_unschedule_percent3_charge() from public;
revoke all on function public.mb_unschedule_percent3_charge() from anon;
revoke all on function public.mb_unschedule_percent3_charge() from authenticated;
grant execute on function public.mb_unschedule_percent3_charge() to service_role;

select cron.unschedule(jobid)
from cron.job
where jobname = 'mb-percent3-charge-20261210';

-- Каждую минуту 05:00–06:59 UTC 10 декабря = 08:00–09:59 МСК.
select cron.schedule(
  'mb-percent3-charge-20261210',
  '*/1 5-6 10 12 *',
  'select private.run_mb_percent3_charge1500()'
);
