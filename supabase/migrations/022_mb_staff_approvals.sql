-- Маша Босс: inbox-колонки mb_messages и очередь mb_staff_approvals.
-- Образец: 019 (answered_at) и 021 (i2_staff_approvals). Другие парки не меняются.

alter table public.mb_messages
  add column if not exists answered_at timestamptz,
  add column if not exists answered_by text,
  add column if not exists agent_notified_at timestamptz;

comment on column public.mb_messages.answered_at is
  'Когда входящее сообщение водителя отвечено (сотрудник или dispatch_reply). First-ack answered_at не ставит.';
comment on column public.mb_messages.answered_by is
  'Кто ответил: staff:<uuid>, agent, или staff_tg:<telegram_id>.';
comment on column public.mb_messages.agent_notified_at is
  'Когда webhook Automation успешно ушёл по этому входящему.';

create index if not exists mb_messages_unanswered_idx
  on public.mb_messages (created_at desc)
  where direction = 'in' and answered_at is null;

create table if not exists public.mb_staff_approvals (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.mb_messages (id) on delete cascade,
  thread_key text not null,
  driver_telegram_id bigint not null,
  driver_id text references public.drivers (id) on delete set null,
  application_id uuid references public.mb_park_applications (id) on delete set null,
  kinds text[] not null
    check (
      kinds <> '{}' and
      kinds <@ array['contact', 'shift_off', 'pricing']::text[]
    ),
  body_preview text not null check (char_length(body_preview) between 1 and 500),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected')),
  decided_by_staff_id uuid references public.mb_staff (id) on delete set null,
  decided_by_telegram_id bigint,
  decided_at timestamptz,
  decision_note text,
  execution_result jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists mb_staff_approvals_message_uidx
  on public.mb_staff_approvals (message_id);

create index if not exists mb_staff_approvals_pending_idx
  on public.mb_staff_approvals (created_at desc)
  where status = 'pending';

create index if not exists mb_staff_approvals_driver_idx
  on public.mb_staff_approvals (driver_telegram_id, created_at desc);

comment on table public.mb_staff_approvals is
  'Маша Босс: Confirm/Reject перед деньгами, сменой, классом и контактом.';
comment on column public.mb_staff_approvals.kinds is
  'Subset of contact | shift_off | pricing from driver text.';

alter table public.mb_staff_approvals enable row level security;
drop policy if exists "staff read mb_staff_approvals" on public.mb_staff_approvals;
create policy "staff read mb_staff_approvals" on public.mb_staff_approvals
  for select to authenticated using (public.is_staff());

-- Секреты не в миграции. Имена, которые ждёт Edge (значения задаёт Алексей):
--   mashaboss_dispatch_webhook_url
--   mashaboss_dispatch_webhook_token
--   mashaboss_dispatch_agent_notify   — "0" выключает push; без URL push и так не уходит
--   mashaboss_dispatch_auto_ack       — "0" выключает first-ack
