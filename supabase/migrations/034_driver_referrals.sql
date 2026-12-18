-- Рефералка водитель → водитель для Джигит, Амира и Финик.
-- Условия как в Интерсити 2: 1000 ₽ пригласившему, когда приглашённый закрыл минус
-- платы за подключение, в течение 30 дней, не больше 100 выплат за календарный месяц МСК.
-- Интерсити 2 и Маша Босс эта миграция не трогает: не меняет их таблицы, флаги и cron.

-- Джигит

alter table public.jigit_park_applications
  add column if not exists referrer_driver_id text,
  add column if not exists invite_code_used text;

create table if not exists public.jigit_driver_invite_codes (
  driver_id text primary key,
  code text not null,
  telegram_id bigint not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists jigit_driver_invite_codes_code_uidx
  on public.jigit_driver_invite_codes (code);

create table if not exists public.jigit_driver_referrals (
  id uuid primary key default gen_random_uuid(),
  inviter_driver_id text not null,
  inviter_telegram_id bigint,
  invitee_telegram_id bigint not null,
  invitee_name text,
  invitee_phone text,
  invitee_license text,
  invitee_driver_id text,
  application_id uuid references public.jigit_park_applications(id) on delete set null,
  code text not null,
  code_source text not null default 'manual',
  amount numeric not null default 1000,
  status text not null default 'applied',
  hold_reason text,
  fleet_tx_id text,
  fleet_idempotency_key text,
  fleet_attempts integer not null default 0,
  approved_at timestamptz,
  qualified_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint jigit_driver_referrals_source_chk check (code_source in ('manual', 'link')),
  constraint jigit_driver_referrals_status_chk check (
    status in ('applied', 'approved', 'qualified', 'held', 'paid', 'rejected', 'expired', 'failed')
  )
);

create unique index if not exists jigit_driver_referrals_idem_uidx
  on public.jigit_driver_referrals (fleet_idempotency_key)
  where fleet_idempotency_key is not null;

create unique index if not exists jigit_driver_referrals_invitee_tg_uidx
  on public.jigit_driver_referrals (invitee_telegram_id)
  where status not in ('rejected', 'expired');

create unique index if not exists jigit_driver_referrals_invitee_phone_uidx
  on public.jigit_driver_referrals (invitee_phone)
  where invitee_phone is not null and status not in ('rejected', 'expired');

create unique index if not exists jigit_driver_referrals_invitee_driver_uidx
  on public.jigit_driver_referrals (invitee_driver_id)
  where invitee_driver_id is not null and status not in ('rejected', 'expired');

alter table public.jigit_driver_invite_codes enable row level security;
alter table public.jigit_driver_referrals enable row level security;
revoke all on table public.jigit_driver_invite_codes from anon, authenticated;
revoke all on table public.jigit_driver_referrals from anon, authenticated;
grant select, insert, update, delete on table public.jigit_driver_invite_codes to service_role;
grant select, insert, update, delete on table public.jigit_driver_referrals to service_role;

insert into private.settings (key, value)
select 'jigit_driver_referral_enabled', '1'
where not exists (
  select 1 from private.settings where key = 'jigit_driver_referral_enabled'
);

create or replace function public.jigit_driver_referral_enabled()
returns text
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    (select value from private.settings where key = 'jigit_driver_referral_enabled'),
    '0'
  );
$$;

revoke all on function public.jigit_driver_referral_enabled() from public, anon, authenticated;
grant execute on function public.jigit_driver_referral_enabled() to service_role;

create or replace function private.run_jigit_driver_referral() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'jigit_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'jigit_billing_secret'),
    ''
  );
begin
  if base is null or position('jigit-bot' in base) = 0 then
    raise exception 'jigit driver referral url is not jigit-bot';
  end if;
  if length(trim(secret)) < 20 then
    raise exception 'jigit billing secret is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=driver_referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-jigit-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function private.run_jigit_driver_referral() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'jigit-driver-referral-settle';

select cron.schedule(
  'jigit-driver-referral-settle',
  '*/15 * * * *',
  'select private.run_jigit_driver_referral()'
);

-- Амира

alter table public.amira_park_applications
  add column if not exists referrer_driver_id text,
  add column if not exists invite_code_used text;

