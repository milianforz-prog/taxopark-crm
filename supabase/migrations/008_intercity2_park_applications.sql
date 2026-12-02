-- Заявки новых водителей в парк «Интерсити 2»: в Fleet только после подтверждения сотрудником.

create table if not exists public.i2_park_applications (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  full_name text not null,
  yandex_phone text not null,
  employment_type text not null
    check (employment_type in ('park_employee', 'selfemployed', 'individual_entrepreneur')),
  selfemployed_phone text,
  tax_system text,
  id_doc_address text,
  value_added_tax boolean,
  license_number text not null,
  license_country text not null,
  license_issue date not null,
  license_expiry date not null,
  payload jsonb not null default '{}'::jsonb,
  driver_id text,
  reviewed_by_telegram_id bigint,
  reviewed_at timestamptz,
  reject_reason text,
  created_at timestamptz not null default now()
);

create index if not exists i2_park_applications_status_idx
  on public.i2_park_applications (status, created_at desc);
create index if not exists i2_park_applications_tg_idx
  on public.i2_park_applications (telegram_id, created_at desc);

alter table public.i2_park_applications enable row level security;
drop policy if exists "staff read i2_park_applications" on public.i2_park_applications;
create policy "staff read i2_park_applications" on public.i2_park_applications
  for select to authenticated using (public.is_staff());
