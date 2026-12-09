-- Бонусная система Маши в боте «Империя», как в «Интерсити 2»:
-- менеджер, телефон +79627049891, код masha.
-- Строки i2_staff не изменяются. Баланс бонуса «Интерсити 2» не переносится.

insert into public.imperia_staff (
  phone, phone_key, role, active, note, referral_code, bonus_balance
)
select
  '+79627049891',
  '9627049891',
  'manager',
  true,
  'Маша',
  'masha',
  0
where not exists (
  select 1 from public.imperia_staff
  where phone_key = '9627049891' or lower(referral_code) = 'masha'
);

update public.imperia_staff
set
  active = true,
  phone = coalesce(phone, '+79627049891'),
  role = case when role = 'owner' then role else 'manager' end,
  referral_code = coalesce(referral_code, 'masha'),
  note = coalesce(nullif(note, ''), 'Маша')
where phone_key = '9627049891';
