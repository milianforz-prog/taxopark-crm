-- Полные данные авто в заявке нового водителя (для create в Fleet при approve).

alter table public.i2_park_applications
  add column if not exists car_number text;
alter table public.i2_park_applications
  add column if not exists car_year int;
alter table public.i2_park_applications
  add column if not exists car_color text;
alter table public.i2_park_applications
  add column if not exists car_vin text;
alter table public.i2_park_applications
  add column if not exists car_sts text;
alter table public.i2_park_applications
  add column if not exists car_transmission text;
alter table public.i2_park_applications
  add column if not exists car_fuel_type text;

alter table public.i2_park_applications
  drop constraint if exists i2_park_applications_car_transmission_check;
alter table public.i2_park_applications
  add constraint i2_park_applications_car_transmission_check
  check (car_transmission is null or car_transmission in (
    'mechanical', 'automatic', 'robotic', 'variator'
  ));

alter table public.i2_park_applications
  drop constraint if exists i2_park_applications_car_fuel_type_check;
alter table public.i2_park_applications
  add constraint i2_park_applications_car_fuel_type_check
  check (car_fuel_type is null or car_fuel_type in (
    'petrol', 'methane', 'propane', 'electricity'
  ));
