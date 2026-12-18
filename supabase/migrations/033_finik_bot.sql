-- Бот парка Финик: свои таблицы finik_* и свои функции.
-- Объекты Маша Босс (mb_*, mashaboss_*, cron) не изменяются.
-- Токен и webhook не создаются: их кладут в private.settings
-- ключами finik_bot_token и finik_bot_webhook_secret.
-- Cron 23:58 и 23:59 МСК ставится в этом файле и не трогает jigit/mb.


create table public.finik_car_class_map (like public.mb_car_class_map including defaults including comments);
create table public.finik_connect_fees (like public.mb_connect_fees including defaults including comments);
create table public.finik_contracts (like public.mb_contracts including defaults including comments);
create table public.finik_deferred_fleet_ops (like public.mb_deferred_fleet_ops including defaults including comments);
create table public.finik_dialog (like public.mb_dialog including defaults including comments);
create table public.finik_messages (like public.mb_messages including defaults including comments);
create table public.finik_park_applications (like public.mb_park_applications including defaults including comments);
create table public.finik_referral_payouts (like public.mb_referral_payouts including defaults including comments);
create table public.finik_shift_class_prices (like public.mb_shift_class_prices including defaults including comments);
create table public.finik_sms_otp (like public.mb_sms_otp including defaults including comments);
create table public.finik_staff (like public.mb_staff including defaults including comments);
create table public.finik_staff_approvals (like public.mb_staff_approvals including defaults including comments);
create table public.finik_staff_bonus_ledger (like public.mb_staff_bonus_ledger including defaults including comments);
create table public.finik_telegram (like public.mb_telegram including defaults including comments);
create table public.finik_vpn (like public.mb_vpn including defaults including comments);

create sequence if not exists public.finik_car_class_map_id_seq;
alter table public.finik_car_class_map
  alter column id set default nextval('public.finik_car_class_map_id_seq');
alter sequence public.finik_car_class_map_id_seq owned by public.finik_car_class_map.id;