create table if not exists public.amira_driver_invite_codes (
  driver_id text primary key,
  code text not null,
  telegram_id bigint not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists amira_driver_invite_codes_code_uidx
  on public.amira_driver_invite_codes (code);

create table if not exists public.amira_driver_referrals (
  id uuid primary key default gen_random_uuid(),
  inviter_driver_id text not null,
  inviter_telegram_id bigint,
  invitee_telegram_id bigint not null,
  invitee_name text,
  invitee_phone text,
  invitee_license text,
  invitee_driver_id text,
  application_id uuid references public.amira_park_applications(id) on delete set null,
  code text not null,
  code_source text not null default 'manual',
  amount numeric not null default 1000,
  status text not null default 'applied',
  hold_reason text,
  fleet_tx_id text,
  fleet_idempotency_key text,
  fleet_attempts integer not null default 0,
  approved_at timestamptz,
  qualified_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint amira_driver_referrals_source_chk check (code_source in ('manual', 'link')),
  constraint amira_driver_referrals_status_chk check (
    status in ('applied', 'approved', 'qualified', 'held', 'paid', 'rejected', 'expired', 'failed')
  )
);

create unique index if not exists amira_driver_referrals_idem_uidx
  on public.amira_driver_referrals (fleet_idempotency_key)
  where fleet_idempotency_key is not null;

create unique index if not exists amira_driver_referrals_invitee_tg_uidx
  on public.amira_driver_referrals (invitee_telegram_id)
  where status not in ('rejected', 'expired');

create unique index if not exists amira_driver_referrals_invitee_phone_uidx
  on public.amira_driver_referrals (invitee_phone)
  where invitee_phone is not null and status not in ('rejected', 'expired');

create unique index if not exists amira_driver_referrals_invitee_driver_uidx
  on public.amira_driver_referrals (invitee_driver_id)
  where invitee_driver_id is not null and status not in ('rejected', 'expired');

alter table public.amira_driver_invite_codes enable row level security;
alter table public.amira_driver_referrals enable row level security;
revoke all on table public.amira_driver_invite_codes from anon, authenticated;
revoke all on table public.amira_driver_referrals from anon, authenticated;
grant select, insert, update, delete on table public.amira_driver_invite_codes to service_role;
grant select, insert, update, delete on table public.amira_driver_referrals to service_role;

insert into private.settings (key, value)
select 'amira_driver_referral_enabled', '1'
where not exists (
  select 1 from private.settings where key = 'amira_driver_referral_enabled'
);

create or replace function public.amira_driver_referral_enabled()
returns text
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    (select value from private.settings where key = 'amira_driver_referral_enabled'),
    '0'
  );
$$;

revoke all on function public.amira_driver_referral_enabled() from public, anon, authenticated;
grant execute on function public.amira_driver_referral_enabled() to service_role;

create or replace function private.run_amira_driver_referral() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'amira_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'amira_billing_secret'),
    ''
  );
begin
  if base is null or position('amira-bot' in base) = 0 then
    raise exception 'amira driver referral url is not amira-bot';
  end if;
  if length(trim(secret)) < 20 then
    raise exception 'amira billing secret is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=driver_referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-amira-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function private.run_amira_driver_referral() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'amira-driver-referral-settle';

select cron.schedule(
  'amira-driver-referral-settle',
  '*/15 * * * *',
  'select private.run_amira_driver_referral()'
);

-- Финик

alter table public.finik_park_applications
  add column if not exists referrer_driver_id text,
  add column if not exists invite_code_used text;

