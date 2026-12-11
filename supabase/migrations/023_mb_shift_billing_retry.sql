-- Маша Босс: ночной shift_billing в 00:00 МСК иногда упирается в лимит
-- изоляции и не дописывает хвост. Повтор в ту же ночь безопасен:
-- идемпотентность дня и next_charge_at уже сдвинуты у списанных.
-- Отдельные job (не '0,25,50' в одном schedule) — надёжнее для pg_cron.

select cron.unschedule(jobid)
from cron.job
where jobname in (
  'mb-shift-billing',
  'mb-shift-billing-retry-25',
  'mb-shift-billing-retry-50'
);

select cron.schedule('mb-shift-billing', '0 21 * * *', 'select private.run_mb_shift_billing()');
select cron.schedule('mb-shift-billing-retry-25', '25 21 * * *', 'select private.run_mb_shift_billing()');
select cron.schedule('mb-shift-billing-retry-50', '50 21 * * *', 'select private.run_mb_shift_billing()');