create UNIQUE INDEX finik_car_class_map_pkey ON public.finik_car_class_map USING btree (id);
create UNIQUE INDEX finik_car_class_map_brand_norm_model_norm_car_class_key ON public.finik_car_class_map USING btree (brand_norm, model_norm, car_class);
create INDEX finik_car_class_map_brand_idx ON public.finik_car_class_map USING btree (brand_norm);
create INDEX finik_car_class_map_brand_model_idx ON public.finik_car_class_map USING btree (brand_norm, model_norm);
create INDEX finik_car_class_map_default_idx ON public.finik_car_class_map USING btree (brand_norm, model_norm) WHERE is_default;
create UNIQUE INDEX finik_connect_fees_pkey ON public.finik_connect_fees USING btree (id);
create UNIQUE INDEX finik_connect_fees_idem_uidx ON public.finik_connect_fees USING btree (fleet_idempotency_key);
create UNIQUE INDEX finik_connect_fees_driver_charged_uidx ON public.finik_connect_fees USING btree (driver_id) WHERE (status = 'charged'::text);
create INDEX finik_connect_fees_app_idx ON public.finik_connect_fees USING btree (application_id);
create UNIQUE INDEX finik_contracts_pkey ON public.finik_contracts USING btree (id);
create UNIQUE INDEX finik_contracts_driver_id_key ON public.finik_contracts USING btree (driver_id);
create INDEX finik_contracts_status_idx ON public.finik_contracts USING btree (status);
create UNIQUE INDEX finik_deferred_fleet_ops_pkey ON public.finik_deferred_fleet_ops USING btree (op, driver_id);
create INDEX finik_deferred_fleet_ops_pending_idx ON public.finik_deferred_fleet_ops USING btree (park_id, op) WHERE ((percent_ok = false) OR (charge_ok = false));
create UNIQUE INDEX finik_dialog_pkey ON public.finik_dialog USING btree (telegram_id);
create UNIQUE INDEX finik_messages_pkey ON public.finik_messages USING btree (id);
create INDEX finik_messages_thread_idx ON public.finik_messages USING btree (thread_key, created_at DESC);
create INDEX finik_messages_driver_tg_idx ON public.finik_messages USING btree (driver_telegram_id, created_at DESC);
create INDEX finik_messages_created_idx ON public.finik_messages USING btree (created_at DESC);
create INDEX finik_messages_unanswered_idx ON public.finik_messages USING btree (created_at DESC) WHERE ((direction = 'in'::text) AND (answered_at IS NULL));
create UNIQUE INDEX finik_park_applications_pkey ON public.finik_park_applications USING btree (id);
create INDEX finik_park_applications_status_idx ON public.finik_park_applications USING btree (status, created_at DESC);
create INDEX finik_park_applications_tg_idx ON public.finik_park_applications USING btree (telegram_id, created_at DESC);
create INDEX finik_park_applications_referrer_idx ON public.finik_park_applications USING btree (referrer_staff_id) WHERE (referrer_staff_id IS NOT NULL);
create UNIQUE INDEX finik_referral_payouts_pkey ON public.finik_referral_payouts USING btree (id);
create UNIQUE INDEX finik_referral_payouts_fee_uidx ON public.finik_referral_payouts USING btree (connect_fee_id);
create INDEX finik_referral_payouts_pending_idx ON public.finik_referral_payouts USING btree (driver_id) WHERE (status = 'pending'::text);
create INDEX finik_referral_payouts_staff_idx ON public.finik_referral_payouts USING btree (staff_id, created_at DESC);
create UNIQUE INDEX finik_shift_class_prices_pkey ON public.finik_shift_class_prices USING btree (car_class);
create UNIQUE INDEX finik_sms_otp_pkey ON public.finik_sms_otp USING btree (id);
create INDEX finik_sms_otp_tg_created_idx ON public.finik_sms_otp USING btree (telegram_id, created_at DESC);
create INDEX finik_sms_otp_phone_created_idx ON public.finik_sms_otp USING btree (phone_key, created_at DESC);
create INDEX finik_sms_otp_active_idx ON public.finik_sms_otp USING btree (telegram_id, purpose) WHERE (consumed_at IS NULL);
create UNIQUE INDEX finik_staff_pkey ON public.finik_staff USING btree (id);
create UNIQUE INDEX finik_staff_telegram_id_key ON public.finik_staff USING btree (telegram_id);
create UNIQUE INDEX finik_staff_phone_key_uidx ON public.finik_staff USING btree (phone_key) WHERE (phone_key IS NOT NULL);
create INDEX finik_staff_active_idx ON public.finik_staff USING btree (active) WHERE active;
create UNIQUE INDEX finik_staff_referral_code_key ON public.finik_staff USING btree (referral_code);
create UNIQUE INDEX finik_staff_referral_code_uidx ON public.finik_staff USING btree (lower(referral_code)) WHERE (referral_code IS NOT NULL);
create UNIQUE INDEX finik_staff_approvals_pkey ON public.finik_staff_approvals USING btree (id);
create UNIQUE INDEX finik_staff_approvals_message_uidx ON public.finik_staff_approvals USING btree (message_id);
create INDEX finik_staff_approvals_pending_idx ON public.finik_staff_approvals USING btree (created_at DESC) WHERE (status = 'pending'::text);
create INDEX finik_staff_approvals_driver_idx ON public.finik_staff_approvals USING btree (driver_telegram_id, created_at DESC);
create UNIQUE INDEX finik_staff_bonus_ledger_pkey ON public.finik_staff_bonus_ledger USING btree (id);
create INDEX finik_staff_bonus_ledger_staff_idx ON public.finik_staff_bonus_ledger USING btree (staff_id, created_at DESC);
create UNIQUE INDEX finik_staff_bonus_ledger_fee_credit_uidx ON public.finik_staff_bonus_ledger USING btree (connect_fee_id) WHERE ((kind = 'referral_credit'::text) AND (connect_fee_id IS NOT NULL));
create UNIQUE INDEX finik_telegram_pkey ON public.finik_telegram USING btree (telegram_id);
create INDEX finik_telegram_driver_idx ON public.finik_telegram USING btree (driver_id);
create INDEX finik_telegram_path_idx ON public.finik_telegram USING btree (path) WHERE (path IS NOT NULL);
create UNIQUE INDEX finik_vpn_pkey ON public.finik_vpn USING btree (id);
create UNIQUE INDEX finik_vpn_driver_id_key ON public.finik_vpn USING btree (driver_id);
create INDEX finik_vpn_due_idx ON public.finik_vpn USING btree (next_charge_at) WHERE (status = 'active'::text);

