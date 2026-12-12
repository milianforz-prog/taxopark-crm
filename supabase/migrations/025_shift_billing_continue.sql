-- Night shift billing: continue the unpaid tail through pg_net, and retry
-- every 5 minutes from 00:00 to 02:55 MSK. Isolate self-fetch did not arrive,
-- so one batch of 20 left the rest of the park uncharged.

create or replace function public.enqueue_shift_billing(p_bot text)
returns bigint
language plpgsql
security definer
set search_path = public, private, net
as $$
begin
  if p_bot = 'i2' then
    return private.run_i2_shift_billing();
  elsif p_bot = 'hv' then
    return private.run_hv_shift_billing();
  elsif p_bot = 'imperia' then
    return private.run_imperia_shift_billing();
  elsif p_bot = 'mb' then
    return private.run_mb_shift_billing();
  end if;
  raise exception 'unknown shift billing bot %', p_bot;
end;
$$;

revoke all on function public.enqueue_shift_billing(text) from public, anon, authenticated;
grant execute on function public.enqueue_shift_billing(text) to service_role;

do $$
declare
  j text;
begin
  foreach j in array array['i2-shift-billing', 'hv-shift-billing', 'imperia-shift-billing']
  loop
    if exists (select 1 from cron.job where jobname = j) then
      perform cron.unschedule(j);
    end if;
  end loop;
end $$;

select cron.schedule('i2-shift-billing', '*/5 21-23 * * *', 'select private.run_i2_shift_billing()');
select cron.schedule('hv-shift-billing', '*/5 21-23 * * *', 'select private.run_hv_shift_billing()');
select cron.schedule('imperia-shift-billing', '*/5 21-23 * * *', 'select private.run_imperia_shift_billing()');
