-- Админ-кабинет бота «Халва» для телефона 89919914599.
-- Нормализация как у Интерсити 2: public.hv_phone_key (последние 10 цифр),
-- в таблице хранится +7…, роль owner, заметка bootstrap settings.
-- Тот же путь, что private.settings.intercity2_staff_phones → i2_staff.

insert into private.settings (key, value)
values ('halva_staff_phones', '+79919914599')
on conflict (key) do update
set value = case
  when position('+79919914599' in private.settings.value) > 0 then private.settings.value
  when length(trim(coalesce(private.settings.value, ''))) = 0 then excluded.value
  else rtrim(private.settings.value, ',') || ',' || excluded.value
end;

insert into public.hv_staff (phone, phone_key, role, active, note)
select '+79919914599', public.hv_phone_key('+79919914599'), 'owner', true, 'bootstrap settings'
where not exists (
  select 1 from public.hv_staff
  where phone_key = public.hv_phone_key('89919914599')
);

update public.hv_staff
set
  active = true,
  role = 'owner',
  phone = '+79919914599'
where phone_key = public.hv_phone_key('89919914599');
