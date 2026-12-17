-- Driver UI language for the Imperia bot. One row per Telegram account.
-- No foreign key: the choice is stored before registration and survives logout.
create table if not exists public.imperia_driver_language (
  telegram_id bigint primary key check (telegram_id > 0),
  language text not null check (language in ('ru', 'uz', 'tg', 'ky')),
  updated_at timestamptz not null default now()
);

alter table public.imperia_driver_language enable row level security;

revoke all on public.imperia_driver_language from public, anon, authenticated;
grant select, insert, update on public.imperia_driver_language to service_role;
