-- 검색엔진 봇(구글·네이버·빙)의 접근도 같은 테이블에 kind = 'search' 로 기록한다.
alter table public.ai_access_events drop constraint if exists ai_access_events_kind_check;
alter table public.ai_access_events
  add constraint ai_access_events_kind_check check (kind in ('referral', 'crawler', 'search'));
