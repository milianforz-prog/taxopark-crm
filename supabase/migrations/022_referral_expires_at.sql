-- Амира, Финик и Джигит: срок рефералки, без которого settle падал на select expires_at.
alter table public.amira_driver_referrals add column if not exists expires_at timestamptz;
alter table public.finik_driver_referrals add column if not exists expires_at timestamptz;
alter table public.jigit_driver_referrals add column if not exists expires_at timestamptz;

update public.amira_driver_referrals
set expires_at = coalesce(approved_at, created_at) + interval '30 days'
where expires_at is null and status in ('approved', 'qualified', 'failed', 'held');

update public.finik_driver_referrals
set expires_at = coalesce(approved_at, created_at) + interval '30 days'
where expires_at is null and status in ('approved', 'qualified', 'failed', 'held');

update public.jigit_driver_referrals
set expires_at = coalesce(approved_at, created_at) + interval '30 days'
where expires_at is null and status in ('approved', 'qualified', 'failed', 'held');
