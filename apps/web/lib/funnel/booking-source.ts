import { classifyReferral } from "@/lib/ai-traffic/classify";

// Only these codes may cross the booking API. Never persist free-form campaign values or URLs.
export const channels = {
  clinic: "병원 홈페이지", naver: "네이버", naver_blog: "네이버 블로그",
  naver_cafe: "네이버 카페", naver_place: "네이버 지도·플레이스", google: "구글",
  daum: "다음", youtube: "유튜브", kakao: "카카오톡·카카오", instagram: "인스타그램",
  facebook: "페이스북", tiktok: "틱톡", bing: "빙", baidu: "바이두", yandex: "얀덱스",
  chatgpt: "ChatGPT", gemini: "Gemini", claude: "Claude", perplexity: "Perplexity",
  other_ai: "기타 AI", external: "기타 외부 링크", unknown: "직접 접속·출처 미상",
} as const;

export type BookingSource = keyof typeof channels;

export function isBookingSource(value: unknown): value is BookingSource {
  return typeof value === "string" && Object.hasOwn(channels, value);
}

const domains: [BookingSource, string[]][] = [
  ["clinic", ["parkdongman.com", "pdmzh.imweb.me", "pdmru.imweb.me"]],
  ["naver_blog", ["blog.naver.com", "naver.blog"]],
  ["naver_cafe", ["cafe.naver.com"]],
  ["naver_place", ["place.naver.com", "map.naver.com"]],
  ["naver", ["naver.com", "naver.me", "naver.net"]],
  ["youtube", ["youtube.com", "youtu.be"]],
  ["google", ["google.co.kr", "google.com", "google.co.jp", "google.ru", "google.com.hk"]],
  ["daum", ["daum.net"]], ["kakao", ["kakao.com", "kakao.co.kr", "kakao.link"]],
  ["instagram", ["instagram.com", "instagr.am"]], ["facebook", ["facebook.com", "fb.com", "fb.me"]],
  ["tiktok", ["tiktok.com"]], ["bing", ["bing.com"]], ["baidu", ["baidu.com"]],
  ["yandex", ["yandex.ru", "yandex.com"]],
];
const aliases = new Map<string, BookingSource>([
  ["homepage", "clinic"], ["website", "clinic"], ["홈페이지", "clinic"],
  ["naverblog", "naver_blog"], ["navercafe", "naver_cafe"], ["naverplace", "naver_place"],
  ["naver_search", "naver"], ["네이버", "naver"], ["google_ads", "google"], ["구글", "google"],
  ["yt", "youtube"], ["유튜브", "youtube"], ["ig", "instagram"], ["insta", "instagram"],
  ["인스타그램", "instagram"], ["fb", "facebook"], ["kakaotalk", "kakao"], ["카카오톡", "kakao"],
]);
const matches = (host: string, domain: string) => host === domain || host.endsWith("." + domain);

function identify(host: string): BookingSource | undefined {
  const ai = classifyReferral("https://" + host);
  if (ai) {
    const key = ai.toLowerCase();
    return isBookingSource(key) ? key : "other_ai";
  }
  return domains.find(([, hosts]) => hosts.some(domain => matches(host, domain)))?.[0];
}

// A tagged link takes priority over a redirect. Internal navigation and payment returns
// must not replace the original channel with the booking site or the payment provider.
export function detectBookingSource(url: URL, referrer: string): BookingSource | undefined {
  const tag = url.searchParams.get("utm_source")?.trim().toLowerCase().replace(/[- ]/g, "_");
  if (tag) {
    if (isBookingSource(tag)) return tag;
    const code = aliases.get(tag) ?? (/^[a-z0-9.-]+$/.test(tag) ? identify(tag) : undefined);
    if (code) return code;
  }
  if (url.searchParams.has("gclid")) return "google";
  if (url.searchParams.has("n_media") && url.searchParams.has("n_ad")) return "naver";
  let ref: URL;
  try { ref = new URL(referrer); } catch { return tag ? "external" : undefined; }
  if (ref.hostname === url.hostname || ["booking.parkdongman.com", "tosspayments.com", "toss.im", "paypal.com"]
    .some(domain => matches(ref.hostname, domain))) return;
  if (!["https:", "http:"].includes(ref.protocol)) return;
  return identify(ref.hostname) ?? "external";
}

const storageKey = "pdmBookingChannel";
let currentSource: BookingSource | undefined;

export function rememberBookingSource() {
  if (/^\/(admin|login)(\/|$)|\/checkout\/(success|fail)(\/|$)/.test(location.pathname)) return;
  const source = detectBookingSource(new URL(location.href), document.referrer);
  if (!source) return;
  currentSource = source;
  try { sessionStorage.setItem(storageKey, source); } catch { /* keep in memory */ }
}

export function readBookingSource(): BookingSource {
  if (currentSource) return currentSource;
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (isBookingSource(stored)) return stored;
  } catch { /* storage disabled */ }
  return "unknown";
}

export function clearBookingSource() {
  currentSource = undefined;
  try { sessionStorage.removeItem(storageKey); } catch { /* storage disabled */ }
}
