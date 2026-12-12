-- Start nightly shift charges at 23:30 MSK and keep retrying through 02:55 MSK.
-- 23:30–23:55 MSK is 20:30–20:55 UTC. 00:00–02:55 MSK is 21:00–23:55 UTC.

do $$
declare
  j text;
begin
  foreach j in array array[
    'i2-shift-billing', 'hv-shift-billing', 'imperia-shift-billing', 'mb-shift-billing',
    'i2-shift-billing-early', 'hv-shift-billing-early', 'imperia-shift-billing-early', 'mb-shift-billing-early'
  ]
  loop
    if exists (select 1 from cron.job where jobname = j) then
      perform cron.unschedule(j);
    end if;
  end loop;
end $$;

select cron.schedule('i2-shift-billing-early', '30,35,40,45,50,55 20 * * *', 'select private.run_i2_shift_billing()');
select cron.schedule('hv-shift-billing-early', '30,35,40,45,50,55 20 * * *', 'select private.run_hv_shift_billing()');
select cron.schedule('imperia-shift-billing-early', '30,35,40,45,50,55 20 * * *', 'select private.run_imperia_shift_billing()');
select cron.schedule('mb-shift-billing-early', '30,35,40,45,50,55 20 * * *', 'select private.run_mb_shift_billing()');

select cron.schedule('i2-shift-billing', '*/5 21-23 * * *', 'select private.run_i2_shift_billing()');
select cron.schedule('hv-shift-billing', '*/5 21-23 * * *', 'select private.run_hv_shift_billing()');
select cron.schedule('imperia-shift-billing', '*/5 21-23 * * *', 'select private.run_imperia_shift_billing()');
select cron.schedule('mb-shift-billing', '*/5 21-23 * * *', 'select private.run_mb_shift_billing()');
