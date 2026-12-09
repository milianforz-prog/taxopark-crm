-- Бот парка «Империя»: отдельные таблицы, RPC и cron (префикс imperia_).
-- Клон схемы бота «Интерсити 2» (миграции 005–016). Объекты i2_* и функция intercity2-bot не изменяются.
-- Общие колонки public.drivers / public.shifts добавляются только если их ещё нет
-- (их уже создают миграции Интерсити 2). Данные чужих смен эта миграция не обновляет.
--
-- Парк: public.parks.name ilike '%империя%'
--    или private.settings.key = 'imperia_park_id' (uuid парка).
-- Ключи Fleet — строка private.park_keys этого парка (как у других ботов). Эта миграция их не вставляет.
--
-- Строки ниже нужно заполнить в Supabase из уже привязанных env. Значения в репозиторий не класть.
--   private.settings.imperia_bot_token              ← IMPERIA_BOT_TOKEN
--   private.settings.imperia_bot_webhook_secret     ← IMPERIA_WEBHOOK_SECRET
--   public.parks.fleet_park_id  (парк «Империя»)    ← IMPERIA_FLEET_PARK_ID
--   private.park_keys.client_id                     ← IMPERIA_FLEET_CLIENT_ID
--   private.park_keys.api_key                       ← IMPERIA_FLEET_API_KEY
-- Для cron (после деплоя функции imperia-bot):
--   private.settings.imperia_bot_fn_url             ← URL .../functions/v1/imperia-bot
--   private.settings.imperia_billing_secret         ← необязательно; иначе cron берёт webhook secret
--   private.settings.imperia_park_id                ← необязательно, если имя парка не матчится
--   private.settings.imperia_staff_telegram_ids     ← bootstrap сотрудников
--   private.settings.imperia_staff_phones           ← bootstrap сотрудников
-- Webhook Telegram: secret_token = значение IMPERIA_WEBHOOK_SECRET (то же, что в imperia_bot_webhook_secret).

-- ===== источник: 005_intercity2_bot.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- Бот парка «Империя»: отдельный Telegram-бот (смена, трудовой договор, VPN).
-- Старый driver-bot и balance-бот не затрагиваются.

-- привязка Telegram только для бота «Империя»
create table public.imperia_telegram (
  telegram_id bigint primary key,
  driver_id text not null references public.drivers on delete cascade,
  phone text not null,
  -- уже работающий в парке: VPN/смена без нового договора
  is_existing boolean not null default false,
  linked_at timestamptz not null default now()
);
create index imperia_telegram_driver_idx on public.imperia_telegram (driver_id);

-- диалог регистрации / сбора полей договора
create table public.imperia_dialog (
  telegram_id bigint primary key,
  step text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- трудовой договор: запрошен / выдан / подписан
create table public.imperia_contracts (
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
  unique (driver_id)
);
create index imperia_contracts_status_idx on public.imperia_contracts (status);

-- VPN-подписка: колонка создаётся с историческим default 500, ниже выставляется 249 ₽/мес.
create table public.imperia_vpn (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null references public.drivers on delete cascade,
  telegram_id bigint,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled')),
  provider text not null default 'stub',
  provider_user_id text,
  access_uri text,
  price numeric(12, 2) not null default 500 check (price > 0),
  started_at timestamptz,
  last_charged_at timestamptz,
  next_charge_at timestamptz,
  disabled_reason text,
  created_at timestamptz not null default now(),
  unique (driver_id)
);
create index imperia_vpn_due_idx on public.imperia_vpn (next_charge_at)
  where status = 'active';

alter table public.imperia_telegram enable row level security;
alter table public.imperia_dialog enable row level security;
alter table public.imperia_contracts enable row level security;
alter table public.imperia_vpn enable row level security;

create policy "staff read imperia_telegram" on public.imperia_telegram for select to authenticated using (public.is_staff());
create policy "staff read imperia_contracts" on public.imperia_contracts for select to authenticated using (public.is_staff());
create policy "staff read imperia_vpn" on public.imperia_vpn for select to authenticated using (public.is_staff());

-- поиск водителя только в парке «Империя»
create or replace function public.imperia_bot_find(p_phone text)
returns setof public.drivers
language sql stable security definer set search_path = '' as $$
  select d.*
  from public.drivers d
  join public.parks p on p.id = d.park_id
  where p.active
    and (
      p.name ilike '%империя%'
      or p.id::text = coalesce((select value from private.settings where key = 'imperia_park_id'), '')
    )
    and right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 10)
        = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    and length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
    and coalesce(d.work_status, '') <> 'fired';
