-- Маша Босс: списания с 23:58 МСК, чтобы к 00:00 очередь была пустой.
-- 20:58 и 20:59 UTC — окно. 21:00, 21:05 и 21:10 UTC — короткий хвост,
-- если к полуночи что-то ещё due. Ключ суток по-прежнему дата полуночи.
-- Интерсити 2 не меняем.

select cron.unschedule(jobid)
from cron.job
where jobname in (
  'mb-shift-billing',
  'mb-shift-billing-tail',
  'mb-shift-billing-early',
  'mb-shift-billing-retry-25',
  'mb-shift-billing-retry-50'
);

select cron.schedule(
  'mb-shift-billing',
  '58,59 20 * * *',
  'select private.run_mb_shift_billing()'
);

select cron.schedule(
  'mb-shift-billing-tail',
  '0,5,10 21 * * *',
  'select private.run_mb_shift_billing()'
);

update public.shifts
set next_charge_at = next_charge_at + interval '28 minutes'
where park_id = '42d1e30f-0b0b-48f5-9135-ec4a825a22b4'
  and source = 'bot'
  and status = 'active'
  and next_charge_at > now()
  and extract(hour from next_charge_at at time zone 'UTC') = 20
  and extract(minute from next_charge_at at time zone 'UTC') = 30;

update public.shifts
set next_charge_at = next_charge_at - interval '2 minutes'
where park_id = '42d1e30f-0b0b-48f5-9135-ec4a825a22b4'
  and source = 'bot'
  and status = 'active'
  and next_charge_at > now()
  and extract(hour from next_charge_at at time zone 'UTC') = 21
  and extract(minute from next_charge_at at time zone 'UTC') = 0;
