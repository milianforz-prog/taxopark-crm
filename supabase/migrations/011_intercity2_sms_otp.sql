-- Интерсити 2: SMS.ru OTP для подтверждения телефона Яндекс Про.
-- Храним только хэш кода (не plaintext). Rate limit / attempts в таблице.

create table if not exists public.i2_sms_otp (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null,
  phone text not null,
  phone_key text not null,
  purpose text not null check (purpose in ('new_yandex', 'exist_yandex')),
  code_hash text not null,
  attempts int not null default 0 check (attempts >= 0),
  max_attempts int not null default 5,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now()
);

create index if not exists i2_sms_otp_tg_created_idx
  on public.i2_sms_otp (telegram_id, created_at desc);
create index if not exists i2_sms_otp_phone_created_idx
  on public.i2_sms_otp (phone_key, created_at desc);
create index if not exists i2_sms_otp_active_idx
  on public.i2_sms_otp (telegram_id, purpose)
  where consumed_at is null;

alter table public.i2_sms_otp enable row level security;

-- service role only (edge function); no authenticated policies
