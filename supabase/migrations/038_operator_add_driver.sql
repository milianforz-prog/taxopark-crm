-- Операторский бот: заявка на добавление водителя и машины.
-- Балансы и Интерсити 2 эта миграция не меняет.

alter table public.operator_state
  add column if not exists pending_action text,
  add column if not exists pending_phone text,
  add column if not exists pending_want_car boolean not null default false,
  add column if not exists pending jsonb not null default '{}'::jsonb;
