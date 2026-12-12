import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/business";

// 검색엔진과 AI 서비스(ChatGPT·Claude·Perplexity 등)가 상담 안내 페이지를 읽을 수 있게 열어 두되,
// 관리자·로그인·결제 단계 같은 개인/내부 화면은 막는다.
const AI_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "meta-externalagent",
];

const DISALLOW = [
  "/admin",
  "/api/",
  "/auth/",
  "/login",
  "/reset-password",
  "/consult/checkout",
  "/en/consult/checkout",
  "/zh/consult/checkout",
  "/ru/consult/checkout",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: DISALLOW },
      { userAgent: AI_BOTS, allow: "/", disallow: DISALLOW },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
