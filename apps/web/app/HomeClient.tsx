"use client";

import Image from "next/image";
import Link from "next/link";
import { useFunnelTrack } from "@/lib/funnel/useFunnelTrack";
import { TEXT_KO, foreignText, isForeign, localePath, foreignDepositLabel, type Lang } from "@/lib/i18n/patient";

export default function HomeClient({
  depositKrw = 50000,
  lang = "ko",
}: {
  basePrice: number;
  depositKrw?: number;
  lang?: Lang;
}) {
  useFunnelTrack("home");
  const intl = isForeign(lang);
  const H = foreignText(lang).home;
  const t = intl
    ? {
        brand: TEXT_KO.brand,
        homeGuideTitle: H.guideTitle,
        homeProductName: H.productName,
        homeVat: "",
        homeForWhom: H.forWhom,
        homeCardTitle: H.cardTitle,
        homeCardBody: H.cardBody,
        homeDisclaimer: H.disclaimer,
        homeCta: H.cta,
      }
    : TEXT_KO;

  if (!intl) {
    return (
      <main className="mx-auto w-full max-w-[460px] flex-1 px-5 py-7 text-[var(--ink)] [word-break:keep-all]">
        <div className="mb-5 font-[family-name:var(--font-display)] text-lg font-bold text-[var(--brand-green)]">PDMPS</div>
        <article className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card-bg)]">
          <Image src="/consultation.svg" alt="진료실에서 원장과 마주 앉아 상담하는 모습" width={840} height={300} unoptimized className="w-full" />
          <div className="p-5">
            <h1 className="text-xl font-bold">안면거상술 방문 상담</h1>
            <p className="mt-2 text-sm leading-6 text-[var(--ink-soft)]">박동만 원장이 볼과 턱선, 목의 처짐 상태를 직접 확인하고 개선 방법을 안내합니다.</p>
            <dl className="my-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-y border-[var(--line)] py-4 text-sm">
              <dt>제공 기간</dt><dd>선택한 예약일의 지정 시간에 1회</dd>
              <dt>상담 장소</dt><dd>서울 서초구 강남대로 601 5층</dd>
              <dt className="self-center">방문 상담비</dt><dd className="text-lg font-bold text-[var(--accent-ink)]">{depositKrw.toLocaleString("ko-KR")}원</dd>
            </dl>
            <p className="text-sm">방문 상담 1회 비용이며 수술비는 포함되지 않습니다.</p>
            <h2 className="mt-4 text-sm font-bold">취소 및 환불</h2>
            <p className="mt-1 text-[0.82rem] leading-5 text-[var(--ink-soft)]">고객 사정으로 취소·일정 변경·미방문 시 환불되지 않습니다. 병원 사정으로 상담을 제공하지 못하거나 중복 결제 또는 결제 후 예약 미확정 시 전액 환불합니다.</p>
            <Link href="/refund" className="mt-1 inline-block text-sm underline underline-offset-4">환불 규정 보기</Link>
            <Link href="/consult/schedule" className="mt-5 block rounded-xl bg-[var(--accent)] px-2 py-4 text-center text-lg font-bold text-white">비회원 예약 · 카드결제</Link>
            <p className="mt-2 text-center text-xs text-[var(--ink-soft)]">일정 선택 → 예약자 정보 입력 → 상담비 결제</p>
          </div>
        </article>
        <Link href="/consult" className="block py-5 text-center text-sm underline underline-offset-4">안면거상술 상담 안내 보기</Link>
      </main>
    );
  }

  return (
    <div className="flex-1 bg-[var(--page-bg)] text-[var(--ink)]">
      <div className={`mx-auto max-w-[460px] px-5 pb-16 ${intl ? "py-3" : "py-8"}`}>
        {/* 상단 로고 */}
        <div className={`flex items-center justify-between ${intl ? "mb-3" : "mb-6"}`}>
          <div className="font-[family-name:var(--font-display)] text-[1.15rem] font-bold text-[var(--brand-green)]">
            {t.brand}
          </div>
          <div className="relative flex h-[30px] w-[30px] items-center justify-center rounded-full border-[1.4px] border-[var(--line)] text-[var(--ink-soft)] text-xs">
            ●
            <span className="absolute -right-px -top-px h-2 w-2 rounded-full border-2 border-[var(--page-bg)] bg-[var(--accent)]" />
          </div>
        </div>

        {/* Face Lift 소개 */}
        <h2 className="mb-3.5 font-[family-name:var(--font-display)] text-[1.05rem] font-bold">{t.homeGuideTitle}</h2>
        <div className={`flex items-center gap-3.5 rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-3.5 ${intl ? "mb-4" : "mb-7"}`}>
          <div className="h-14 w-14 flex-none rounded-[11px] bg-linear-to-br from-[var(--accent-soft)] to-[var(--line)]" />
          <div>
            <div className="text-sm font-bold">{t.homeProductName}</div>
            <div className="mt-1 font-[family-name:var(--font-mono-kr)] text-[0.86rem] font-semibold text-[var(--accent-ink)]">
              {H.deposit(foreignDepositLabel(lang, { usdSuffix: true }))}
              <span className="ml-1 font-[family-name:var(--font-body)] text-[0.68rem] font-medium text-[var(--ink-soft)]">
                {H.depositSub}
              </span>
            </div>
          </div>
        </div>

        <p className="mb-2 text-sm text-[var(--ink-soft)]">{foreignText(lang).checkout.feeDescription}</p>
        <p className="mb-1 text-xs leading-5 text-[var(--ink-soft)]">{foreignText(lang).checkout.depositNote}</p>
        <Link href={localePath(lang, "/refund")} className="mb-4 inline-block text-xs underline underline-offset-2">{foreignText(lang).checkout.refundLink}</Link>

        {/* 고민 부위 */}
        <h2 className="mb-3.5 font-[family-name:var(--font-display)] text-[1.05rem] font-bold">{t.homeForWhom}</h2>
        <div className={`mb-3.5 rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] ${intl ? "p-3.5" : "p-[18px]"}`}>
          <div className="mb-2 text-sm font-bold">{t.homeCardTitle}</div>
          <div className={`text-[0.84rem] text-[var(--ink-soft)] ${intl ? "leading-[1.5]" : "leading-[1.7]"}`}>{t.homeCardBody}</div>
        </div>

        <p className={`mx-0.5 text-[0.72rem] leading-[1.6] text-[var(--ink-soft)] ${intl ? "mb-4" : "mb-7"}`}>{t.homeDisclaimer}</p>

        <Link
          href={localePath(lang, "/consult")}
          className={`block rounded-[11px] bg-[var(--accent)] py-[22px] text-center font-bold leading-none tracking-wide text-white transition-[filter] hover:brightness-[1.06] ${lang === "ru" ? "text-[1.35rem]" : "text-[1.7rem]"}`}
        >
          {t.homeCta}
        </Link>
      </div>
    </div>
  );
}
