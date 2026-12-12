import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/business";

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "/",
    "/consult",
    "/terms",
    "/privacy",
    "/refund",
    // 외국어 화면(영어·중국어·러시아어)도 검색·AI가 찾을 수 있게 포함한다.
    ...["/en", "/zh", "/ru"].flatMap((lang) => [lang, `${lang}/consult`, `${lang}/terms`, `${lang}/privacy`, `${lang}/refund`]),
  ];
  return paths.map((path) => ({ url: new URL(path, SITE_URL).href }));
}
