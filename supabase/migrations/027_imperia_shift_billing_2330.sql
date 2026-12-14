-- Списание смен «Империя» в 23:30 Europe/Moscow.
-- 23:30 МСК = 20:30 UTC (МСК без перехода на летнее время).
-- Только это задание. Интерсити 2 и остальные cron Империи не меняются.
-- Само списание здесь не вызывается.

select cron.unschedule(jobid)
from cron.job
where jobname in (
  'imperia-shift-billing',
  'imperia-shift-billing-early',
  'imperia-shift-billing-retry-25',
  'imperia-shift-billing-retry-50'
);

select cron.schedule(
  'imperia-shift-billing',
  '30 20 * * *',
  'select private.run_imperia_shift_billing()'
);
