-- Операторский бот: реальное подключение парка по сохранённым ключам.
-- Ключи наружу не отдаются. Интерсити 2 и Маша Босс эта миграция не меняет.

alter table public.operator_documents
  add column if not exists understood text;

create table if not exists public.operator_connections (
  park_id uuid primary key references public.parks(id),
  connected_by_bot boolean not null default false,
  was_active_before boolean,
  connected_at timestamptz,
  disconnected_at timestamptz
);

alter table public.operator_connections enable row level security;
revoke all on table public.operator_connections from public, anon, authenticated;
grant select, insert, update, delete on table public.operator_connections to service_role;

create or replace function public.operator_park_credentials(p_park uuid)
returns table (fleet_park_id text, client_id text, api_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.fleet_park_id, k.client_id, k.api_key
  from public.parks p
  join private.park_keys k on k.park_id = p.id
  where p.id = p_park
  limit 1;
$$;

revoke all on function public.operator_park_credentials(uuid) from public, anon, authenticated;
grant execute on function public.operator_park_credentials(uuid) to service_role;
