-- Dispatcher chat photos for MAIN Intercity 2 only.
-- Other park message tables (hv / mb / imperia) stay unchanged.

alter table public.i2_messages
  add column if not exists media_type text,
  add column if not exists telegram_file_id text,
  add column if not exists telegram_file_unique_id text;

comment on column public.i2_messages.media_type is
  'photo or image_document when a dispatcher message carries a Telegram image.';
comment on column public.i2_messages.telegram_file_id is
  'Telegram file_id so intercity2-bot can resend the image to staff or the driver.';
comment on column public.i2_messages.telegram_file_unique_id is
  'Telegram file_unique_id for the stored dispatcher image.';
