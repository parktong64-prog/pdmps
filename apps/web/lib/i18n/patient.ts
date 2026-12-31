// 환자용 화면(홈·상담 안내·진행 과정·예약 캘린더·결제)의 문구.
// 한국어(ko)는 기존 화면 그대로이고, 영어(en)·중국어(zh)·러시아어(ru)는 /en /zh /ru 주소로 들어오는 해외 환자용이다.
// 해외 화면은 모두 같은 흐름(달러 상담비 · 이메일 수집 · 토스 해외간편결제)을 쓰고 문구만 다르다.

import { BUSINESS } from "@/lib/business";
import { ZH } from "./patient.zh";
import { RU } from "./patient.ru";

export type Lang = "ko" | "en" | "zh" | "ru";
export type ForeignLang = Exclude<Lang, "ko">;

const FOREIGN_LANGS: readonly string[] = ["en", "zh", "ru"];

/** 해외(영·중·러) 화면인지. 한국어(ko)만 원화·카카오 흐름을 쓴다. */
export function isForeign(lang: unknown): lang is ForeignLang {
  return typeof lang === "string" && FOREIGN_LANGS.includes(lang);
}

/** 외부에서 받은 값(요청 본문·DB)을 안전하게 Lang으로 바꾼다. 모르는 값은 한국어. */
export function parseLang(value: unknown): Lang {
  return isForeign(value) ? value : "ko";
}

