-- TP-108: staff approval queue for important driver dispatch requests (MAIN only).
-- Important = call/contact, turn off shift, prices/charges/car tariffs.
-- Execution (money/ops) only after staff Confirm; Reject → polite decline to driver.
-- Note: 020 was used by TP-78 continuous billing (applied on prod); this is 021.

create table if not exists public.i2_staff_approvals (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.i2_messages (id) on delete cascade,
  thread_key text not null,
  driver_telegram_id bigint not null,
  driver_id text references public.drivers (id) on delete set null,
  application_id uuid references public.i2_park_applications (id) on delete set null,
  kinds text[] not null
    check (
      kinds <> '{}' and
      kinds <@ array['contact', 'shift_off', 'pricing']::text[]
    ),
  body_preview text not null check (char_length(body_preview) between 1 and 500),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected')),
  decided_by_staff_id uuid references public.i2_staff (id) on delete set null,
  decided_by_telegram_id bigint,
  decided_at timestamptz,
  decision_note text,
  execution_result jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists i2_staff_approvals_message_uidx
  on public.i2_staff_approvals (message_id);

create index if not exists i2_staff_approvals_pending_idx
  on public.i2_staff_approvals (created_at desc)
  where status = 'pending';

create index if not exists i2_staff_approvals_driver_idx
  on public.i2_staff_approvals (driver_telegram_id, created_at desc);

comment on table public.i2_staff_approvals is
  'TP-108: pending staff Confirm/Reject for money/ops/contact driver requests.';
comment on column public.i2_staff_approvals.kinds is
  'Subset of contact | shift_off | pricing detected from driver text.';

alter table public.i2_staff_approvals enable row level security;
drop policy if exists "staff read i2_staff_approvals" on public.i2_staff_approvals;
create policy "staff read i2_staff_approvals" on public.i2_staff_approvals
  for select to authenticated using (public.is_staff());
