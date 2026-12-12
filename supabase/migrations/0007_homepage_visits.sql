-- 홈페이지(imweb 4개 사이트) 일반 방문 기록. visitor_id는 방문자 브라우저에 저장한 익명 난수다(개인정보 없음).
create table if not exists public.homepage_visits (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  site text not null,
  visitor_id text not null,
  path text
);

create index if not exists homepage_visits_created_at_idx on public.homepage_visits (created_at desc);

-- RLS를 켜고 정책을 만들지 않는다: 서버(service_role)만 읽고 쓴다.
alter table public.homepage_visits enable row level security;

-- 기간 내 사이트별 (고유 방문자 수, 페이지뷰)
create or replace function public.homepage_visit_summary(p_from timestamptz, p_to timestamptz)
returns table (site text, visitors bigint, views bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select site, count(distinct visitor_id) as visitors, count(*) as views
  from public.homepage_visits
  where created_at >= p_from and created_at < p_to
  group by 1;
$$;

-- 기간 내 (KST 날짜 × 사이트)별 (고유 방문자 수, 페이지뷰)
create or replace function public.homepage_visit_daily(p_from timestamptz, p_to timestamptz)
returns table (day date, site text, visitors bigint, views bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select (created_at at time zone 'Asia/Seoul')::date as day, site,
         count(distinct visitor_id) as visitors, count(*) as views
  from public.homepage_visits
  where created_at >= p_from and created_at < p_to
  group by 1, 2
  order by 1 desc, 2;
$$;

revoke all on function public.homepage_visit_summary(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.homepage_visit_daily(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.homepage_visit_summary(timestamptz, timestamptz) to service_role;
grant execute on function public.homepage_visit_daily(timestamptz, timestamptz) to service_role;
