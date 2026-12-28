import "server-only";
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
  /** 해외 예약이면 "en" "zh" "ru" — 예약금이 달러($)로 정해지고 이메일을 함께 저장한다. */
  lang?: Lang;
  email?: string;
  /** UI에 표시된 금액: 서버의 새로운 견적과 다르면 주문 생성 전 409. */
  displayedAmount?: number;
  displayedCurrency?: string;
};

export type PendingReservationResult =
  | { ok: true; orderId: string; amount: number; currency: "KRW" | "USD"; orderName: string; customerName: string }
  | { ok: false; error: string; status: number };

/**
 * 결제 전 단계: 슬롯을 선점하고 reservations를 'pending_payment' 상태로 만든다.
 * 실제 결제 승인(confirmTossPayment)이 성공해야 'confirmed'로 바뀐다.
 * 미승인 이탈 주문은 DB 만료 처리로 해제하고, 승인 시도 주문은 결과 확인까지 보존한다.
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

  // Fail closed before writing patient/slot data if the matching migration is absent.
  const { data: protocolVersion, error: protocolError } = await supabase.rpc("toss_confirmation_version");
  if (protocolError || protocolVersion !== 1) {
    return { ok: false, error: "예약 결제 시스템 점검 중입니다. 잠시 후 다시 시도해주세요.", status: 503 };
  }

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
  const cleanup = await expireStaleHeldReservations();
  if (!cleanup.available) {
    return { ok: false, error: "예약 결제 시스템 점검 중입니다. 잠시 후 다시 시도해주세요.", status: 503 };
  }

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
    .upsert(intl && email ? { name, phone, email } : { name, phone }, { onConflict: "phone" })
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

  return {
    ok: true,
    orderId: reservation.id,
    amount,
    currency,
    orderName: intl ? "Facelift In-Person Consultation Fee" : "안면거상술 방문 상담비",
    customerName: name,
  };
}

/** 주문 생성 중 실패한 미승인 주문만 원자적으로 되돌린다. 실패 페이지에서는 호출하지 않는다. */
export async function cancelPendingReservation(orderId: string) {
  const { data, error } = await createAdminClient().rpc("cancel_unstarted_toss_reservation", {
    p_order_id: orderId,
    p_expired_only: false,
  });
  return { ok: !error && data === true };
}

/** DB 크론과 동일한 5분 여유/승인 보호/잠금 규칙을 적용한다. */
export async function expireStaleHeldReservations(): Promise<{ expired: number; available: boolean }> {
  const { data, error } = await createAdminClient().rpc("expire_stale_pending_reservations");
  if (error) {
    // Do not log raw DB messages, order IDs, or patient data.
    console.error("예약 만료 처리 실패", { code: error.code });
    return { expired: 0, available: false };
  }
  return { expired: typeof data === "number" ? data : 0, available: typeof data === "number" };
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
  if (!Number.isSafeInteger(params.amount) || params.amount <= 0 || !params.paymentKey) {
    return { ok: false, error: "Invalid payment amount or order." };
  }
  const expectedCurrency = isIntl ? "USD" : "KRW";
  const rpcParams = {
    p_order_id: params.orderId,
    p_payment_key: params.paymentKey,
    p_amount: params.amount,
    p_currency: expectedCurrency,
  };
  // This transaction must commit before any PG request. Concurrent callbacks
  // receive 'lookup', never a second approval; expiration cannot remove a claim.
  const { data: action, error: claimError } = await supabase.rpc("begin_toss_confirmation", rpcParams);
  if (claimError || !["confirm", "lookup", "paid", "confirmed"].includes(action)) {
    return { ok: false, error: "예약·결제 정보를 확인할 수 없습니다. 다시 결제하지 말고 병원에 문의해주세요." };
  }
  let justConfirmed = false;
  if (action !== "confirmed") {
    if (action !== "paid") {
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`,
      };
      let payment: { orderId?: string; paymentKey?: string; status?: string; totalAmount?: number; currency?: string } | null = null;
      // A network exception may mean the PG already approved. Keep the claim
      // and reconcile with a read; never release a reservation based on timeout.
      if (action === "confirm") {
        try {
          const response = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
            method: "POST",
            headers: { ...headers, "Idempotency-Key": `pdmps-confirm-${params.orderId}` },
            body: JSON.stringify(params),
            cache: "no-store",
            signal: AbortSignal.timeout(15000),
          });
          if (response.ok) payment = await response.json();
        } catch {
          // Fall through to the read-only PG lookup below.
        }
      }
      if (!payment) {
        try {
          const lookup = await fetch(`https://api.tosspayments.com/v1/payments/${encodeURIComponent(params.paymentKey)}`, {
            headers, cache: "no-store", signal: AbortSignal.timeout(10000),
          });
          if (lookup.ok) payment = await lookup.json();
        } catch {
          // Unknown remains protected, including authentication/transport errors.
        }
      }
      if (payment?.orderId !== params.orderId || payment?.paymentKey !== params.paymentKey ||
          payment?.status !== "DONE" || payment?.totalAmount !== params.amount ||
          payment?.currency !== expectedCurrency) {
        return { ok: false, error: "결제 결과를 확인 중입니다. 중복 결제하지 말고 병원에 문의해주세요." };
      }
    }
    // Payment, reservation and slot are one transaction. Zero updated rows are
    // never treated as successful confirmation of a deleted/cancelled order.
    const { data: finalized, error: finishError } = await supabase.rpc("finish_toss_confirmation", rpcParams);
    if (finishError || typeof finalized !== "boolean") {
      return { ok: false, error: "결제 후 예약 확정 처리가 완료되지 않았습니다. 다시 결제하지 말고 병원에 문의해주세요." };
    }
    justConfirmed = finalized;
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
