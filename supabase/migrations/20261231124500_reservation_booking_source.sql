-- 기존 예약은 NULL로 유지한다. URL이나 검색어 대신 서버가 검증한 채널 코드만 기록한다.
alter table public.reservations
  add column if not exists booking_source text
  check (booking_source in (
    'clinic', 'naver', 'naver_blog', 'naver_cafe', 'naver_place', 'google', 'daum',
    'youtube', 'kakao', 'instagram', 'facebook', 'tiktok', 'bing', 'baidu', 'yandex',
    'chatgpt', 'gemini', 'claude', 'perplexity', 'other_ai', 'external', 'unknown'
  ));
