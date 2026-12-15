-- Интерсити 2: рефералка водитель → водитель.
-- 1000 ₽ на баланс Яндекс Про пригласившему, когда приглашённый закрыл минус.
-- Выплаты выключены, пока intercity2_driver_referral_enabled не станет 1.
-- Не трогает i2_staff, i2_referral_payouts и сводку parkWide.

create table if not exists public.i2_driver_invite_codes (
  driver_id text primary key,
  telegram_id bigint not null,
  code text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.i2_driver_referrals (
  id uuid primary key,
  inviter_driver_id text not null,
  inviter_telegram_id bigint not null,
  invitee_telegram_id bigint not null,
  invitee_driver_id text,
  application_id uuid references public.i2_park_applications (id) on delete set null,
  code_used text not null,
  code_source text not null check (code_source in ('manual', 'link')),
  invitee_phone_key text,
  invitee_license text,
  status text not null check (status in (
    'applied', 'approved', 'qualified', 'held', 'paid', 'rejected', 'expired', 'failed'
  )),
  reject_reason text,
  hold_reason text,
  amount numeric(12, 2) not null default 1000 check (amount > 0),
  fleet_idempotency_key text not null unique,
  fleet_tx_id text,
  approved_at timestamptz,
  expires_at timestamptz,
  qualified_at timestamptz,
  paid_at timestamptz,
  decided_by_telegram_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists i2_driver_referrals_invitee_tg_uidx
  on public.i2_driver_referrals (invitee_telegram_id)
  where status not in ('rejected', 'expired');

create unique index if not exists i2_driver_referrals_invitee_phone_uidx
  on public.i2_driver_referrals (invitee_phone_key)
  where invitee_phone_key is not null
    and status not in ('rejected', 'expired');

create unique index if not exists i2_driver_referrals_invitee_driver_uidx
  on public.i2_driver_referrals (invitee_driver_id)
  where invitee_driver_id is not null
    and status not in ('rejected', 'expired');

create index if not exists i2_driver_referrals_inviter_paid_idx
  on public.i2_driver_referrals (inviter_driver_id, paid_at);

create index if not exists i2_driver_referrals_settle_idx
  on public.i2_driver_referrals (status, expires_at)
  where status in ('approved', 'qualified', 'failed');

alter table public.i2_park_applications
  add column if not exists referrer_driver_id text;
alter table public.i2_park_applications
  add column if not exists invite_code_used text;

create index if not exists i2_park_applications_referrer_driver_idx
  on public.i2_park_applications (referrer_driver_id)
  where referrer_driver_id is not null;

alter table public.i2_driver_invite_codes enable row level security;
alter table public.i2_driver_referrals enable row level security;

drop policy if exists "staff read i2_driver_invite_codes" on public.i2_driver_invite_codes;
create policy "staff read i2_driver_invite_codes" on public.i2_driver_invite_codes
  for select to authenticated using (public.is_staff());

drop policy if exists "staff read i2_driver_referrals" on public.i2_driver_referrals;
create policy "staff read i2_driver_referrals" on public.i2_driver_referrals
  for select to authenticated using (public.is_staff());

comment on table public.i2_driver_invite_codes is
  'Код приглашения водителя Интерсити 2. Префикс ссылки inv_. Не код сотрудника.';
comment on table public.i2_driver_referrals is
  'Приглашение водитель → водитель: 1000 ₽ на Fleet после закрытия минуса. Выплаты по флагу intercity2_driver_referral_enabled.';

-- Выключатель. Этот деплой оставляет его выключенным.
insert into private.settings (key, value)
values ('intercity2_driver_referral_enabled', '0')
on conflict (key) do update set value = '0';

create or replace function private.run_i2_driver_referral_settle() returns bigint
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
    url := rtrim(base, '/') || '?task=driver_referral_settle',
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
where jobname = 'i2-driver-referral-settle';

select cron.schedule(
  'i2-driver-referral-settle',
  '*/15 * * * *',
  'select private.run_i2_driver_referral_settle()'
);
