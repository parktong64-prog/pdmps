import "server-only";
import { registerPaymentCheck, recordDecline } from "@/lib/notifications/payment-failure";
import type { BookingSource } from "@/lib/funnel/booking-source";
import { createAdminClient } from "@/lib/supabase/admin";
import { alimtalkLabels, isClosedDay, isSlotInPast, TIMES } from "@/lib/booking";
import { sendReservationNotificationEmail } from "@/lib/notifications/email";
import { sendReservationConfirmedAlimtalk, sendAdminReservationAlert } from "@/lib/notifications/alimtalk";
import { foreignDepositUsd, LANG_NAME_KO, foreignText, isForeign, parseLang, type Lang } from "@/lib/i18n/patient";

const SLOT_DURATION_MIN = 90;
const PAYMENT_HOLD_MIN = 10;
const DEPOSIT_AMOUNT = 50000;

export type PendingReservationInput = {
  name: string;
  phone: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  /** 해외 예약이면 "en" "zh" "ru" — 상담비가 달러($)로 정해지고 이메일을 함께 저장한다. */
  lang?: Lang;
  email?: string;
  contactConsent?: boolean;
  /** UI에 표시된 금액: 서버의 새로운 견적과 다르면 주문 생성 전 409. */
  displayedAmount?: number;
  displayedCurrency?: string;
  bookingSource?: BookingSource;
};

export type PendingReservationResult =
  | { ok: true; orderId: string; amount: number; currency: "KRW" | "USD"; orderName: string; customerName: string }
  | { ok: false; error: string; status: number };

/**
 * 결제 전 단계: 슬롯을 선점하고 reservations를 'pending_payment' 상태로 만든다.
 * 실제 결제 승인(confirmTossPayment)이 성공해야 'confirmed'로 바뀐다.
 * 결제 실패/이탈 시 cancelPendingReservation으로 되돌린다.
 */
