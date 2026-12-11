-- mb_bot_staff: do not bind telegram_id=0 / null as a real Telegram account.
create or replace function public.mb_bot_staff(p_telegram_id bigint, p_phone text default null)
returns table (
  id uuid,
  telegram_id bigint,
  phone text,
  phone_key text,
  role text,
  active boolean,
  note text,
  referral_code text,
  bonus_balance numeric
)
language plpgsql security definer set search_path = '' as $$
declare
  pk text := public.mb_phone_key(p_phone);
  hit public.mb_staff%rowtype;
  tid bigint := nullif(p_telegram_id, 0);
begin
  perform public.mb_staff_sync_bootstrap();

  if tid is not null then
    select * into hit from public.mb_staff s
    where s.active and s.telegram_id = tid
    limit 1;
  end if;

  if hit.id is null and pk is not null then
    if tid is not null then
      update public.mb_staff s
      set telegram_id = coalesce(s.telegram_id, tid),
          phone = coalesce(s.phone, p_phone)
      where s.active and s.phone_key = pk
        and (s.telegram_id is null or s.telegram_id = tid);
    end if;

    select * into hit from public.mb_staff s
    where s.active and (
      (tid is not null and s.telegram_id = tid) or s.phone_key = pk
    )
    order by case when tid is not null and s.telegram_id = tid then 0 else 1 end
    limit 1;
  end if;

  if hit.id is null then return; end if;
  id := hit.id;
  telegram_id := hit.telegram_id;
  phone := hit.phone;
  phone_key := hit.phone_key;
  role := hit.role;
  active := hit.active;
  note := hit.note;
  referral_code := hit.referral_code;
  bonus_balance := coalesce(hit.bonus_balance, 0);
  return next;
end;
$$;

revoke execute on function public.mb_bot_staff(bigint, text) from public, anon, authenticated;
grant execute on function public.mb_bot_staff(bigint, text) to service_role;
