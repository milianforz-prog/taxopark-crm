-- 403 у cron Империи: в заголовке уходил пустой секрет.
-- imperia_billing_secret и imperia_bot_webhook_secret не заданы,
-- а функция принимает webhook secret из окружения.
-- Тот же секрет уже лежит в imperia_morning_flat_secret.
-- Интерсити 2 и i2_* не меняются. Списаний эта миграция не делает.

insert into private.settings (key, value)
select 'imperia_bot_webhook_secret', value
from private.settings
where key = 'imperia_morning_flat_secret'
  and length(btrim(value)) >= 8
on conflict (key) do nothing;

create or replace function private.imperia_cron_secret()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(btrim((select value from private.settings where key = 'imperia_billing_secret')), ''),
    nullif(btrim((select value from private.settings where key = 'imperia_bot_webhook_secret')), ''),
    nullif(btrim((select value from private.settings where key = 'imperia_morning_flat_secret')), ''),
    ''
  );
$$;

revoke all on function private.imperia_cron_secret() from public, anon, authenticated;

create or replace function private.run_imperia_shift_billing() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'imperia_bot_fn_url');
  secret text := private.imperia_cron_secret();
begin
  if base is null or length(trim(base)) = 0 or length(secret) = 0 then
    raise exception 'imperia cron secret or url is not set';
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

create or replace function private.run_imperia_referral_settle() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'imperia_bot_fn_url');
  secret text := private.imperia_cron_secret();
begin
  if base is null or length(trim(base)) = 0 or length(secret) = 0 then
    raise exception 'imperia cron secret or url is not set';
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

-- Недостающие классы цен Империи копируются из Интерсити 2.
-- Уже заданные цены и строки i2_shift_class_prices не меняются.
insert into public.imperia_shift_class_prices (car_class, price, updated_at)
select src.car_class, src.price, now()
from public.i2_shift_class_prices as src
where not exists (
  select 1
  from public.imperia_shift_class_prices as dst
  where dst.car_class = src.car_class
);
