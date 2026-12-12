-- 퍼널 방문 기록에 언어(ko/en/zh/ru)를 추가한다. 이전 기록은 언어 구분이 없어 null로 남는다.
alter table public.funnel_events add column if not exists lang text check (lang in ('ko','en','zh','ru'));
create index if not exists funnel_events_created_at_idx on public.funnel_events (created_at desc);
