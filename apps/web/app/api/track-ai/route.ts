import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AI_SITES, bookingSiteFromPath, classifyReferral } from "@/lib/ai-traffic/classify";

/**
 * AI 유입 방문 기록. 상담예약 사이트와 홈페이지(imweb) 스크립트가 호출한다.
 * 해당 방문이 AI 유입으로 판별될 때만 저장하고, 나머지는 조용히 무시한다.
 * 다른 도메인(imweb)에서도 호출되므로 CORS를 허용한다(쿠키·인증 미사용).
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      site?: string;
      path?: string;
      referrer?: string;
      utm_source?: string;
    };
    const rawSite = String(body.site ?? "");
    if (!(AI_SITES as readonly string[]).includes(rawSite)) {
      return NextResponse.json({ ok: false }, { status: 400, headers: CORS });
    }
    // 상담예약 사이트는 주소(/en /zh /ru)에 따라 언어별 사이트로 나눠 기록한다.
    const site = rawSite === "booking" ? bookingSiteFromPath(String(body.path ?? "")) : rawSite;

    const aiName = classifyReferral(body.referrer, body.utm_source);
    if (!aiName) return NextResponse.json({ ok: true, ai: false }, { headers: CORS });

    const supabase = createAdminClient();
    await supabase.from("ai_access_events").insert({
      ai_name: aiName,
      kind: "referral",
      site,
      path: String(body.path ?? "").slice(0, 300) || null,
      detail: String(body.utm_source || body.referrer || "").slice(0, 300) || null,
    });
    return NextResponse.json({ ok: true, ai: true }, { headers: CORS });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400, headers: CORS });
  }
}
