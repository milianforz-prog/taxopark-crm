-- Интерсити 2: списания стартуют в 23:58 МСК (20:58 UTC) и должны
-- закончиться к 00:00. Один слот. Хвост */5 21-23 и повторы 00:25/00:50
-- остаются — хвост только если 23:58 не успел. Другие парки не меняем.
-- next_charge_at по-прежнему ближайшая полуночь МСК; due сдвигает бот.

do $$
declare
  jid bigint;
  sched text;
begin
  select jobid, schedule into jid, sched
  from cron.job
  where jobname = 'i2-shift-billing-early';

  if jid is null then
    raise exception 'i2-shift-billing-early not found';
  end if;

  if sched = '58 20 * * *' then
    return;
  end if;

  if sched is distinct from '30,35,40,45,50,55 20 * * *' then
    raise exception 'i2-shift-billing-early schedule is %, expected 23:30 window', sched;
  end if;

  perform cron.alter_job(job_id := jid, schedule := '58 20 * * *');
end $$;