export async function createPendingReservation(input: PendingReservationInput): Promise<PendingReservationResult> {
  if (!process.env.TOSS_SECRET_KEY?.trim()) {
    return { ok: false, error: "결제 설정이 올바르지 않습니다.", status: 503 };
  }
  const { name, phone, date, time } = input;
  const lang = parseLang(input.lang);
  const intl = isForeign(lang);
  const email = (input.email ?? "").trim();

  const startAt = new Date(`${date}T${time}:00+09:00`);
  if (Number.isNaN(startAt.getTime()) || !TIMES.includes(time)) {
    return { ok: false, error: "예약 일시가 올바르지 않습니다.", status: 400 };
  }
  if (isSlotInPast(date, time)) {
    return { ok: false, error: "이미 지난 시간은 예약할 수 없습니다. 다른 시간을 선택해주세요.", status: 409 };
  }
  const endAt = new Date(startAt.getTime() + SLOT_DURATION_MIN * 60 * 1000);

  const [dy, dm, dd] = date.split("-").map(Number);
  if (isClosedDay(new Date(dy, dm - 1, dd))) {
    return { ok: false, error: "휴진일에는 예약할 수 없습니다.", status: 409 };
  }

  const supabase = createAdminClient();

  const { data: procedure, error: procedureErr } = await supabase
    .from("procedures")
    .select("id, deposit_amount")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (procedureErr || !procedure) {
    return { ok: false, error: "시술 정보를 찾을 수 없습니다.", status: 500 };
  }

  const amount: number = intl ? foreignDepositUsd(lang) : (procedure.deposit_amount ?? DEPOSIT_AMOUNT);
  const currency = intl ? ("USD" as const) : ("KRW" as const);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return { ok: false, error: "상담비 설정이 올바르지 않습니다.", status: 500 };
  }
  if (input.displayedAmount !== amount || input.displayedCurrency !== currency) {
    return { ok: false, error: "상담비가 변경되었습니다. 새로고침한 뒤 다시 확인해주세요.", status: 409 };
  }

  // 가격이 확인된 후에만 대기 슬롯을 정리하고 새 예약을 생성한다.
  await expireStaleHeldReservations();

  const { data: doctor, error: doctorErr } = await supabase
    .from("staff")
    .select("id")
    .eq("role", "doctor")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (doctorErr || !doctor) {
    return { ok: false, error: "담당의 정보를 찾을 수 없습니다.", status: 500 };
  }

  const { data: existingSlot } = await supabase
    .from("reservation_slots")
    .select("id, status")
    .eq("staff_id", doctor.id)
    .eq("start_at", startAt.toISOString())
    .maybeSingle();

  if (existingSlot && (existingSlot.status === "booked" || existingSlot.status === "held")) {
    return { ok: false, error: "이미 예약이 마감된 시간입니다. 다른 시간을 선택해주세요.", status: 409 };
  }
  if (existingSlot && existingSlot.status === "blocked") {
    return { ok: false, error: "예약할 수 없는 시간입니다. 다른 시간을 선택해주세요.", status: 409 };
  }

  // email은 더 이상 입력받지 않는다 — upsert 대상에서 빼서 기존 환자의 이메일 기록은 그대로 둔다.
  const { data: patient, error: patientErr } = await supabase
    .from("patients")
    .upsert({
      name, phone, ...(intl && email ? { email } : {}),
      ...(process.env.VERCEL_ENV === "production" ? { web_checkout_at: new Date().toISOString() } : {}),
    }, { onConflict: "phone" })
    .select("id")
    .single();
  if (patientErr || !patient) {
    return { ok: false, error: "환자 정보 저장에 실패했습니다.", status: 500 };
  }

  const { data: consultation, error: consultationErr } = await supabase
    .from("consultations")
    .insert({ patient_id: patient.id, procedure_id: procedure.id, status: "reserved", source: "web" })
    .select("id")
    .single();
  if (consultationErr || !consultation) {
    return { ok: false, error: "상담 정보 저장에 실패했습니다.", status: 500 };
  }

  let slotId: string;
  if (existingSlot) {
    const { data: updated, error: updateErr } = await supabase
      .from("reservation_slots")
      .update({ status: "held" })
      .eq("id", existingSlot.id)
      .eq("status", "open")
      .select("id")
      .maybeSingle();
    if (updateErr || !updated) {
      await supabase.from("consultations").delete().eq("id", consultation.id);
      return { ok: false, error: "이미 예약이 마감된 시간입니다. 다른 시간을 선택해주세요.", status: 409 };
    }
    slotId = updated.id;
  } else {
    const { data: inserted, error: insertErr } = await supabase
      .from("reservation_slots")
      .insert({
        procedure_id: procedure.id,
        staff_id: doctor.id,
        start_at: startAt.toISOString(),
        end_at: endAt.toISOString(),
        status: "held",
      })
      .select("id")
      .single();
    if (insertErr || !inserted) {
      await supabase.from("consultations").delete().eq("id", consultation.id);
      if (insertErr?.code === "23505") {
        return { ok: false, error: "이미 예약이 마감된 시간입니다. 다른 시간을 선택해주세요.", status: 409 };
      }
      return { ok: false, error: "예약 시간 등록에 실패했습니다.", status: 500 };
    }
    slotId = inserted.id;
  }

  const paymentDeadline = new Date(Date.now() + PAYMENT_HOLD_MIN * 60 * 1000);
  const { data: reservation, error: reservationErr } = await supabase
    .from("reservations")
    .insert({
      slot_id: slotId,
      consultation_id: consultation.id,
      patient_id: patient.id,
      status: "pending_payment",
      payment_deadline: paymentDeadline.toISOString(),
      booking_source: input.bookingSource ?? "unknown",
      lang,
    })
    .select("id")
    .single();
  if (reservationErr || !reservation) {
    await supabase.from("reservation_slots").update({ status: "open" }).eq("id", slotId);
    await supabase.from("consultations").delete().eq("id", consultation.id);
    return { ok: false, error: "예약 생성에 실패했습니다.", status: 500 };
  }

  // 기존 payments 테이블의 pending 행에 서버 기준 주문 금액·통화를 저장한다.
  // DB 스키마를 변경하지 않고 신규 50달러 주문과 이전 200달러 주문을 구분한다.
  const { error: quoteErr } = await supabase.from("payments").insert({
    reservation_id: reservation.id,
    type: "deposit",
    amount,
    currency,
    pg_provider: "toss",
    status: "pending",
    refundable: false,
  });
  if (quoteErr) {
    await cancelPendingReservation(reservation.id);
    return { ok: false, error: "결제 정보 저장에 실패했습니다.", status: 500 };
  }

  if (!intl || input.contactConsent === true) {
    await registerPaymentCheck(supabase, reservation.id, patient.id, intl ? email : phone, name, amount, lang)
      .catch(() => console.error("결제 안내 확인 등록 실패"));
  }
  return {
    ok: true,
    orderId: reservation.id,
    amount,
    currency,
    orderName: intl ? "Facelift In-Person Consultation Fee" : "안면거상술 방문 상담비",
    customerName: name,
  };
}

