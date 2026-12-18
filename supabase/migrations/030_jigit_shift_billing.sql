-- Джигит: ночное списание смен бота. Маша Босс и Интерсити 2 не меняются.
-- 23:58 и 23:59 МСК (20:58 и 20:59 UTC). Хвост 00:00–00:10 МСК, если очередь ещё не пуста.
-- Секрет генерируется в базе и не пишется в этот файл.

insert into private.settings (key, value)
select 'jigit_billing_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
where not exists (
  select 1 from private.settings where key = 'jigit_billing_secret'
);

-- Адрес функции лежит в private.settings.jigit_bot_fn_url и должен заканчиваться на /jigit-bot.
-- В репозиторий адрес не кладём.

insert into public.jigit_shift_class_prices (car_class, price, updated_at)
select car_class, price, now()
from public.mb_shift_class_prices
on conflict (car_class) do update
set price = excluded.price,
    updated_at = now()
where public.jigit_shift_class_prices.price is distinct from excluded.price;

create or replace function private.run_jigit_shift_billing() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'jigit_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'jigit_billing_secret'),
    ''
  );
begin
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.jigit_bot_fn_url is not set';
  end if;
  if position('jigit-bot' in base) = 0 then
    raise exception 'jigit billing url is not jigit-bot';
  end if;
  if secret is null or length(trim(secret)) < 20 then
    raise exception 'private.settings.jigit_billing_secret is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_billing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-jigit-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function private.run_jigit_shift_billing() from public, anon, authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname in ('jigit-shift-billing', 'jigit-shift-billing-tail');

select cron.schedule(
  'jigit-shift-billing',
  '58,59 20 * * *',
  'select private.run_jigit_shift_billing()'
);

select cron.schedule(
  'jigit-shift-billing-tail',
  '0,5,10 21 * * *',
  'select private.run_jigit_shift_billing()'
);
