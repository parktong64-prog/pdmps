export type FunnelLang = "all" | "ko" | "en" | "zh" | "ru";

export const FUNNEL_LANGS: FunnelLang[] = ["all", "ko", "en", "zh", "ru"];

export const FUNNEL_LANG_LABEL: Record<FunnelLang, string> = {
  all: "전체",
  ko: "한국어",
  en: "영어",
  zh: "중국어",
  ru: "러시아어",
};