alter table public.finik_car_class_map add constraint finik_car_class_map_car_class_check CHECK ((car_class = ANY (ARRAY['econom'::text, 'minivan'::text, 'comfort'::text, 'comfort_plus'::text, 'business'::text, 'premier'::text, 'ultima'::text])));
alter table public.finik_connect_fees add constraint finik_connect_fees_amount_check CHECK ((amount > (0)::numeric));
alter table public.finik_connect_fees add constraint finik_connect_fees_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'charged'::text, 'failed'::text, 'skipped_existing'::text])));
alter table public.finik_contracts add constraint finik_contracts_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'issued'::text, 'signed'::text])));
alter table public.finik_messages add constraint finik_messages_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 4000)));
alter table public.finik_messages add constraint finik_messages_direction_check CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text])));
alter table public.finik_park_applications add constraint finik_park_applications_car_class_check CHECK (((car_class IS NULL) OR (car_class = ANY (ARRAY['econom'::text, 'minivan'::text, 'comfort'::text, 'comfort_plus'::text, 'business'::text, 'premier'::text, 'ultima'::text]))));
alter table public.finik_park_applications add constraint finik_park_applications_city_check CHECK (((city IS NULL) OR (city = ANY (ARRAY['spb'::text, 'msk'::text, 'other'::text]))));
alter table public.finik_park_applications add constraint finik_park_applications_employment_type_check CHECK ((employment_type = ANY (ARRAY['park_employee'::text, 'selfemployed'::text, 'individual_entrepreneur'::text])));
alter table public.finik_park_applications add constraint finik_park_applications_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
alter table public.finik_referral_payouts add constraint finik_referral_payouts_amount_check CHECK ((amount > (0)::numeric));
alter table public.finik_referral_payouts add constraint finik_referral_payouts_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text])));
alter table public.finik_shift_class_prices add constraint finik_shift_class_prices_car_class_check CHECK ((car_class = ANY (ARRAY['econom'::text, 'minivan'::text, 'comfort'::text, 'comfort_plus'::text, 'business'::text, 'premier'::text, 'ultima'::text])));
alter table public.finik_shift_class_prices add constraint finik_shift_class_prices_price_check CHECK ((price > (0)::numeric));
alter table public.finik_sms_otp add constraint finik_sms_otp_attempts_check CHECK ((attempts >= 0));
alter table public.finik_sms_otp add constraint finik_sms_otp_purpose_check CHECK ((purpose = ANY (ARRAY['new_yandex'::text, 'exist_yandex'::text])));
alter table public.finik_staff add constraint finik_staff_identity CHECK (((telegram_id IS NOT NULL) OR (phone_key IS NOT NULL)));
alter table public.finik_staff add constraint finik_staff_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'manager'::text])));
alter table public.finik_staff_approvals add constraint finik_staff_approvals_body_preview_check CHECK (((char_length(body_preview) >= 1) AND (char_length(body_preview) <= 500)));
alter table public.finik_staff_approvals add constraint finik_staff_approvals_kinds_check CHECK (((kinds <> '{}'::text[]) AND (kinds <@ ARRAY['contact'::text, 'shift_off'::text, 'pricing'::text])));
alter table public.finik_staff_approvals add constraint finik_staff_approvals_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'rejected'::text])));
alter table public.finik_staff_bonus_ledger add constraint finik_staff_bonus_ledger_kind_check CHECK ((kind = ANY (ARRAY['referral_credit'::text, 'payout'::text, 'adjustment'::text])));
alter table public.finik_telegram add constraint finik_telegram_path_check CHECK (((path IS NULL) OR (path = ANY (ARRAY['new'::text, 'existing'::text]))));
alter table public.finik_vpn add constraint finik_vpn_price_check CHECK ((price > (0)::numeric));
alter table public.finik_vpn add constraint finik_vpn_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'disabled'::text])));

insert into public.finik_shift_class_prices (car_class, price, updated_at, updated_by_telegram_id)
select car_class, price, updated_at, updated_by_telegram_id
from public.mb_shift_class_prices;

insert into public.finik_car_class_map (
  brand, model, brand_norm, model_norm, car_class, year_from, is_default, source, updated_at
)
select brand, model, brand_norm, model_norm, car_class, year_from, is_default, source, updated_at
from public.mb_car_class_map;


alter table public.finik_car_class_map enable row level security;
alter table public.finik_connect_fees enable row level security;
alter table public.finik_contracts enable row level security;
alter table public.finik_deferred_fleet_ops enable row level security;
alter table public.finik_dialog enable row level security;
alter table public.finik_messages enable row level security;
alter table public.finik_park_applications enable row level security;
alter table public.finik_referral_payouts enable row level security;
alter table public.finik_shift_class_prices enable row level security;
alter table public.finik_sms_otp enable row level security;
alter table public.finik_staff enable row level security;
alter table public.finik_staff_approvals enable row level security;
alter table public.finik_staff_bonus_ledger enable row level security;
alter table public.finik_telegram enable row level security;
alter table public.finik_vpn enable row level security;

