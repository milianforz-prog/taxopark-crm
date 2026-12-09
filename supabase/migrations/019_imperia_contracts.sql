-- Трудовой договор бота «Империя» по шаблону ООО «БЕКЕТ».
-- Объекты i2_* не меняются.

create table if not exists public.imperia_contracts (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null references public.drivers on delete cascade,
  telegram_id bigint,
  status text not null default 'requested'
    check (status in ('requested', 'issued', 'signed')),
  full_name text,
  citizenship text,
  sex text,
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
  employer_name text not null default 'ООО «БЕКЕТ»',
  requested_at timestamptz not null default now(),
  issued_at timestamptz,
  signed_at timestamptz,
  signed_file_id text,
  signed_file_name text,
  signed_by_telegram_id bigint,
  unique (driver_id)
);

create index if not exists imperia_contracts_status_idx on public.imperia_contracts (status);

alter table public.imperia_contracts enable row level security;

drop policy if exists "staff read imperia_contracts" on public.imperia_contracts;
create policy "staff read imperia_contracts" on public.imperia_contracts
  for select to authenticated using (public.is_staff());
