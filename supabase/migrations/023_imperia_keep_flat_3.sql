-- До конца 10.12.2026 Europe/Moscow: если у рабочего водителя «Империи»
-- условие снова 6% или 8%, вернуть 3%. Новых списаний нет.
-- Интерсити 2 и объекты i2_* не меняются.

create or replace function private.run_imperia_keep_flat_3()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  select value into base from private.settings where key = 'imperia_bot_fn_url';
  select value into secret from private.settings where key = 'imperia_morning_flat_secret';
  if base is null or base = '' or secret is null or secret = '' then
    return;
  end if;
  perform net.http_post(
    url := rtrim(base, '/') || '?task=keep_flat_3',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-imperia-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

create or replace function public.imperia_unschedule_keep_flat_3()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  jid bigint;
begin
  for jid in
    select jobid from cron.job where jobname = 'imperia-keep-flat-3-2026-12-10'
  loop
    perform cron.unschedule(jid);
  end loop;
end;
$$;

revoke all on function public.imperia_unschedule_keep_flat_3() from public, anon, authenticated;
grant execute on function public.imperia_unschedule_keep_flat_3() to service_role;

-- 08:00–23:55 Europe/Moscow = 05:00–20:55 UTC, только 10 декабря 2026.
select cron.unschedule(jobid)
from cron.job
where jobname = 'imperia-keep-flat-3-2026-12-10';

select cron.schedule(
  'imperia-keep-flat-3-2026-12-10',
  '*/5 5-20 10 12 *',
  'select private.run_imperia_keep_flat_3()'
);
