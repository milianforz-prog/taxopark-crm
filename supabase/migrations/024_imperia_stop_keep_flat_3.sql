-- Повторная проверка 6%/8% → 3% снята.
-- Водитель сам включает смену, условие 6% или 8% по городу остаётся.
-- Интерсити 2 и объекты i2_* не меняются.

create or replace function private.run_imperia_keep_flat_3()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  return;
end;
$$;

select cron.unschedule(jobid)
from cron.job
where jobname = 'imperia-keep-flat-3-2026-12-10';
