-- Интерсити 2: каталог марка/модель → класс тарифа + поля на водителях/заявках.

create table if not exists public.i2_car_class_map (
  id bigserial primary key,
  brand text not null,
  model text not null,
  brand_norm text not null,
  model_norm text not null,
  car_class text not null
    check (car_class in ('econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima')),
  year_from int,
  is_default boolean not null default false,
  source text not null default 'yandex_spb',
  updated_at timestamptz not null default now(),
  unique (brand_norm, model_norm, car_class)
);

create index if not exists i2_car_class_map_brand_idx
  on public.i2_car_class_map (brand_norm);
create index if not exists i2_car_class_map_brand_model_idx
  on public.i2_car_class_map (brand_norm, model_norm);
create index if not exists i2_car_class_map_default_idx
  on public.i2_car_class_map (brand_norm, model_norm)
  where is_default;

alter table public.i2_car_class_map enable row level security;
drop policy if exists "staff read i2_car_class_map" on public.i2_car_class_map;
create policy "staff read i2_car_class_map" on public.i2_car_class_map
  for select to authenticated using (public.is_staff());

alter table public.drivers
  add column if not exists car_brand text;
alter table public.drivers
  add column if not exists car_model text;
alter table public.drivers
  add column if not exists car_class text;
alter table public.drivers
  drop constraint if exists drivers_car_class_check;
alter table public.drivers
  add constraint drivers_car_class_check
  check (car_class is null or car_class in (
    'econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));
alter table public.drivers
  add column if not exists car_class_source text;
alter table public.drivers
  drop constraint if exists drivers_car_class_source_check;
alter table public.drivers
  add constraint drivers_car_class_source_check
  check (car_class_source is null or car_class_source in ('fleet', 'catalog', 'manual'));

create index if not exists drivers_car_class_idx
  on public.drivers (park_id, car_class)
  where car_class is not null;

alter table public.i2_park_applications
  add column if not exists car_brand text;
alter table public.i2_park_applications
  add column if not exists car_model text;
alter table public.i2_park_applications
  add column if not exists car_class text;
alter table public.i2_park_applications
  drop constraint if exists i2_park_applications_car_class_check;
alter table public.i2_park_applications
  add constraint i2_park_applications_car_class_check
  check (car_class is null or car_class in (
    'econom', 'comfort', 'comfort_plus', 'business', 'premier', 'ultima'
  ));