$$;

create or replace function public.imperia_bot_park()
returns table (
  id uuid, name text, fleet_park_id text, client_id text, api_key text
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.fleet_park_id, k.client_id, k.api_key
  from public.parks p
  join private.park_keys k on k.park_id = p.id
  where p.active
    and (
      p.name ilike '%империя%'
      or p.id::text = coalesce((select value from private.settings where key = 'imperia_park_id'), '')
    )
  order by case when p.name ilike '%империя%' then 0 else 1 end
  limit 1;
$$;

create or replace function public.imperia_bot_settings()
returns table (token text, webhook_secret text)
language sql stable security definer set search_path = '' as $$
  select (select value from private.settings where key = 'imperia_bot_token'),
         (select value from private.settings where key = 'imperia_bot_webhook_secret');
$$;

-- диспетчер отмечает договор как подписанный
create or replace function public.imperia_mark_contract_signed(p_driver_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.imperia_contracts
  set status = 'signed', signed_at = now(), signed_by = auth.uid()
  where driver_id = p_driver_id and status in ('requested', 'issued');
  if not found then
    raise exception 'Договор не найден или уже подписан';
  end if;
end;
$$;

-- сброс «уже работающий» / новый (на случай ошибки классификации)
create or replace function public.imperia_set_existing(p_driver_id text, p_existing boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.imperia_telegram set is_existing = p_existing where driver_id = p_driver_id;
end;
$$;

revoke execute on function public.imperia_bot_find(text) from public, anon, authenticated;
revoke execute on function public.imperia_bot_park() from public, anon, authenticated;
revoke execute on function public.imperia_bot_settings() from public, anon, authenticated;
grant execute on function public.imperia_bot_find(text) to service_role;
grant execute on function public.imperia_bot_park() to service_role;
grant execute on function public.imperia_bot_settings() to service_role;

revoke execute on function public.imperia_mark_contract_signed(text) from public, anon;
revoke execute on function public.imperia_set_existing(text, boolean) from public, anon;
grant execute on function public.imperia_mark_contract_signed(text) to authenticated;
grant execute on function public.imperia_set_existing(text, boolean) to authenticated;

-- сводка для CRM (карточка водителя)
create or replace view public.imperia_driver_info with (security_invoker = true) as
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
left join public.imperia_telegram t on t.driver_id = d.id
left join public.imperia_contracts c on c.driver_id = d.id
left join public.imperia_vpn v on v.driver_id = d.id;

-- ===== источник: 006_intercity2_staff.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- Сотрудники бота «Империя»: whitelist по Telegram id и/или телефону
-- (как TELEGRAM_CHAT_ID у balance-бота). Веб-CRM UI не добавляем.

create table public.imperia_staff (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint unique,
  phone text,
  -- последние 10 цифр для сравнения +7/8/7
  phone_key text,
  role text not null default 'manager' check (role in ('owner', 'manager')),
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  created_by_telegram_id bigint,
  constraint imperia_staff_identity check (telegram_id is not null or phone_key is not null)
);
create unique index imperia_staff_phone_key_uidx on public.imperia_staff (phone_key) where phone_key is not null;
create index imperia_staff_active_idx on public.imperia_staff (active) where active;

alter table public.imperia_staff enable row level security;
create policy "staff read imperia_staff" on public.imperia_staff for select to authenticated using (public.is_staff());

-- нормализация телефона (последние 10 цифр)
create or replace function public.imperia_phone_key(p_phone text)
returns text
language sql immutable set search_path = '' as $$
  select case
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
      then right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    else null
  end;
$$;

-- подтянуть bootstrap из private.settings (как TELEGRAM_CHAT_ID)
-- ключи: imperia_staff_telegram_ids = "111,222" ; imperia_staff_phones = "+7900...,..."
create or replace function public.imperia_staff_sync_bootstrap()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids text := coalesce((select value from private.settings where key = 'imperia_staff_telegram_ids'), '');
  phones text := coalesce((select value from private.settings where key = 'imperia_staff_phones'), '');
  part text;
  tid bigint;
  pk text;
begin
  foreach part in array string_to_array(ids, ',') loop
    part := trim(part);
    if part ~ '^[0-9]+$' then
      tid := part::bigint;
      insert into public.imperia_staff (telegram_id, role, active, note)
      values (tid, 'owner', true, 'bootstrap settings')
      on conflict (telegram_id) do update
        set active = true,
            role = case when public.imperia_staff.role = 'owner' then 'owner' else excluded.role end;
    end if;
  end loop;

  foreach part in array string_to_array(phones, ',') loop
    part := trim(part);
    pk := public.imperia_phone_key(part);
    if pk is not null then
      if not exists (select 1 from public.imperia_staff where phone_key = pk) then
        insert into public.imperia_staff (phone, phone_key, role, active, note)
        values (part, pk, 'owner', true, 'bootstrap settings');
      else
        update public.imperia_staff set active = true, phone = coalesce(phone, part)
        where phone_key = pk;
      end if;
    end if;
  end loop;
end;
$$;

-- кто сотрудник бота: по telegram_id или телефону (привязывает telegram_id к phone-записи)
create or replace function public.imperia_bot_staff(p_telegram_id bigint, p_phone text default null)
returns table (
  id uuid, telegram_id bigint, phone text, phone_key text, role text, active boolean, note text
)
language plpgsql security definer set search_path = '' as $$
declare
  pk text := public.imperia_phone_key(p_phone);
  hit public.imperia_staff%rowtype;
begin
  perform public.imperia_staff_sync_bootstrap();

  select * into hit from public.imperia_staff s
  where s.active and s.telegram_id = p_telegram_id
  limit 1;

  if hit.id is null and pk is not null then
    update public.imperia_staff s
    set telegram_id = coalesce(s.telegram_id, p_telegram_id),
        phone = coalesce(s.phone, p_phone)
    where s.active and s.phone_key = pk
      and (s.telegram_id is null or s.telegram_id = p_telegram_id);

    select * into hit from public.imperia_staff s
    where s.active and (s.telegram_id = p_telegram_id or s.phone_key = pk)
    order by case when s.telegram_id = p_telegram_id then 0 else 1 end
    limit 1;
  end if;

  if hit.id is null then return; end if;
  id := hit.id; telegram_id := hit.telegram_id; phone := hit.phone;
  phone_key := hit.phone_key; role := hit.role; active := hit.active; note := hit.note;
  return next;
end;
$$;

revoke execute on function public.imperia_phone_key(text) from public, anon;
grant execute on function public.imperia_phone_key(text) to service_role, authenticated;

revoke execute on function public.imperia_staff_sync_bootstrap() from public, anon, authenticated;
grant execute on function public.imperia_staff_sync_bootstrap() to service_role;

revoke execute on function public.imperia_bot_staff(bigint, text) from public, anon, authenticated;
grant execute on function public.imperia_bot_staff(bigint, text) to service_role;

-- ===== источник: 007_intercity2_shifts.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- «Империя»: путь «новый/уже работаю», цены смен по классу авто, причина снятия, cron отчётов.
-- URL функции читается из private.settings.imperia_bot_fn_url (задаётся при деплое).

alter table public.imperia_telegram
  add column if not exists path text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'imperia_telegram_path_check'
  ) then
    alter table public.imperia_telegram
      add constraint imperia_telegram_path_check
      check (path is null or path in ('new', 'existing'));
  end if;
end
$$;

alter table public.shifts
  add column if not exists ended_reason text;

create table if not exists public.imperia_shift_class_prices (
  car_class text primary key
    check (car_class in ('econom', 'comfort', 'comfort_plus', 'business')),
  price numeric(12, 2) not null check (price > 0),
  updated_at timestamptz not null default now(),
  updated_by_telegram_id bigint
);

alter table public.imperia_shift_class_prices enable row level security;
drop policy if exists "staff read imperia_shift_class_prices" on public.imperia_shift_class_prices;
create policy "staff read imperia_shift_class_prices" on public.imperia_shift_class_prices
  for select to authenticated using (public.is_staff());

create or replace function private.run_imperia_shift_report() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'imperia_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'imperia_billing_secret'),
    (select value from private.settings where key = 'imperia_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.imperia_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-imperia-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname in ('imperia-shift-report-morning', 'imperia-shift-report-evening');

select cron.schedule('imperia-shift-report-morning', '0 6 * * *', 'select private.run_imperia_shift_report()');
select cron.schedule('imperia-shift-report-evening', '0 18 * * *', 'select private.run_imperia_shift_report()');

-- ===== источник: 008_intercity2_park_applications.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- Заявки новых водителей в парк «Империя»: в Fleet только после подтверждения сотрудником.

create table if not exists public.imperia_park_applications (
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
  created_at timestamptz not null default now()
);

create index if not exists imperia_park_applications_status_idx
  on public.imperia_park_applications (status, created_at desc);
create index if not exists imperia_park_applications_tg_idx
  on public.imperia_park_applications (telegram_id, created_at desc);

alter table public.imperia_park_applications enable row level security;
drop policy if exists "staff read imperia_park_applications" on public.imperia_park_applications;
create policy "staff read imperia_park_applications" on public.imperia_park_applications
  for select to authenticated using (public.is_staff());

-- ===== источник: 009_intercity2_contract_signed_file.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- Подписанный договор: файл, загруженный админом в бота (Telegram file_id).
alter table public.imperia_contracts
  add column if not exists signed_file_id text,
  add column if not exists signed_file_name text,
  add column if not exists signed_by_telegram_id bigint;

-- ===== источник: 010_intercity2_city_classes_percent.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- «Империя»: город/процент условий, классы премьер/ультима, work_rule на водителях.

-- Классы смен: + премьер (ultimate), ультима (maybach)
alter table public.imperia_shift_class_prices drop constraint if exists imperia_shift_class_prices_car_class_check;
alter table public.imperia_shift_class_prices
  add constraint imperia_shift_class_prices_car_class_check
  check (car_class in ('econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'));

-- Заявки: город и % условий работы парка
alter table public.imperia_park_applications
  add column if not exists city text;
alter table public.imperia_park_applications
  add column if not exists park_percent numeric(5, 2);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'imperia_park_applications_city_check'
  ) then
    alter table public.imperia_park_applications
      add constraint imperia_park_applications_city_check
      check (city is null or city in ('spb', 'msk', 'other'));
  end if;
end
$$;

-- Водители CRM: условие работы / город (для фильтра массового списания и регистрации)
alter table public.drivers
  add column if not exists work_rule_id text;
alter table public.drivers
  add column if not exists park_percent numeric(5, 2);
alter table public.drivers
  add column if not exists city text;

create index if not exists drivers_park_percent_idx
  on public.drivers (park_id, park_percent)
  where park_percent is not null;

-- ===== источник: 011_intercity2_sms_otp.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- «Империя»: SMS.ru OTP для подтверждения телефона Яндекс Про.
-- Храним только хэш кода (не plaintext). Rate limit / attempts в таблице.

create table if not exists public.imperia_sms_otp (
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

create index if not exists imperia_sms_otp_tg_created_idx
  on public.imperia_sms_otp (telegram_id, created_at desc);
create index if not exists imperia_sms_otp_phone_created_idx
  on public.imperia_sms_otp (phone_key, created_at desc);
create index if not exists imperia_sms_otp_active_idx
  on public.imperia_sms_otp (telegram_id, purpose)
  where consumed_at is null;

alter table public.imperia_sms_otp enable row level security;

-- service role only (edge function); no authenticated policies

-- ===== источник: 012_intercity2_shift_daily_billing.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- «Империя»: ежедневное списание смены 6 дней (00:00 Europe/Moscow).
-- Колонки расписания + cron → Edge Function ?task=shift_billing.

alter table public.shifts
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

-- Одноразовый backfill public.shifts из бота «Интерсити 2» не копируется:
-- он переписал бы уже идущие смены другого парка.


create or replace function private.run_imperia_shift_billing() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'imperia_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'imperia_billing_secret'),
    (select value from private.settings where key = 'imperia_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.imperia_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_billing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-imperia-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

-- 00:00 Europe/Moscow = 21:00 UTC (МСК без перехода на летнее время).
select cron.unschedule(jobid)
from cron.job
where jobname = 'imperia-shift-billing';

select cron.schedule(
  'imperia-shift-billing',
  '0 21 * * *',
  'select private.run_imperia_shift_billing()'
);

-- ===== источник: 013_intercity2_car_class_mapping.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- «Империя»: каталог марка/модель → класс тарифа + поля на водителях/заявках.

create table if not exists public.imperia_car_class_map (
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

create index if not exists imperia_car_class_map_brand_idx
  on public.imperia_car_class_map (brand_norm);
create index if not exists imperia_car_class_map_brand_model_idx
  on public.imperia_car_class_map (brand_norm, model_norm);
create index if not exists imperia_car_class_map_default_idx
  on public.imperia_car_class_map (brand_norm, model_norm)
  where is_default;

alter table public.imperia_car_class_map enable row level security;
drop policy if exists "staff read imperia_car_class_map" on public.imperia_car_class_map;
create policy "staff read imperia_car_class_map" on public.imperia_car_class_map
  for select to authenticated using (public.is_staff());

alter table public.drivers
  add column if not exists car_brand text;
alter table public.drivers
  add column if not exists car_model text;
alter table public.drivers
  add column if not exists car_class text;
alter table public.drivers
  drop constraint if exists drivers_car_class_check;
alter table public.drivers
  add constraint drivers_car_class_check
  check (car_class is null or car_class in (
    'econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));
alter table public.drivers
  add column if not exists car_class_source text;
alter table public.drivers
  drop constraint if exists drivers_car_class_source_check;
alter table public.drivers
  add constraint drivers_car_class_source_check
  check (car_class_source is null or car_class_source in ('fleet', 'catalog', 'manual'));

create index if not exists drivers_car_class_idx
  on public.drivers (park_id, car_class)
  where car_class is not null;

alter table public.imperia_park_applications
  add column if not exists car_brand text;
alter table public.imperia_park_applications
  add column if not exists car_model text;
alter table public.imperia_park_applications
  add column if not exists car_class text;
alter table public.imperia_park_applications
  drop constraint if exists imperia_park_applications_car_class_check;
alter table public.imperia_park_applications
  add constraint imperia_park_applications_car_class_check
  check (car_class is null or car_class in (
    'econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));

-- ===== источник: 014_intercity2_referral_fee_reports.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- «Империя»: плата за подключение 3000 ₽, рефералка сотрудников, поля заявок.
-- Отчёты xlsx — только код бота (миграций под файлы нет).

-- --- staff: реферальный код + кэш бонусного баланса ---
alter table public.imperia_staff
  add column if not exists referral_code text;
alter table public.imperia_staff
  add column if not exists bonus_balance numeric(12, 2) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'imperia_staff_referral_code_key'
  ) then
    alter table public.imperia_staff
      add constraint imperia_staff_referral_code_key unique (referral_code);
  end if;
end
$$;

create unique index if not exists imperia_staff_referral_code_uidx
  on public.imperia_staff (lower(referral_code))
  where referral_code is not null;

-- --- ledger бонусов ---
create table if not exists public.imperia_staff_bonus_ledger (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.imperia_staff (id) on delete cascade,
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

create index if not exists imperia_staff_bonus_ledger_staff_idx
  on public.imperia_staff_bonus_ledger (staff_id, created_at desc);

-- один referral_credit на одну плату за подключение
create unique index if not exists imperia_staff_bonus_ledger_fee_credit_uidx
  on public.imperia_staff_bonus_ledger (connect_fee_id)
  where kind = 'referral_credit' and connect_fee_id is not null;

alter table public.imperia_staff_bonus_ledger enable row level security;
drop policy if exists "staff read imperia_staff_bonus_ledger" on public.imperia_staff_bonus_ledger;
create policy "staff read imperia_staff_bonus_ledger" on public.imperia_staff_bonus_ledger
  for select to authenticated using (public.is_staff());

-- --- платы за подключение ---
create table if not exists public.imperia_connect_fees (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null,
  application_id uuid references public.imperia_park_applications (id) on delete set null,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'charged', 'failed', 'skipped_existing')),
  fleet_idempotency_key text not null,
  charged_at timestamptz,
  error text,
  referrer_staff_id uuid references public.imperia_staff (id) on delete set null,
  bonus_ledger_id uuid references public.imperia_staff_bonus_ledger (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists imperia_connect_fees_idem_uidx
  on public.imperia_connect_fees (fleet_idempotency_key);

-- не больше одной успешной платы на водителя
create unique index if not exists imperia_connect_fees_driver_charged_uidx
  on public.imperia_connect_fees (driver_id)
  where status = 'charged';

create index if not exists imperia_connect_fees_app_idx
  on public.imperia_connect_fees (application_id);

alter table public.imperia_connect_fees enable row level security;
drop policy if exists "staff read imperia_connect_fees" on public.imperia_connect_fees;
create policy "staff read imperia_connect_fees" on public.imperia_connect_fees
  for select to authenticated using (public.is_staff());

-- FK ledger → connect_fees (после создания обеих таблиц)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'imperia_staff_bonus_ledger_connect_fee_fkey'
  ) then
    alter table public.imperia_staff_bonus_ledger
      add constraint imperia_staff_bonus_ledger_connect_fee_fkey
      foreign key (connect_fee_id) references public.imperia_connect_fees (id) on delete set null;
  end if;
end
$$;

-- --- заявка: атрибуция рефералки ---
alter table public.imperia_park_applications
  add column if not exists referrer_staff_id uuid references public.imperia_staff (id) on delete set null;
alter table public.imperia_park_applications
  add column if not exists referral_code_used text;
alter table public.imperia_park_applications
  add column if not exists start_payload text;

create index if not exists imperia_park_applications_referrer_idx
  on public.imperia_park_applications (referrer_staff_id)
  where referrer_staff_id is not null;

create index if not exists imperia_telegram_path_idx
  on public.imperia_telegram (path)
  where path is not null;

-- Seed конкретного сотрудника парка «Интерсити 2» не переносим.
-- Whitelist «Империи»: private.settings imperia_staff_telegram_ids / imperia_staff_phones.

-- --- RPC staff: отдать referral_code + bonus_balance ---
drop function if exists public.imperia_bot_staff(bigint, text);

create or replace function public.imperia_bot_staff(p_telegram_id bigint, p_phone text default null)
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
  pk text := public.imperia_phone_key(p_phone);
  hit public.imperia_staff%rowtype;
begin
  perform public.imperia_staff_sync_bootstrap();

  select * into hit from public.imperia_staff s
  where s.active and s.telegram_id = p_telegram_id
  limit 1;

  if hit.id is null and pk is not null then
    update public.imperia_staff s
    set telegram_id = coalesce(s.telegram_id, p_telegram_id),
        phone = coalesce(s.phone, p_phone)
    where s.active and s.phone_key = pk
      and (s.telegram_id is null or s.telegram_id = p_telegram_id);

    select * into hit from public.imperia_staff s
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

revoke execute on function public.imperia_bot_staff(bigint, text) from public, anon, authenticated;
grant execute on function public.imperia_bot_staff(bigint, text) to service_role;

-- ===== источник: 015_intercity2_referral_payout_pending.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- «Империя»: реферальный бонус не начисляется сразу при approve.
-- При успешной плате за подключение создаётся payout status=pending.
-- Когда баланс водителя снова ≥ 0 (долг −3000 покрыт), payout → paid + ledger + bonus_balance.
-- Settlement: refresh() водителя + cron ?task=referral_settle.

create table if not exists public.imperia_referral_payouts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.imperia_staff (id) on delete cascade,
  driver_id text not null,
  application_id uuid references public.imperia_park_applications (id) on delete set null,
  connect_fee_id uuid not null references public.imperia_connect_fees (id) on delete cascade,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'paid')),
  bonus_ledger_id uuid references public.imperia_staff_bonus_ledger (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

-- одна выплата на одну плату за подключение
create unique index if not exists imperia_referral_payouts_fee_uidx
  on public.imperia_referral_payouts (connect_fee_id);

create index if not exists imperia_referral_payouts_pending_idx
  on public.imperia_referral_payouts (driver_id)
  where status = 'pending';

create index if not exists imperia_referral_payouts_staff_idx
  on public.imperia_referral_payouts (staff_id, created_at desc);

alter table public.imperia_referral_payouts enable row level security;
drop policy if exists "staff read imperia_referral_payouts" on public.imperia_referral_payouts;
create policy "staff read imperia_referral_payouts" on public.imperia_referral_payouts
  for select to authenticated using (public.is_staff());

comment on table public.imperia_referral_payouts is
  'Реферальный бонус сотруднику: pending до погашения долга подключения (drivers.balance >= 0), затем paid + ledger.';

-- Cron: settlement каждые 15 минут (МСК-независимо, UTC).
create or replace function private.run_imperia_referral_settle() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'imperia_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'imperia_billing_secret'),
    (select value from private.settings where key = 'imperia_bot_webhook_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.imperia_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=referral_settle',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-imperia-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname = 'imperia-referral-settle';

select cron.schedule(
  'imperia-referral-settle',
  '*/15 * * * *',
  'select private.run_imperia_referral_settle()'
);

-- ===== источник: 016_intercity2_vpn_price_249.sql (переименовано в imperia_*, объекты i2_* не меняются) =====
-- VPN: цена подписки 249 ₽/мес (было 500, кратко 300 в незамерженном PR).
-- Обновляем уже выданные подписки для следующего автопродления;
-- новые берут VPN_PRICE из бота.
alter table public.imperia_vpn
  alter column price set default 249;

update public.imperia_vpn
set price = 249
where price in (500, 300);
