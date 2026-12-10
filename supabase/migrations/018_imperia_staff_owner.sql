-- Владелец кабинета сотрудника бота «Империя» для номера 89919914599.
-- Роль owner — как у той же phone_key в i2_staff. Таблицу i2_staff не меняем.
-- Если в «Интерсити 2» уже привязан Telegram, копируем только telegram_id,
-- чтобы /start узнал тот же аккаунт. Иначе остаётся вход по контакту с этим номером.

insert into public.imperia_staff (telegram_id, phone, phone_key, role, active, note)
select s.telegram_id, '89919914599', '9919914599', 'owner', true, 'админ бота'
from public.i2_staff s
where s.phone_key = '9919914599'
  and s.telegram_id is not null
  and not exists (
    select 1 from public.imperia_staff i
    where i.phone_key = '9919914599' or i.telegram_id = s.telegram_id
  );

insert into public.imperia_staff (phone, phone_key, role, active, note)
select '89919914599', '9919914599', 'owner', true, 'админ бота'
where not exists (
  select 1 from public.imperia_staff where phone_key = '9919914599'
);