/** 결제 실패/이탈 시 pending_payment 예약을 되돌린다 (슬롯 재오픈, 상담/예약 삭제). */
export async function cancelPendingReservation(orderId: string) {
  const supabase = createAdminClient();
  const { data: reservation } = await supabase
    .from("reservations")
    .select("id, slot_id, consultation_id, status")
    .eq("id", orderId)
    .maybeSingle();
  if (!reservation || reservation.status !== "pending_payment") return { ok: true };

  // 먼저 결제 대기 스냅샷만 삭제한다. 승인된 결제 기록은 건드리지 않는다.
  const { error: quoteErr } = await supabase.from("payments").delete()
    .eq("reservation_id", reservation.id).eq("type", "deposit").eq("pg_provider", "toss").eq("status", "pending");
  if (quoteErr) return { ok: false };
  const { data: deleted, error: deleteErr } = await supabase.from("reservations").delete()
    .eq("id", reservation.id).eq("status", "pending_payment").select("id");
  if (deleteErr || !deleted?.length) return { ok: false };
  await supabase.from("reservation_slots").update({ status: "open" }).eq("id", reservation.slot_id).eq("status", "held");
  await supabase.from("consultations").delete().eq("id", reservation.consultation_id);
  return { ok: true };
}

/**
 * 결제 없이 방치된 pending_payment 예약(payment_deadline 경과)을 일괄 정리한다.
 * Vercel Hobby 플랜에서는 짧은 주기의 Cron Job을 쓸 수 없어서, 별도 배치 작업 대신
 * 예약 슬롯을 조회하는 시점(관리자 화면 로드, 새 예약 시도 등)마다 opportunistic하게
 * 호출해 만료된 홀드를 그때그때 풀어준다.
 */
export async function expireStaleHeldReservations(): Promise<{ expired: number }> {
  const supabase = createAdminClient();
  const { data: stale } = await supabase
    .from("reservations")
    .select("id, slot_id, consultation_id")
    .eq("status", "pending_payment")
    .lt("payment_deadline", new Date().toISOString());

  if (!stale || stale.length === 0) return { expired: 0 };

  let expired = 0;
  for (const r of stale) {
    const result = await cancelPendingReservation(r.id);
    if (result.ok) expired++;
  }
  return { expired };
}

export type ConfirmResult =
  | {
      ok: true;
      reservation: { name: string; phone: string; email: string | null; when: string; lang: Lang };
    }
  | { ok: false; error: string };

