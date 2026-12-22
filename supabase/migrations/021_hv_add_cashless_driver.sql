-- Apply before deploying halva-bot. Serialize additions even on first use.
create or replace function public.hv_add_cashless_driver(p_driver_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  driver_id text := btrim(p_driver_id);
  ids jsonb;
begin
  if driver_id is null or driver_id = '' then
    raise exception 'driver id is required';
  end if;
  insert into private.settings(key, value)
  values ('hv_cashless_driver_ids', '[]')
  on conflict (key) do nothing;

  select value::jsonb into strict ids
  from private.settings where key = 'hv_cashless_driver_ids'
  for update;
  if jsonb_typeof(ids) is distinct from 'array' then
    raise exception 'invalid cashless driver list';
  end if;
  if not (ids ? driver_id) then
    ids := ids || jsonb_build_array(driver_id);
    update private.settings set value = ids::text
    where key = 'hv_cashless_driver_ids';
  end if;
  return ids::text;
end;
$$;

revoke all on function public.hv_add_cashless_driver(text) from public, anon, authenticated;
grant execute on function public.hv_add_cashless_driver(text) to postgres, service_role;
