-- Интерсити 2: плата за подключение 3000 ₽, рефералка сотрудников, поля заявок.
-- Отчёты xlsx — только код бота (миграций под файлы нет).

-- --- staff: реферальный код + кэш бонусного баланса ---
alter table public.i2_staff
  add column if not exists referral_code text;
alter table public.i2_staff
  add column if not exists bonus_balance numeric(12, 2) not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'i2_staff_referral_code_key'
  ) then
    alter table public.i2_staff
      add constraint i2_staff_referral_code_key unique (referral_code);
  end if;
end
$$;

create unique index if not exists i2_staff_referral_code_uidx
  on public.i2_staff (lower(referral_code))
  where referral_code is not null;

-- --- ledger бонусов ---
create table if not exists public.i2_staff_bonus_ledger (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.i2_staff (id) on delete cascade,
  amount numeric(12, 2) not null,
  kind text not null
    check (kind in ('referral_credit', 'payout', 'adjustment')),
  driver_id text,
  application_id uuid,
  connect_fee_id uuid,
  note text,
  created_at timestamptz not null default now(),
  created_by_telegram_id bigint
);

create index if not exists i2_staff_bonus_ledger_staff_idx
  on public.i2_staff_bonus_ledger (staff_id, created_at desc);

-- один referral_credit на одну плату за подключение
create unique index if not exists i2_staff_bonus_ledger_fee_credit_uidx
  on public.i2_staff_bonus_ledger (connect_fee_id)
  where kind = 'referral_credit' and connect_fee_id is not null;

alter table public.i2_staff_bonus_ledger enable row level security;
drop policy if exists "staff read i2_staff_bonus_ledger" on public.i2_staff_bonus_ledger;
create policy "staff read i2_staff_bonus_ledger" on public.i2_staff_bonus_ledger
  for select to authenticated using (public.is_staff());

-- --- платы за подключение ---
create table if not exists public.i2_connect_fees (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null,
  application_id uuid references public.i2_park_applications (id) on delete set null,
  amount numeric(12, 2) not null default 3000 check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending', 'charged', 'failed', 'skipped_existing')),
  fleet_idempotency_key text not null,
  charged_at timestamptz,
  error text,
  referrer_staff_id uuid references public.i2_staff (id) on delete set null,
  bonus_ledger_id uuid references public.i2_staff_bonus_ledger (id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists i2_connect_fees_idem_uidx
  on public.i2_connect_fees (fleet_idempotency_key);

-- не больше одной успешной платы на водителя
create unique index if not exists i2_connect_fees_driver_charged_uidx
  on public.i2_connect_fees (driver_id)
  where status = 'charged';

create index if not exists i2_connect_fees_app_idx
  on public.i2_connect_fees (application_id);

alter table public.i2_connect_fees enable row level security;
drop policy if exists "staff read i2_connect_fees" on public.i2_connect_fees;
create policy "staff read i2_connect_fees" on public.i2_connect_fees
  for select to authenticated using (public.is_staff());

-- FK ledger → connect_fees (после создания обеих таблиц)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'i2_staff_bonus_ledger_connect_fee_fkey'
  ) then
    alter table public.i2_staff_bonus_ledger
      add constraint i2_staff_bonus_ledger_connect_fee_fkey
      foreign key (connect_fee_id) references public.i2_connect_fees (id) on delete set null;
  end if;
end
$$;

-- --- заявка: атрибуция рефералки ---
alter table public.i2_park_applications
  add column if not exists referrer_staff_id uuid references public.i2_staff (id) on delete set null;
alter table public.i2_park_applications
  add column if not exists referral_code_used text;
alter table public.i2_park_applications
  add column if not exists start_payload text;

create index if not exists i2_park_applications_referrer_idx
  on public.i2_park_applications (referrer_staff_id)
  where referrer_staff_id is not null;

create index if not exists i2_telegram_path_idx
  on public.i2_telegram (path)
  where path is not null;

-- --- seed Маша (+79627049891) ---
insert into public.i2_staff (phone, phone_key, role, active, note, referral_code, bonus_balance)
select
  '+79627049891',
  '9627049891',
  'manager',
  true,
  'Маша · рефералка бота',
  'masha',
  0
where not exists (
  select 1 from public.i2_staff where phone_key = '9627049891'
);

update public.i2_staff
set
  active = true,
  phone = coalesce(phone, '+79627049891'),
  referral_code = coalesce(referral_code, 'masha'),
  note = coalesce(nullif(note, ''), 'Маша · рефералка бота')
where phone_key = '9627049891';

-- --- RPC staff: отдать referral_code + bonus_balance ---
drop function if exists public.i2_bot_staff(bigint, text);

create or replace function public.i2_bot_staff(p_telegram_id bigint, p_phone text default null)
returns table (
  id uuid,
  telegram_id bigint,
  phone text,
  phone_key text,
  role text,
  active boolean,
  note text,
  referral_code text,
  bonus_balance numeric
)
language plpgsql security definer set search_path = '' as $$
declare
  pk text := public.i2_phone_key(p_phone);
  hit public.i2_staff%rowtype;
begin
  perform public.i2_staff_sync_bootstrap();

  select * into hit from public.i2_staff s
  where s.active and s.telegram_id = p_telegram_id
  limit 1;

  if hit.id is null and pk is not null then
    update public.i2_staff s
    set telegram_id = coalesce(s.telegram_id, p_telegram_id),
        phone = coalesce(s.phone, p_phone)
    where s.active and s.phone_key = pk
      and (s.telegram_id is null or s.telegram_id = p_telegram_id);

    select * into hit from public.i2_staff s
    where s.active and (s.telegram_id = p_telegram_id or s.phone_key = pk)
    order by case when s.telegram_id = p_telegram_id then 0 else 1 end
    limit 1;
  end if;

  if hit.id is null then return; end if;
  id := hit.id;
  telegram_id := hit.telegram_id;
  phone := hit.phone;
  phone_key := hit.phone_key;
  role := hit.role;
  active := hit.active;
  note := hit.note;
  referral_code := hit.referral_code;
  bonus_balance := coalesce(hit.bonus_balance, 0);
  return next;
end;
$$;

revoke execute on function public.i2_bot_staff(bigint, text) from public, anon, authenticated;
grant execute on function public.i2_bot_staff(bigint, text) to service_role;