/** Toss 결제 승인 API를 호출하고, 성공하면 예약을 확정 상태로 전환한다. */
export async function confirmTossPayment(params: { paymentKey: string; orderId: string; amount: number }): Promise<ConfirmResult> {
  const secretKey = process.env.TOSS_SECRET_KEY?.trim();
  if (!secretKey) return { ok: false, error: "결제 설정이 올바르지 않습니다." };

  const supabase = createAdminClient();

  const { data: reservation } = await supabase
    .from("reservations")
    .select("id, slot_id, consultation_id, patient_id, status, lang, reservation_slots(start_at), patients(name, phone, email)")
    .eq("id", params.orderId)
    .maybeSingle();

  if (!reservation) return { ok: false, error: "예약 정보를 찾을 수 없습니다." };
  const resLang = parseLang((reservation as { lang?: string }).lang);
  const isIntl = isForeign(resLang);
  // 주문마다 신규 결제 대기 스냅샷(또는 기존 승인 기록)을 읽는다.
  // 스냅샷이 없는 배포 전 해외 주문은 당시 가격(en/zh 200, ru 50)을 사용한다.
  const { data: quote, error: quoteErr } = await supabase.from("payments")
    .select("id, amount, currency, status, pg_transaction_id")
    .eq("reservation_id", reservation.id).eq("type", "deposit").eq("pg_provider", "toss")
    .in("status", ["pending", "paid"]).maybeSingle();
  if (quoteErr) return { ok: false, error: "결제 정보 확인에 실패했습니다." };
  const expectedCurrency = isIntl ? "USD" : "KRW";
  const legacyUsd = resLang === "ru" ? 50 : 200;
  const expectedAmount = quote ? Number(quote.amount) : (isIntl ? legacyUsd : undefined);
  if (!Number.isSafeInteger(params.amount) || params.amount <= 0 ||
      (expectedAmount !== undefined && params.amount !== expectedAmount) ||
      (quote && quote.currency !== expectedCurrency) ||
      (quote?.status === "paid" && quote.pg_transaction_id !== params.paymentKey)) {
    return { ok: false, error: "Invalid payment amount or order." };
  }
  // 알림(이메일·알림톡)은 '방금 새로 확정된' 경우에만 보낸다 — 아래에서 이 요청이
  // 실제로 결제를 승인한 최초 호출인지 표시해둔다. 그렇지 않으면 성공 페이지를
  // 새로고침하거나 토스 콜백이 중복으로 와도 매번 알림톡이 다시 나간다.
  let justConfirmed = false;
  if (reservation.status === "confirmed") {
    // 이미 확정 처리된 요청(중복 콜백 등) — 성공으로 응답
  } else if (reservation.status !== "pending_payment") {
    return { ok: false, error: "이미 처리되었거나 만료된 예약입니다." };
  } else {
    let confirmedKey = params.paymentKey;
    if (quote?.status !== "paid") {
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`,
      };
      const res = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
        method: "POST",
        headers,
        body: JSON.stringify(params),
      });
      // 이전 승인은 성공했으나 로컬 DB 저장이 중단된 경우, 결제 조회에서
      // 동일 주문의 승인 완료가 확인되는 경우에만 다시 확정 처리한다.
      let payment = await res.json().catch(() => null);
      if (!res.ok) {
        if (quote && res.status === 403) {
          await recordDecline(supabase, reservation.id, payment?.code)
            .catch(() => console.error("결제 거절 기록 실패"));
        }
        const lookup = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(params.paymentKey)}`, { headers });
        if (!lookup.ok) return { ok: false, error: payment?.message || "결제 승인에 실패했습니다." };
        payment = await lookup.json().catch(() => null);
      }
      if (payment?.orderId !== params.orderId || payment?.paymentKey !== params.paymentKey ||
          payment?.status !== "DONE" || payment?.totalAmount !== params.amount ||
          payment?.currency !== expectedCurrency) {
        return { ok: false, error: "결제 승인 정보가 일치하지 않습니다. 병원에 문의해주세요." };
      }
      confirmedKey = payment.paymentKey;
      if (quote) {
        const { data: updatedPayment, error: paymentErr } = await supabase.from("payments")
          .update({ pg_transaction_id: confirmedKey, status: "paid", paid_at: new Date().toISOString() })
          .eq("id", quote.id).eq("status", "pending").select("id");
        if (paymentErr || !updatedPayment?.length) {
          // 동시 콜백이 먼저 정상적으로 기록한 경우만 계속 진행한다.
          const { data: saved } = await supabase.from("payments").select("status, pg_transaction_id, amount, currency").eq("id", quote.id).maybeSingle();
          if (saved?.status !== "paid" || saved.pg_transaction_id !== confirmedKey || Number(saved.amount) !== params.amount || saved.currency !== expectedCurrency) {
            return { ok: false, error: "결제 기록 처리에 실패했습니다. 병원에 문의해주세요." };
          }
        }
      }
    }

    // status='pending_payment' 조건을 업데이트 자체에 걸어 원자적으로(compare-and-swap)
    // 처리한다. 토스 웹훅과 브라우저 리다이렉트가 거의 동시에 들어와도 실제로 행을
    // pending_payment→confirmed로 바꾼 요청만 아래 부수효과(슬롯 예약·결제 기록·알림)를
    // 수행하게 되어, 경쟁 상태에서 알림톡이 중복 발송되는 걸 막는다.
    const { data: updated, error: updateErr } = await supabase
      .from("reservations")
      .update({ status: "confirmed", confirmed_at: new Date().toISOString() })
      .eq("id", reservation.id)
      .eq("status", "pending_payment")
      .select("id");
    if (updateErr) return { ok: false, error: "예약 확정 처리에 실패했습니다." };

    if (updated && updated.length > 0) {
      await supabase.from("reservation_slots").update({ status: "booked" }).eq("id", reservation.slot_id);

      // 배포 이전의 주문에는 pending 스냅샷이 없으므로 기존 경로로 기록한다.
      if (!quote) {
        const { error: paymentErr } = await supabase.from("payments").insert({
          reservation_id: reservation.id,
          type: "deposit",
          amount: params.amount,
          currency: expectedCurrency,
          pg_provider: "toss",
          pg_transaction_id: confirmedKey,
          status: "paid",
          refundable: false,
          paid_at: new Date().toISOString(),
        });
        if (paymentErr) return { ok: false, error: "결제 기록 처리에 실패했습니다. 병원에 문의해주세요." };
      }

      justConfirmed = true;
    }
    // updated가 비어 있으면 동시에 들어온 다른 요청이 먼저 확정 처리를 마친 것 —
    // 이미 확정된 요청과 동일하게 취급하고(justConfirmed=false) 성공으로 응답한다.
  }

  const slot = reservation.reservation_slots as unknown as { start_at: string } | { start_at: string }[] | null;
  const startAt = Array.isArray(slot) ? slot[0]?.start_at : slot?.start_at;
  const patient = reservation.patients as unknown as
    | { name: string; phone: string; email: string | null }
    | { name: string; phone: string; email: string | null }[]
    | null;
  const patientObj = Array.isArray(patient) ? patient[0] : patient;

  const whenLabel = startAt ? (isIntl ? formatWhenIntlKST(startAt, resLang) : formatWhenKST(startAt)) : "-";

  // 관리자 알림 이메일 · 환자 알림톡 — 이번 호출로 '방금 새로 확정된' 경우에만 보낸다.
  // (성공 페이지 새로고침, 토스 콜백 중복 등으로 confirmTossPayment가 다시 호출돼도
  // justConfirmed가 false라 알림이 중복으로 나가지 않는다.) 실패해도 예약 확정
  // 자체에는 영향 없도록 별도로 처리한다.
  if (justConfirmed && startAt && patientObj?.name) {
    // Vercel 서버리스 환경에서는 응답을 반환한 뒤 실행 컨텍스트가 바로 정리될 수 있어
    // await 없이 fire-and-forget으로 보내면 fetch가 끝나기 전에 잘릴 수 있다. 반드시 기다린다.
    const { dateLabel, timeLabel } = formatDateTimeKST(startAt);
    // 로그아웃 상태거나 관리자 화면을 안 보고 있어도 놓치지 않도록 이메일로도 알린다
    // (관리자 화면의 알림 벨은 /admin에 로그인해서 보고 있을 때만 울린다).
    await sendReservationNotificationEmail({
      name: patientObj.name,
      phone: isIntl ? `${patientObj.phone ?? "-"} · ${patientObj.email ?? "-"} (${LANG_NAME_KO[resLang]} / ${params.amount} USD)` : (patientObj.phone ?? "-"),
      date: dateLabel,
      time: timeLabel,
    });

    // 해외 예약은 한국 휴대폰 번호가 아니라 카카오 알림톡을 보낼 수 없다. 화면 안내와 관리자 알림으로 처리한다.
    const alimtalkResult = isIntl
      ? { ok: false as const, error: "해외 예약 — 알림톡 대상 아님" }
      : patientObj.phone
      ? await sendReservationConfirmedAlimtalk({
          phone: patientObj.phone,
          date: dateLabel,
          time: timeLabel,
        })
      : { ok: false as const, error: "환자 전화번호가 없어 알림톡을 보낼 수 없습니다." };

    // 전화번호가 없어 시도조차 못한 경우도 기록을 남긴다 — 그래야 나중에
    // '왜 알림톡이 안 갔는지' 이 표만 보고 알 수 있다.
    await supabase.from("notifications").insert({
      reservation_id: reservation.id,
      consultation_id: reservation.consultation_id,
      recipient_patient_id: reservation.patient_id,
      channel: "alimtalk",
      template_key: "reservation_confirmed",
      status: alimtalkResult.ok ? "sent" : "failed",
      sent_at: alimtalkResult.ok ? new Date().toISOString() : null,
    });
    if (!alimtalkResult.ok && !isIntl) {
      console.error("알림톡 발송 실패:", alimtalkResult.error);
    }

    // 관리자 화면에서 확인 누를 때까지 계속 울리는 알림 — 새 예약 확정을 놓치지 않도록.
    await supabase.from("admin_alerts").insert({
      reservation_id: reservation.id,
      message: `${patientObj.name}님 예약 확정${isIntl ? ` (${LANG_NAME_KO[resLang]}·${params.amount} USD)` : ""} · ${dateLabel} ${timeLabel}`,
    });

    const adminAlimtalkResult = await sendAdminReservationAlert({ date: dateLabel, time: timeLabel });
    if (!adminAlimtalkResult.ok) {
      console.error("관리자 알림톡 발송 실패:", adminAlimtalkResult.error);
    }
  }

  return {
    ok: true,
    reservation: {
      name: patientObj?.name ?? "-",
      phone: patientObj?.phone ?? "-",
      email: patientObj?.email ?? null,
      when: whenLabel,
      lang: resLang,
    },
  };
}

/** 해외 예약 완료 화면용 — 예약 캘린더와 같은 문구 사전으로 만든다 (영어 예: "Tue, Nov 17 · 2:30 PM (KST)") */
function formatWhenIntlKST(iso: string, lang: Lang) {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  const S = foreignText(lang).schedule;
  const time = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return S.when(d.getUTCMonth(), d.getUTCDate(), S.weekdayShort[d.getUTCDay()], time);
}

function formatWhenKST(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][d.getUTCDay()];
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${weekday}) ${hh}:${mm}`;
}

/** 알림 이메일용으로 날짜와 시간을 따로 뽑는다. */
const formatDateTimeKST = alimtalkLabels;
