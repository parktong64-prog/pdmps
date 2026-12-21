-- 결제 없이 방치된 pending_payment 예약(payment_deadline 경과)을 DB에서 주기적으로 정리한다.
-- Vercel Hobby 플랜은 짧은 주기 크론을 쓸 수 없어, 앱의 expireStaleHeldReservations()는
-- "관리자 화면 로드 / 새 예약 생성" 시점에만 호출된다. 그 사이 슬롯이 계속 held로 묶이는 문제를 막는다.
--
-- 앱의 cancelPendingReservation()과 같은 순서/조건으로 정리한다:
--   1) 결제 대기(pending) 스냅샷 삭제  2) pending_payment 예약 삭제
--   3) held 슬롯을 open으로 복구      4) 상담(consultations) 삭제
-- 토스 결제창에서 결제 중인 고객을 보호하기 위해 기한 + 5분의 여유를 둔다(홀드는 10분).

create extension if not exists pg_cron;

create or replace function public.expire_stale_pending_reservations()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  expired integer := 0;
  deleted_id uuid;
begin
  for r in
    select id, slot_id, consultation_id
    from public.reservations
    where status = 'pending_payment'
      and payment_deadline < now() - interval '5 minutes'
  loop
    delete from public.payments
      where reservation_id = r.id
        and type = 'deposit' and pg_provider = 'toss' and status = 'pending';

    delete from public.reservations
      where id = r.id and status = 'pending_payment'
      returning id into deleted_id;

    if deleted_id is not null then
      update public.reservation_slots set status = 'open'
        where id = r.slot_id and status = 'held';
      delete from public.consultations where id = r.consultation_id;
      expired := expired + 1;
    end if;
    deleted_id := null;
  end loop;
  return expired;
end;
$$;

-- RPC(/rest/v1/rpc)로 외부에서 호출되지 못하게 막는다. 크론(postgres)만 실행한다.
revoke all on function public.expire_stale_pending_reservations() from public, anon, authenticated;

select cron.schedule(
  'expire-stale-pending-reservations',
  '*/5 * * * *',
  $cron$select public.expire_stale_pending_reservations()$cron$
);
