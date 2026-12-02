-- Бот парка «Интерсити 2»: отдельный Telegram-бот (смена, трудовой договор, VPN).
-- Старый driver-bot и balance-бот не затрагиваются.

-- привязка Telegram только для бота Интерсити 2
create table public.i2_telegram (
  telegram_id bigint primary key,
  driver_id text not null references public.drivers on delete cascade,
  phone text not null,
  -- уже работающий в парке: VPN/смена без нового договора
  is_existing boolean not null default false,
  linked_at timestamptz not null default now()
);
create index i2_telegram_driver_idx on public.i2_telegram (driver_id);

-- диалог регистрации / сбора полей договора
create table public.i2_dialog (
  telegram_id bigint primary key,
  step text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- трудовой договор: запрошен / выдан / подписан
create table public.i2_contracts (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null references public.drivers on delete cascade,
  telegram_id bigint,
  status text not null default 'requested'
    check (status in ('requested', 'issued', 'signed')),
  full_name text,
  citizenship text,
  birth_date date,
  passport_number text,
  passport_issued_at date,
  passport_expires_at date,
  passport_issuer text,
  birth_place text,
  inn text,
  snils text,
  address text,
  contract_start date,
  contract_end date,
  salary numeric(12, 2) not null default 40000,
  employer_name text not null default 'ООО «АВТОСИЛА»',
  requested_at timestamptz not null default now(),
  issued_at timestamptz,
  signed_at timestamptz,
  signed_by uuid,
  unique (driver_id)
);
create index i2_contracts_status_idx on public.i2_contracts (status);

-- VPN-подписка 500 ₽/мес с баланса в Интерсити 2
create table public.i2_vpn (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null references public.drivers on delete cascade,
  telegram_id bigint,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled')),
  provider text not null default 'stub',
  provider_user_id text,
  access_uri text,
  price numeric(12, 2) not null default 500 check (price > 0),
  started_at timestamptz,
  last_charged_at timestamptz,
  next_charge_at timestamptz,
  disabled_reason text,
  created_at timestamptz not null default now(),
  unique (driver_id)
);
create index i2_vpn_due_idx on public.i2_vpn (next_charge_at)
  where status = 'active';

alter table public.i2_telegram enable row level security;
alter table public.i2_dialog enable row level security;
alter table public.i2_contracts enable row level security;
alter table public.i2_vpn enable row level security;

create policy "staff read i2_telegram" on public.i2_telegram for select to authenticated using (public.is_staff());
create policy "staff read i2_contracts" on public.i2_contracts for select to authenticated using (public.is_staff());
create policy "staff read i2_vpn" on public.i2_vpn for select to authenticated using (public.is_staff());

-- поиск водителя только в парке «Интерсити 2»
create or replace function public.i2_bot_find(p_phone text)
returns setof public.drivers
language sql stable security definer set search_path = '' as $$
  select d.*
  from public.drivers d
  join public.parks p on p.id = d.park_id
  where p.active
    and (
      p.name ilike '%интерсити 2%'
      or p.id::text = coalesce((select value from private.settings where key = 'intercity2_park_id'), '')
    )
    and right(regexp_replace(coalesce(d.phone, ''), '\D', '', 'g'), 10)
        = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    and length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
    and coalesce(d.work_status, '') <> 'fired';
$$;

create or replace function public.i2_bot_park()
returns table (
  id uuid, name text, fleet_park_id text, client_id text, api_key text
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.fleet_park_id, k.client_id, k.api_key
  from public.parks p
  join private.park_keys k on k.park_id = p.id
  where p.active
    and (
      p.name ilike '%интерсити 2%'
      or p.id::text = coalesce((select value from private.settings where key = 'intercity2_park_id'), '')
    )
  order by case when p.name ilike '%интерсити 2%' then 0 else 1 end
  limit 1;
$$;

create or replace function public.i2_bot_settings()
returns table (token text, webhook_secret text)
language sql stable security definer set search_path = '' as $$
  select (select value from private.settings where key = 'intercity2_bot_token'),
         (select value from private.settings where key = 'intercity2_bot_webhook_secret');
$$;

-- диспетчер отмечает договор как подписанный
create or replace function public.i2_mark_contract_signed(p_driver_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.i2_contracts
  set status = 'signed', signed_at = now(), signed_by = auth.uid()
  where driver_id = p_driver_id and status in ('requested', 'issued');
  if not found then
    raise exception 'Договор не найден или уже подписан';
  end if;
end;
$$;

-- сброс «уже работающий» / новый (на случай ошибки классификации)
create or replace function public.i2_set_existing(p_driver_id text, p_existing boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Нет доступа'; end if;
  update public.i2_telegram set is_existing = p_existing where driver_id = p_driver_id;
end;
$$;

revoke execute on function public.i2_bot_find(text) from public, anon, authenticated;
revoke execute on function public.i2_bot_park() from public, anon, authenticated;
revoke execute on function public.i2_bot_settings() from public, anon, authenticated;
grant execute on function public.i2_bot_find(text) to service_role;
grant execute on function public.i2_bot_park() to service_role;
grant execute on function public.i2_bot_settings() to service_role;

revoke execute on function public.i2_mark_contract_signed(text) from public, anon;
revoke execute on function public.i2_set_existing(text, boolean) from public, anon;
grant execute on function public.i2_mark_contract_signed(text) to authenticated;
grant execute on function public.i2_set_existing(text, boolean) to authenticated;

-- сводка для CRM (карточка водителя)
create or replace view public.i2_driver_info with (security_invoker = true) as
select
  d.id as driver_id,
  t.telegram_id,
  t.is_existing,
  c.id as contract_id,
  c.status as contract_status,
  c.issued_at as contract_issued_at,
  c.signed_at as contract_signed_at,
  v.id as vpn_id,
  v.status as vpn_status,
  v.next_charge_at as vpn_next_charge_at,
  v.disabled_reason as vpn_disabled_reason,
  v.price as vpn_price
from public.drivers d
left join public.i2_telegram t on t.driver_id = d.id
left join public.i2_contracts c on c.driver_id = d.id
left join public.i2_vpn v on v.driver_id = d.id;
