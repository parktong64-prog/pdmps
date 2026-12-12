import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * 홈페이지(imweb 4개 사이트)의 일반 방문 기록. 각 사이트의 스크립트가 호출한다.
 * 방문자 식별은 브라우저에 저장한 익명 난수뿐이고, 개인정보는 받지 않는다.
 * 다른 도메인(imweb)에서 호출되므로 CORS를 허용한다(쿠키·인증 미사용).
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const HOMEPAGE_SITES = ["homepage-ko", "homepage-en", "homepage-zh", "homepage-ru"];

// 사람이 아닌 방문(검색·AI 봇, 헤드리스 브라우저, 링크 미리보기)은 방문자 수에서 뺀다.
const NON_HUMAN_UA = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|lighthouse|python|curl|wget/i;

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  try {
    const ua = request.headers.get("user-agent") ?? "";
    if (!ua || NON_HUMAN_UA.test(ua)) return NextResponse.json({ ok: true, counted: false }, { headers: CORS });

    const body = (await request.json()) as { site?: string; path?: string; vid?: string };
    const site = String(body.site ?? "");
    const vid = String(body.vid ?? "").slice(0, 64);
    if (!HOMEPAGE_SITES.includes(site) || vid.length < 8) {
      return NextResponse.json({ ok: false }, { status: 400, headers: CORS });
    }

    const supabase = createAdminClient();
    await supabase.from("homepage_visits").insert({
      site,
      visitor_id: vid,
      path: String(body.path ?? "").slice(0, 300) || null,
    });
    return NextResponse.json({ ok: true, counted: true }, { headers: CORS });
  } catch {
    // 추적 실패는 방문자에게 영향이 없어야 한다.
    return NextResponse.json({ ok: false }, { status: 400, headers: CORS });
  }
}
