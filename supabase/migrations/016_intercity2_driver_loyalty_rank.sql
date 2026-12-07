-- Интерсити 2: ранг лояльности Яндекс Про (Эксперт / Чемпион / Легенда)
-- в CRM для админ-сервиса бота. Сам уровень в Яндекс API парк не пишет —
-- это учёт/прокачка на стороне парка (вручную в боте).

alter table public.drivers
  add column if not exists loyalty_rank text;

alter table public.drivers
  drop constraint if exists drivers_loyalty_rank_check;

alter table public.drivers
  add constraint drivers_loyalty_rank_check
  check (
    loyalty_rank is null
    or loyalty_rank in ('expert', 'champion', 'legend')
  );

create index if not exists drivers_park_loyalty_rank_idx
  on public.drivers (park_id, loyalty_rank)
  where loyalty_rank is not null;

comment on column public.drivers.loyalty_rank is
  'Ранг лояльности Яндекс Про (expert/champion/legend), учёт парка в боте Интерсити 2';

-- Журнал админ-действий бота: смена work_status / loyalty_rank.
create table if not exists public.i2_admin_actions (
  id uuid primary key default gen_random_uuid(),
  park_id uuid not null references public.parks (id) on delete cascade,
  driver_id text not null,
  staff_id uuid references public.i2_staff (id) on delete set null,
  action text not null check (action in ('work_status', 'loyalty_rank')),
  from_value text,
  to_value text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists i2_admin_actions_driver_idx
  on public.i2_admin_actions (driver_id, created_at desc);

create index if not exists i2_admin_actions_park_idx
  on public.i2_admin_actions (park_id, created_at desc);

alter table public.i2_admin_actions enable row level security;
drop policy if exists "staff read i2_admin_actions" on public.i2_admin_actions;
create policy "staff read i2_admin_actions" on public.i2_admin_actions
  for select to authenticated using (public.is_staff());

comment on table public.i2_admin_actions is
  'Журнал смены статуса/ранга водителя из админки intercity2-bot';
