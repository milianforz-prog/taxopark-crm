-- Подписанный договор: файл, загруженный админом в бота (Telegram file_id).
alter table public.i2_contracts
  add column if not exists signed_file_id text,
  add column if not exists signed_file_name text,
  add column if not exists signed_by_telegram_id bigint;