revoke all on table
  public.finik_car_class_map,
  public.finik_connect_fees,
  public.finik_contracts,
  public.finik_deferred_fleet_ops,
  public.finik_dialog,
  public.finik_messages,
  public.finik_park_applications,
  public.finik_referral_payouts,
  public.finik_shift_class_prices,
  public.finik_sms_otp,
  public.finik_staff,
  public.finik_staff_approvals,
  public.finik_staff_bonus_ledger,
  public.finik_telegram,
  public.finik_vpn
from public, anon, authenticated;

grant all on table
  public.finik_car_class_map,
  public.finik_connect_fees,
  public.finik_contracts,
  public.finik_deferred_fleet_ops,
  public.finik_dialog,
  public.finik_messages,
  public.finik_park_applications,
  public.finik_referral_payouts,
  public.finik_shift_class_prices,
  public.finik_sms_otp,
  public.finik_staff,
  public.finik_staff_approvals,
  public.finik_staff_bonus_ledger,
  public.finik_telegram,
  public.finik_vpn
to service_role;

grant usage, select on sequence public.finik_car_class_map_id_seq to service_role;

insert into private.settings (key, value)
select 'finik_park_id', '92333f29-90c0-4203-b393-f1377e49d0e3'
where not exists (
  select 1 from private.settings where key = 'finik_park_id'
);

create or replace function public.finik_bot_find(p_phone text)
returns setof public.drivers
language sql stable security definer set search_path = '' as $$
  select d.*
  from public.drivers d
  where d.park_id = '92333f29-90c0-4203-b393-f1377e49d0e3'
    and right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 10)
        = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    and length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
    and coalesce(d.work_status, '') <> 'fired';
$$;

