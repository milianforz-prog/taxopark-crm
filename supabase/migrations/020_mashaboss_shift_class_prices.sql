-- Маша Босс: цены смен по классу.
-- На 10 декабря 2026 таблица была пустой, и кабинет писал
-- «Цена для класса не задана». Значения скопированы из цен Интерсити 2.
-- Интерсити 2 здесь не изменяется. Уже заданная цена Маша Босс не перезаписывается.

insert into public.mb_shift_class_prices (car_class, price)
values
  ('econom', 2000),
  ('comfort', 2200),
  ('comfort_plus', 2500),
  ('business', 4000),
  ('premier', 4500),
  ('ultima', 4500)
on conflict (car_class) do nothing;
