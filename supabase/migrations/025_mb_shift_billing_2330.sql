-- Маша Босс: списания стартуют в 23:30 МСК, чтобы к полуночи уже шёл хвост.
-- Сутки по-прежнему 00:00 МСК. next_charge_at у активных bot-смен,
-- стоявших ровно на 21:00 UTC, сдвигается на 20:30 UTC того же вечера.
-- Ключ идемпотентности в функции — дата этой полуночи, не «сегодня» в 23:30.
-- Интерсити 2 не меняем.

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

update public.shifts
set next_charge_at = next_charge_at - interval '30 minutes'
where park_id = '42d1e30f-0b0b-48f5-9135-ec4a825a22b4'
  and source = 'bot'
  and status = 'active'
  and next_charge_at > now()
  and extract(hour from next_charge_at at time zone 'UTC') = 21
  and extract(minute from next_charge_at at time zone 'UTC') = 0;
