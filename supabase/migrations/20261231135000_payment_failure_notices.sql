-- 결제 대기 예약은 만료 시 삭제되므로 주문 ID만 보존하고 예약 FK는 걸지 않는다.
begin;
create extension if not exists pg_net with schema extensions;
alter table public.patients add column web_checkout_at timestamptz;
create table public.payment_failure_notices (
  order_id uuid primary key,
  patient_id uuid references public.patients(id) on delete set null,
  recipient_tag text,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now(),
  state text not null default 'checking' check (state in
    ('checking','waiting','sending','accepted','delivered','failed','unknown','skipped','closed')),
  next_at timestamptz default now() + interval '2 minutes',
  failed_at timestamptz,
  claimed_at timestamptz,
  submitted_at timestamptz,
  message_id text unique,
  declined boolean not null default false
);
create index payment_notice_due on public.payment_failure_notices(next_at) where next_at is not null;
create index payment_notice_patient on public.payment_failure_notices(patient_id,created_at);
-- 접수 결과 불명이나 통신사 거절도 자동 재시도 금지.
create unique index payment_notice_once on public.payment_failure_notices(patient_id) where claimed_at is not null;

create table public.payment_notice_ticks (
  id uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '50 seconds'
);
alter table public.payment_failure_notices enable row level security;
alter table public.payment_notice_ticks enable row level security;
revoke all on public.payment_failure_notices, public.payment_notice_ticks from public, anon, authenticated;
grant select,insert,update on public.payment_failure_notices to service_role;
grant select,delete on public.payment_notice_ticks to service_role;

-- 반드시 최신 주문, 같은 환자, 후속 예약 없음, 미발송, 한국 주간 조건을 한 번에 검사.
create function public.claim_payment_notice(target uuid)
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
  returning p.phone
$$;
revoke all on function public.claim_payment_notice(uuid) from public, anon, authenticated;
grant execute on function public.claim_payment_notice(uuid) to service_role;

-- 외부 요청에는 환자 정보 없이 일회용 작업 ID만 전달한다.
select cron.schedule('payment-failure-notices','* * * * *',$job$
  delete from public.payment_notice_ticks where expires_at<=now();
  update public.payment_failure_notices set state='unknown'
    where state='sending' and claimed_at<now()-interval '5 minutes';
  with tick as (
    insert into public.payment_notice_ticks (id) select gen_random_uuid()
    where exists (select from public.payment_failure_notices where next_at<=now()
      and (state in ('checking','accepted') or
        (state='waiting' and extract(hour from now() at time zone 'Asia/Seoul') between 9 and 19)))
    returning id
  )
  select net.http_post(url:='https://booking.parkdongman.com/api/cron/payment-failure',
    body:=jsonb_build_object('ticket',id),timeout_milliseconds:=45000) from tick;
$job$);
-- 웹 결제 단계에서 입력한 정보만 정리한다. 상담·예약·알림 이력이 있으면 보존한다.
select cron.schedule('cleanup-unbooked-web-checkouts','*/5 * * * *',$cleanup$
  update public.payment_failure_notices set state='skipped', next_at=null
    where state in ('checking','waiting') and created_at<now()-interval '4 days';
  update public.payment_failure_notices set recipient_tag=null
    where recipient_tag is not null and state not in ('checking','waiting','sending');
  delete from public.patients p where p.archived_at is null
    and p.web_checkout_at<now()-interval '1 hour'
    and not exists(select from public.consultations where patient_id=p.id)
    and not exists(select from public.reservations where patient_id=p.id)
    and not exists(select from public.notifications where recipient_patient_id=p.id)
    and not exists(select from public.payment_failure_notices where patient_id=p.id
      and state in ('checking','waiting','sending'));
  delete from public.payment_failure_notices where state='closed' and created_at<now()-interval '1 hour';
  update public.payment_failure_notices set message_id=null where message_id is not null and next_at is null;
$cleanup$);
commit;
