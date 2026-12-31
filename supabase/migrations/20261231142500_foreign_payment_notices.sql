-- 기존 발송 이력은 한국어 문자로 유지한다. 외국어는 인증된 이메일만 허용한다.
begin;
alter table public.payment_failure_notices
  add column lang text not null default 'ko' check (lang in ('ko','en','zh','ru')),
  add column recipient_email_label text,
  add constraint payment_email_masked check (recipient_email_label is null or
    (lang<>'ko' and submitted_at is not null and recipient_email_label collate "C" ~
      '^[가-힣A-Za-z一-龥А-Яа-яЁё]?○[가-힣A-Za-z一-龥А-Яа-яЁё]? · [a-z0-9]?[*]{3}@[a-z0-9]?[*]{3}$'));

-- 인증 전에는 비워 둔다. 서버가 관리자용 발신자로 대체하지 않는다.
create table public.payment_notice_email_sender (
  sender text primary key check (sender='booking@notice.parkdongman.com')
);
alter table public.payment_notice_email_sender enable row level security;
revoke all on public.payment_notice_email_sender from public, anon, authenticated, service_role;
grant select on public.payment_notice_email_sender to service_role;

create or replace function public.claim_payment_notice(target uuid)
returns text language sql security invoker set search_path = '' as $$
  update public.payment_failure_notices n
  set claimed_at=now(), state='sending', next_at=null
  from public.patients p
  where n.order_id=target and n.patient_id=p.id and p.archived_at is null
    and n.state='waiting' and n.failed_at <= now()-interval '48 hours' and n.next_at<=now()
    and extract(hour from now() at time zone 'Asia/Seoul') between 9 and 19
    and not exists (select from public.payment_failure_notices x where x.patient_id=p.id
      and (x.created_at>n.created_at or x.claimed_at is not null))
    and not exists (select from public.reservations r where r.patient_id=p.id
      and (r.created_at>=n.created_at or r.status in ('confirmed','changed','pending_payment') or r.id=n.order_id))
    and not exists (select from public.reservations r join public.payments t on t.reservation_id=r.id
      where r.patient_id=p.id and t.status in ('paid','refunded') and coalesce(t.paid_at,t.created_at)>=n.created_at)
    and (n.lang='ko' or (
      p.email is not null and exists(select from public.payment_notice_email_sender)
      and not exists(select from public.patients other
        join public.reservations r on r.patient_id=other.id
        where lower(other.email)=lower(p.email) and other.id<>p.id and r.created_at>=n.created_at)
      and not exists(select from public.payment_failure_notices y
        join public.patients other on other.id=y.patient_id
        where lower(other.email)=lower(p.email) and other.id<>p.id
          and (y.created_at>n.created_at or y.claimed_at>=n.created_at))
    ))
  returning case when n.lang='ko' then p.phone else p.email end
$$;
revoke all on function public.claim_payment_notice(uuid) from public, anon, authenticated;
grant execute on function public.claim_payment_notice(uuid) to service_role;

create or replace function public.mask_payment_notice_recipient()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  clean_name text;
  digits text;
  address text;
begin
  select regexp_replace(p.name collate "C", '[^가-힣A-Za-z一-龥А-Яа-яЁё]', '', 'g'),
    regexp_replace(p.phone, '[^0-9]', '', 'g'), lower(p.email)
    into clean_name, digits, address from public.patients p where p.id = new.patient_id;
  if new.lang <> 'ko' then
    -- 원문을 남기지 않고 이름 및 메일 주소 일부만 표시한다.
    new.recipient_email_label := case
      when length(clean_name)>=3 then left(clean_name,1)||'○'||right(clean_name,1)
      when length(clean_name)=2 then left(clean_name,1)||'○'
      else '○' end || ' · ' ||
      coalesce(substring(address collate "C" from '^[a-z0-9]'), '') || '***@' ||
      coalesce(substring(split_part(address,'@',2) collate "C" from '^[a-z0-9]'), '') || '***';
    return new;
  end if;
  clean_name := regexp_replace(clean_name collate "C", '[^가-힣A-Za-z]', '', 'g');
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

select cron.schedule('expire-payment-notice-recipients','* * * * *',$expire$
  update public.payment_failure_notices
    set recipient_name_mask=null, recipient_last4=null, recipient_email_label=null
    where submitted_at <= now() - interval '720 hours'
      and (recipient_name_mask is not null or recipient_last4 is not null or recipient_email_label is not null);
$expire$);
commit;
