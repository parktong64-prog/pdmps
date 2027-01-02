"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import DirectCard from "./DirectCard";
import { isDomesticCard, type DomesticCard } from "@/lib/payments/domestic-cards";
import ForeignPaymentHelp from "./ForeignPaymentHelp";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loadTossPayments } from "@tosspayments/payment-sdk";
import { loadCheckoutDraft, saveCheckoutDraft } from "@/lib/checkout/draft";
import { readBookingSource } from "@/lib/funnel/booking-source";
import { foreignText, isForeign, localePath, foreignDepositLabel, foreignDepositUsd, FOREIGN_HELP_EMAIL, type Lang } from "@/lib/i18n/patient";

type FieldErrors = { name?: string; email?: string; phone?: string; consent?: string };
class CheckoutError extends Error {}

type Step = "form" | "payment";

function formatPhone(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length > 7) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (digits.length > 3) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  return digits;
}

/** 영어 결제 오류 아래에 문의 이메일을 안내한다. */
function PayHelp({ text }: { text: string }) {
  return (
    <div className="mt-2 text-[var(--ink)]">
      {text}{" "}
      <a href={`mailto:${FOREIGN_HELP_EMAIL}`} className="font-bold underline underline-offset-2">
        {FOREIGN_HELP_EMAIL}
      </a>
    </div>
  );
}

