import ForeignPaymentHelp from "../ForeignPaymentHelp";
import Link from "next/link";
import { foreignText, isForeign, localePath, FOREIGN_HELP_EMAIL, type Lang } from "@/lib/i18n/patient";

const MESSAGE_BY_CODE: Record<string, string> = {
  PAY_PROCESS_CANCELED: "결제를 취소하셨습니다.",
  PAY_PROCESS_ABORTED: "결제 진행 중 문제가 발생했습니다.",
  REJECT_CARD_COMPANY: "카드사에서 결제를 거절했습니다.",
};

export default async function FailContent({
  searchParams,
  lang = "ko",
}: {
  searchParams: Promise<{ code?: string; message?: string; orderId?: string }>;
  lang?: Lang;
}) {
  const intl = isForeign(lang);
  const E = foreignText(lang).fail;
  const { code, message } = await searchParams;

  // A fail URL is not verified PG evidence. Rendering it must not mutate an order.

  const enByCode: Record<string, string> = {
    PAY_PROCESS_CANCELED: E.cancelled,
    PAY_PROCESS_ABORTED: E.aborted,
    REJECT_CARD_COMPANY: E.rejected,
  };
  const shown = intl
    ? (code && Object.hasOwn(enByCode, code) ? enByCode[code] : E.lead)
    : (code && MESSAGE_BY_CODE[code]) || message || "결제가 완료되지 않았습니다.";

  return (
    <div className="flex-1 bg-[var(--page-bg)] text-[var(--ink)]">
      <div className="flex justify-center px-5 py-14">
        <div className="w-full max-w-[440px] rounded-[18px] border border-[var(--line)] bg-[var(--card-bg)] p-8 text-center shadow-[0_24px_60px_-32px_rgba(42,31,34,0.35)]">
          <div className="mx-auto mb-4 flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[var(--danger-soft)] text-[1.4rem] text-[var(--danger)]">
            ✕
          </div>
          <h1 className="mb-2 font-[family-name:var(--font-display)] text-[1.3rem] font-bold">{intl ? E.title : "예약이 완료되지 않았습니다"}</h1>
          <p className="mb-6 text-[0.86rem] leading-[1.6] text-[var(--ink-soft)]">{shown}</p>
          {intl ? <ForeignPaymentHelp lang={lang} retry /> : (
            <>
              <p className="mb-6 text-[0.76rem] text-[var(--ink-soft)]">
                {"이 화면만으로 결제·예약 취소 여부를 확인할 수 없습니다. 승인 또는 출금 내역이 있으면 다시 결제하지 말고 병원에 문의해주세요."}
              </p>
              <p className="mb-6 rounded-[10px] bg-[var(--accent-soft)] px-3.5 py-3 text-left text-[0.84rem] leading-[1.6] text-[var(--ink)]">
                {"결제가 계속 되지 않으면 성함, 연락처, 희망 일시를 이메일로 보내주세요. 예약을 도와드릴게요."}{" "}
                <a href={`mailto:${FOREIGN_HELP_EMAIL}`} className="font-bold text-[var(--accent-ink)] underline underline-offset-2">
                  {FOREIGN_HELP_EMAIL}
                </a>
              </p>
              <Link
                href={localePath(lang, "/consult/schedule")}
                className="inline-block rounded-[10px] bg-[var(--accent)] px-6 py-3 text-[0.88rem] font-bold text-white"
              >
                다시 예약하기
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
