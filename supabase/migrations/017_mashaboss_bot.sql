-- Бот парка «Маша Босс»: тот же сценарий, что у «Интерсити 2» (005–016),
-- но свои таблицы mb_*, свои settings и свой cron.
-- Общие колонки drivers/shifts (город, класс авто, биллинг смены) только гарантируются,
-- если их ещё нет. Существующие смены Интерсити 2 не переписываются.
-- Сотрудника «Маша» из рефералки Интерсити 2 сюда не переносим.

-- ---------- привязка Telegram ----------
create table if not exists public.mb_telegram (
  telegram_id bigint primary key,
  driver_id text not null references public.drivers on delete cascade,
  phone text not null,
  is_existing boolean not null default false,
  path text,
  linked_at timestamptz not null default now(),
  constraint mb_telegram_path_check check (path is null or path in ('new', 'existing'))
);
create index if not exists mb_telegram_driver_idx on public.mb_telegram (driver_id);
create index if not exists mb_telegram_path_idx on public.mb_telegram (path) where path is not null;

create table if not exists public.mb_dialog (
  telegram_id bigint primary key,
  step text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- трудовой договор ----------
create table if not exists public.mb_contracts (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null references public.drivers on delete cascade,
  telegram_id bigint,
  status text not null default 'requested'
    check (status in ('requested', 'issued', 'signed')),
  full_name text,
  citizenship text,
  birth_date date,
  passport_number text,
  passport_issued_at date,
  passport_expires_at date,
  passport_issuer text,
  birth_place text,
  inn text,
  snils text,
  address text,
  contract_start date,
  contract_end date,
  salary numeric(12, 2) not null default 40000,
  employer_name text not null default 'ООО «АВТОСИЛА»',
  requested_at timestamptz not null default now(),
  issued_at timestamptz,
  signed_at timestamptz,
  signed_by uuid,
  signed_file_id text,
  signed_file_name text,
  signed_by_telegram_id bigint,
  unique (driver_id)
);
create index if not exists mb_contracts_status_idx on public.mb_contracts (status);

-- ---------- VPN 249 ₽/мес ----------
create table if not exists public.mb_vpn (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null references public.drivers on delete cascade,
  telegram_id bigint,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled')),
  provider text not null default 'stub',
  provider_user_id text,
  access_uri text,
  price numeric(12, 2) not null default 249 check (price > 0),
  started_at timestamptz,
  last_charged_at timestamptz,
  next_charge_at timestamptz,
  disabled_reason text,
  created_at timestamptz not null default now(),
  unique (driver_id)
);
create index if not exists mb_vpn_due_idx on public.mb_vpn (next_charge_at)
  where status = 'active';

-- ---------- сотрудники ----------
create table if not exists public.mb_staff (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint unique,
  phone text,
  phone_key text,
  role text not null default 'manager' check (role in ('owner', 'manager')),
  active boolean not null default true,
  note text,
  referral_code text,
  bonus_balance numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  created_by_telegram_id bigint,
  constraint mb_staff_identity check (telegram_id is not null or phone_key is not null)
);
create unique index if not exists mb_staff_phone_key_uidx
  on public.mb_staff (phone_key) where phone_key is not null;
create index if not exists mb_staff_active_idx on public.mb_staff (active) where active;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'mb_staff_referral_code_key'
  ) then
    alter table public.mb_staff
      add constraint mb_staff_referral_code_key unique (referral_code);
  end if;
end
$$;

create unique index if not exists mb_staff_referral_code_uidx
  on public.mb_staff (lower(referral_code))
  where referral_code is not null;

create table if not exists public.mb_staff_bonus_ledger (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.mb_staff (id) on delete cascade,
  amount numeric(12, 2) not null,
  kind text not null
    check (kind in ('referral_credit', 'payout', 'adjustment')),
  driver_id text,
  application_id uuid,
  connect_fee_id uuid,
  note text,
  created_at timestamptz not null default now(),
  created_by_telegram_id bigint
);
create index if not exists mb_staff_bonus_ledger_staff_idx
  on public.mb_staff_bonus_ledger (staff_id, created_at desc);