create table if not exists public.finik_driver_invite_codes (
  driver_id text primary key,
  code text not null,
  telegram_id bigint not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists finik_driver_invite_codes_code_uidx
  on public.finik_driver_invite_codes (code);

create table if not exists public.finik_driver_referrals (
  id uuid primary key default gen_random_uuid(),
  inviter_driver_id text not null,
  inviter_telegram_id bigint,
  invitee_telegram_id bigint not null,
  invitee_name text,
  invitee_phone text,
  invitee_license text,
  invitee_driver_id text,
  application_id uuid references public.finik_park_applications(id) on delete set null,
  code text not null,
  code_source text not null default 'manual',
  amount numeric not null default 1000,
  status text not null default 'applied',
  hold_reason text,
  fleet_tx_id text,
  fleet_idempotency_key text,
  fleet_attempts integer not null default 0,
  approved_at timestamptz,
  qualified_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finik_driver_referrals_source_chk check (code_source in ('manual', 'link')),
  constraint finik_driver_referrals_status_chk check (
    status in ('applied', 'approved', 'qualified', 'held', 'paid', 'rejected', 'expired', 'failed')
  )
);

create unique index if not exists finik_driver_referrals_idem_uidx
  on public.finik_driver_referrals (fleet_idempotency_key)
  where fleet_idempotency_key is not null;

create unique index if not exists finik_driver_referrals_invitee_tg_uidx
  on public.finik_driver_referrals (invitee_telegram_id)
  where status not in ('rejected', 'expired');

create unique index if not exists finik_driver_referrals_invitee_phone_uidx
  on public.finik_driver_referrals (invitee_phone)
  where invitee_phone is not null and status not in ('rejected', 'expired');

create unique index if not exists finik_driver_referrals_invitee_driver_uidx
  on public.finik_driver_referrals (invitee_driver_id)
  where invitee_driver_id is not null and status not in ('rejected', 'expired');

alter table public.finik_driver_invite_codes enable row level security;
alter table public.finik_driver_referrals enable row level security;
revoke all on table public.finik_driver_invite_codes from anon, authenticated;
revoke all on table public.finik_driver_referrals from anon, authenticated;
grant select, insert, update, delete on table public.finik_driver_invite_codes to service_role;
grant select, insert, update, delete on table public.finik_driver_referrals to service_role;

insert into private.settings (key, value)
select 'finik_driver_referral_enabled', '1'
where not exists (
  select 1 from private.settings where key = 'finik_driver_referral_enabled'
);

create or replace function public.finik_driver_referral_enabled()
returns text
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    (select value from private.settings where key = 'finik_driver_referral_enabled'),
    '0'
  );
$$;

revoke all on function public.finik_driver_referral_enabled() from public, anon, authenticated;
grant execute on function public.finik_driver_referral_enabled() to service_role;

create or replace function private.run_finik_driver_referral() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'finik_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'finik_billing_secret'),
    ''
  );
begin
  if base is null or position('finik-bot' in base) = 0 then
    raise exception 'finik driver referral url is not finik-bot';
  end if;
  if length(trim(secret)) < 20 then
    raise exception 'finik billing secret is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=driver_referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-finik-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function private.run_finik_driver_referral() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'finik-driver-referral-settle';

select cron.schedule(
  'finik-driver-referral-settle',
  '*/15 * * * *',
  'select private.run_finik_driver_referral()'
);

-- Владелец +359888010336 уже есть у Джигита. В Амиру и Финик добавляем, Telegram не привязываем.
insert into public.amira_staff (phone, phone_key, role, active, note)
select '+359888010336', '9888010336', 'owner', true, 'owner'
where not exists (
  select 1 from public.amira_staff where phone_key = '9888010336'
);

insert into public.finik_staff (phone, phone_key, role, active, note)
select '+359888010336', '9888010336', 'owner', true, 'owner'
where not exists (
  select 1 from public.finik_staff where phone_key = '9888010336'
);

-- Маша +79627049891 — реферал (менеджер) с тем же кодом, что в Интерсити 2. Telegram не пишем.
insert into public.jigit_staff (phone, phone_key, role, active, note, referral_code)
select '+79627049891', '9627049891', 'manager', true, 'Маша', s.referral_code
from public.i2_staff s
where s.phone_key = '9627049891'
  and s.referral_code is not null
  and not exists (
    select 1 from public.jigit_staff j where j.phone_key = '9627049891'
  );

insert into public.amira_staff (phone, phone_key, role, active, note, referral_code)
select '+79627049891', '9627049891', 'manager', true, 'Маша', s.referral_code
from public.i2_staff s
where s.phone_key = '9627049891'
  and s.referral_code is not null
  and not exists (
    select 1 from public.amira_staff j where j.phone_key = '9627049891'
  );

insert into public.finik_staff (phone, phone_key, role, active, note, referral_code)
select '+79627049891', '9627049891', 'manager', true, 'Маша', s.referral_code
from public.i2_staff s
where s.phone_key = '9627049891'
  and s.referral_code is not null
  and not exists (
    select 1 from public.finik_staff j where j.phone_key = '9627049891'
  );
