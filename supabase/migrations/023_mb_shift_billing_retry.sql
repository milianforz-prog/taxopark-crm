-- Маша Босс: ночной shift_billing в 00:00 МСК иногда упирается в лимит
-- изоляции и не дописывает хвост. Повтор в ту же ночь безопасен:
-- идемпотентность дня и next_charge_at уже сдвинуты у списанных.
-- Интерсити 2 (i2-shift-billing) не трогаем.

select cron.unschedule(jobid)
from cron.job
where jobname in ('mb-shift-billing', 'mb-shift-billing-tail');

select cron.schedule(
  'mb-shift-billing',
  '30,35,40,45,50,55 20 * * *',
  'select private.run_mb_shift_billing()'
);

select cron.schedule(
  'mb-shift-billing-tail',
  '*/5 21-23 * * *',
  'select private.run_mb_shift_billing()'
);