create or replace function public.finik_bot_park()
returns table (
  id uuid, name text, fleet_park_id text, client_id text, api_key text
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.fleet_park_id, k.client_id, k.api_key
  from public.parks p
  join private.park_keys k on k.park_id = p.id
  where p.id = '92333f29-90c0-4203-b393-f1377e49d0e3'
    and p.fleet_park_id = '19adaf47209647a49148015f6967f17e'
  limit 1;
$$;

create or replace function public.finik_bot_settings()
returns table (token text, webhook_secret text)
language sql stable security definer set search_path = '' as $$
  select (select value from private.settings where key = 'finik_bot_token'),
         (select value from private.settings where key = 'finik_bot_webhook_secret');
$$;

create or replace function public.finik_bot_billing_secret()
returns text
language sql stable security definer set search_path = '' as $$
  select value from private.settings where key = 'finik_billing_secret';
$$;

create or replace function public.finik_driver_replies_setting()
returns text
language sql stable security definer set search_path = '' as $$
  select value from private.settings where key = 'finik_driver_replies';
$$;

create or replace function public.finik_unschedule_shift68_to3()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Не снимает cron Маша Босс. У Финика своего cron нет.
  return;
end;
$$;

create or replace function public.finik_phone_key(p_phone text)
returns text
language sql immutable set search_path = '' as $$
  select case
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
      then right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    else null
  end;
$$;

create or replace function public.finik_staff_sync_bootstrap()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids text := coalesce((select value from private.settings where key = 'finik_staff_telegram_ids'), '');
  phones text := coalesce((select value from private.settings where key = 'finik_staff_phones'), '');
  part text;
  tid bigint;
  pk text;
begin
  foreach part in array string_to_array(ids, ',') loop
    part := trim(part);
    if part ~ '^[0-9]+$' then
      tid := part::bigint;
      insert into public.finik_staff (telegram_id, role, active, note)
      values (tid, 'owner', true, 'bootstrap settings')
      on conflict (telegram_id) do update
        set active = true,
            role = case when public.finik_staff.role = 'owner' then 'owner' else excluded.role end;
    end if;
  end loop;

  foreach part in array string_to_array(phones, ',') loop
    part := trim(part);
    pk := public.finik_phone_key(part);
    if pk is not null then
      if not exists (select 1 from public.finik_staff where phone_key = pk) then
        insert into public.finik_staff (phone, phone_key, role, active, note)
        values (part, pk, 'owner', true, 'bootstrap settings');
      else
        update public.finik_staff set active = true, phone = coalesce(phone, part)
        where phone_key = pk;
      end if;
    end if;
  end loop;
end;
$$;

create or replace function public.finik_bot_staff(p_telegram_id bigint, p_phone text default null)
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
  pk text := public.finik_phone_key(p_phone);
  hit public.finik_staff%rowtype;
begin
  perform public.finik_staff_sync_bootstrap();

  select * into hit from public.finik_staff s
  where s.active and s.telegram_id = p_telegram_id
  limit 1;

  if hit.id is null and pk is not null then
    update public.finik_staff s
    set telegram_id = coalesce(s.telegram_id, p_telegram_id),
        phone = coalesce(s.phone, p_phone)
    where s.active and s.phone_key = pk
      and (s.telegram_id is null or s.telegram_id = p_telegram_id);

    select * into hit from public.finik_staff s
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

revoke all on function public.finik_bot_find(text) from public, anon, authenticated;
revoke all on function public.finik_bot_park() from public, anon, authenticated;
revoke all on function public.finik_bot_settings() from public, anon, authenticated;
revoke all on function public.finik_bot_billing_secret() from public, anon, authenticated;
revoke all on function public.finik_driver_replies_setting() from public, anon, authenticated;
revoke all on function public.finik_unschedule_shift68_to3() from public, anon, authenticated;
revoke all on function public.finik_phone_key(text) from public, anon, authenticated;
revoke all on function public.finik_staff_sync_bootstrap() from public, anon, authenticated;
revoke all on function public.finik_bot_staff(bigint, text) from public, anon, authenticated;

grant execute on function public.finik_bot_find(text) to service_role;
grant execute on function public.finik_bot_park() to service_role;
grant execute on function public.finik_bot_settings() to service_role;
grant execute on function public.finik_bot_billing_secret() to service_role;
grant execute on function public.finik_driver_replies_setting() to service_role;
grant execute on function public.finik_unschedule_shift68_to3() to service_role;
grant execute on function public.finik_phone_key(text) to service_role;
grant execute on function public.finik_staff_sync_bootstrap() to service_role;
grant execute on function public.finik_bot_staff(bigint, text) to service_role;

-- Язык водителя в боте Финик. Интерсити 2 и Маша Босс не меняются.

create table if not exists public.finik_driver_language (
  telegram_id bigint primary key,
  language text not null check (language in ('ru', 'uz', 'tg', 'ky')),
  updated_at timestamptz not null default now()
);

alter table public.finik_driver_language enable row level security;
revoke all on table public.finik_driver_language from public, anon, authenticated;
grant select, insert, update, delete on table public.finik_driver_language to service_role;

-- Финик: ночное списание смен бота. Маша Босс и Интерсити 2 не меняются.
-- 23:58 и 23:59 МСК (20:58 и 20:59 UTC). Хвост 00:00–00:10 МСК, если очередь ещё не пуста.
-- Секрет генерируется в базе и не пишется в этот файл.

insert into private.settings (key, value)
select 'finik_billing_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
where not exists (
  select 1 from private.settings where key = 'finik_billing_secret'
);

-- Адрес функции лежит в private.settings.finik_bot_fn_url и должен заканчиваться на /finik-bot.
-- В репозиторий адрес не кладём.

insert into public.finik_shift_class_prices (car_class, price, updated_at)
select car_class, price, now()
from public.mb_shift_class_prices
on conflict (car_class) do update
set price = excluded.price,
    updated_at = now()
where public.finik_shift_class_prices.price is distinct from excluded.price;

create or replace function private.run_finik_shift_billing() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'finik_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'finik_billing_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.finik_bot_fn_url is not set';
  end if;
  if position('finik-bot' in base) = 0 then
    raise exception 'finik billing url is not finik-bot';
  end if;
  if secret is null or length(trim(secret)) < 20 then
    raise exception 'private.settings.finik_billing_secret is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_billing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-finik-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function private.run_finik_shift_billing() from public, anon, authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname in ('finik-shift-billing', 'finik-shift-billing-tail');

select cron.schedule(
  'finik-shift-billing',
  '58,59 20 * * *',
  'select private.run_finik_shift_billing()'
);

select cron.schedule(
  'finik-shift-billing-tail',
  '0,5,10 21 * * *',
  'select private.run_finik_shift_billing()'
);
