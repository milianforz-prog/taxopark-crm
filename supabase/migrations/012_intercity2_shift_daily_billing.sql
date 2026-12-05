-- Интерсити 2: ежедневное списание смены 6 дней (00:00 Europe/Moscow).
-- Колонки расписания + cron → Edge Function ?task=shift_billing.

alter table public.shifts
  add column if not exists last_charged_at timestamptz,
  add column if not exists next_charge_at timestamptz,
  add column if not exists charge_count integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'shifts_charge_count_check'
  ) then
    alter table public.shifts
      add constraint shifts_charge_count_check
      check (charge_count >= 0 and charge_count <= 6);
  end if;
end
$$;

create index if not exists shifts_billing_due_idx
  on public.shifts (next_charge_at)
  where status = 'active' and next_charge_at is not null;

-- Активные смены уже оплатили день 1 при включении — планируем остаток с ближайшей полуночи МСК.
update public.shifts
set
  charge_count = greatest(charge_count, 1),
  last_charged_at = coalesce(last_charged_at, started_at),
  next_charge_at = case
    when status = 'active'
      and greatest(charge_count, 1) < 6
      and started_at > (now() - interval '6 days')
    then (
      (date_trunc('day', (now() at time zone 'Europe/Moscow')) + interval '1 day')
      at time zone 'Europe/Moscow'
    )
    else null
  end
where status = 'active'
  and (charge_count < 1 or next_charge_at is null);

create or replace function private.run_i2_shift_billing() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'intercity2_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'intercity2_billing_secret'),
    (select value from private.settings where key = 'intercity2_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.intercity2_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_billing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-i2-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

-- 00:00 Europe/Moscow = 21:00 UTC (МСК без перехода на летнее время).
select cron.unschedule(jobid)
from cron.job
where jobname = 'i2-shift-billing';

select cron.schedule(
  'i2-shift-billing',
  '0 21 * * *',
  'select private.run_i2_shift_billing()'
);
