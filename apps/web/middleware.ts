import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { AI_BOT_QUICK_TEST, bookingSiteFromPath, classifyBot } from "@/lib/ai-traffic/classify";

/** AI 크롤러·검색엔진 봇(구글·네이버·빙)이 페이지를 읽어 가면 기록한다(응답을 늦추지 않도록 waitUntil로 뒤에서 처리). */
function logAiCrawler(request: NextRequest, event: NextFetchEvent) {
  const ua = request.headers.get("user-agent");
  if (!ua || !AI_BOT_QUICK_TEST.test(ua)) return;
  const bot = classifyBot(ua);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!bot || !url || !key) return;

  event.waitUntil(
    fetch(`${url}/rest/v1/ai_access_events`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        ai_name: bot.name,
        kind: bot.kind,
        site: bookingSiteFromPath(request.nextUrl.pathname),
        path: request.nextUrl.pathname.slice(0, 300),
        detail: ua.slice(0, 200),
      }),
    }).catch(() => {}),
  );
}

export async function middleware(request: NextRequest, event: NextFetchEvent) {
  if (request.nextUrl.pathname.startsWith("/admin")) {
    return await updateSession(request);
  }
  logAiCrawler(request, event);
  return NextResponse.next();
}

export const config = {
  // 관리자 화면(세션 검사) + 일반 페이지(AI 크롤러 기록). 정적 파일·API는 제외.
  matcher: ["/admin/:path*", "/((?!_next/|api/|.*\\..*).*)"],
};
