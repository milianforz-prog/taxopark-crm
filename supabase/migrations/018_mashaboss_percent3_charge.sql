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

-- Остановлено до выполнения: функция ничего не вызывает.
create or replace function private.run_mb_percent3_charge1500() returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  return 0;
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
