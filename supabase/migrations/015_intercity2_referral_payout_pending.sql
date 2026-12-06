-- Интерсити 2: реферальный бонус не начисляется сразу при approve.
-- При успешной плате за подключение создаётся payout status=pending.
-- Когда баланс водителя снова ≥ 0 (долг −3000 покрыт), payout → paid + ledger + bonus_balance.
-- Settlement: refresh() водителя + cron ?task=referral_settle.

create table if not exists public.i2_referral_payouts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.i2_staff (id) on delete cascade,
  driver_id text not null,
  application_id uuid references public.i2_park_applications (id) on delete set null,
  connect_fee_id uuid not null references public.i2_connect_fees (id) on delete cascade,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'paid')),
  bonus_ledger_id uuid references public.i2_staff_bonus_ledger (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

-- одна выплата на одну плату за подключение
create unique index if not exists i2_referral_payouts_fee_uidx
  on public.i2_referral_payouts (connect_fee_id);

create index if not exists i2_referral_payouts_pending_idx
  on public.i2_referral_payouts (driver_id)
  where status = 'pending';

create index if not exists i2_referral_payouts_staff_idx
  on public.i2_referral_payouts (staff_id, created_at desc);

alter table public.i2_referral_payouts enable row level security;
drop policy if exists "staff read i2_referral_payouts" on public.i2_referral_payouts;
create policy "staff read i2_referral_payouts" on public.i2_referral_payouts
  for select to authenticated using (public.is_staff());

comment on table public.i2_referral_payouts is
  'Реферальный бонус сотруднику: pending до погашения долга подключения (drivers.balance >= 0), затем paid + ledger.';

-- Cron: settlement каждые 15 минут (МСК-независимо, UTC).
create or replace function private.run_i2_referral_settle() returns bigint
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
    url := rtrim(base, '/') || '?task=referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-i2-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname = 'i2-referral-settle';

select cron.schedule(
  'i2-referral-settle',
  '*/15 * * * *',
  'select private.run_i2_referral_settle()'
);
