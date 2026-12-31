"use client";

import { useEffect } from "react";
import { rememberBookingSource } from "@/lib/funnel/booking-source";

/**
 * AI 답변의 링크를 눌러 들어온 방문을 서버에 알린다. (referrer / utm_source가 있을 때만)
 * 같은 탭에서 같은 페이지는 한 번만 보낸다. 실패해도 화면에는 영향이 없다.
 */
export function AiReferralTracker() {
  useEffect(() => {
    try {
      rememberBookingSource();
      const params = new URLSearchParams(location.search);
      const utm = params.get("utm_source") || "";
      const referrer = document.referrer || "";
      if (!utm && !referrer) return;
      // 같은 사이트 안에서 이동한 경우는 제외
      if (!utm && referrer.startsWith(location.origin)) return;

      const key = `pdmpsAiSeen:${location.pathname}`;
      if (sessionStorage.getItem(key) === "1") return;
      sessionStorage.setItem(key, "1");

      void fetch("/api/track-ai", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site: "booking", path: location.pathname, referrer, utm_source: utm }),
      });
    } catch {
      // 추적 실패는 무시
    }
  }, []);
  return null;
}
