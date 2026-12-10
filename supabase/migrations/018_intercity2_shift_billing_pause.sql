-- Pause bot midnight shift billing without clearing shifts.next_charge_at
-- (schedule stays visible; cron/edge skip charges while paused).

create or replace function public.i2_shift_billing_paused()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (select lower(trim(value)) from private.settings where key = 'intercity2_shift_billing_paused'),
    ''
  ) in ('1', 'true', 'yes', 'on');
$$;

grant execute on function public.i2_shift_billing_paused() to service_role, anon, authenticated;

create or replace function private.run_i2_shift_billing()
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  paused text := coalesce((select value from private.settings where key = 'intercity2_shift_billing_paused'), '');
  base text := (select value from private.settings where key = 'intercity2_bot_fn_url');
  secret text := coalesce(
    (select value from private.settings where key = 'intercity2_billing_secret'),
    (select value from private.settings where key = 'intercity2_bot_webhook_secret'),
    ''
  );
begin
  if paused in ('1', 'true', 'yes', 'on') then
    return 0;
  end if;
  if base is null or length(trim(base)) = 0 then
    raise exception 'private.settings.intercity2_bot_fn_url is not set';
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '?task=shift_billing',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-i2-secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$function$;
