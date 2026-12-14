-- Списание смен «Империя» каждый день в 23:58 Europe/Moscow.
-- 23:58 МСК = 20:58 UTC. Это постоянное расписание, не разовая ночь.
-- Возврат на 23:30 снимается. Само списание здесь не вызывается.

select cron.unschedule(jobid)
from cron.job
where jobname in (
  'imperia-shift-billing',
  'imperia-shift-billing-back-2330'
);

select cron.schedule(
  'imperia-shift-billing',
  '58 20 * * *',
  'select private.run_imperia_shift_billing()'
);
