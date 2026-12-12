-- AI(챗봇·AI 검색)를 통한 접근 기록. 유입(referral)과 AI 크롤러(crawler) 두 종류를 담는다.
create table if not exists public.ai_access_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  ai_name text not null,
  kind text not null check (kind in ('referral', 'crawler')),
  site text not null,
  path text,
  detail text
);

create index if not exists ai_access_events_created_at_idx on public.ai_access_events (created_at desc);

-- RLS를 켜고 정책을 만들지 않는다: 서버(service_role)만 읽고 쓴다.
alter table public.ai_access_events enable row level security;

-- 기간 내 (KST 날짜 × AI × 구분 × 사이트)별 건수 집계
create or replace function public.ai_access_daily(p_from timestamptz, p_to timestamptz)
returns table (day date, ai_name text, kind text, site text, cnt bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select (created_at at time zone 'Asia/Seoul')::date as day, ai_name, kind, site, count(*) as cnt
  from public.ai_access_events
  where created_at >= p_from and created_at < p_to
  group by 1, 2, 3, 4
  order by 1 desc, 5 desc;
$$;

revoke all on function public.ai_access_daily(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_access_daily(timestamptz, timestamptz) to service_role;
