/**
 * 결제 화면 입력값(이름·전화·이메일) 임시 보관.
 * 결제 실패/취소/뒤로가기로 화면이 다시 열려도 입력한 인적사항이 남도록 한다.
 *
 * - sessionStorage: 탭을 닫으면 사라져 개인정보가 기기에 오래 남지 않는다.
 * - 개인정보 수집·이용 동의 체크는 저장하지 않는다(다시 직접 확인하도록).
 * - 결제가 완료되면 clearCheckoutDraft()로 지운다.
 * - 저장소 접근이 막힌 환경(시크릿 모드 등)에서는 조용히 무시한다.
 */
export type CheckoutDraft = { name: string; phone: string; email: string };

const keyOf = (lang: string) => `pdm_checkout_draft_v1_${lang}`;

export function loadCheckoutDraft(lang: string): CheckoutDraft | null {
  try {
    const raw = sessionStorage.getItem(keyOf(lang));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<CheckoutDraft>;
    return {
      name: typeof v.name === "string" ? v.name : "",
      phone: typeof v.phone === "string" ? v.phone : "",
      email: typeof v.email === "string" ? v.email : "",
    };
  } catch {
    return null;
  }
}

export function saveCheckoutDraft(lang: string, draft: CheckoutDraft): void {
  try {
    if (!draft.name && !draft.phone && !draft.email) {
      sessionStorage.removeItem(keyOf(lang));
      return;
    }
    sessionStorage.setItem(keyOf(lang), JSON.stringify(draft));
  } catch {
    // 저장 불가 환경 — 무시
  }
}

export function clearCheckoutDraft(lang: string): void {
  try {
    sessionStorage.removeItem(keyOf(lang));
  } catch {
    // 무시
  }
}
