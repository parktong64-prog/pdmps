import { useEffect, useRef, useState } from "react";
import { domesticCards, isDomesticCard, type DomesticCard } from "@/lib/payments/domestic-cards";

const terms = [
  ["전자금융거래 이용약관", "https://pages.tosspayments.com/terms/user"],
  ["개인(신용)정보 수집·이용", "https://pages.tosspayments.com/terms/privacy/consent1"],
  ["개인(신용)정보 제3자 제공", "https://pages.tosspayments.com/terms/privacy/consent2"],
] as const;

export default function DirectCard({ feeLabel, disabled, opening, onPay }: {
  feeLabel: string;
  disabled: boolean;
  opening: boolean;
  onPay: (card: DomesticCard) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [issuer, setIssuer] = useState("");
  const [agreed, setAgreed] = useState(() => terms.map(() => false));
  const allAgreed = agreed.every(Boolean);
  const section = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (expanded) section.current?.scrollIntoView({ block: "nearest" });
  }, [expanded]);

  return (
    <div ref={section} className="mt-3 scroll-my-3 rounded-[11px] border border-[var(--accent)]">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="direct-card"
        disabled={disabled}
        onClick={() => setExpanded(!expanded)}
        className="flex min-h-16 w-full items-center justify-center gap-2 rounded-[11px] px-3 py-3 text-[1.15rem] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent-soft)] disabled:opacity-60"
      >
        일반 카드결제
        <svg aria-hidden="true" className={expanded ? "rotate-180" : ""} width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path d="m4 7 5 5 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div hidden={!expanded} id="direct-card" className="border-t border-[var(--line)] p-3 sm:p-4">
        <label htmlFor="card-issuer" className="font-bold">카드사 선택</label>
        <select
          id="card-issuer"
          value={issuer}
          disabled={disabled}
          onChange={e => setIssuer(e.target.value)}
          className="mt-2 min-h-12 w-full rounded-lg border border-[var(--line)] bg-[var(--card-bg)] px-2 text-base"
        >
          <option value="">카드사를 선택해주세요</option>
          {Object.entries(domesticCards).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
        <p className="mt-2 text-sm leading-5 break-keep text-[var(--ink-soft)]">
          선택한 카드사 인증창으로 바로 이동합니다. 목록에 없는 카드는 위의 토스 결제창에서 확인해주세요.
        </p>
        <fieldset disabled={disabled} className="my-3 min-w-0">
          <legend className="sr-only">토스페이먼츠 필수 약관</legend>
          <label className="flex min-h-12 items-center gap-2 border-b border-[var(--line)] text-[0.93rem] font-bold break-keep">
            <input type="checkbox" autoComplete="off" checked={allAgreed}
              onChange={e => setAgreed(terms.map(() => e.target.checked))}
              className="size-5 shrink-0 accent-[var(--accent)]" />
            토스페이먼츠 필수 약관 전체 동의
          </label>
          {terms.map(([title, href], index) => (
            <div key={href} className="flex items-center justify-between gap-1 text-sm">
              <label className="flex min-h-11 grow items-center gap-2 break-keep">
                <input type="checkbox" autoComplete="off" checked={agreed[index]} required
                  onChange={e => setAgreed(agreed.map((value, i) => i === index ? e.target.checked : value))}
                  className="size-5 shrink-0 accent-[var(--accent)]" />
                {title}
              </label>
              <a href={href} target="_blank" rel="noopener noreferrer" aria-label={title + " 보기 (새 창)"}
                className="shrink-0 py-3 text-[var(--accent-ink)] underline underline-offset-2">보기</a>
            </div>
          ))}
        </fieldset>
        <button
          type="button"
          disabled={disabled || !isDomesticCard(issuer) || !allAgreed}
          onClick={() => {
            if (!disabled && expanded && isDomesticCard(issuer) && allAgreed) onPay(issuer);
          }}
          className="min-h-14 w-full rounded-[10px] bg-[var(--accent)] px-2 text-lg font-bold text-white disabled:opacity-50"
        >
          {opening ? "카드사 연결 중…" : feeLabel + " 일시불 결제"}
        </button>
      </div>
    </div>
  );
}
