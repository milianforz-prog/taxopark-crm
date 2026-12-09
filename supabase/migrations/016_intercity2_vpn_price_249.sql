-- VPN: цена подписки 249 ₽/мес (было 500, кратко 300 в незамерженном PR).
-- Обновляем уже выданные подписки для следующего автопродления;
-- новые берут VPN_PRICE из бота.
alter table public.i2_vpn
  alter column price set default 249;

update public.i2_vpn
set price = 249
where price in (500, 300);
