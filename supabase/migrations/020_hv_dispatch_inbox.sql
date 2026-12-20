-- Халва: колонки переписки, которые уже читает halva-bot.
-- Без них insert в hv_messages падает на photo_file_id, а «Переписка» — на answered_at.
-- Интерсити 2 и другие парки не трогаем.

alter table public.hv_messages
  add column if not exists answered_at timestamptz,
  add column if not exists answered_by text,
  add column if not exists agent_notified_at timestamptz,
  add column if not exists photo_file_id text;

comment on column public.hv_messages.answered_at is
  'When an inbound driver message was answered (staff TG, bot, or agent API).';
comment on column public.hv_messages.answered_by is
  'Who answered: staff:<uuid>, agent, bot:dispatch, or staff_tg:<telegram_id>.';
comment on column public.hv_messages.agent_notified_at is
  'When outbound agent/webhook notify succeeded for this inbound row.';
comment on column public.hv_messages.photo_file_id is
  'Telegram file_id of the largest photo frame. Empty for text messages.';

create index if not exists hv_messages_unanswered_idx
  on public.hv_messages (created_at desc)
  where direction = 'in' and answered_at is null;

-- Список водителей «только карта» после ✅ на запрос про наличные.
-- Edge читает private.settings через SECURITY DEFINER, как у Интерсити 2.
create or replace function public.hv_cashless_driver_ids()
returns text
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (select value from private.settings where key = 'hv_cashless_driver_ids'),
    '[]'
  );
$$;

create or replace function public.hv_set_cashless_driver_ids(p_value text)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  parsed jsonb;
begin
  parsed := coalesce(p_value, '[]')::jsonb;
  if jsonb_typeof(parsed) <> 'array' then
    raise exception 'cashless driver ids must be a JSON array';
  end if;
  insert into private.settings(key, value)
  values ('hv_cashless_driver_ids', parsed::text)
  on conflict (key) do update set value = excluded.value;
  return parsed::text;
end;
$$;

revoke all on function public.hv_cashless_driver_ids() from public, anon, authenticated;
revoke all on function public.hv_set_cashless_driver_ids(text) from public, anon, authenticated;
grant execute on function public.hv_cashless_driver_ids() to postgres, service_role;
grant execute on function public.hv_set_cashless_driver_ids(text) to postgres, service_role;
