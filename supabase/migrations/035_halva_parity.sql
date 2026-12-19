-- Халва: карточка сотрудника, согласования диспетчера, рефералка водитель → водитель,
-- ночное списание 23:58 и 23:59 МСК. Другие парки, их cron и секреты не меняются.
-- Токен и webhook не создаются.

create table if not exists public.hv_staff_approvals (like public.mb_staff_approvals including defaults including comments);
create table if not exists public.hv_deferred_fleet_ops (like public.mb_deferred_fleet_ops including defaults including comments);

create unique index if not exists hv_staff_approvals_pkey on public.hv_staff_approvals (id);
create unique index if not exists hv_staff_approvals_message_uidx on public.hv_staff_approvals (message_id);
create index if not exists hv_staff_approvals_pending_idx on public.hv_staff_approvals (created_at desc) where status = 'pending';
create index if not exists hv_staff_approvals_driver_idx on public.hv_staff_approvals (driver_telegram_id, created_at desc);

create unique index if not exists hv_deferred_fleet_ops_pkey on public.hv_deferred_fleet_ops (op, driver_id);
create index if not exists hv_deferred_fleet_ops_pending_idx
  on public.hv_deferred_fleet_ops (park_id, op)
  where percent_ok = false or charge_ok = false;

alter table public.hv_staff_approvals drop constraint if exists hv_staff_approvals_body_preview_check;
alter table public.hv_staff_approvals add constraint hv_staff_approvals_body_preview_check
  check (char_length(body_preview) >= 1 and char_length(body_preview) <= 500);
alter table public.hv_staff_approvals drop constraint if exists hv_staff_approvals_kinds_check;
alter table public.hv_staff_approvals add constraint hv_staff_approvals_kinds_check
  check (kinds <> '{}'::text[] and kinds <@ array['contact'::text, 'shift_off'::text, 'pricing'::text]);
alter table public.hv_staff_approvals drop constraint if exists hv_staff_approvals_status_check;
alter table public.hv_staff_approvals add constraint hv_staff_approvals_status_check
  check (status = any (array['pending'::text, 'confirmed'::text, 'rejected'::text]));

alter table public.hv_staff_approvals enable row level security;
alter table public.hv_deferred_fleet_ops enable row level security;
revoke all on table public.hv_staff_approvals from public, anon, authenticated;
revoke all on table public.hv_deferred_fleet_ops from public, anon, authenticated;
grant all on table public.hv_staff_approvals to service_role;
grant all on table public.hv_deferred_fleet_ops to service_role;

alter table public.hv_park_applications
  add column if not exists referrer_driver_id text,
  add column if not exists invite_code_used text;

create table if not exists public.hv_driver_invite_codes (
  driver_id text primary key,
  code text not null,
  telegram_id bigint not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hv_driver_invite_codes_code_uidx
  on public.hv_driver_invite_codes (code);

create table if not exists public.hv_driver_referrals (
  id uuid primary key default gen_random_uuid(),
  inviter_driver_id text not null,
  inviter_telegram_id bigint,
  invitee_telegram_id bigint not null,
  invitee_name text,
  invitee_phone text,
  invitee_license text,
  invitee_driver_id text,
  application_id uuid references public.hv_park_applications(id) on delete set null,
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
  constraint hv_driver_referrals_source_chk check (code_source in ('manual', 'link')),
  constraint hv_driver_referrals_status_chk check (
    status in ('applied', 'approved', 'qualified', 'held', 'paid', 'rejected', 'expired', 'failed')
  )
);
create unique index if not exists hv_driver_referrals_idem_uidx
  on public.hv_driver_referrals (fleet_idempotency_key)
  where fleet_idempotency_key is not null;
create unique index if not exists hv_driver_referrals_invitee_tg_uidx
  on public.hv_driver_referrals (invitee_telegram_id)
  where status not in ('rejected', 'expired');
create unique index if not exists hv_driver_referrals_invitee_phone_uidx
  on public.hv_driver_referrals (invitee_phone)
  where invitee_phone is not null and status not in ('rejected', 'expired');
create unique index if not exists hv_driver_referrals_invitee_driver_uidx
  on public.hv_driver_referrals (invitee_driver_id)
  where invitee_driver_id is not null and status not in ('rejected', 'expired');

alter table public.hv_driver_invite_codes enable row level security;
alter table public.hv_driver_referrals enable row level security;
revoke all on table public.hv_driver_invite_codes from anon, authenticated;
revoke all on table public.hv_driver_referrals from anon, authenticated;
grant select, insert, update, delete on table public.hv_driver_invite_codes to service_role;
grant select, insert, update, delete on table public.hv_driver_referrals to service_role;

insert into private.settings (key, value)
select 'hv_driver_referral_enabled', '1'
where not exists (select 1 from private.settings where key = 'hv_driver_referral_enabled');

insert into private.settings (key, value)
select 'hv_driver_replies', 'on'
where not exists (select 1 from private.settings where key = 'hv_driver_replies');

create or replace function public.hv_driver_referral_enabled()
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select value from private.settings where key = 'hv_driver_referral_enabled'),
    '0'
  );
