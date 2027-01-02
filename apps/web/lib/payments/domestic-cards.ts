// Only offer issuers cleared for this store. The original payment window manages its own list.
export const domesticCards = {
  KOOKMIN: "KB국민카드",
  NONGHYEOP: "NH농협카드",
  BC: "BC카드",
  SAMSUNG: "삼성카드",
  SHINHAN: "신한카드",
  WOORI: "우리카드",
  HANA: "하나카드",
} as const;

export type DomesticCard = keyof typeof domesticCards;

export function isDomesticCard(value: unknown): value is DomesticCard {
  return typeof value === "string" && Object.hasOwn(domesticCards, value);
}