create unique index if not exists mb_staff_bonus_ledger_fee_credit_uidx
  on public.mb_staff_bonus_ledger (connect_fee_id)
  where kind = 'referral_credit' and connect_fee_id is not null;

-- ---------- заявки в парк ----------
create table if not exists public.mb_park_applications (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  full_name text not null,
  yandex_phone text not null,
  employment_type text not null
    check (employment_type in ('park_employee', 'selfemployed', 'individual_entrepreneur')),
  selfemployed_phone text,
  tax_system text,
  id_doc_address text,
  value_added_tax boolean,
  license_number text not null,
  license_country text not null,
  license_issue date not null,
  license_expiry date not null,
  payload jsonb not null default '{}'::jsonb,
  driver_id text,
  reviewed_by_telegram_id bigint,
  reviewed_at timestamptz,
  reject_reason text,
  created_at timestamptz not null default now(),
  city text,
  park_percent numeric(5, 2),
  car_brand text,
  car_model text,
  car_class text,
  referrer_staff_id uuid references public.mb_staff (id) on delete set null,
  referral_code_used text,
  start_payload text,
  constraint mb_park_applications_city_check
    check (city is null or city in ('spb', 'msk', 'other')),
  constraint mb_park_applications_car_class_check
    check (car_class is null or car_class in (
      'econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
    ))
);
create index if not exists mb_park_applications_status_idx
  on public.mb_park_applications (status, created_at desc);
create index if not exists mb_park_applications_tg_idx
  on public.mb_park_applications (telegram_id, created_at desc);
create index if not exists mb_park_applications_referrer_idx
  on public.mb_park_applications (referrer_staff_id)
  where referrer_staff_id is not null;

