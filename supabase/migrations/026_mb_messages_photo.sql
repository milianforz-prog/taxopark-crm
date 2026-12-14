-- Маша Босс: фото водителя в чат диспетчера.
-- Храним Telegram file_id (тот же бот пересылает сотруднику). Байты не кладём.
-- Интерсити 2 не меняем.

alter table public.mb_messages
  add column if not exists photo_file_id text;

comment on column public.mb_messages.photo_file_id is
  'Telegram file_id фото от водителя диспетчеру. Пусто у текстовых сообщений.';
