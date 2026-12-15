-- Edge service role cannot read schema private (PostgREST: Invalid schema: private).
-- This read-only RPC lets intercity2-bot see intercity2_driver_referral_enabled.
-- It does not change the setting.

create or replace function public.i2_driver_referral_enabled()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select value from private.settings where key = 'intercity2_driver_referral_enabled'),
    '0'
  );
$$;

revoke all on function public.i2_driver_referral_enabled() from public, anon, authenticated;
grant execute on function public.i2_driver_referral_enabled() to service_role;
