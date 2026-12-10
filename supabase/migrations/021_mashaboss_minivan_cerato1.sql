-- Маша Босс: класс «Минивен» и Kia Cerato первого поколения → эконом.
-- Интерсити 2 и другие парки не изменяются: их таблицы и строки не трогаем.
-- Общий CHECK drivers.car_class только расширен допустимым значением minivan,
-- чтобы строка водителя Маша Босс могла его хранить. Чужие строки не обновляются.

alter table public.mb_shift_class_prices
  drop constraint if exists mb_shift_class_prices_car_class_check;
alter table public.mb_shift_class_prices
  add constraint mb_shift_class_prices_car_class_check
  check (car_class in (
    'econom', 'minivan', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));

alter table public.mb_car_class_map
  drop constraint if exists mb_car_class_map_car_class_check;
alter table public.mb_car_class_map
  add constraint mb_car_class_map_car_class_check
  check (car_class in (
    'econom', 'minivan', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));

alter table public.mb_park_applications
  drop constraint if exists mb_park_applications_car_class_check;
alter table public.mb_park_applications
  add constraint mb_park_applications_car_class_check
  check (car_class is null or car_class in (
    'econom', 'minivan', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));

alter table public.drivers
  drop constraint if exists drivers_car_class_check;
alter table public.drivers
  add constraint drivers_car_class_check
  check (car_class is null or car_class in (
    'econom', 'minivan', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));

insert into public.mb_shift_class_prices (car_class, price)
values ('minivan', 2200)
on conflict (car_class) do update
  set price = excluded.price,
      updated_at = now();

-- Kia Cerato: первое поколение (с 2004) — эконом, 2000 ₽ как у эконома.
-- Комфорт с 2021 не меняется. Год не указан — по-прежнему комфорт (default).
insert into public.mb_car_class_map
  (brand, model, brand_norm, model_norm, car_class, year_from, is_default, source)
values
  ('Kia', 'Cerato', 'kia', 'cerato', 'econom', 2004, false, 'yandex_spb'),
  ('Kia', 'Cerato', 'kia', 'cerato', 'comfort', 2021, true, 'yandex_spb')
on conflict (brand_norm, model_norm, car_class) do update
  set year_from = excluded.year_from,
      is_default = excluded.is_default,
      brand = excluded.brand,
      model = excluded.model,
      updated_at = now();

-- Мамадиев Рустам Аширбаевич, Ford Galaxy, Р534ЕЕ70.
update public.drivers
set car_class = 'minivan',
    car_class_source = 'catalog',
    updated_at = now()
where id = 'cc1aec2bc6bd4a2fa2018e5324a51b96'
  and park_id = '42d1e30f-0b0b-48f5-9135-ec4a825a22b4'
  and car_number = 'Р534ЕЕ70'
  and first_name = 'Рустам'
  and last_name = 'Мамадиев';

-- Камчыбек, Kia Cerato, В870УЕ797. Деньги не возвращаем.
update public.drivers
set car_class = 'econom',
    car_class_source = 'catalog',
    updated_at = now()
where id = '1666821853be4fe38ac3b19d19a8c5c1'
  and park_id = '42d1e30f-0b0b-48f5-9135-ec4a825a22b4'
  and car_number = 'В870УЕ797'
  and first_name = 'Камчыбек'
  and car_class = 'comfort';