/** 해외 화면은 /en /zh /ru 아래에 둔다. 한국어 주소는 그대로. */
export function localePath(lang: Lang, path: string) {
  if (lang === "ko") return path;
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

/** 해외 상담비 (달러, 언어별). 원화 상담비는 DB(procedures.deposit_amount)에서 읽는다. */
const FOREIGN_DEPOSIT_USD_BY_LANG: Record<ForeignLang, number> = { en: 50, zh: 50, ru: 50 };

/** 해외 상담비(달러). 실제 결제 금액과 결제 승인 검증에 쓴다. 해외가 아닌 값은 영어 기준. */
export function foreignDepositUsd(lang: Lang): number {
  return FOREIGN_DEPOSIT_USD_BY_LANG[isForeign(lang) ? lang : "en"];
}

/** 해외 상담비 표시 — 실제 청구 통화는 USD. */
export function foreignDepositLabel(lang: Lang, opts?: { usdSuffix?: boolean }): string {
  const usd = foreignDepositUsd(lang);
  return opts?.usdSuffix ? `$${usd} USD` : `$${usd}`;
}
/** 해외 결제 문의 전용 연락처 */
export const PAYMENT_HELP_PHONE = "+82-10-5617-8888";
export const FOREIGN_HELP_EMAIL = "pspdm0308@naver.com";

/** 관리자 알림 등 한국어 메시지에서 해외 예약의 언어를 부르는 이름 */
export const LANG_NAME_KO: Record<Lang, string> = { ko: "한국어", en: "영어", zh: "중국어", ru: "러시아어" };

export const TEXT_KO = {
  brand: "PDMPS",
  // 홈
  homeGuideTitle: "Face Lift 안내",
  homeProductName: "Face Lift (안면거상술)",
  homeVat: "VAT 포함",
  homeForWhom: "이런 분께 추천해요",
  homeCardTitle: "안면거상술",
  homeCardBody:
    "나이가 들면서 볼과 중안면부가 아래로 처지고, 팔자주름이 깊어지며 턱선이 흐려지고 목 주름도 두드러지게 나타납니다.",
  homeDisclaimer:
    "위 설명은 일반적인 특징 안내이며, 정확한 원인과 개선 방법은 방문 상담에서 원장이 직접 확인 후 안내합니다.",
  homeCta: "상담예약하기",
} as const;

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function monthShort(m: number) {
  return MONTH_SHORT[m] ?? "";
}

/** 13:00 → 1:00 PM (영어 화면용 12시간제) */
function time12(time: string) {
  const [h, mm] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

/** 영어 문구 — 해외 화면 문구 사전의 기준(모양)이다. 중국어·러시아어는 같은 모양으로 채운다. */
export const ENG = {
  // 병원 정보 · 푸터 · 약관 공통
  site: {
    name: "PDM Plastic Surgery",
    address: "601 Gangnam-daero, Seocho-gu, Seoul (5F, Celltrion Tower)",
    phone: "+82-2-512-9300",
    website: "https://en.parkdongman.com",
    ceo: "Dongman Park, M.D.",
    eyebrow: "Face Lift Specialist · Dr. Park Dong-man",
    terms: "Terms of Use",
    privacy: "Privacy Policy",
    refund: "Refund Policy",
    ceoLabel: "CEO",
    bizNoLabel: "Business reg. no.",
    telLabel: "Tel",
    websiteLabel: "Website",
    officerLabel: "Privacy officer",
    officerName: "Dongkyu Park",
    backHome: "‹ Back to home",
    effective: "Effective",
    policyDate: BUSINESS.policyDateEn as string,
  },
  // 홈
  home: {
    guideTitle: "Face Lift Guide",
    productName: "Face Lift (Facelift Surgery)",
    forWhom: "Who is it for?",
    cardTitle: "Facelift",
    cardBody:
      "With age, the cheeks and mid-face sag, the lines around the nose and mouth deepen, the jawline loses definition, and neck lines become more visible.",
    disclaimer:
      "This is a general description. The exact cause and the best approach are confirmed by Dr. Park in person at your consultation.",
    cta: "Book a Consultation",
    deposit: (amount: string) => `Consultation fee ${amount}`,
    depositSub: "paid at booking",
  },
  // 상담 안내 영상 화면
  consult: {
    title: "About the Surgery",
    lead:
      "Learn how a facelift is performed before you visit. The exact scope and method are decided by the doctor after your in-person diagnosis.",
    facts: [
      { v: "3–4 hrs", l: "Average duration" },
      { v: "Sedation / local", l: "Anesthesia" },
      { v: "Same-day home", l: "Hospital stay" },
    ],
    notWatched: "You haven't watched the video yet",
    playing: "Playing…",
    watched: "Watched",
    autoMuted: "Playing without sound. Tap the speaker button under the video to turn the sound on.",
    playLabel: "Play the guide video",
    videoMissing: "The English guide video is being prepared. You can continue to the next step.",
    next: "Next · See the Process",
    nextHintNotWatched: "You can continue even if you don't watch the whole video",
    nextHintWatched: "You have finished watching",
    placeholderTitle: "Face Lift Guide Video",
    placeholderBy: "Dr. Park Dong-man",
  },
  // 진행 과정 화면
  steps: {
    title: "The Procedure",
    lead: "See how a facelift is performed, step by step.",
    empty: "No procedure steps are available yet.",
    book: "Book a Consultation",
    stepTitle: "Surgical Procedure",
    next: "Next ›",
    prev: "‹ Previous",
    captions: {
      소독: "Disinfection",
      마취: "Anesthesia",
      절개: "Incision",
      "근막(SMAS) 리프팅": "SMAS Lifting",
      봉합: "Suturing",
      디자인: "Design",
      드레싱: "Dressing",
      "수술 과정": "Surgical Procedure",
    } as Record<string, string>,
    // 단계에 영상·사진이 없을 때 보이는 한국어 설명 문장의 번역 (관리자가 문장을 고치면 원문 그대로 보인다)
    descriptions: {
      "처짐 부위와 원하는 라인에 맞춰 절개선과 리프팅 범위를 표시합니다.":
        "The incision lines and lifting area are marked according to where the sagging is and the line you want.",
      "시술 부위와 주변을 소독해 감염 위험을 최소화합니다.":
        "The surgical area and its surroundings are disinfected to minimize the risk of infection.",
      "시술 범위와 환자 상태에 따라 수면마취 또는 국소마취 중 적합한 방법을 진행합니다.":
        "Sedation or local anesthesia is chosen according to the scope of surgery and your condition.",
      "귀 앞뒤의 자연스러운 라인을 따라 흉터가 눈에 띄지 않도록 최소한으로 절개합니다.":
        "A minimal incision is made along the natural lines in front of and behind the ear so the scar is not noticeable.",
      "피부 아래 처진 근막층을 끌어올려 고정해, 처짐의 근본 원인을 교정합니다.":
        "The sagging fascia layer under the skin is lifted and secured, correcting the root cause of the sagging.",
      "정리된 피부와 절개 부위를 자연스러운 라인을 따라 세밀하게 봉합합니다.":
        "The refined skin and incision sites are sutured carefully along the natural lines.",
      "부기와 압박을 관리할 수 있도록 시술 부위를 드레싱하며 마무리합니다.":
        "The surgical area is dressed to help manage swelling and pressure, completing the procedure.",
      "소독부터 봉합까지 수술이 진행되는 과정을 하나의 영상으로 보여드립니다.":
        "The whole surgery, from disinfection to suturing, is shown in a single video.",
    } as Record<string, string>,
  },
  // 예약 캘린더
  schedule: {
    title: "Booking Calendar",
    lead: "Choose a day the clinic has opened, then pick an available time.",
    prev: "Previous month",
    next: "Next month",
    monthLabel: (y: number, m: number) =>
      new Date(y, m, 1).toLocaleDateString("en-US", { year: "numeric", month: "long" }),
    legendOpen: "Available",
    legendClosed: "Closed / Full",
    weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    closedMark: "Full",
    holidayMark: "Off",
    loading: "Loading…",
    footnote: "Based on the schedule opened by the clinic. More dates are opened over time.",
    anotherDate: "‹ Choose another date",
    dayTitle: (m: number, d: number, weekday: string) => `${weekday}, ${monthShort(m)} ${d}`,
    availableTimes: "Dr. Park · Available times",
    timeFull: "Full",
    rowProcedure: "Procedure",
    rowDoctor: "Doctor",
    rowWhen: "Date & time",
    doctor: "Dr. Park Dong-man",
    cta: "Next · Your Information",
    hold: "The time you choose is held for 10 minutes until payment.",
    weekdayShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    tzNote: "All times are Korea Standard Time (KST, UTC+9).",
    /** 시간 버튼에 보이는 모양 ("13:00" → "1:00 PM") */
    time: (time: string) => time12(time),
    /** 선택한 일시를 한 줄로 ("Tue, Nov 17 · 2:30 PM (KST)") */
    when: (m: number, d: number, weekday: string, time: string) =>
      `${weekday}, ${monthShort(m)} ${d} · ${time12(time)} (KST)`,
  },
  // 예약자 정보 + 결제
  checkout: {
    formEyebrow: "Face Lift Specialist · Dr. Park Dong-man",
    formTitle: "Your Information",
    formLead: "Please enter your details to pay for your consultation.",
    name: "Full name",
    namePh: "Jane Doe",
    email: "Email",
    emailPh: "name@example.com",
    phone: "Phone (with country code)",
    phonePh: "+1 555 123 4567",
    consentLead: "I agree to the collection and use of my personal information.",
    consentRest: "We use your details to manage your booking and payment. If payment fails and your appointment remains unconfirmed, we may send one email with payment instructions after 48 hours.",
    privacy: "Privacy Policy",
    terms: "Terms",
    errName: "Please enter your name.",
    errEmail: "Please enter a valid email address.",
    errPhone: "Please enter a valid phone number with country code.",
    errConsent: "Please agree to continue.",
    consultationNotice: "If you have had surgery or a procedure within the last 3 months, you may not be eligible for a consultation. If this applies to you or you are unsure, do not pay. Please contact the clinic first at +82-2-512-9300.",
    confirmNotice: "I have read and understood this notice. (Required)",
    errNotice: "Please read and acknowledge the notice about recent surgery or procedures before paying.",
    nextPay: "Next · Review consultation fee",
    backToEdit: "‹ Edit my information",
    payEyebrow: "Consultation fee payment",
    payTitle: "Please review your booking",
    payLead: "Your booking is confirmed as soon as the payment is completed.",
    rowProcedure: "Service",
    rowDoctor: "Doctor",
    rowWhen: "Date & time",
    serviceName: "In-person facelift consultation",
    feeDescription: "This fee covers one in-person consultation and does not include surgery.",
    priceChanged: "The consultation fee has changed. Refresh this page and review the price before paying.",
    rowDeposit: "Consultation fee",
    depositNote: "The fee is non-refundable if you cancel, reschedule, or do not attend for personal reasons. A full refund is issued if the clinic cannot provide the consultation, a duplicate charge occurs, or payment succeeds but the booking is not confirmed.",
    refundLink: "Refund policy",
    payButton: (usd: number) => `Pay USD ${usd}`,
    paying: "Opening payment…",
    missingSchedule: "Please choose an appointment date and time first.",
    errBooking: "Something went wrong while booking. Please try again.",
    errPayConfig: "Payment is not set up correctly.",
    errPayGeneric: "Something went wrong with the payment. Please try again later.",
    payHelp: "If the payment still does not go through, please email us your name, phone number and preferred date and time, and we will help you book.",
    orderName: "Facelift In-Person Consultation Fee",
  },
  success: {
    title: "Your booking is confirmed",
    lead: "Please visit on your booking date to meet Dr. Park.",
    name: "Name",
    phone: "Phone",
    when: "Date & time",
    emailNote: "Contact email",
    changeNote: "Schedules may change due to clinic circumstances. If so, we will contact you separately.",
    another: "Make another booking",
    errTitle: "We couldn't confirm your payment",
    errPending: "We could not verify your payment. Please check your card or PayPal activity.",
    errRetry: "Book again",
    errInvalid: "The payment information is not valid.",
  },
  fail: {
    subject: "Your consultation payment was not completed",
    apology: "We’re sorry for the inconvenience. Your consultation fee payment was not completed, so your appointment was not confirmed.",
    retryHelp: "We’ve improved our online payment system. If you have no approval or charge and still wish to book, please choose an available date and time and pay the consultation fee.",
    contact: "Payment inquiries",

    title: "Your booking was not completed",
    lead: "The payment did not go through.",
    release: "If you see an approval or charge, or are unsure, please do not pay again. Contact the clinic first.",
    retry: "Choose a time and pay the consultation fee",
    cancelled: "You cancelled the payment.",
    aborted: "A problem occurred during payment.",
    rejected: "The card issuer declined the payment.",
    emailHelp: "Still unable to pay? Please email us your name, phone number and preferred date and time, and we will help you complete your booking.",
  },
  // 예약 API가 돌려주는 오류 (서버는 한국어로 응답하므로 화면 언어로 바꿔 보여준다)
  errors: {
    slotTaken: "That time is no longer available. Please choose another time.",
    past: "That time has already passed. Please choose another time.",
    closed: "The clinic is closed on that day. Please choose another date.",
    invalidWhen: "The date or time is not valid.",
    generic: "Something went wrong while booking. Please try again.",
  },
};

/** 해외 화면 문구 사전의 모양 — 영어(ENG)가 기준이고 중국어·러시아어도 같은 모양이어야 한다. */
export type ForeignText = typeof ENG;

export const SITE_EN = ENG.site;

/** 화면 언어에 맞는 해외 문구 사전. 한국어(ko)는 이 사전을 쓰지 않으므로 영어를 돌려준다. */
export function foreignText(lang: Lang): ForeignText {
  if (lang === "zh") return ZH;
  if (lang === "ru") return RU;
  return ENG;
}

/** 예약 API가 돌려준 한국어 오류를 화면 언어로 바꾼다. */
export function bookingErrorText(lang: Lang, message: string) {
  const E = foreignText(lang).errors;
  if (message.includes("상담비가 변경")) return foreignText(lang).checkout.priceChanged;
  if (message.includes("마감") || message.includes("예약할 수 없는 시간")) return E.slotTaken;
  if (message.includes("지난 시간")) return E.past;
  if (message.includes("휴진")) return E.closed;
  if (message.includes("일시")) return E.invalidWhen;
  return E.generic;
}