-- ---------- плата за подключение и рефералка ----------
create table if not exists public.mb_connect_fees (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null,
  application_id uuid references public.mb_park_applications (id) on delete set null,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'charged', 'failed', 'skipped_existing')),
  fleet_idempotency_key text not null,
  charged_at timestamptz,
  error text,
  referrer_staff_id uuid references public.mb_staff (id) on delete set null,
  bonus_ledger_id uuid references public.mb_staff_bonus_ledger (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists mb_connect_fees_idem_uidx
  on public.mb_connect_fees (fleet_idempotency_key);
create unique index if not exists mb_connect_fees_driver_charged_uidx
  on public.mb_connect_fees (driver_id)
  where status = 'charged';
create index if not exists mb_connect_fees_app_idx
  on public.mb_connect_fees (application_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'mb_staff_bonus_ledger_connect_fee_fkey'
  ) then
    alter table public.mb_staff_bonus_ledger
      add constraint mb_staff_bonus_ledger_connect_fee_fkey
      foreign key (connect_fee_id) references public.mb_connect_fees (id) on delete set null;
  end if;
end
$$;

create table if not exists public.mb_referral_payouts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.mb_staff (id) on delete cascade,
  driver_id text not null,
  application_id uuid references public.mb_park_applications (id) on delete set null,
  connect_fee_id uuid not null references public.mb_connect_fees (id) on delete cascade,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'paid')),
  bonus_ledger_id uuid references public.mb_staff_bonus_ledger (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create unique index if not exists mb_referral_payouts_fee_uidx
  on public.mb_referral_payouts (connect_fee_id);
create index if not exists mb_referral_payouts_pending_idx
  on public.mb_referral_payouts (driver_id)
  where status = 'pending';
create index if not exists mb_referral_payouts_staff_idx
  on public.mb_referral_payouts (staff_id, created_at desc);

comment on table public.mb_referral_payouts is
  'Реферальный бонус сотруднику Маша Босс: pending до drivers.balance >= 0, затем paid + ledger.';

-- ---------- цены смен и каталог классов ----------
create table if not exists public.mb_shift_class_prices (
  car_class text primary key
    check (car_class in ('econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima')),
  price numeric(12, 2) not null check (price > 0),
  updated_at timestamptz not null default now(),
  updated_by_telegram_id bigint
);

create table if not exists public.mb_car_class_map (
  id bigserial primary key,
  brand text not null,
  model text not null,
  brand_norm text not null,
  model_norm text not null,
  car_class text not null
    check (car_class in ('econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima')),
  year_from int,
  is_default boolean not null default false,
  source text not null default 'yandex_spb',
  updated_at timestamptz not null default now(),
  unique (brand_norm, model_norm, car_class)
);
create index if not exists mb_car_class_map_brand_idx
  on public.mb_car_class_map (brand_norm);
create index if not exists mb_car_class_map_brand_model_idx
  on public.mb_car_class_map (brand_norm, model_norm);
create index if not exists mb_car_class_map_default_idx
  on public.mb_car_class_map (brand_norm, model_norm)
  where is_default;

-- ---------- SMS OTP ----------
create table if not exists public.mb_sms_otp (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null,
  phone text not null,
  phone_key text not null,
  purpose text not null check (purpose in ('new_yandex', 'exist_yandex')),
  code_hash text not null,
  attempts int not null default 0 check (attempts >= 0),
  max_attempts int not null default 5,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now()
);
create index if not exists mb_sms_otp_tg_created_idx
  on public.mb_sms_otp (telegram_id, created_at desc);
create index if not exists mb_sms_otp_phone_created_idx
  on public.mb_sms_otp (phone_key, created_at desc);
create index if not exists mb_sms_otp_active_idx
  on public.mb_sms_otp (telegram_id, purpose)
  where consumed_at is null;

-- ---------- общие колонки CRM (уже есть у Интерсити 2) ----------
alter table public.shifts
  add column if not exists ended_reason text,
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

alter table public.drivers
  add column if not exists work_rule_id text,
  add column if not exists park_percent numeric(5, 2),
  add column if not exists city text,
  add column if not exists car_brand text,
  add column if not exists car_model text,
  add column if not exists car_class text,
  add column if not exists car_class_source text;

alter table public.drivers drop constraint if exists drivers_car_class_check;
alter table public.drivers
  add constraint drivers_car_class_check
  check (car_class is null or car_class in (
    'econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));
alter table public.drivers drop constraint if exists drivers_car_class_source_check;
alter table public.drivers
  add constraint drivers_car_class_source_check
  check (car_class_source is null or car_class_source in ('fleet', 'catalog', 'manual'));

create index if not exists drivers_park_percent_idx
  on public.drivers (park_id, park_percent)
  where park_percent is not null;
create index if not exists drivers_car_class_idx
  on public.drivers (park_id, car_class)
  where car_class is not null;

-- ---------- RLS ----------
alter table public.mb_telegram enable row level security;
alter table public.mb_dialog enable row level security;
alter table public.mb_contracts enable row level security;
alter table public.mb_vpn enable row level security;
alter table public.mb_staff enable row level security;
alter table public.mb_staff_bonus_ledger enable row level security;
alter table public.mb_park_applications enable row level security;
alter table public.mb_connect_fees enable row level security;
alter table public.mb_referral_payouts enable row level security;
alter table public.mb_shift_class_prices enable row level security;
alter table public.mb_car_class_map enable row level security;
alter table public.mb_sms_otp enable row level security;

drop policy if exists "staff read mb_telegram" on public.mb_telegram;
create policy "staff read mb_telegram" on public.mb_telegram
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_contracts" on public.mb_contracts;
create policy "staff read mb_contracts" on public.mb_contracts
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_vpn" on public.mb_vpn;
create policy "staff read mb_vpn" on public.mb_vpn
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_staff" on public.mb_staff;
create policy "staff read mb_staff" on public.mb_staff
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_staff_bonus_ledger" on public.mb_staff_bonus_ledger;
create policy "staff read mb_staff_bonus_ledger" on public.mb_staff_bonus_ledger
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_park_applications" on public.mb_park_applications;
create policy "staff read mb_park_applications" on public.mb_park_applications
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_connect_fees" on public.mb_connect_fees;
create policy "staff read mb_connect_fees" on public.mb_connect_fees
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_referral_payouts" on public.mb_referral_payouts;
create policy "staff read mb_referral_payouts" on public.mb_referral_payouts
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_shift_class_prices" on public.mb_shift_class_prices;
create policy "staff read mb_shift_class_prices" on public.mb_shift_class_prices
  for select to authenticated using (public.is_staff());
drop policy if exists "staff read mb_car_class_map" on public.mb_car_class_map;
create policy "staff read mb_car_class_map" on public.mb_car_class_map
  for select to authenticated using (public.is_staff());

-- ---------- поиск только в парке «Маша Босс» ----------
create or replace function public.mb_bot_find(p_phone text)
returns setof public.drivers
language sql stable security definer set search_path = '' as $$
  select d.*
  from public.drivers d
  join public.parks p on p.id = d.park_id
  where p.active
    and (
      p.name ilike '%маша босс%'
      or p.id::text = coalesce((select value from private.settings where key = 'mashaboss_park_id'), '')
    )
    and right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 10)
        = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    and length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
    and coalesce(d.work_status, '') <> 'fired';
$$;

create or replace function public.mb_bot_park()
returns table (
  id uuid, name text, fleet_park_id text, client_id text, api_key text
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.fleet_park_id, k.client_id, k.api_key
  from public.parks p
  join private.park_keys k on k.park_id = p.id
  where p.active
    and (
      p.name ilike '%маша босс%'
      or p.id::text = coalesce((select value from private.settings where key = 'mashaboss_park_id'), '')
    )
  order by case when p.name ilike '%маша босс%' then 0 else 1 end
  limit 1;
$$;

create or replace function public.mb_bot_settings()
returns table (token text, webhook_secret text)
language sql stable security definer set search_path = '' as $$
  select (select value from private.settings where key = 'mashaboss_bot_token'),
         (select value from private.settings where key = 'mashaboss_bot_webhook_secret');
$$;

create or replace function public.mb_mark_contract_signed(p_driver_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.mb_contracts
  set status = 'signed', signed_at = now(), signed_by = auth.uid()
  where driver_id = p_driver_id and status in ('requested', 'issued');
  if not found then
    raise exception 'Договор не найден или уже подписан';
  end if;
end;
$$;

create or replace function public.mb_set_existing(p_driver_id text, p_existing boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.mb_telegram set is_existing = p_existing where driver_id = p_driver_id;
end;
$$;

create or replace function public.mb_phone_key(p_phone text)
returns text
language sql immutable set search_path = '' as $$
  select case
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
      then right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    else null
  end;
$$;

-- ключи: mashaboss_staff_telegram_ids = "111,222" ; mashaboss_staff_phones = "+7900...,..."
create or replace function public.mb_staff_sync_bootstrap()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids text := coalesce((select value from private.settings where key = 'mashaboss_staff_telegram_ids'), '');
  phones text := coalesce((select value from private.settings where key = 'mashaboss_staff_phones'), '');
  part text;
  tid bigint;
  pk text;
begin
  foreach part in array string_to_array(ids, ',') loop
    part := trim(part);
    if part ~ '^[0-9]+$' then
      tid := part::bigint;
      insert into public.mb_staff (telegram_id, role, active, note)
      values (tid, 'owner', true, 'bootstrap settings')
      on conflict (telegram_id) do update
        set active = true,
            role = case when public.mb_staff.role = 'owner' then 'owner' else excluded.role end;
    end if;
  end loop;

  foreach part in array string_to_array(phones, ',') loop
    part := trim(part);
    pk := public.mb_phone_key(part);
    if pk is not null then
      if not exists (select 1 from public.mb_staff where phone_key = pk) then
        insert into public.mb_staff (phone, phone_key, role, active, note)
        values (part, pk, 'owner', true, 'bootstrap settings');
      else
        update public.mb_staff set active = true, phone = coalesce(phone, part)
        where phone_key = pk;
      end if;
    end if;
  end loop;
end;
$$;

create or replace function public.mb_bot_staff(p_telegram_id bigint, p_phone text default null)
returns table (
  id uuid,
  telegram_id bigint,
  phone text,
  phone_key text,
  role text,
  active boolean,
  note text,
  referral_code text,
  bonus_balance numeric
)
language plpgsql security definer set search_path = '' as $$
declare
  pk text := public.mb_phone_key(p_phone);
  hit public.mb_staff%rowtype;
begin
  perform public.mb_staff_sync_bootstrap();

  select * into hit from public.mb_staff s
  where s.active and s.telegram_id = p_telegram_id
  limit 1;

  if hit.id is null and pk is not null then
    update public.mb_staff s
    set telegram_id = coalesce(s.telegram_id, p_telegram_id),
        phone = coalesce(s.phone, p_phone)
    where s.active and s.phone_key = pk
      and (s.telegram_id is null or s.telegram_id = p_telegram_id);

    select * into hit from public.mb_staff s
    where s.active and (s.telegram_id = p_telegram_id or s.phone_key = pk)
    order by case when s.telegram_id = p_telegram_id then 0 else 1 end
    limit 1;
  end if;

  if hit.id is null then return; end if;
  id := hit.id;
  telegram_id := hit.telegram_id;
  phone := hit.phone;
  phone_key := hit.phone_key;
  role := hit.role;
  active := hit.active;
  note := hit.note;
  referral_code := hit.referral_code;
  bonus_balance := coalesce(hit.bonus_balance, 0);
  return next;
end;
$$;

revoke execute on function public.mb_bot_find(text) from public, anon, authenticated;
revoke execute on function public.mb_bot_park() from public, anon, authenticated;
revoke execute on function public.mb_bot_settings() from public, anon, authenticated;
grant execute on function public.mb_bot_find(text) to service_role;
grant execute on function public.mb_bot_park() to service_role;
grant execute on function public.mb_bot_settings() to service_role;

revoke execute on function public.mb_mark_contract_signed(text) from public, anon;
revoke execute on function public.mb_set_existing(text, boolean) from public, anon;
grant execute on function public.mb_mark_contract_signed(text) to authenticated;
grant execute on function public.mb_set_existing(text, boolean) to authenticated;

revoke execute on function public.mb_phone_key(text) from public, anon;
grant execute on function public.mb_phone_key(text) to service_role, authenticated;

revoke execute on function public.mb_staff_sync_bootstrap() from public, anon, authenticated;
grant execute on function public.mb_staff_sync_bootstrap() to service_role;

revoke execute on function public.mb_bot_staff(bigint, text) from public, anon, authenticated;
grant execute on function public.mb_bot_staff(bigint, text) to service_role;

create or replace view public.mb_driver_info with (security_invoker = true) as
select
  d.id as driver_id,
  t.telegram_id,
  t.is_existing,
  c.id as contract_id,
  c.status as contract_status,
  c.issued_at as contract_issued_at,
  c.signed_at as contract_signed_at,
  v.id as vpn_id,
  v.status as vpn_status,
  v.next_charge_at as vpn_next_charge_at,
  v.disabled_reason as vpn_disabled_reason,
  v.price as vpn_price
from public.drivers d
left join public.mb_telegram t on t.driver_id = d.id
left join public.mb_contracts c on c.driver_id = d.id
left join public.mb_vpn v on v.driver_id = d.id;

-- ---------- cron: отчёты, биллинг смен, рефералки ----------
create or replace function private.run_mb_shift_report() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'mashaboss_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'mashaboss_billing_secret'),
    (select value from private.settings where key = 'mashaboss_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.mashaboss_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-mb-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

create or replace function private.run_mb_shift_billing() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'mashaboss_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'mashaboss_billing_secret'),
    (select value from private.settings where key = 'mashaboss_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.mashaboss_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_billing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-mb-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

create or replace function private.run_mb_referral_settle() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'mashaboss_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'mashaboss_billing_secret'),
    (select value from private.settings where key = 'mashaboss_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.mashaboss_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-mb-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname in (
  'mb-shift-report-morning',
  'mb-shift-report-evening',
  'mb-shift-billing',
  'mb-shift-billing-tail',
  'mb-referral-settle'
);

select cron.schedule('mb-shift-report-morning', '0 6 * * *', 'select private.run_mb_shift_report()');
select cron.schedule('mb-shift-report-evening', '0 18 * * *', 'select private.run_mb_shift_report()');
-- 23:30–23:55 МСК, затем хвост до 02:55 МСК. Интерсити 2 не здесь.
select cron.schedule('mb-shift-billing', '30,35,40,45,50,55 20 * * *', 'select private.run_mb_shift_billing()');
select cron.schedule('mb-shift-billing-tail', '*/5 21-23 * * *', 'select private.run_mb_shift_billing()');
select cron.schedule('mb-referral-settle', '*/15 * * * *', 'select private.run_mb_referral_settle()');
