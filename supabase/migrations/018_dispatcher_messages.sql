-- Переписка водитель ↔ диспетчер во всех ботах парка.
-- Таблицы по префиксам парков (i2 / hv / mb / imperia). Edge-функции пишут service role.

-- ---------- Интерсити 2 ----------
create table if not exists public.i2_messages (
  id uuid primary key default gen_random_uuid(),
  thread_key text not null,
  direction text not null check (direction in ('in', 'out')),
  body text not null check (char_length(body) between 1 and 4000),
  driver_telegram_id bigint not null,
  driver_id text references public.drivers (id) on delete set null,
  application_id uuid references public.i2_park_applications (id) on delete set null,
  staff_id uuid references public.i2_staff (id) on delete set null,
  staff_telegram_id bigint,
  reply_to_id uuid references public.i2_messages (id) on delete set null,
  driver_tg_message_id bigint,
  staff_notify_tg_message_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists i2_messages_thread_idx on public.i2_messages (thread_key, created_at desc);
create index if not exists i2_messages_driver_tg_idx on public.i2_messages (driver_telegram_id, created_at desc);
create index if not exists i2_messages_created_idx on public.i2_messages (created_at desc);

alter table public.i2_messages enable row level security;
drop policy if exists "staff read i2_messages" on public.i2_messages;
create policy "staff read i2_messages" on public.i2_messages
  for select to authenticated using (public.is_staff());

-- ---------- Халва ----------
create table if not exists public.hv_messages (
  id uuid primary key default gen_random_uuid(),
  thread_key text not null,
  direction text not null check (direction in ('in', 'out')),
  body text not null check (char_length(body) between 1 and 4000),
  driver_telegram_id bigint not null,
  driver_id text references public.drivers (id) on delete set null,
  application_id uuid references public.hv_park_applications (id) on delete set null,
  staff_id uuid references public.hv_staff (id) on delete set null,
  staff_telegram_id bigint,
  reply_to_id uuid references public.hv_messages (id) on delete set null,
  driver_tg_message_id bigint,
  staff_notify_tg_message_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists hv_messages_thread_idx on public.hv_messages (thread_key, created_at desc);
create index if not exists hv_messages_driver_tg_idx on public.hv_messages (driver_telegram_id, created_at desc);
create index if not exists hv_messages_created_idx on public.hv_messages (created_at desc);

alter table public.hv_messages enable row level security;
drop policy if exists "staff read hv_messages" on public.hv_messages;
create policy "staff read hv_messages" on public.hv_messages
  for select to authenticated using (public.is_staff());

-- ---------- Маша Босс ----------
create table if not exists public.mb_messages (
  id uuid primary key default gen_random_uuid(),
  thread_key text not null,
  direction text not null check (direction in ('in', 'out')),
  body text not null check (char_length(body) between 1 and 4000),
  driver_telegram_id bigint not null,
  driver_id text references public.drivers (id) on delete set null,
  application_id uuid references public.mb_park_applications (id) on delete set null,
  staff_id uuid references public.mb_staff (id) on delete set null,
  staff_telegram_id bigint,
  reply_to_id uuid references public.mb_messages (id) on delete set null,
  driver_tg_message_id bigint,
  staff_notify_tg_message_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists mb_messages_thread_idx on public.mb_messages (thread_key, created_at desc);
create index if not exists mb_messages_driver_tg_idx on public.mb_messages (driver_telegram_id, created_at desc);
create index if not exists mb_messages_created_idx on public.mb_messages (created_at desc);

alter table public.mb_messages enable row level security;
drop policy if exists "staff read mb_messages" on public.mb_messages;
create policy "staff read mb_messages" on public.mb_messages
  for select to authenticated using (public.is_staff());

-- ---------- Империя ----------
create table if not exists public.imperia_messages (
  id uuid primary key default gen_random_uuid(),
  thread_key text not null,
  direction text not null check (direction in ('in', 'out')),
  body text not null check (char_length(body) between 1 and 4000),
  driver_telegram_id bigint not null,
  driver_id text references public.drivers (id) on delete set null,
  application_id uuid references public.imperia_park_applications (id) on delete set null,
  staff_id uuid references public.imperia_staff (id) on delete set null,
  staff_telegram_id bigint,
  reply_to_id uuid references public.imperia_messages (id) on delete set null,
  driver_tg_message_id bigint,
  staff_notify_tg_message_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists imperia_messages_thread_idx on public.imperia_messages (thread_key, created_at desc);
create index if not exists imperia_messages_driver_tg_idx on public.imperia_messages (driver_telegram_id, created_at desc);
create index if not exists imperia_messages_created_idx on public.imperia_messages (created_at desc);

alter table public.imperia_messages enable row level security;
drop policy if exists "staff read imperia_messages" on public.imperia_messages;
create policy "staff read imperia_messages" on public.imperia_messages
  for select to authenticated using (public.is_staff());
