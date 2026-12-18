-- Маша Босс: бот читает только ключ mashaboss_driver_replies.
-- private.settings закрыта для service_role, поэтому пауза ответов
-- из Edge Function раньше не видела off. Секреты эта функция не отдаёт.
-- Интерсити 2 и cron не меняем.

create or replace function public.mb_driver_replies_setting()
returns text
language sql stable security definer set search_path = '' as $$
  select value from private.settings where key = 'mashaboss_driver_replies';
$$;

revoke all on function public.mb_driver_replies_setting() from public;
revoke all on function public.mb_driver_replies_setting() from anon;
revoke all on function public.mb_driver_replies_setting() from authenticated;
grant execute on function public.mb_driver_replies_setting() to service_role;
