-- Язык водителя в боте Джигит. Интерсити 2 и Маша Босс не меняются.

create table if not exists public.jigit_driver_language (
  telegram_id bigint primary key,
  language text not null check (language in ('ru', 'uz', 'tg', 'ky')),
  updated_at timestamptz not null default now()
);

alter table public.jigit_driver_language enable row level security;
revoke all on table public.jigit_driver_language from public, anon, authenticated;
grant select, insert, update, delete on table public.jigit_driver_language to service_role;
