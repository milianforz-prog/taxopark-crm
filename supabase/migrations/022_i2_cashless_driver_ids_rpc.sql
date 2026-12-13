-- Cashless driver list lives in private.settings.
-- Edge uses the service role, which cannot read schema private
-- (PostgREST: Invalid schema: private). These RPCs let the bot
-- keep card-only balance_limit after shift charges reset it to -8000.

create or replace function public.i2_cashless_driver_ids()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select value from private.settings where key = 'intercity2_cashless_driver_ids'),
    '[]'
  );
$$;

create or replace function public.i2_set_cashless_driver_ids(p_value text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  parsed jsonb;
begin
  parsed := coalesce(p_value, '[]')::jsonb;
  if jsonb_typeof(parsed) <> 'array' then
    raise exception 'cashless driver ids must be a JSON array';
  end if;
  insert into private.settings(key, value)
  values ('intercity2_cashless_driver_ids', parsed::text)
  on conflict (key) do update set value = excluded.value;
  return parsed::text;
end;
$$;

revoke all on function public.i2_cashless_driver_ids() from public, anon, authenticated;
revoke all on function public.i2_set_cashless_driver_ids(text) from public, anon, authenticated;
grant execute on function public.i2_cashless_driver_ids() to service_role;
grant execute on function public.i2_set_cashless_driver_ids(text) to service_role;
