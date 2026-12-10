-- Интерсити 2: пока смена source=bot и status=active — ежедневные списания без лимита 6.
-- После 6 оплаченных дней водитель может выключить (min_end_at); ended → не списываем.
-- source=import без next_charge_at — бот не автосписывает (как раньше).

-- 1) Снять потолок charge_count <= 6 (иначе день 7+ упадёт на CHECK).
alter table public.shifts drop constraint if exists shifts_charge_count_check;

alter table public.shifts
  add constraint shifts_charge_count_check
  check (charge_count >= 0);

-- 2) source=bot|import (идемпотентно — на проде уже есть из ops / PR #43).
alter table public.shifts
  add column if not exists source text not null default 'bot';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'shifts_source_check'
  ) then
    alter table public.shifts
      add constraint shifts_source_check
      check (source in ('bot', 'import'));
  end if;
end
$$;

comment on column public.shifts.source is
  'bot = смена включена через Telegram-бота (ежедневный cron 00:00 МСК без лимита 6); import = импорт/диспетчерская Fleet (без автосписаний бота).';

create index if not exists shifts_billing_due_bot_idx
  on public.shifts (next_charge_at)
  where status = 'active'
    and source = 'bot'
    and next_charge_at is not null;

-- Импорт: очередь полуночи не держим.
update public.shifts
set next_charge_at = null
where source = 'import'
  and status in ('active', 'pending')
  and next_charge_at is not null;

-- Активные bot-смены, у которых старый код обнулил next_charge_at на 6-м дне — снова в очередь.
update public.shifts
set next_charge_at = (
  (date_trunc('day', (now() at time zone 'Europe/Moscow')) + interval '1 day')
  at time zone 'Europe/Moscow'
)
where status = 'active'
  and source = 'bot'
  and next_charge_at is null
  and charge_count >= 6;

-- 3) Пауза биллинга без очистки next_charge_at (идемпотентно).
create or replace function public.i2_shift_billing_paused()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (select lower(trim(value)) from private.settings where key = 'intercity2_shift_billing_paused'),
    ''
  ) in ('1', 'true', 'yes', 'on');
$$;

grant execute on function public.i2_shift_billing_paused() to service_role, anon, authenticated;

create or replace function private.run_i2_shift_billing()
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  paused text := coalesce((select value from private.settings where key = 'intercity2_shift_billing_paused'), '');
  base text := (select value from private.settings where key = 'intercity2_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'intercity2_billing_secret'),
    (select value from private.settings where key = 'intercity2_bot_webhook_secret'),
    ''
  );
begin
  if paused in ('1', 'true', 'yes', 'on') then
    return 0;
  end if;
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
$function$;
