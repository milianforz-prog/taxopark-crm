-- Бот парка «Халва»: копия бота «Интерсити 2» (свои таблицы, функции и cron).
-- Общие public.drivers / public.shifts не меняются: колонки уже добавлены миграциями Интерсити 2,
-- строки Халвы отличаются park_id.
-- Секреты ниже пишутся в private.park_keys и private.settings — туда же, куда ключ и токен Интерсити 2.
-- Не копировать значения в чат, коммиты и описание PR.

-- ---------- привязка Telegram ----------
create table public.hv_telegram (
  telegram_id bigint primary key,
  driver_id text not null references public.drivers on delete cascade,
  phone text not null,
  is_existing boolean not null default false,
  path text check (path is null or path in ('new', 'existing')),
  linked_at timestamptz not null default now()
);
create index hv_telegram_driver_idx on public.hv_telegram (driver_id);
create index hv_telegram_path_idx on public.hv_telegram (path) where path is not null;

create table public.hv_dialog (
  telegram_id bigint primary key,
  step text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ---------- трудовой договор ----------
create table public.hv_contracts (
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
create index hv_contracts_status_idx on public.hv_contracts (status);

-- ---------- VPN 249 ₽/мес ----------
create table public.hv_vpn (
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
create index hv_vpn_due_idx on public.hv_vpn (next_charge_at) where status = 'active';

-- ---------- сотрудники ----------
create table public.hv_staff (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint unique,
  phone text,
  phone_key text,
  role text not null default 'manager' check (role in ('owner', 'manager')),
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  created_by_telegram_id bigint,
  referral_code text,
  bonus_balance numeric(12, 2) not null default 0,
  constraint hv_staff_identity check (telegram_id is not null or phone_key is not null),
  constraint hv_staff_referral_code_key unique (referral_code)
);
create unique index hv_staff_phone_key_uidx on public.hv_staff (phone_key) where phone_key is not null;
create index hv_staff_active_idx on public.hv_staff (active) where active;
create unique index hv_staff_referral_code_uidx
  on public.hv_staff (lower(referral_code))
  where referral_code is not null;

-- ---------- цены смен по классу ----------
create table public.hv_shift_class_prices (
  car_class text primary key
    check (car_class in ('econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima')),
  price numeric(12, 2) not null check (price > 0),
  updated_at timestamptz not null default now(),
  updated_by_telegram_id bigint
);

-- ---------- заявки в парк ----------
create table public.hv_park_applications (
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
  city text check (city is null or city in ('spb', 'msk', 'other')),
  park_percent numeric(5, 2),
  car_brand text,
  car_model text,
  car_class text
    check (car_class is null or car_class in (
      'econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
    )),
  referrer_staff_id uuid references public.hv_staff (id) on delete set null,
  referral_code_used text,
  start_payload text
);
create index hv_park_applications_status_idx
  on public.hv_park_applications (status, created_at desc);
create index hv_park_applications_tg_idx
  on public.hv_park_applications (telegram_id, created_at desc);
create index hv_park_applications_referrer_idx
  on public.hv_park_applications (referrer_staff_id)
  where referrer_staff_id is not null;

-- ---------- SMS OTP ----------
create table public.hv_sms_otp (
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
create index hv_sms_otp_tg_created_idx on public.hv_sms_otp (telegram_id, created_at desc);
create index hv_sms_otp_phone_created_idx on public.hv_sms_otp (phone_key, created_at desc);
create index hv_sms_otp_active_idx on public.hv_sms_otp (telegram_id, purpose)
  where consumed_at is null;

-- ---------- каталог класс авто ----------
create table public.hv_car_class_map (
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
create index hv_car_class_map_brand_idx on public.hv_car_class_map (brand_norm);
create index hv_car_class_map_brand_model_idx on public.hv_car_class_map (brand_norm, model_norm);
create index hv_car_class_map_default_idx on public.hv_car_class_map (brand_norm, model_norm)
  where is_default;

-- ---------- рефералка ----------
create table public.hv_staff_bonus_ledger (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.hv_staff (id) on delete cascade,
  amount numeric(12, 2) not null,
  kind text not null check (kind in ('referral_credit', 'payout', 'adjustment')),
  driver_id text,
  application_id uuid,
  connect_fee_id uuid,
  note text,
  created_at timestamptz not null default now(),
  created_by_telegram_id bigint
);
create index hv_staff_bonus_ledger_staff_idx
  on public.hv_staff_bonus_ledger (staff_id, created_at desc);

create table public.hv_connect_fees (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null,
  application_id uuid references public.hv_park_applications (id) on delete set null,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'charged', 'failed', 'skipped_existing')),
  fleet_idempotency_key text not null,
  charged_at timestamptz,
  error text,
  referrer_staff_id uuid references public.hv_staff (id) on delete set null,
  bonus_ledger_id uuid references public.hv_staff_bonus_ledger (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index hv_connect_fees_idem_uidx on public.hv_connect_fees (fleet_idempotency_key);
create unique index hv_connect_fees_driver_charged_uidx on public.hv_connect_fees (driver_id)
  where status = 'charged';
create index hv_connect_fees_app_idx on public.hv_connect_fees (application_id);

alter table public.hv_staff_bonus_ledger
  add constraint hv_staff_bonus_ledger_connect_fee_fkey
  foreign key (connect_fee_id) references public.hv_connect_fees (id) on delete set null;

create unique index hv_staff_bonus_ledger_fee_credit_uidx
  on public.hv_staff_bonus_ledger (connect_fee_id)
  where kind = 'referral_credit' and connect_fee_id is not null;

create table public.hv_referral_payouts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.hv_staff (id) on delete cascade,
  driver_id text not null,
  application_id uuid references public.hv_park_applications (id) on delete set null,
  connect_fee_id uuid not null references public.hv_connect_fees (id) on delete cascade,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'paid')),
  bonus_ledger_id uuid references public.hv_staff_bonus_ledger (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create unique index hv_referral_payouts_fee_uidx on public.hv_referral_payouts (connect_fee_id);
create index hv_referral_payouts_pending_idx on public.hv_referral_payouts (driver_id)
  where status = 'pending';
create index hv_referral_payouts_staff_idx on public.hv_referral_payouts (staff_id, created_at desc);

comment on table public.hv_referral_payouts is
  'Реферальный бонус сотруднику Халвы: pending до погашения долга подключения (drivers.balance >= 0), затем paid + ledger.';

-- ---------- RLS ----------
alter table public.hv_telegram enable row level security;
alter table public.hv_dialog enable row level security;
alter table public.hv_contracts enable row level security;
alter table public.hv_vpn enable row level security;
alter table public.hv_staff enable row level security;
alter table public.hv_shift_class_prices enable row level security;
alter table public.hv_park_applications enable row level security;
alter table public.hv_sms_otp enable row level security;
alter table public.hv_car_class_map enable row level security;
alter table public.hv_staff_bonus_ledger enable row level security;
alter table public.hv_connect_fees enable row level security;
alter table public.hv_referral_payouts enable row level security;

create policy "staff read hv_telegram" on public.hv_telegram for select to authenticated using (public.is_staff());
create policy "staff read hv_contracts" on public.hv_contracts for select to authenticated using (public.is_staff());
create policy "staff read hv_vpn" on public.hv_vpn for select to authenticated using (public.is_staff());
create policy "staff read hv_staff" on public.hv_staff for select to authenticated using (public.is_staff());
create policy "staff read hv_shift_class_prices" on public.hv_shift_class_prices for select to authenticated using (public.is_staff());
create policy "staff read hv_park_applications" on public.hv_park_applications for select to authenticated using (public.is_staff());
create policy "staff read hv_car_class_map" on public.hv_car_class_map for select to authenticated using (public.is_staff());
create policy "staff read hv_staff_bonus_ledger" on public.hv_staff_bonus_ledger for select to authenticated using (public.is_staff());
create policy "staff read hv_connect_fees" on public.hv_connect_fees for select to authenticated using (public.is_staff());
create policy "staff read hv_referral_payouts" on public.hv_referral_payouts for select to authenticated using (public.is_staff());

-- ---------- поиск только в парке «Халва» ----------
create or replace function public.hv_bot_find(p_phone text)
returns setof public.drivers
language sql stable security definer set search_path = '' as $$
  select d.*
  from public.drivers d
  join public.parks p on p.id = d.park_id
  where p.active
    and (
      p.fleet_park_id = '8daf014116b74086a23b85c38e215b5b'
      or p.name ilike '%халва%'
      or p.id::text = coalesce((select value from private.settings where key = 'halva_park_id'), '')
    )
    and right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 10)
        = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    and length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
    and coalesce(d.work_status, '') <> 'fired';
$$;

create or replace function public.hv_bot_park()
returns table (
  id uuid, name text, fleet_park_id text, client_id text, api_key text
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.fleet_park_id, k.client_id, k.api_key
  from public.parks p
  join private.park_keys k on k.park_id = p.id
  where p.active
    and (
      p.fleet_park_id = '8daf014116b74086a23b85c38e215b5b'
      or p.name ilike '%халва%'
      or p.id::text = coalesce((select value from private.settings where key = 'halva_park_id'), '')
    )
  order by case
    when p.fleet_park_id = '8daf014116b74086a23b85c38e215b5b' then 0
    when p.name ilike '%халва%' then 1
    else 2
  end
  limit 1;
$$;

create or replace function public.hv_bot_settings()
returns table (token text, webhook_secret text)
language sql stable security definer set search_path = '' as $$
  select (select value from private.settings where key = 'halva_bot_token'),
         (select value from private.settings where key = 'halva_bot_webhook_secret');
$$;

create or replace function public.hv_mark_contract_signed(p_driver_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.hv_contracts
  set status = 'signed', signed_at = now(), signed_by = auth.uid()
  where driver_id = p_driver_id and status in ('requested', 'issued');
  if not found then
    raise exception 'Договор не найден или уже подписан';
  end if;
end;
$$;

create or replace function public.hv_set_existing(p_driver_id text, p_existing boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.hv_telegram set is_existing = p_existing where driver_id = p_driver_id;
end;
$$;

create or replace function public.hv_phone_key(p_phone text)
returns text
language sql immutable set search_path = '' as $$
  select case
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
      then right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    else null
  end;
$$;

create or replace function public.hv_staff_sync_bootstrap()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids text := coalesce((select value from private.settings where key = 'halva_staff_telegram_ids'), '');
  phones text := coalesce((select value from private.settings where key = 'halva_staff_phones'), '');
  part text;
  tid bigint;
  pk text;
begin
  foreach part in array string_to_array(ids, ',') loop
    part := trim(part);
    if part ~ '^[0-9]+$' then
      tid := part::bigint;
      insert into public.hv_staff (telegram_id, role, active, note)
      values (tid, 'owner', true, 'bootstrap settings')
      on conflict (telegram_id) do update
        set active = true,
            role = case when public.hv_staff.role = 'owner' then 'owner' else excluded.role end;
    end if;
  end loop;

  foreach part in array string_to_array(phones, ',') loop
    part := trim(part);
    pk := public.hv_phone_key(part);
    if pk is not null then
      if not exists (select 1 from public.hv_staff where phone_key = pk) then
        insert into public.hv_staff (phone, phone_key, role, active, note)
        values (part, pk, 'owner', true, 'bootstrap settings');
      else
        update public.hv_staff set active = true, phone = coalesce(phone, part)
        where phone_key = pk;
      end if;
    end if;
  end loop;
end;
$$;

create or replace function public.hv_bot_staff(p_telegram_id bigint, p_phone text default null)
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
  pk text := public.hv_phone_key(p_phone);
  hit public.hv_staff%rowtype;
begin
  perform public.hv_staff_sync_bootstrap();

  select * into hit from public.hv_staff s
  where s.active and s.telegram_id = p_telegram_id
  limit 1;

  if hit.id is null and pk is not null then
    update public.hv_staff s
    set telegram_id = coalesce(s.telegram_id, p_telegram_id),
        phone = coalesce(s.phone, p_phone)
    where s.active and s.phone_key = pk
      and (s.telegram_id is null or s.telegram_id = p_telegram_id);

    select * into hit from public.hv_staff s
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

revoke execute on function public.hv_bot_find(text) from public, anon, authenticated;
revoke execute on function public.hv_bot_park() from public, anon, authenticated;
revoke execute on function public.hv_bot_settings() from public, anon, authenticated;
grant execute on function public.hv_bot_find(text) to service_role;
grant execute on function public.hv_bot_park() to service_role;
grant execute on function public.hv_bot_settings() to service_role;

revoke execute on function public.hv_mark_contract_signed(text) from public, anon;
revoke execute on function public.hv_set_existing(text, boolean) from public, anon;
grant execute on function public.hv_mark_contract_signed(text) to authenticated;
grant execute on function public.hv_set_existing(text, boolean) to authenticated;

revoke execute on function public.hv_phone_key(text) from public, anon;
grant execute on function public.hv_phone_key(text) to service_role, authenticated;

revoke execute on function public.hv_staff_sync_bootstrap() from public, anon, authenticated;
grant execute on function public.hv_staff_sync_bootstrap() to service_role;

revoke execute on function public.hv_bot_staff(bigint, text) from public, anon, authenticated;
grant execute on function public.hv_bot_staff(bigint, text) to service_role;

create or replace view public.hv_driver_info with (security_invoker = true) as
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
left join public.hv_telegram t on t.driver_id = d.id
left join public.hv_contracts c on c.driver_id = d.id
left join public.hv_vpn v on v.driver_id = d.id;

-- ---------- cron ----------
create or replace function private.run_hv_shift_report() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'halva_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'halva_billing_secret'),
    (select value from private.settings where key = 'halva_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.halva_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-hv-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

create or replace function private.run_hv_shift_billing() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'halva_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'halva_billing_secret'),
    (select value from private.settings where key = 'halva_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.halva_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_billing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-hv-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

create or replace function private.run_hv_referral_settle() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'halva_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'halva_billing_secret'),
    (select value from private.settings where key = 'halva_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.halva_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-hv-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname in (
  'hv-shift-report-morning',
  'hv-shift-report-evening',
  'hv-shift-billing',
  'hv-referral-settle'
);

select cron.schedule('hv-shift-report-morning', '0 6 * * *', 'select private.run_hv_shift_report()');
select cron.schedule('hv-shift-report-evening', '0 18 * * *', 'select private.run_hv_shift_report()');
select cron.schedule('hv-shift-billing', '0 21 * * *', 'select private.run_hv_shift_billing()');
select cron.schedule('hv-referral-settle', '*/15 * * * *', 'select private.run_hv_referral_settle()');

-- ---------- реферальный сотрудник, как в боте Интерсити 2 ----------
insert into public.hv_staff (phone, phone_key, role, active, note, referral_code, bonus_balance)
select
  '+79627049891',
  '9627049891',
  'manager',
  true,
  'Маша · рефералка бота',
  'masha',
  0
where not exists (
  select 1 from public.hv_staff where phone_key = '9627049891'
);

-- ---------- парк, токен бота и секрет webhook ----------
-- Автор API-ключа в кабинете Яндекс Про: Султанов Гаджи Габиллахович.
insert into public.parks (name, fleet_park_id)
values ('Халва', '8daf014116b74086a23b85c38e215b5b')
on conflict (fleet_park_id) do update set name = excluded.name, active = true;

insert into private.park_keys (park_id, client_id, api_key)
select p.id, 'taxi/park/8daf014116b74086a23b85c38e215b5b', 'yapi10-E5IuB_wegouXxu0NUNC97pRlWekHQnG77_sNuk_7e'
from public.parks p
where p.fleet_park_id = '8daf014116b74086a23b85c38e215b5b'
on conflict (park_id) do update
  set client_id = excluded.client_id, api_key = excluded.api_key;

insert into private.settings (key, value)
values ('halva_bot_token', '9154831066:AAHqpDPRbF2tMHNKwweLp9RxTJw_K9YLLmA')
on conflict (key) do update set value = excluded.value;

insert into private.settings (key, value)
values ('halva_bot_webhook_secret', 'Dudeuururififuchxdtjtjfudsydutgidgdufkgusysuritkfcfjdffkfjdbwbwh')
on conflict (key) do update set value = excluded.value;
