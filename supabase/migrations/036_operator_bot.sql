-- Операторский бот владельца: статистика парков и включение синхронизации.
-- Токен сюда не пишется. Интерсити 2 и Маша Босс эта миграция не меняет.

create table if not exists public.operator_owner (
  id integer primary key default 1 check (id = 1),
  phone text not null,
  telegram_id bigint unique,
  bound_at timestamptz
);

create table if not exists public.operator_documents (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null,
  file_id text not null,
  file_name text,
  mime_type text,
  caption text,
  created_at timestamptz not null default now()
);

create table if not exists public.operator_state (
  id integer primary key default 1 check (id = 1),
  last_park_id uuid references public.parks(id)
);

alter table public.operator_owner enable row level security;
alter table public.operator_documents enable row level security;
alter table public.operator_state enable row level security;

revoke all on table public.operator_owner from public, anon, authenticated;
revoke all on table public.operator_documents from public, anon, authenticated;
revoke all on table public.operator_state from public, anon, authenticated;

grant select, insert, update, delete on table public.operator_owner to service_role;
grant select, insert, update, delete on table public.operator_documents to service_role;
grant select, insert, update, delete on table public.operator_state to service_role;

insert into public.operator_owner (id, phone)
values (1, '+79919914599')
on conflict (id) do update set phone = excluded.phone;

insert into public.operator_state (id)
values (1)
on conflict (id) do nothing;

create or replace function public.operator_bot_settings()
returns table (token text, webhook_secret text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select value from private.settings where key = 'operator_bot_token'),
    (select value from private.settings where key = 'operator_bot_webhook_secret');
$$;

create or replace function public.operator_park_stats()
returns table (
  park_id uuid,
  name text,
  active boolean,
  working integer,
  not_working integer,
  fired integer,
  balance_open numeric,
  active_shifts integer,
  has_client boolean,
  has_api boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.name,
    p.active,
    count(*) filter (where d.work_status = 'working')::integer,
    count(*) filter (where d.work_status = 'not_working')::integer,
    count(*) filter (where d.work_status = 'fired')::integer,
    coalesce(sum(d.balance) filter (where d.work_status is distinct from 'fired'), 0),
    (
      select count(*)::integer
      from public.shifts s
      where s.park_id = p.id and s.status = 'active'
    ),
    length(coalesce(k.client_id, '')) > 0,
    length(coalesce(k.api_key, '')) > 0
  from public.parks p
  left join public.drivers d on d.park_id = p.id
  left join private.park_keys k on k.park_id = p.id
  group by p.id, p.name, p.active, k.client_id, k.api_key
  order by p.name;
$$;

revoke all on function public.operator_bot_settings() from public, anon, authenticated;
revoke all on function public.operator_park_stats() from public, anon, authenticated;
grant execute on function public.operator_bot_settings() to service_role;
grant execute on function public.operator_park_stats() to service_role;
