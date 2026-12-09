-- Bot-only midnight shift billing (idempotent; prod may already have column from earlier apply).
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
