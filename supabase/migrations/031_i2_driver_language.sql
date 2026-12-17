-- Telegram is the only stable identity before registration and after logout.
-- Deliberately no FK to i2_telegram or i2_dialog (both are deleted routinely).
create table if not exists public.i2_driver_language (
  telegram_id bigint primary key check (telegram_id > 0),
  language text not null check (language in ('ru', 'uz', 'tg', 'ky')),
  updated_at timestamptz not null default now()
);

alter table public.i2_driver_language enable row level security;
revoke all on public.i2_driver_language from public, anon, authenticated;
grant select, insert, update on public.i2_driver_language to service_role;
