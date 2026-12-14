-- Только ночь 14 декабря 2026: списание смен «Империя» в 23:58 МСК,
-- а не в 23:30. 23:58 МСК = 20:58 UTC.
-- В 00:05 МСК 15 декабря задание возвращается на 23:30 (`30 20 * * *`).
-- Списание отсюда не вызывается. Интерсити 2 не меняется.
-- Повтор миграции после 23:40 МСК 14 декабря ничего не переписывает.

do $body$
declare
  r record;
  back_cmd text := $cmd$
do $restore$
declare
  j record;
begin
  for j in select jobid from cron.job where jobname = 'imperia-shift-billing'
  loop
    perform cron.unschedule(j.jobid);
  end loop;
  perform cron.schedule(
    'imperia-shift-billing',
    '30 20 * * *',
    'select private.run_imperia_shift_billing()'
  );
  for j in select jobid from cron.job where jobname = 'imperia-shift-billing-back-2330'
  loop
    perform cron.unschedule(j.jobid);
  end loop;
end
$restore$;
$cmd$;
begin
  if now() >= timestamptz '2026-12-14 20:40:00+00' then
    return;
  end if;

  for r in select jobid from cron.job where jobname = 'imperia-shift-billing'
  loop
    perform cron.unschedule(r.jobid);
  end loop;

  perform cron.schedule(
    'imperia-shift-billing',
    '58 20 * * *',
    'select private.run_imperia_shift_billing()'
  );

  for r in select jobid from cron.job where jobname = 'imperia-shift-billing-back-2330'
  loop
    perform cron.unschedule(r.jobid);
  end loop;

  perform cron.schedule(
    'imperia-shift-billing-back-2330',
    '5 21 14 12 *',
    back_cmd
  );
end
$body$;
