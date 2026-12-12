/**
 * AI(챗봇·AI 검색)를 통한 접근을 식별한다.
 *  - 유입(referral): 사람이 AI 답변 속 링크를 눌러 들어온 방문. referrer 호스트나 utm_source로 판별.
 *  - 크롤러(crawler): AI 회사의 봇이 페이지를 읽어 간 요청. User-Agent로 판별.
 * 서버(미들웨어·API)와 브라우저 어디서든 쓸 수 있도록 의존성 없이 순수 함수로 둔다.
 */

export type AiKind = "referral" | "crawler";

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

/** 미들웨어에서 모든 요청마다 돌려도 가벼운 1차 필터. */
export const AI_BOT_QUICK_TEST =
  /GPTBot|ChatGPT|OAI-Search|Claude|anthropic|Perplexity|Gemini|CloudVertex|meta-external|Mistral|YouBot|Clova|NaverBot-AI|Bytespider|Amazonbot|Applebot|CCBot|cohere|Diffbot/i;

export const AI_SITES = ["booking", "homepage-ko", "homepage-en", "homepage-zh", "homepage-ru"] as const;
export type AiSite = (typeof AI_SITES)[number];

export const AI_SITE_LABEL: Record<string, string> = {
  booking: "상담예약 페이지",
  "homepage-ko": "홈페이지(한국어)",
  "homepage-en": "홈페이지(영어)",
  "homepage-zh": "홈페이지(중국어)",
  "homepage-ru": "홈페이지(러시아어)",
};
