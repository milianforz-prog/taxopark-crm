-- Интерсити 2: путь «новый/уже работаю», цены смен по классу авто, причина снятия, cron отчётов.
-- URL функции читается из private.settings.intercity2_bot_fn_url (задаётся при деплое).

alter table public.i2_telegram
  add column if not exists path text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'i2_telegram_path_check'
  ) then
    alter table public.i2_telegram
      add constraint i2_telegram_path_check
      check (path is null or path in ('new', 'existing'));
  end if;
end
$$;

alter table public.shifts
  add column if not exists ended_reason text;

create table if not exists public.i2_shift_class_prices (
  car_class text primary key
    check (car_class in ('econom', 'comfort', 'comfort_plus', 'business')),
  price numeric(12, 2) not null check (price > 0),
  updated_at timestamptz not null default now(),
  updated_by_telegram_id bigint
);

alter table public.i2_shift_class_prices enable row level security;
drop policy if exists "staff read i2_shift_class_prices" on public.i2_shift_class_prices;
create policy "staff read i2_shift_class_prices" on public.i2_shift_class_prices
  for select to authenticated using (public.is_staff());

create or replace function private.run_i2_shift_report() returns bigint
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
    url := rtrim(base, '/') || '?task=shift_report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-i2-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname in ('i2-shift-report-morning', 'i2-shift-report-evening');

select cron.schedule('i2-shift-report-morning', '0 6 * * *', 'select private.run_i2_shift_report()');
select cron.schedule('i2-shift-report-evening', '0 18 * * *', 'select private.run_i2_shift_report()');
