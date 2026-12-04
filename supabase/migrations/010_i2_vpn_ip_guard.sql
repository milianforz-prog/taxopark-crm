-- Intercity 2 VPN: жёсткий бан при 2-м IP (subscription gateway + cron).
-- Hiddify v14 max_ips / devices не работают — ловим IP на refresh подписки.

alter table public.i2_vpn
  add column if not exists panel_access_uri text,
  add column if not exists ip_ban_at timestamptz,
  add column if not exists ip_ban_ips text;

comment on column public.i2_vpn.panel_access_uri is
  'Прямой subscription URL панели Hiddify (не отдаём водителю; проксирует vpn_sub).';
comment on column public.i2_vpn.ip_ban_at is
  'Когда ключ отключили за 2+ IP.';
comment on column public.i2_vpn.ip_ban_ips is
  'Список IP на момент бана (через запятую), без секретов.';

-- Уже выданные ключи: panel_access_uri = access_uri, пока бот не перепишет access_uri на gateway.
update public.i2_vpn
set panel_access_uri = access_uri
where panel_access_uri is null
  and access_uri is not null
  and status in ('active', 'pending', 'disabled');

create table if not exists public.i2_vpn_ip_sightings (
  id uuid primary key default gen_random_uuid(),
  vpn_id uuid not null references public.i2_vpn on delete cascade,
  ip text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  hit_count int not null default 1 check (hit_count > 0),
  unique (vpn_id, ip)
);

create index if not exists i2_vpn_ip_sightings_vpn_last_idx
  on public.i2_vpn_ip_sightings (vpn_id, last_seen_at desc);

alter table public.i2_vpn_ip_sightings enable row level security;

drop policy if exists "staff read i2_vpn_ip_sightings" on public.i2_vpn_ip_sightings;
create policy "staff read i2_vpn_ip_sightings"
  on public.i2_vpn_ip_sightings for select to authenticated
  using (public.is_staff());

-- Cron: каждые 5 минут дергает task=vpn_ip_guard (секрет из private.settings).
-- URL функции: private.settings.intercity2_bot_fn_url (уже мог быть задан для shift_report).
create or replace function private.run_i2_vpn_ip_guard() returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := coalesce(
      (select value from private.settings where key = 'intercity2_bot_fn_url'),
      ''
    ) || '?task=vpn_ip_guard',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-i2-secret', coalesce(
        (select value from private.settings where key = 'intercity2_billing_secret'),
        (select value from private.settings where key = 'INTERCITY2_BILLING_SECRET'),
        ''
      )
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  )
  where coalesce((select value from private.settings where key = 'intercity2_bot_fn_url'), '') <> ''
    and coalesce(
      (select value from private.settings where key = 'intercity2_vpn_ip_guard_cron'),
      '1'
    ) in ('1', 'true', 'yes', 'on');
$$;

revoke execute on function private.run_i2_vpn_ip_guard() from public, anon, authenticated;

-- Идемпотентно: снять старый job с тем же именем, если есть.
do $$
begin
  perform cron.unschedule('i2-vpn-ip-guard')
  where exists (select 1 from cron.job where jobname = 'i2-vpn-ip-guard');
exception when others then
  null;
end $$;

select cron.schedule('i2-vpn-ip-guard', '*/5 * * * *', 'select private.run_i2_vpn_ip_guard()');