function CheckoutForm({ lang, fee }: { lang: Lang; fee: number }) {
  const feeLabel = fee.toLocaleString("ko-KR") + "원";
  const intl = isForeign(lang);
  const T = foreignText(lang);
  const E = T.checkout;
  const searchParams = useSearchParams();
  const scheduleLabel = searchParams.get("when") || [searchParams.get("date"),searchParams.get("time")].filter(Boolean).join(" ");
  const date = searchParams.get("date");
  const time = searchParams.get("time");

  const [step, setStep] = useState<Step>("form");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [noticeConfirmed, setNoticeConfirmed] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [payingVia, setPayingVia] = useState<"default" | "direct" | null>(null);
  const paying = payingVia !== null;
  const paymentLock = useRef(false);
  const [draftLoaded, setDraftLoaded] = useState(false);

  // 결제 실패·취소·뒤로가기로 이 화면이 다시 열리면 직전에 입력한 인적사항을 복원한다.
  // sessionStorage는 SSR에서 접근할 수 없어 마운트 후에만 읽는다. (동의 체크는 복원하지 않는다)
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    const draft = loadCheckoutDraft(lang);
    if (draft) {
      setName(draft.name);
      setPhone(isForeign(lang) ? draft.phone : formatPhone(draft.phone));
      setEmail(draft.email);
    }
    setDraftLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [lang]);

  // 입력할 때마다 보관한다. 복원이 끝나기 전에는 저장하지 않아 빈 값으로 덮어쓰지 않는다.
  useEffect(() => {
    if (!draftLoaded) return;
    saveCheckoutDraft(lang, { name, phone, email });
  }, [draftLoaded, lang, name, phone, email]);

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!name.trim()) next.name = intl ? E.errName : "이름을 입력해주세요.";
    if (intl) {
      if (email.trim().length > 100 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email.trim())) next.email = E.errEmail;
      // 해외 번호: 국가번호 포함 숫자 8~15자리 (+, 공백, 하이픈, 괄호 허용)
      const digits = phone.replace(/\D/g, "");
      if (!/^\+?[\d\s\-()]{7,20}$/.test(phone.trim()) || digits.length < 8 || digits.length > 15) {
        next.phone = E.errPhone;
      }
    } else if (!/^01[016789]-\d{3,4}-\d{4}$/.test(phone.trim())) {
      next.phone = "010-1234-5678 형식으로 입력해주세요.";
    }
    if (!consent) next.consent = intl ? E.errConsent : "개인정보 수집·이용에 동의해주세요.";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;
    setNoticeConfirmed(false);
    setStep("payment");
  }

  async function handlePay(card?: DomesticCard) {
    if (!noticeConfirmed || paying || paymentLock.current) return;
    if (card !== undefined && (intl || !isDomesticCard(card))) return;
    paymentLock.current = true;
    setPayingVia(card ? "direct" : "default");
    setSubmitError(null);
    try {
      // Validate/load the payment client before creating a hold.
      const clientKey = process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY?.trim();
      if (!clientKey) throw new CheckoutError(intl ? E.errPayConfig : "결제 설정이 올바르지 않습니다.");
      const tossPayments = await loadTossPayments(clientKey);
      // 1) 슬롯을 잠깐 선점(pending_payment)하고 주문 정보를 받는다
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(), phone: phone.trim(), email: email.trim(), date, time, lang,
          noticeConfirmed,
          ...(card ? { directCard: card, paymentTermsAgreed: true } : {}),
          ...(intl ? { contactConsent: consent } : {}),
          bookingSource: readBookingSource(),
          displayedAmount: intl ? foreignDepositUsd(lang) : fee,
          displayedCurrency: intl ? "USD" : "KRW",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new CheckoutError(data?.error || (intl ? E.errBooking : "예약 처리 중 문제가 발생했습니다."));

      if (data.amount !== (intl ? foreignDepositUsd(lang) : fee) || data.currency !== (intl ? "USD" : "KRW")) {
        throw new CheckoutError(intl ? E.priceChanged : "상담비가 변경되었습니다. 새로고침한 뒤 다시 확인해주세요.");
      }

      // 2) 통합창과 카드사 자체창은 동일한 주문, 승인 및 실패 처리를 사용한다.
      const origin = window.location.origin;
      if (intl) {
        // 해외 환자: 달러(USD) 상담비를 토스페이먼츠 해외간편결제(PayPal)로 결제한다.
        await tossPayments.requestPayment("해외간편결제", {
          provider: "PAYPAL",
          currency: "USD",
          country: "KR",
          amount: data.amount,
          orderId: data.orderId,
          orderName: data.orderName,
          customerName: data.customerName,
          successUrl: `${origin}${localePath(lang, "/consult/checkout/success")}`,
          failUrl: `${origin}${localePath(lang, "/consult/checkout/fail")}`,
        } as unknown as Parameters<typeof tossPayments.requestPayment>[1]);
      } else {
        await tossPayments.requestPayment("카드", {
          ...(card ? { flowMode: "DIRECT" as const, cardCompany: card, cardInstallmentPlan: 0 } : {}),
          amount: data.amount,
          orderId: data.orderId,
          orderName: data.orderName,
          customerName: data.customerName,
          successUrl: `${origin}/consult/checkout/success`,
          failUrl: `${origin}/consult/checkout/fail`,
        });
      }
      // requestPayment는 성공 시 브라우저를 successUrl로 이동시키므로 이 아래는 보통 실행되지 않음
    } catch (err) {
      setSubmitError(
        err instanceof CheckoutError || (!intl && err instanceof Error)
          ? err.message
          : intl
            ? E.errPayGeneric
            : "결제 진행 중 문제가 발생했습니다. 잠시 후 다시 시도해주세요.",
      );
      paymentLock.current = false;
      setPayingVia(null);
    }
  }

  if (intl && (!date || !time)) {
    return <div className="mx-auto max-w-[440px] px-5 py-12 text-center">
      <p className="mb-4">{E.missingSchedule}</p>
      <Link href={localePath(lang, "/consult/schedule")} className="font-bold text-[var(--accent-ink)] underline">{T.schedule.title}</Link>
    </div>;
  }

  return (
    <div className="flex-1 bg-[var(--page-bg)] text-[var(--ink)]">
      <div className="flex justify-center px-5 pt-3 pb-14">
        <div className={`w-full max-w-[440px] rounded-[18px] border border-[var(--line)] bg-[var(--card-bg)] shadow-[0_24px_60px_-32px_rgba(42,31,34,0.35)] ${step === "payment" ? "p-4 sm:p-8" : "p-8"}`}>
          {step === "form" && (
            <>
              <div className={`mb-2.5 font-bold text-[var(--accent-ink)] uppercase ${intl ? "whitespace-nowrap text-[0.68rem] tracking-[0.05em]" : "text-xs tracking-[0.14em]"}`}>
                {intl ? T.site.eyebrow : "Face Lift 전문 · 박동만 원장"}
              </div>
              <h1 className="mb-2 font-[family-name:var(--font-display)] text-[1.5rem] font-bold">
                {intl ? E.formTitle : "예약자 정보를 입력해주세요"}
              </h1>
              <p className="mb-7 text-[0.86rem] leading-[1.6] text-[var(--ink-soft)]">
                {intl ? E.formLead : "상담비 결제를 진행하기 위해 예약자 정보를 확인합니다."}
              </p>

              <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="f-name" className="text-[0.96rem] font-bold">
                    {intl ? E.name : "이름"}<span className="ml-0.5 text-[var(--accent)]">*</span>
                  </label>
                  <input
                    id="f-name"
                    type="text"
                    placeholder={intl ? E.namePh : "홍길동"}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    aria-invalid={!!errors.name}
                    className={`rounded-[9px] border px-[13px] py-[11px] text-[1.1rem] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_4px_var(--focus-ring)] ${
                      errors.name ? "border-[var(--danger)]" : "border-[var(--line)]"
                    }`}
                  />
                  <div className="flex items-center gap-1.5 text-[0.74rem] text-[var(--danger)] empty:hidden">
                    {errors.name}
                  </div>
                </div>

                {intl && (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="f-email" className="text-[0.96rem] font-bold">
                      {E.email}
                      <span className="ml-0.5 text-[var(--accent)]">*</span>
                    </label>
                    <input
                      id="f-email"
                      type="email"
                      placeholder={E.emailPh}
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={!!errors.email}
                      className={`rounded-[9px] border px-[13px] py-[11px] text-[1.1rem] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_4px_var(--focus-ring)] ${
                        errors.email ? "border-[var(--danger)]" : "border-[var(--line)]"
                      }`}
                    />
                    <div className="flex items-center gap-1.5 text-[0.74rem] text-[var(--danger)] empty:hidden">
                      {errors.email}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="f-phone" className="text-[0.96rem] font-bold">
                    {intl ? E.phone : "전화번호"}<span className="ml-0.5 text-[var(--accent)]">*</span>
                  </label>
                  <input
                    id="f-phone"
                    type="tel"
                    inputMode={intl ? "tel" : "numeric"}
                    placeholder={intl ? E.phonePh : "010-1234-5678"}
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(intl ? e.target.value : formatPhone(e.target.value))}
                    aria-invalid={!!errors.phone}
                    className={`rounded-[9px] border px-[13px] py-[11px] text-[1.1rem] outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_4px_var(--focus-ring)] ${
                      errors.phone ? "border-[var(--danger)]" : "border-[var(--line)]"
                    }`}
                  />
                  <div className="flex items-center gap-1.5 text-[0.74rem] text-[var(--danger)] empty:hidden">
                    {errors.phone}
                  </div>
                </div>

                <label className="flex items-start gap-3 pt-0.5 text-[0.92rem] leading-[1.55] font-semibold text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-[2px] h-6 w-6 flex-none accent-[var(--accent)]"
                  />
                  <span>
                    {intl ? (
                      <>
                        <b className="font-bold text-[var(--ink)]">{E.consentLead}</b> {E.consentRest}{" "}
                      </>
                    ) : (
                      <>
                        <b className="font-bold text-[var(--ink)]">개인정보 수집·이용에 동의합니다.</b> 입력하신
                        정보는 예약·결제 확인 및 안내 목적으로만 사용되며, 관련 법령에 따른 기간 동안 보관 후
                        파기됩니다.{" "}
                      </>
                    )}
                    <Link href={localePath(lang, "/privacy")} target="_blank" className="underline underline-offset-2">
                      {intl ? E.privacy : "개인정보처리방침"}
                    </Link>
                    {" · "}
                    <Link href={localePath(lang, "/terms")} target="_blank" className="underline underline-offset-2">
                      {intl ? E.terms : "이용약관"}
                    </Link>
                  </span>
                </label>
                {errors.consent && (
                  <div className="text-[0.86rem] font-semibold text-[var(--danger)]">{errors.consent}</div>
                )}

                {submitError && (
                  <div className="rounded-[10px] bg-[var(--danger-soft)] px-3 py-2.5 text-[0.78rem] leading-[1.55] text-[var(--danger)]">
                    {submitError}
                    {intl ? <ForeignPaymentHelp lang={lang} retry /> : <PayHelp text="결제가 계속 되지 않으면 성함, 연락처, 희망 일시를 이메일로 보내주세요. 예약을 도와드릴게요." />}
                  </div>
                )}

                <button
                  type="submit"
                  className="mt-1 rounded-[10px] bg-[var(--accent)] py-[16px] text-[1.1rem] font-bold text-white transition-[filter,transform] hover:brightness-[1.06] active:scale-[0.99]"
                >
                  {intl ? E.nextPay : "다음 · 상담비 확인"}
                </button>
              </form>
            </>
          )}

          {step === "payment" && (
            <>
              <button
                type="button"
                disabled={paying}
                onClick={() => setStep("form")}
                className="mb-4 text-[1rem] font-bold text-[var(--ink-soft)] underline underline-offset-2"
              >
                {intl ? E.backToEdit : "‹ 예약자 정보 다시 입력"}
              </button>
              <div className="mb-2.5 text-xs font-bold tracking-[0.14em] text-[var(--accent-ink)] uppercase">
                {intl ? E.payEyebrow : "비회원 카드결제"}
              </div>
              <h1 className="mb-2 whitespace-nowrap font-[family-name:var(--font-display)] text-[clamp(0.95rem,calc((100vw_-_110px)/14),1.5rem)] tracking-tight font-bold">
                {intl ? E.payTitle : "예약 내용을 확인해주세요"}
              </h1>
              <p className="mb-2.5 text-base leading-[1.5] font-semibold [overflow-wrap:anywhere] break-keep text-[var(--ink-soft)] sm:text-[1.24rem]">
                {intl ? E.payLead : "결제가 완료되면 예약이 바로 확정됩니다."}
              </p>

              <div className="rounded-xl border border-[var(--line)] p-4">
                <div className="flex justify-between gap-3 py-1.5 text-base text-[var(--ink-soft)] sm:text-[1.2rem]">
                  <span className="shrink-0">{intl ? E.rowProcedure : "서비스"}</span>
                  <b className="text-right font-semibold [overflow-wrap:anywhere] break-keep text-[var(--ink)]">{intl ? E.serviceName : "안면거상술 방문 상담"}</b>
                </div>
                <div className="flex justify-between gap-3 py-1.5 text-base text-[var(--ink-soft)] sm:text-[1.2rem]">
                  <span>{intl ? E.rowDoctor : "담당"}</span>
                  <b className="text-right font-semibold text-[var(--ink)]">{intl ? T.schedule.doctor : "박동만 원장"}</b>
                </div>
                <div className={`flex justify-between gap-2 py-1.5 ${intl ? "" : "whitespace-nowrap"} text-[clamp(0.9rem,calc((100vw_-_150px)/12),1.32rem)] text-[var(--ink-soft)]`}>
                  <span>{intl ? E.rowWhen : "일시"}</span>
                  <b className="text-right font-semibold text-[var(--ink)]">{scheduleLabel}</b>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between border-t border-dashed border-[var(--line)] pt-3">
                  <span className="text-[0.84rem] text-[var(--ink-soft)]">{intl ? E.rowDeposit : "상담비"}</span>
                  <span className="text-[1.2rem] font-bold">{intl ? foreignDepositLabel(lang, { usdSuffix: true }) : feeLabel}</span>
                </div>
                {intl && <p className="mt-2 text-xs leading-5 text-[var(--ink-soft)]">{E.feeDescription}</p>}
                <div className="mt-3 rounded-[9px] bg-[var(--danger-soft)] px-3 py-2.5 text-[0.74rem] leading-[1.55] text-[var(--danger)]">
                  {intl ? E.depositNote : "고객 사정으로 취소·변경·미방문 시 환불되지 않습니다. 병원 사정으로 상담 불가, 중복 결제, 결제 후 예약 미확정 시 전액 환불합니다."}{" "}
                  <Link href={localePath(lang, "/refund")} target="_blank" className="underline underline-offset-2">
                    {intl ? E.refundLink : "환불 규정 보기"}
                  </Link>
                </div>
              </div>

              <div className="mt-4 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] px-4 pt-4 pb-2">
                <p id="consultation-notice" className="text-base leading-relaxed font-bold [overflow-wrap:anywhere] break-keep text-[var(--danger)]">
                  {intl ? E.consultationNotice : "최근 3개월 이내에 수술 또는 시술을 받으신 경우 상담이 제한될 수 있습니다. 해당되거나 해당 여부가 불확실하면 결제하지 마시고 먼저 병원(02-512-9300)에 문의해 주세요."}
                </p>
                <label className="mt-2 flex min-h-12 cursor-pointer items-center gap-3 py-2 text-[0.96rem] leading-snug font-bold">
                  <input
                    type="checkbox"
                    required
                    autoComplete="off"
                    aria-describedby="consultation-notice"
                    checked={noticeConfirmed}
                    disabled={paying}
                    onChange={(e) => setNoticeConfirmed(e.target.checked)}
                    className="h-6 w-6 flex-none accent-[var(--accent)]"
                  />
                  <span className="[overflow-wrap:anywhere] break-keep">{intl ? E.confirmNotice : "[필수] 위 안내를 읽고 확인했습니다."}</span>
                </label>
              </div>

              {submitError && (
                <div role="alert" ref={node => { node?.scrollIntoView({ block: "nearest" }); }}
                  className="mt-3.5 rounded-[10px] bg-[var(--danger-soft)] px-3 py-2.5 text-[0.78rem] leading-[1.55] text-[var(--danger)]">
                  {submitError}
                  {intl ? <ForeignPaymentHelp lang={lang} retry /> : <PayHelp text="결제가 계속 되지 않으면 성함, 연락처, 희망 일시를 이메일로 보내주세요. 예약을 도와드릴게요." />}
                </div>
              )}

              <button
                type="button"
                disabled={!noticeConfirmed || paying}
                onClick={() => handlePay()}
                className="mt-[18px] block w-full rounded-[11px] bg-[var(--accent)] px-2 whitespace-nowrap py-[22px] text-center text-[clamp(1.1rem,calc((100vw_-_110px)/10.5),1.84rem)] font-bold leading-tight tracking-tight text-white transition-[filter,opacity] hover:brightness-[1.06] disabled:pointer-events-none disabled:opacity-60"
              >
                {payingVia === "default" ? (intl ? E.paying : "결제창 여는 중…") : intl ? E.payButton(foreignDepositUsd(lang)) : (
                  <>
                    {feeLabel} 카드결제
                    <span className="mt-1 block text-sm font-medium">토스 결제창</span>
                  </>
                )}
              </button>
              {!intl && (
                <DirectCard
                  key={String(noticeConfirmed)}
                  feeLabel={feeLabel}
                  disabled={!noticeConfirmed || paying}
                  opening={payingVia === "direct"}
                  onPay={handlePay}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CheckoutClient({ lang = "ko", fee = 50000 }: { lang?: Lang; fee?: number }) {
  return (
    <Suspense fallback={null}>
      <CheckoutForm lang={lang} fee={fee} />
    </Suspense>
  );
}
