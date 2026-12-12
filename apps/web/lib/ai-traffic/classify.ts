/**
 * AI(챗봇·AI 검색)를 통한 접근을 식별한다.
 *  - 유입(referral): 사람이 AI 답변 속 링크를 눌러 들어온 방문. referrer 호스트나 utm_source로 판별.
 *  - 크롤러(crawler): AI 회사의 봇이 페이지를 읽어 간 요청. User-Agent로 판별.
 * 서버(미들웨어·API)와 브라우저 어디서든 쓸 수 있도록 의존성 없이 순수 함수로 둔다.
 */

// search = 검색엔진(구글·네이버·빙) 봇. AI 봇(crawler)과 같은 방식으로 기록하되 따로 센다.
export type AiKind = "referral" | "crawler" | "search";

type AiRule = { name: string; hosts?: string[]; utm?: string[]; bots?: RegExp };

// name은 관리자 화면에 그대로 표시된다.
const AI_RULES: AiRule[] = [
  {
    name: "ChatGPT",
    hosts: ["chatgpt.com", "chat.openai.com", "openai.com"],
    utm: ["chatgpt.com", "chatgpt"],
    bots: /ChatGPT-User|GPTBot|OAI-SearchBot/i,
  },
  {
    name: "Claude",
    hosts: ["claude.ai"],
    utm: ["claude.ai", "claude"],
    bots: /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai/i,
  },
  {
    name: "Perplexity",
    hosts: ["perplexity.ai"],
    utm: ["perplexity.ai", "perplexity"],
    bots: /PerplexityBot|Perplexity-User/i,
  },
  {
    name: "Gemini",
    hosts: ["gemini.google.com", "bard.google.com", "aistudio.google.com"],
    utm: ["gemini", "gemini.google.com"],
    bots: /Google-CloudVertexBot|Gemini-Deep-Research/i,
  },
  {
    name: "Copilot",
    hosts: ["copilot.microsoft.com", "copilot.cloud.microsoft"],
    utm: ["copilot", "copilot.microsoft.com"],
  },
  { name: "Grok", hosts: ["grok.com", "x.ai"], utm: ["grok"] },
  { name: "DeepSeek", hosts: ["chat.deepseek.com", "deepseek.com"], utm: ["deepseek"] },
  { name: "Meta AI", hosts: ["meta.ai"], bots: /meta-externalagent|meta-externalfetcher/i },
  { name: "Mistral", hosts: ["chat.mistral.ai"], bots: /MistralAI-User/i },
  { name: "You.com", hosts: ["you.com"], bots: /YouBot/i },
  { name: "Phind", hosts: ["phind.com"] },
  { name: "뤼튼(Wrtn)", hosts: ["wrtn.ai"], utm: ["wrtn"] },
  { name: "네이버 클로바X/큐", hosts: ["clova-x.naver.com", "cue.search.naver.com"], bots: /Clova|NaverBot-AI/i },
  { name: "Bytespider(ByteDance)", bots: /Bytespider/i },
  { name: "Amazon", bots: /Amazonbot/i },
  { name: "Applebot", bots: /Applebot/i },
  { name: "Common Crawl", bots: /CCBot/i },
  { name: "Cohere", bots: /cohere-ai/i },
  { name: "Diffbot", bots: /Diffbot/i },
];

function hostMatches(host: string, target: string) {
  return host === target || host.endsWith(`.${target}`);
}

/** referrer URL 또는 utm_source로 AI 유입인지 판별. 해당 없으면 null. */
export function classifyReferral(referrer?: string | null, utmSource?: string | null): string | null {
  const utm = (utmSource ?? "").trim().toLowerCase();
  if (utm) {
    for (const r of AI_RULES) if (r.utm?.includes(utm)) return r.name;
  }
  if (referrer) {
    let host = "";
    try {
      host = new URL(referrer).hostname.toLowerCase();
    } catch {
      return null;
    }
    for (const r of AI_RULES) {
      if (r.hosts?.some((h) => hostMatches(host, h))) return r.name;
    }
  }
  return null;
}

/** User-Agent로 AI 크롤러인지 판별. 해당 없으면 null. */
export function classifyCrawler(userAgent?: string | null): string | null {
  if (!userAgent) return null;
  for (const r of AI_RULES) if (r.bots?.test(userAgent)) return r.name;
  return null;
}

const SEARCH_RULES: { name: string; bots: RegExp }[] = [
  { name: "구글 검색", bots: /Googlebot|Google-InspectionTool|Storebot-Google/i },
  { name: "네이버 검색", bots: /Yeti|NaverBot/i },
  { name: "빙 검색", bots: /bingbot|BingPreview|msnbot/i },
];

/** User-Agent로 검색엔진 봇 이름을 돌려준다. 아니면 null. (AI 봇은 classifyCrawler가 먼저 걸러낸다) */
export function classifySearchCrawler(userAgent?: string | null): string | null {
  if (!userAgent) return null;
  for (const r of SEARCH_RULES) if (r.bots.test(userAgent)) return r.name;
  return null;
}

/** 봇 요청을 분류한다: AI 봇이면 crawler, 검색엔진 봇이면 search. 둘 다 아니면 null. */
export function classifyBot(userAgent?: string | null): { name: string; kind: "crawler" | "search" } | null {
  const ai = classifyCrawler(userAgent);
  if (ai) return { name: ai, kind: "crawler" };
  const search = classifySearchCrawler(userAgent);
  return search ? { name: search, kind: "search" } : null;
}

/** 미들웨어에서 모든 요청마다 돌려도 가벼운 1차 필터. */
export const AI_BOT_QUICK_TEST =
  /GPTBot|ChatGPT|OAI-Search|Claude|anthropic|Perplexity|Gemini|CloudVertex|meta-external|Mistral|YouBot|Clova|NaverBot-AI|Bytespider|Amazonbot|Applebot|CCBot|cohere|Diffbot|Googlebot|Google-Inspection|Storebot|Yeti|NaverBot|bingbot|BingPreview|msnbot/i;

export const AI_SITES = [
  "booking",
  "booking-en",
  "booking-zh",
  "booking-ru",
  "homepage-ko",
  "homepage-en",
  "homepage-zh",
  "homepage-ru",
] as const;
export type AiSite = (typeof AI_SITES)[number];

export const AI_SITE_LABEL: Record<string, string> = {
  booking: "상담예약(한국어)",
  "booking-en": "상담예약(영어)",
  "booking-zh": "상담예약(중국어)",
  "booking-ru": "상담예약(러시아어)",
  "homepage-ko": "홈페이지(한국어)",
  "homepage-en": "홈페이지(영어)",
  "homepage-zh": "홈페이지(중국어)",
  "homepage-ru": "홈페이지(러시아어)",
};

/** 상담예약 사이트의 경로(/en, /zh, /ru 로 시작하면 해당 언어)로 대상 사이트 코드를 정한다. */
export function bookingSiteFromPath(path: string): string {
  const m = /^\/(en|zh|ru)(\/|$)/.exec(path);
  return m ? `booking-${m[1]}` : "booking";
}