$$;

create or replace function public.hv_driver_replies_setting()
returns text
language sql stable security definer set search_path = '' as $$
  select value from private.settings where key = 'hv_driver_replies';
$$;

-- Cron Халвы уже умеет слать webhook-секрет, если billing secret не задан.
create or replace function public.hv_bot_billing_secret()
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    nullif(trim((select value from private.settings where key = 'halva_billing_secret')), ''),
    (select value from private.settings where key = 'halva_bot_webhook_secret')
  );
$$;

create or replace function public.hv_unschedule_shift68_to3()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  return;
end;
$$;

revoke all on function public.hv_driver_referral_enabled() from public, anon, authenticated;
revoke all on function public.hv_driver_replies_setting() from public, anon, authenticated;
revoke all on function public.hv_bot_billing_secret() from public, anon, authenticated;
revoke all on function public.hv_unschedule_shift68_to3() from public, anon, authenticated;
grant execute on function public.hv_driver_referral_enabled() to service_role;
grant execute on function public.hv_driver_replies_setting() to service_role;
grant execute on function public.hv_bot_billing_secret() to service_role;
grant execute on function public.hv_unschedule_shift68_to3() to service_role;

create or replace function private.run_hv_driver_referral() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'halva_bot_fn_url');
  secret text := coalesce(
    nullif(trim((select value from private.settings where key = 'halva_billing_secret')), ''),
    (select value from private.settings where key = 'halva_bot_webhook_secret'),
    ''
  );
begin
  if base is null or position('halva-bot' in base) = 0 then
    raise exception 'halva driver referral url is not halva-bot';
  end if;
  if length(trim(secret)) < 20 then
    raise exception 'halva billing secret is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=driver_referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-hv-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;
revoke all on function private.run_hv_driver_referral() from public, anon, authenticated;

-- Только задания Халвы. Чужие cron не снимаются.
select cron.unschedule(jobid)
from cron.job
where jobname in (
  'hv-shift-billing',
  'hv-shift-billing-retry-25',
  'hv-shift-billing-retry-50',
  'hv-shift-billing-tail',
  'hv-driver-referral-settle'
);

select cron.schedule(
  'hv-shift-billing',
  '58,59 20 * * *',
  'select private.run_hv_shift_billing()'
);
select cron.schedule(
  'hv-shift-billing-tail',
  '0,5,10 21 * * *',
  'select private.run_hv_shift_billing()'
);
select cron.schedule(
  'hv-driver-referral-settle',
  '*/15 * * * *',
  'select private.run_hv_driver_referral()'
);

-- Уже стоящие на полуночи смены Халвы переносим на ближайшие 23:58 МСК. Списание не запускается.
update public.shifts s
set next_charge_at = (
  case
    when (now() at time zone 'Europe/Moscow')::time < time '23:58'
      then ((now() at time zone 'Europe/Moscow')::date + time '23:58') at time zone 'Europe/Moscow'
    else (((now() at time zone 'Europe/Moscow')::date + 1) + time '23:58') at time zone 'Europe/Moscow'
  end
)
from public.drivers d
where d.id = s.driver_id
  and d.park_id = 'de791ddf-42a4-4e4a-a48f-03233c68d29d'
  and s.source = 'bot'
  and s.status = 'active'
  and s.next_charge_at = timestamptz '2026-12-20 00:00:00+03';

-- Маша уже есть в hv_staff с кодом masha. Добавляем только если строки нет. Telegram не пишем.
insert into public.hv_staff (phone, phone_key, role, active, note, referral_code)
select '+79627049891', '9627049891', 'manager', true, 'Маша', 'masha'
where not exists (
  select 1 from public.hv_staff where phone_key = '9627049891'
);
