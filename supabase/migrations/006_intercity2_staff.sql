-- Сотрудники бота «Интерсити 2»: whitelist по Telegram id и/или телефону
-- (как TELEGRAM_CHAT_ID у balance-бота). Веб-CRM UI не добавляем.

create table public.i2_staff (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint unique,
  phone text,
  -- последние 10 цифр для сравнения +7/8/7
  phone_key text,
  role text not null default 'manager' check (role in ('owner', 'manager')),
  active boolean not null default true,
  note text,
  created_at timestamptz not null default now(),
  created_by_telegram_id bigint,
  constraint i2_staff_identity check (telegram_id is not null or phone_key is not null)
);
create unique index i2_staff_phone_key_uidx on public.i2_staff (phone_key) where phone_key is not null;
create index i2_staff_active_idx on public.i2_staff (active) where active;

alter table public.i2_staff enable row level security;
create policy "staff read i2_staff" on public.i2_staff for select to authenticated using (public.is_staff());

-- нормализация телефона (последние 10 цифр)
create or replace function public.i2_phone_key(p_phone text)
returns text
language sql immutable set search_path = '' as $$
  select case
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
      then right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    else null
  end;
$$;

-- подтянуть bootstrap из private.settings (как TELEGRAM_CHAT_ID)
-- ключи: intercity2_staff_telegram_ids = "111,222" ; intercity2_staff_phones = "+7900...,..."
create or replace function public.i2_staff_sync_bootstrap()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids text := coalesce((select value from private.settings where key = 'intercity2_staff_telegram_ids'), '');
  phones text := coalesce((select value from private.settings where key = 'intercity2_staff_phones'), '');
  part text;
  tid bigint;
  pk text;
begin
  foreach part in array string_to_array(ids, ',') loop
    part := trim(part);
    if part ~ '^[0-9]+$' then
      tid := part::bigint;
      insert into public.i2_staff (telegram_id, role, active, note)
      values (tid, 'owner', true, 'bootstrap settings')
      on conflict (telegram_id) do update
        set active = true,
            role = case when public.i2_staff.role = 'owner' then 'owner' else excluded.role end;
    end if;
  end loop;

  foreach part in array string_to_array(phones, ',') loop
    part := trim(part);
    pk := public.i2_phone_key(part);
    if pk is not null then
      if not exists (select 1 from public.i2_staff where phone_key = pk) then
        insert into public.i2_staff (phone, phone_key, role, active, note)
        values (part, pk, 'owner', true, 'bootstrap settings');
      else
        update public.i2_staff set active = true, phone = coalesce(phone, part)
        where phone_key = pk;
      end if;
    end if;
  end loop;
end;
$$;

-- кто сотрудник бота: по telegram_id или телефону (привязывает telegram_id к phone-записи)
create or replace function public.i2_bot_staff(p_telegram_id bigint, p_phone text default null)
returns table (
  id uuid, telegram_id bigint, phone text, phone_key text, role text, active boolean, note text
)
language plpgsql security definer set search_path = '' as $$
declare
  pk text := public.i2_phone_key(p_phone);
  hit public.i2_staff%rowtype;
begin
  perform public.i2_staff_sync_bootstrap();

  select * into hit from public.i2_staff s
  where s.active and s.telegram_id = p_telegram_id
  limit 1;

  if hit.id is null and pk is not null then
    update public.i2_staff s
    set telegram_id = coalesce(s.telegram_id, p_telegram_id),
        phone = coalesce(s.phone, p_phone)
    where s.active and s.phone_key = pk
      and (s.telegram_id is null or s.telegram_id = p_telegram_id);

    select * into hit from public.i2_staff s
    where s.active and (s.telegram_id = p_telegram_id or s.phone_key = pk)
    order by case when s.telegram_id = p_telegram_id then 0 else 1 end
    limit 1;
  end if;

  if hit.id is null then return; end if;
  id := hit.id; telegram_id := hit.telegram_id; phone := hit.phone;
  phone_key := hit.phone_key; role := hit.role; active := hit.active; note := hit.note;
  return next;
end;
$$;

revoke execute on function public.i2_phone_key(text) from public, anon;
grant execute on function public.i2_phone_key(text) to service_role, authenticated;

revoke execute on function public.i2_staff_sync_bootstrap() from public, anon, authenticated;
grant execute on function public.i2_staff_sync_bootstrap() to service_role;

revoke execute on function public.i2_bot_staff(bigint, text) from public, anon, authenticated;
grant execute on function public.i2_bot_staff(bigint, text) to service_role;
