-- Маша Босс, только парк 42d1e30f-0b0b-48f5-9135-ec4a825a22b4.
-- 10 декабря 2026, 08:00 МСК: «6 смена 6» и «8 смена 8» → 3%, затем 1500 ₽
-- всем, кто на условии 3%. Fleet не умеет отложить вызов, это делает cron.
-- Другие парки и cron Интерсити 2 не затрагиваются.

alter table public.mb_deferred_fleet_ops
  add column if not exists source text;

create or replace function private.run_mb_shift68_to3() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  base text := (select value from private.settings where key = 'mashaboss_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'mashaboss_billing_secret'),
    ''
  );
begin
  -- 08:00–11:00 МСК 10 декабря 2026 = 05:00–08:00 UTC. Раньше и позже — ничего не шлём.
  if now() < timestamptz '2026-12-10 05:00:00+00'
     or now() >= timestamptz '2026-12-10 08:00:00+00' then
    return 0;
  end if;
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.mashaboss_bot_fn_url is not set';
  end if;
  if secret is null or length(trim(secret)) = 0 then
    raise exception 'private.settings.mashaboss_billing_secret is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=percent3_charge1500',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-mb-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

create or replace function public.mb_unschedule_shift68_to3() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'mb-shift68-to3-20261210';
end;
$$;

revoke all on function public.mb_unschedule_shift68_to3() from public;
revoke all on function public.mb_unschedule_shift68_to3() from anon;
revoke all on function public.mb_unschedule_shift68_to3() from authenticated;
grant execute on function public.mb_unschedule_shift68_to3() to service_role;

select cron.unschedule(jobid)
from cron.job
where jobname = 'mb-shift68-to3-20261210';

-- Первая минута: 2026-12-10 05:00:00 GMT = 08:00 Europe/Moscow.
-- Дальше каждую минуту до 07:59 GMT, пока пачки не закончатся.
select cron.schedule(
  'mb-shift68-to3-20261210',
  '*/1 5-7 10 12 *',
  'select private.run_mb_shift68_to3()'
);
