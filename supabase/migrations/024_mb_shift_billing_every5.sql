-- Маша Босс: один вызов в 00:00 МСК обрывается на пачке, а редкий повтор
-- (00:25/00:50) кто-то снова сбрасывал на «0 21 * * *».
-- Каждые 5 минут с 00:00 до 02:55 МСК. Уже списанные не трогаются
-- (next_charge_at и идемпотентность дня). Интерсити 2 не меняем.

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
