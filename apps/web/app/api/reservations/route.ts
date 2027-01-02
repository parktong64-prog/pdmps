import { NextResponse } from "next/server";
import { createPendingReservation } from "@/lib/payments/toss";
import { isDomesticCard } from "@/lib/payments/domestic-cards";
import { isBookingSource } from "@/lib/funnel/booking-source";
import { bookingErrorText, foreignText, isForeign, parseLang } from "@/lib/i18n/patient";

const PHONE_RE = /^01[016789]-\d{3,4}-\d{4}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
// 해외 번호: 국가번호 포함 숫자 8~15자리 (+, 공백, 하이픈, 괄호 허용)
const INTL_PHONE_RE = /^\+?[\d\s\-()]{7,20}$/;

type Body = {
  name?: string;
  phone?: string;
  email?: string;
  lang?: string;
  date?: string; // YYYY-MM-DD
  time?: string; // HH:mm
  noticeConfirmed?: boolean;
  directCard?: unknown;
  paymentTermsAgreed?: boolean;
  contactConsent?: boolean;
  bookingSource?: unknown;
  displayedAmount?: number;
  displayedCurrency?: string;
};

/**
 * 결제 전 단계: 슬롯을 잠깐 선점(held)하고 reservations를 'pending_payment'로 만든다.
 * 클라이언트는 응답으로 받은 orderId/amount로 토스 결제창을 연다.
 * 결제 승인은 /consult/checkout/success 에서 처리한다.
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const lang = parseLang(body?.lang);
  const intl = isForeign(lang);
  const E = foreignText(lang).checkout;
  if (body?.noticeConfirmed !== true) {
    return NextResponse.json(
      { error: intl ? E.errNotice : "결제 전 최근 3개월 이내 수술·시술 관련 안내를 읽고 확인해주세요." },
      { status: 400 },
    );
  }

  if (body.directCard !== undefined || body.paymentTermsAgreed !== undefined) {
    if (intl || !isDomesticCard(body.directCard) || body.paymentTermsAgreed !== true) {
      return NextResponse.json(
        { error: intl ? E.errBooking : "카드사를 선택하고 결제에 필요한 약관에 동의해주세요." },
        { status: 400 },
      );
    }
  }

  const name = body.name?.trim() ?? "";
  const phone = body.phone?.trim() ?? "";
  const date = body.date ?? "";
  const time = body.time ?? "";
  const email = body.email?.trim() ?? "";

  if (!name) return NextResponse.json({ error: intl ? E.errName : "이름을 입력해주세요." }, { status: 400 });
  if (intl) {
    const digits = phone.replace(/\D/g, "");
    if (!INTL_PHONE_RE.test(phone) || digits.length < 8 || digits.length > 15) {
      return NextResponse.json({ error: E.errPhone }, { status: 400 });
    }
    if (!EMAIL_RE.test(email) || email.length > 100) {
      return NextResponse.json({ error: E.errEmail }, { status: 400 });
    }
  } else if (!PHONE_RE.test(phone)) {
    return NextResponse.json({ error: "전화번호 형식이 올바르지 않습니다." }, { status: 400 });
  }
  if (!DATE_RE.test(date) || !TIME_RE.test(time)) {
    return NextResponse.json({ error: intl ? E.missingSchedule : "예약 일시가 올바르지 않습니다." }, { status: 400 });
  }

  const result = await createPendingReservation({
    name, phone, date, time, lang, email,
    contactConsent: body.contactConsent === true,
    bookingSource: isBookingSource(body.bookingSource) ? body.bookingSource : "unknown",
    displayedAmount: body.displayedAmount, displayedCurrency: body.displayedCurrency,
  });
  if (!result.ok) {
    return NextResponse.json({ error: intl ? bookingErrorText(lang, result.error) : result.error }, { status: result.status });
  }

  return NextResponse.json({
    ok: true,
    orderId: result.orderId,
    amount: result.amount,
    currency: result.currency,
    orderName: result.orderName,
    customerName: result.customerName,
  });
}
