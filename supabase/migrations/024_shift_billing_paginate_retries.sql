-- TP-135: ночной shift_billing дописывает хвост без .limit(100/500).
-- Edge изолят падает по WORKER_RESOURCE_LIMIT на больших пачках → боты
-- берут SHIFT_BILLING_BATCH (20) и self-continue. Дополнительно — отдельные
-- cron-джобы (не schedule с запятыми: у pg_cron бывают пропуски) на 00:25/00:50 МСК.
-- Идемпотентность дня + next_charge_at уже сдвинуты у списанных → повтор безопасен.

-- Интерсити 2
select cron.unschedule(jobid) from cron.job where jobname in (
  'i2-shift-billing',
  'i2-shift-billing-retry-25',
  'i2-shift-billing-retry-50'
);
select cron.schedule('i2-shift-billing', '0 21 * * *', 'select private.run_i2_shift_billing()');
select cron.schedule('i2-shift-billing-retry-25', '25 21 * * *', 'select private.run_i2_shift_billing()');
select cron.schedule('i2-shift-billing-retry-50', '50 21 * * *', 'select private.run_i2_shift_billing()');

-- Халва
select cron.unschedule(jobid) from cron.job where jobname in (
  'hv-shift-billing',
  'hv-shift-billing-retry-25',
  'hv-shift-billing-retry-50'
);
select cron.schedule('hv-shift-billing', '0 21 * * *', 'select private.run_hv_shift_billing()');
select cron.schedule('hv-shift-billing-retry-25', '25 21 * * *', 'select private.run_hv_shift_billing()');
select cron.schedule('hv-shift-billing-retry-50', '50 21 * * *', 'select private.run_hv_shift_billing()');

-- Империя
select cron.unschedule(jobid) from cron.job where jobname in (
  'imperia-shift-billing',
  'imperia-shift-billing-retry-25',
  'imperia-shift-billing-retry-50'
);
select cron.schedule('imperia-shift-billing', '0 21 * * *', 'select private.run_imperia_shift_billing()');
select cron.schedule('imperia-shift-billing-retry-25', '25 21 * * *', 'select private.run_imperia_shift_billing()');
select cron.schedule('imperia-shift-billing-retry-50', '50 21 * * *', 'select private.run_imperia_shift_billing()');

-- Маша Босс (вместо одного job с '0,25,50 21 * * *')
select cron.unschedule(jobid) from cron.job where jobname in (
  'mb-shift-billing',
  'mb-shift-billing-retry-25',
  'mb-shift-billing-retry-50'
);
select cron.schedule('mb-shift-billing', '0 21 * * *', 'select private.run_mb_shift_billing()');
select cron.schedule('mb-shift-billing-retry-25', '25 21 * * *', 'select private.run_mb_shift_billing()');
select cron.schedule('mb-shift-billing-retry-50', '50 21 * * *', 'select private.run_mb_shift_billing()');
