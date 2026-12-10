-- TP-102: agent inbox for MAIN (Интерсити 2) only.
-- Unanswered = direction='in' AND answered_at IS NULL.
-- Other park message tables (hv/mb/imperia) are intentionally untouched.

alter table public.i2_messages
  add column if not exists answered_at timestamptz,
  add column if not exists answered_by text,
  add column if not exists agent_notified_at timestamptz;

comment on column public.i2_messages.answered_at is
  'When an inbound driver message was answered (staff TG or agent API).';
comment on column public.i2_messages.answered_by is
  'Who answered: staff:<uuid>, agent, or staff_tg:<telegram_id>.';
comment on column public.i2_messages.agent_notified_at is
  'When outbound agent/webhook notify succeeded for this inbound row.';

create index if not exists i2_messages_unanswered_idx
  on public.i2_messages (created_at desc)
  where direction = 'in' and answered_at is null;

-- Optional settings (values set manually; never commit secrets):
--   intercity2_dispatch_webhook_url   — Cursor Automation / Slack / ntfy POST URL
--   intercity2_dispatch_webhook_token — Bearer token (Authorization)
--   intercity2_dispatch_agent_notify  — "0" disables push (pull API still works)
