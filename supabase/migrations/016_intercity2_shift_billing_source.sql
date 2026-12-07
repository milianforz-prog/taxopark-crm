-- Bot-only midnight shift billing.
-- source=import (Fleet/dispatcher) → no daily auto debit; stay on dispatcher rules.
-- source=bot (Telegram buy/enable shift AFTER registration) → cron ?task=shift_billing.
-- Linking Telegram alone must NOT switch a driver onto bot cron.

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
  'bot = смена включена через Telegram-бота (ежедневный cron 00:00 МСК); import = импорт/диспетчерская Fleet (без автосписаний бота). Привязка TG сама по себе source не меняет.';

-- Смены без bot day-1 списания рядом со стартом — диспетчер/импорт (не ставить в очередь cron).
update public.shifts s
set source = 'import'
where s.source = 'bot'
  and not exists (
    select 1
    from public.transactions t
    where t.driver_id = s.driver_id
      and t.amount < 0
      and t.description like 'Смена Интерсити 2 (%'
      and t.description not like 'Смена Интерсити 2 (ежедневно)%'
      and t.event_at between s.started_at - interval '5 minutes'
                         and s.started_at + interval '30 minutes'
  );

-- Явный бот day-1 (не «ежедневно») рядом со стартом — оставить/вернуть bot.
update public.shifts s
set source = 'bot'
where exists (
  select 1
  from public.transactions t
  where t.driver_id = s.driver_id
    and t.amount < 0
    and t.description like 'Смена Интерсити 2 (%'
    and t.description not like 'Смена Интерсити 2 (ежедневно)%'
    and t.event_at between s.started_at - interval '5 minutes'
                       and s.started_at + interval '30 minutes'
);

-- Импорт/диспетчер: выключить очередь полуночного биллинга.
update public.shifts
set next_charge_at = null
where source = 'import'
  and status in ('active', 'pending')
  and next_charge_at is not null;

create index if not exists shifts_billing_due_bot_idx
  on public.shifts (next_charge_at)
  where status = 'active'
    and source = 'bot'
    and next_charge_at is not null;
