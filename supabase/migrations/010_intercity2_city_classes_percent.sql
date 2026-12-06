-- Интерсити 2: город/процент условий, классы премьер/ультима, work_rule на водителях.

-- Классы смен: + премьер (ultimate), ультима (maybach)
alter table public.i2_shift_class_prices drop constraint if exists i2_shift_class_prices_car_class_check;
alter table public.i2_shift_class_prices
  add constraint i2_shift_class_prices_car_class_check
  check (car_class in ('econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'));

-- Заявки: город и % условий работы парка
alter table public.i2_park_applications
  add column if not exists city text;
alter table public.i2_park_applications
  add column if not exists park_percent numeric(5, 2);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'i2_park_applications_city_check'
  ) then
    alter table public.i2_park_applications
      add constraint i2_park_applications_city_check
      check (city is null or city in ('spb', 'msk', 'other'));
  end if;
end
$$;

-- Водители CRM: условие работы / город (для фильтра массового списания и регистрации)
alter table public.drivers
  add column if not exists work_rule_id text;
alter table public.drivers
  add column if not exists park_percent numeric(5, 2);
alter table public.drivers
  add column if not exists city text;

create index if not exists drivers_park_percent_idx
  on public.drivers (park_id, park_percent)
  where park_percent is not null;
