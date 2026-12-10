-- Уже выданный referral_code сотрудника Империи нельзя затереть в null.
-- Строки других парков эта функция не читает.

create or replace function public.imperia_staff_keep_referral_code()
returns trigger
language plpgsql
as $$
begin
  if old.referral_code is not null and new.referral_code is distinct from old.referral_code then
    if new.referral_code is null or length(trim(new.referral_code)) = 0 then
      new.referral_code := old.referral_code;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists imperia_staff_keep_referral_code on public.imperia_staff;
create trigger imperia_staff_keep_referral_code
  before update on public.imperia_staff
  for each row
  execute function public.imperia_staff_keep_referral_code();
