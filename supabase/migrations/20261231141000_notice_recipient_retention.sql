-- 발송 접수 시점에만 표시용 일부를 저장한다. 환자 삭제와 독립적으로 만료된다.
begin;
alter table public.payment_failure_notices
  add column recipient_name_mask text check (recipient_name_mask collate "C" ~ '^[가-힣A-Za-z]?○[가-힣A-Za-z]?$'),
  add column recipient_last4 text check (recipient_last4 ~ '^[0-9]{4}$'),
  add constraint notice_recipient_requires_submission check (
    submitted_at is not null or (recipient_name_mask is null and recipient_last4 is null)
  );

create function public.mask_payment_notice_recipient()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  clean_name text;
  digits text;
begin
  select regexp_replace(p.name collate "C", '[^가-힣A-Za-z]', '', 'g'), regexp_replace(p.phone, '[^0-9]', '', 'g')
    into clean_name, digits from public.patients p where p.id = new.patient_id;
  if digits ~ '^010[0-9]{8}$' then
    new.recipient_last4 := right(digits,4);
    new.recipient_name_mask := case
      when length(clean_name) >= 3 then left(clean_name,1) || '○' || right(clean_name,1)
      when length(clean_name) = 2 then left(clean_name,1) || '○'
      else '○'
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.mask_payment_notice_recipient() from public, anon, authenticated;

create trigger capture_payment_notice_recipient
before update of submitted_at on public.payment_failure_notices
for each row when (
  old.submitted_at is null and new.submitted_at is not null
  and old.state = 'sending' and new.state in ('accepted','delivered')
)
execute function public.mask_payment_notice_recipient();

create index notice_recipient_expiry on public.payment_failure_notices(submitted_at)
  where recipient_name_mask is not null or recipient_last4 is not null;

select cron.schedule('expire-payment-notice-recipients','* * * * *',$expire$
  update public.payment_failure_notices
    set recipient_name_mask=null, recipient_last4=null
    where submitted_at <= now() - interval '720 hours'
      and (recipient_name_mask is not null or recipient_last4 is not null);
$expire$);
commit;
