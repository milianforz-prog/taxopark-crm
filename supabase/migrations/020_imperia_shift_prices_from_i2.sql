-- Цены смен «Империя» = текущие цены бота «Интерсити 2».
-- Строки i2_shift_class_prices не изменяются.

insert into public.imperia_shift_class_prices (car_class, price, updated_at)
select car_class, price, now()
from public.i2_shift_class_prices
on conflict (car_class) do update
set price = excluded.price,
    updated_at = now();
