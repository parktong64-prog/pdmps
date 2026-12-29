"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { consultationStatusMeta, type StatusKey } from "@/lib/admin/status";
import {
  startOfTodayKST,
  startOfTomorrowKST,
  currentWeekRangeKST,
  currentMonthRangeKST,
  formatDateDotKST,
  formatDateTimeKST,
  kstMidnightUTC,
} from "@/lib/admin/time";
import { kstInstant, kstMidnightInstant, kstDateTimeKey, isClosedDay, isSlotInPast, TIMES, alimtalkLabels } from "@/lib/booking";
import { sendReservationConfirmedAlimtalk, sendRescheduledAlimtalk } from "@/lib/notifications/alimtalk";
import { expireStaleHeldReservations } from "@/lib/payments/toss";
import { parseLang, type Lang } from "@/lib/i18n/patient";
import { FUNNEL_LANGS, type FunnelLang } from "@/lib/admin/stats-langs";

const SLOT_DURATION_MIN = 90;
// 현재 단일 시술 · 단일 원장 체계이므로 seed.sql의 고정 id를 그대로 사용한다.
const DOCTOR_ID = "00000000-0000-0000-0000-000000000001";

function revenueLabel(sum: number) {
  if (sum >= 1_000_000) return `${(sum / 1_000_000).toFixed(1)}M`;
  return `${sum.toLocaleString()}원`;
}

// ───────────────────────── 대시보드 ─────────────────────────

export async function getDashboardData() {
  const supabase = createAdminClient();
  const now = new Date();
  const todayStart = startOfTodayKST(now);
  const todayEnd = startOfTomorrowKST(now);
  const week = currentWeekRangeKST(now);
  const month = currentMonthRangeKST(now);

  const results = await Promise.all([
      supabase
        .from("consultations")
        .select("id", { count: "exact", head: true })
        .gte("created_at", todayStart.toISOString())
        .lt("created_at", todayEnd.toISOString()),
      supabase
        .from("consultations")
        .select("id", { count: "exact", head: true })
        .eq("status", "needs_review")
        .is("archived_at", null),
      supabase
        .from("consultations")
        .select("id, status, source, created_at, patients(name)")
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("reservations")
        .select("id, status, reservation_slots!inner(start_at)")
        .gte("reservation_slots.start_at", week.start.toISOString())
        .lt("reservation_slots.start_at", week.end.toISOString()),
      supabase.from("payments").select("amount").eq("status", "paid").neq("currency", "USD").gte("paid_at", month.start.toISOString()).lt("paid_at", month.end.toISOString()),
    ]);
  const [{ count: todayNewConsultations }, { count: needsReviewCount }, { data: recentRows }, { data: weekReservations }, { data: monthPayments }] = results;

  const { count: todayReservations } = await supabase
    .from("reservations")
    .select("id, reservation_slots!inner(start_at)", { count: "exact", head: true })
    .eq("status", "confirmed")
    .gte("reservation_slots.start_at", todayStart.toISOString())
    .lt("reservation_slots.start_at", todayEnd.toISOString());

  const weekTotal = weekReservations?.length ?? 0;
  const weekNoShow = weekReservations?.filter((r) => r.status === "no_show").length ?? 0;
  const noShowRate = weekTotal > 0 ? Math.round((weekNoShow / weekTotal) * 1000) / 10 : 0;

  const monthRevenue = (monthPayments ?? []).reduce((sum, p) => sum + (p.amount ?? 0), 0);

  const recent = (recentRows ?? []).map((r) => {
    const meta = consultationStatusMeta(r.status);
    const patient = r.patients as unknown as { name: string } | { name: string }[] | null;
    const name = Array.isArray(patient) ? patient[0]?.name : patient?.name;
    return {
      id: r.id as string,
      name: name ?? "-",
      meta: `${r.source === "app" ? "앱" : r.source === "admin" ? "관리자" : "웹"} · ${formatDateTimeKST(r.created_at as string)}`,
      status: meta.key,
      label: meta.label,
    };
  });

  // 이번 주 요일별 확정 예약 수 (월~일, 토·일은 정기 휴진)
  const weekLabel = ["월", "화", "수", "목", "금", "토", "일"];
  const weekCounts = new Array(7).fill(0);
  for (const r of weekReservations ?? []) {
    if (r.status !== "confirmed") continue;
    const slot = r.reservation_slots as unknown as { start_at: string } | { start_at: string }[] | null;
    const startAt = Array.isArray(slot) ? slot[0]?.start_at : slot?.start_at;
    if (!startAt) continue;
    const day = new Date(new Date(startAt).getTime() + 9 * 60 * 60 * 1000).getUTCDay(); // 0=일
    const idx = day === 0 ? 6 : day - 1; // 월=0 ... 일=6
    weekCounts[idx]++;
  }
  const week7 = weekLabel.map((d, i) => ({
    d,
    n: i >= 5 ? null : weekCounts[i], // 5:토, 6:일 = 휴진
    busy: i < 5 && weekCounts[i] >= 5,
  }));

  return {
    todayNewConsultations: todayNewConsultations ?? 0,
    todayReservations: todayReservations ?? 0,
    needsReviewCount: needsReviewCount ?? 0,
    noShowRate,
    monthRevenueLabel: revenueLabel(monthRevenue),
    recent,
    week: week7,
  };
}

// ───────────────────────── 상담 관리 ─────────────────────────

export type ConsultationRow = {
  id: string;
  name: string;
  channel: "웹" | "앱" | "관리자";
  status: StatusKey;
  statusLabel: string;
  date: string;
  /** 예약된 일시. 예약이 없으면 "-", 취소된 예약뿐이면 "(취소)"를 붙인다. */
  reservationDate: string;
  flagged: boolean;
};

export async function getConsultations(options?: { includeArchived?: boolean }): Promise<ConsultationRow[]> {
  const supabase = createAdminClient();
  let query = supabase
    .from("consultations")
    .select("id, status, source, created_at, patients(name), reservations(status, reservation_slots(start_at))");
  query = options?.includeArchived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  const { data, error } = await query.order("created_at", { ascending: false });
  if (error || !data) return [];

  return data.map((r) => {
    const meta = consultationStatusMeta(r.status);
    const patient = r.patients as unknown as { name: string } | { name: string }[] | null;
    const name = Array.isArray(patient) ? patient[0]?.name : patient?.name;

    type Resv = { status: string; reservation_slots: { start_at: string } | { start_at: string }[] | null };
    const resvs = (r.reservations ?? []) as unknown as Resv[];
    const chosen = resvs.find((x) => x.status !== "cancelled") ?? resvs[0];
    const slot = Array.isArray(chosen?.reservation_slots) ? chosen.reservation_slots[0] : chosen?.reservation_slots;
    const reservationDate = slot?.start_at
      ? formatDateTimeKST(slot.start_at) + (chosen.status === "cancelled" ? " (취소)" : "")
      : "-";

    return {
      id: r.id as string,
      name: name ?? "-",
      channel: r.source === "app" ? "앱" : r.source === "admin" ? "관리자" : "웹",
      status: meta.key,
      statusLabel: meta.label,
      date: formatDateDotKST(r.created_at as string),
      reservationDate,
      flagged: r.status === "needs_review",
    };
  });
}

/** 보관된 상담을 목록에 다시 노출한다 — 완전 삭제가 아니라 관리자가 실수로 가려졌을 때 되돌리는 용도. */
export async function restoreConsultation(consultationId: string) {
  const supabase = createAdminClient();
  const { error } = await supabase.from("consultations").update({ archived_at: null }).eq("id", consultationId);
  return { ok: !error };
}

// ───────────────────────── 예약 관리 (주간 그리드) ─────────────────────────

export type SlotCell = {
  status: "open" | "booked" | "blocked" | "pending";
  reservationId?: string;
  patientName?: string;
  patientPhone?: string;
  /** 관리자가 직접 입력한 시술명. 비어 있으면 null (온라인 예약은 기본 상담 시술로 간주해 화면에서 보완). */
  procedureName?: string | null;
  /** "admin"이면 관리자가 전화 등으로 직접 등록한 예약 — 온라인 예약(web/app)과 구분해서 보여준다. */
  source?: "web" | "app" | "admin";
};

/** 주어진 로컬 날짜(KST 달력 기준 그 주의 시작일 00:00)부터 7일치 슬롯 맵을 반환. key: `${dateKey}_${time}` */
export async function getWeekSlots(y: number, m: number, d: number): Promise<Record<string, SlotCell>> {
  // 결제 대기중 표시가 방치된 홀드 때문에 계속 남아있지 않도록, 조회할 때마다 만료분을 정리한다.
  await expireStaleHeldReservations();

  const supabase = createAdminClient();
  // y/m/d는 브라우저(KST)에서 뽑아낸 달력 날짜이므로, 서버(UTC)에서 그대로
  // new Date(y, m, d)로 만들면 안 되고 KST 자정 기준 절대 시각으로 변환해야 한다.
  const start = kstMidnightInstant(y, m, d);
  const end = kstMidnightInstant(y, m, d + 7);

  const { data, error } = await supabase
    .from("reservation_slots")
    .select("id, start_at, status, reservations(id, status, cancel_reason, procedure_name, patients(name, phone), consultations(source))")
    .eq("staff_id", DOCTOR_ID)
    .gte("start_at", start.toISOString())
    .lt("start_at", end.toISOString());

  if (error || !data) return {};

  const map: Record<string, SlotCell> = {};
  for (const row of data) {
    const { dateKey: dk, time: tk } = kstDateTimeKey(row.start_at as string);
    const key = `${dk}_${tk}`;
    const resv = row.reservations as unknown as
      | {
          id: string;
          status: string;
          procedure_name: string | null;
          patients: { name: string; phone: string } | { name: string; phone: string }[] | null;
          consultations: { source: string } | { source: string }[] | null;
        }
      | {
          id: string;
          status: string;
          procedure_name: string | null;
          patients: { name: string; phone: string } | { name: string; phone: string }[] | null;
          consultations: { source: string } | { source: string }[] | null;
        }[]
      | null;
    // 취소 후 다시 예약된 슬롯은 예약 행이 여러 개일 수 있으므로 취소되지 않은 것을 우선한다.
    const resvList = Array.isArray(resv) ? resv : resv ? [resv] : [];
    const reservation = resvList.find((r) => r.status !== "cancelled") ?? resvList[0];
    const patient = reservation?.patients;
    const patientObj = Array.isArray(patient) ? patient[0] : patient;
    const consultation = reservation?.consultations;
    const consultationObj = Array.isArray(consultation) ? consultation[0] : consultation;
    const source = consultationObj?.source as SlotCell["source"] | undefined;

    if (row.status === "booked" && reservation && reservation.status !== "cancelled") {
      map[key] = {
        status: "booked",
        reservationId: reservation.id,
        patientName: patientObj?.name,
        patientPhone: patientObj?.phone,
        procedureName: reservation.procedure_name,
        source,
      };
    } else if (row.status === "held" && reservation && reservation.status === "pending_payment") {
      // 결제창으로 이동한 뒤 아직 승인되지 않은 슬롯 — 결제 대기중으로 표시
      map[key] = {
        status: "pending",
        reservationId: reservation.id,
        patientName: patientObj?.name,
        patientPhone: patientObj?.phone,
        procedureName: reservation.procedure_name,
      };
    } else if (row.status === "blocked") {
      map[key] = { status: "blocked" };
    }
    // status === 'open' 이거나 취소되어 다시 열린 슬롯은 맵에 넣지 않음(=기본 "예약 가능")
  }
  return map;
}

function findSlotDate(dateStr: string, time: string) {
  // dateStr/time은 KST 기준 값이므로 kstInstant로 변환한다 — new Date(y, m-1, d, hh, mm)는
  // 서버(UTC)에서 그 벽시계 값을 UTC로 해석해버려 실제 저장된 시각과 9시간 어긋난다.
  const start = kstInstant(dateStr, time);
  const end = new Date(start.getTime() + SLOT_DURATION_MIN * 60 * 1000);
  return { start, end };
}

export async function cancelReservationSlot(dateStr: string, time: string) {
  const supabase = createAdminClient();
  const { start } = findSlotDate(dateStr, time);
  const { data: slot } = await supabase
    .from("reservation_slots")
    .select("id, reservations(id, status, consultation_id)")
    .eq("staff_id", DOCTOR_ID)
    .eq("start_at", start.toISOString())
    .maybeSingle();
  if (!slot) return { ok: false, error: "슬롯을 찾을 수 없습니다." };

  // 같은 슬롯에 취소된 예약이 이미 있고 다시 예약된 경우를 대비해, 아직 취소되지 않은 예약을 대상으로 한다.
  type Resv = { id: string; status: string; consultation_id: string };
  const resv = slot.reservations as unknown as Resv | Resv[] | null;
  const resvList = Array.isArray(resv) ? resv : resv ? [resv] : [];
  const reservation = resvList.find((r) => r.status !== "cancelled");
  if (reservation) {
    const { error: cancelError } = await supabase
      .from("reservations")
      .update({ status: "cancelled", cancel_reason: "관리자 취소" })
      .eq("id", reservation.id);
    if (cancelError) return { ok: false, error: "예약을 취소하지 못했습니다. 결제 승인·대사 진행 여부를 확인해주세요." };
    // 취소된 건은 상담 관리 목록에서 바로 숨긴다 (데이터는 보관함에 남는다).
    await supabase
      .from("consultations")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", reservation.consultation_id)
      .is("archived_at", null);
  }
  const { error: slotError } = await supabase.from("reservation_slots").update({ status: "open" }).eq("id", slot.id);
  return slotError ? { ok: false, error: "예약 시간 해제에 실패했습니다. 결제 상태를 확인해주세요." } : { ok: true };
}

export async function blockSlot(dateStr: string, time: string) {
  const supabase = createAdminClient();
  const { start, end } = findSlotDate(dateStr, time);
  const { data: existing } = await supabase
    .from("reservation_slots")
    .select("id, status")
    .eq("staff_id", DOCTOR_ID)
    .eq("start_at", start.toISOString())
    .maybeSingle();

  if (existing) {
    if (existing.status === "booked" || existing.status === "held") return { ok: false, error: "예약 또는 결제 대기 중인 슬롯입니다." };
    const { data: blocked, error } = await supabase.from("reservation_slots").update({ status: "blocked" }).eq("id", existing.id).eq("status", "open").select("id");
    if (error || (existing.status !== "blocked" && !blocked?.length)) return { ok: false, error: "시간 차단에 실패했습니다. 새로고침 후 확인해주세요." };
  } else {
    // procedures 테이블은 현재 단일 시술이므로 활성 시술 id를 조회해 넣는다.
    const { data: procedure } = await supabase.from("procedures").select("id").eq("is_active", true).limit(1).maybeSingle();
    await supabase.from("reservation_slots").insert({
      procedure_id: procedure?.id ?? null,
      staff_id: DOCTOR_ID,
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      status: "blocked",
    });
  }
  return { ok: true };
}

export async function reopenSlot(dateStr: string, time: string) {
  const supabase = createAdminClient();
  const { start } = findSlotDate(dateStr, time);
  await supabase
    .from("reservation_slots")
    .update({ status: "open" })
    .eq("staff_id", DOCTOR_ID)
    .eq("start_at", start.toISOString())
    .eq("status", "blocked");
  return { ok: true };
}

/** 전화번호 숫자만 뽑아 환자 예약 화면과 같은 하이픈 형식(010-1234-5678)으로 맞춘다. 형식이 안 맞으면 null. */
function normalizeKoreanMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const formatted =
    digits.length === 11 ? `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}` :
    digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : null;
  return formatted && /^01[016789]-\d{3,4}-\d{4}$/.test(formatted) ? formatted : null;
}

/**
 * 관리자가 전화 등으로 받은 예약을 직접 등록한다. 결제 절차 없이 바로 '확정' 상태로 만든다
 * (예약금 결제 기록은 남기지 않는다). 이메일은 선택 입력이며 환자 정보에 저장만 한다.
 * notify가 true(기본)이면 환자에게 예약 확정 안내(알림톡, 실패 시 문자)를 보내고, 하루 전·일주일 전
 * 안내는 매일 도는 크론이 확정 예약 전체를 대상으로 알아서 보낸다.
 * 예약 자체는 성공했지만 안내 발송이 실패한 경우 ok: true와 함께 error에 경고 문구를 담아 돌려준다.
 */
export async function createAdminReservation(input: {
  dateStr: string;
  time: string;
  name: string;
  phone: string;
  email?: string;
  procedureName?: string;
  notify?: boolean;
}) {
  const name = input.name.trim();
  if (!name) return { ok: false, error: "이름을 입력해주세요." };
  const phone = normalizeKoreanMobile(input.phone);
  if (!phone) return { ok: false, error: "전화번호 형식이 올바르지 않습니다. (예: 010-1234-5678)" };
  const procedureName = (input.procedureName ?? "").trim();
  if (procedureName.length > 50) return { ok: false, error: "시술명은 50자 이내로 입력해주세요." };
  const email = (input.email ?? "").trim();
  if (email && (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return { ok: false, error: "이메일 형식이 올바르지 않습니다. (예: name@example.com)" };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateStr) || !TIMES.includes(input.time)) {
    return { ok: false, error: "예약 일시가 올바르지 않습니다." };
  }

  const [dy, dm, dd] = input.dateStr.split("-").map(Number);
  if (isClosedDay(new Date(dy, dm - 1, dd))) return { ok: false, error: "휴진일에는 예약할 수 없습니다." };

  await expireStaleHeldReservations();

  const supabase = createAdminClient();
  const { start, end } = findSlotDate(input.dateStr, input.time);

  const { data: procedure } = await supabase.from("procedures").select("id").eq("is_active", true).limit(1).maybeSingle();
  if (!procedure) return { ok: false, error: "시술 정보를 찾을 수 없습니다." };

  const { data: existingSlot } = await supabase
    .from("reservation_slots")
    .select("id, status")
    .eq("staff_id", DOCTOR_ID)
    .eq("start_at", start.toISOString())
    .maybeSingle();
  if (existingSlot && existingSlot.status !== "open") {
    return { ok: false, error: "이미 예약되었거나 막혀 있는 시간입니다." };
  }

  const { data: patient, error: patientErr } = await supabase
    .from("patients")
    // 이메일은 입력했을 때만 덮어쓴다 (비워 두면 기존에 저장된 이메일을 지우지 않는다).
    .upsert(email ? { name, phone, email } : { name, phone }, { onConflict: "phone" })
    .select("id")
    .single();
  if (patientErr || !patient) return { ok: false, error: "환자 정보 저장에 실패했습니다." };

  const { data: consultation, error: consultationErr } = await supabase
    .from("consultations")
    .insert({ patient_id: patient.id, procedure_id: procedure.id, status: "reserved", source: "admin" })
    .select("id")
    .single();
  if (consultationErr || !consultation) return { ok: false, error: "상담 정보 저장에 실패했습니다." };

  const rollbackConsultation = () => supabase.from("consultations").delete().eq("id", consultation.id);

  let slotId: string;
  if (existingSlot) {
    const { data: updated } = await supabase
      .from("reservation_slots")
      .update({ status: "booked" })
      .eq("id", existingSlot.id)
      .eq("status", "open")
      .select("id")
      .maybeSingle();
    if (!updated) {
      await rollbackConsultation();
      return { ok: false, error: "방금 다른 예약이 들어온 시간입니다. 새로고침 후 다시 시도해주세요." };
    }
    slotId = updated.id;
  } else {
    const { data: inserted, error: insertErr } = await supabase
      .from("reservation_slots")
      .insert({
        procedure_id: procedure.id,
        staff_id: DOCTOR_ID,
        start_at: start.toISOString(),
        end_at: end.toISOString(),
        status: "booked",
      })
      .select("id")
      .single();
    if (insertErr || !inserted) {
      await rollbackConsultation();
      return {
        ok: false,
        error: insertErr?.code === "23505" ? "방금 다른 예약이 들어온 시간입니다. 새로고침 후 다시 시도해주세요." : "예약 시간 등록에 실패했습니다.",
      };
    }
    slotId = inserted.id;
  }

  const { data: newReservation, error: reservationErr } = await supabase
    .from("reservations")
    .insert({
      slot_id: slotId,
      consultation_id: consultation.id,
      patient_id: patient.id,
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      procedure_name: procedureName || null,
    })
    .select("id")
    .single();
  if (reservationErr || !newReservation) {
    await supabase.from("reservation_slots").update({ status: "open" }).eq("id", slotId);
    await rollbackConsultation();
    return { ok: false, error: "예약 생성에 실패했습니다." };
  }

  // 관리자 직접 등록도 다른 관리자·직원이 놓치지 않도록 동일하게 알림을 남긴다.
  await supabase.from("admin_alerts").insert({
    reservation_id: newReservation.id,
    message: `${name}님 예약 등록(관리자) · ${formatDateTimeKST(start.toISOString())}`,
  });

  // 환자에게 예약 확정 안내. 실패해도 예약 등록은 이미 끝났으므로 경고만 돌려준다.
  if (input.notify !== false) {
    const { dateLabel, timeLabel } = alimtalkLabels(start.toISOString());
    // 승인된 알림톡 문구("[PDM박동만성형외과] #{날짜} #{시간} 상담 예약이 확정되었습니다.")에는 시술명이 없어
    // 시술명을 입력했는지와 관계없이 항상 알림톡으로 보낸다.
    const sent = await sendReservationConfirmedAlimtalk({ phone, date: dateLabel, time: timeLabel });
    await supabase.from("notifications").insert({
      reservation_id: newReservation.id,
      consultation_id: consultation.id,
      recipient_patient_id: patient.id,
      channel: "alimtalk",
      template_key: "reservation_confirmed",
      status: sent.ok ? "sent" : "failed",
      sent_at: sent.ok ? new Date().toISOString() : null,
    });
    if (!sent.ok) {
      console.error("수기 예약 확정 안내 발송 실패:", sent.error);
      return {
        ok: true,
        error: "예약은 등록됐지만 환자에게 보내는 예약 확정 안내 발송에 실패했습니다. 알림톡 발송 화면에서 다시 보내주세요.",
      };
    }
  }

  return { ok: true };
}

/**
 * 예약자가 날짜 연기(변경)를 요청했을 때, 확정된 예약을 새 날짜·시간으로 옮긴다. 예약금을 다시 받지 않고
 * 같은 예약 기록이 새 슬롯으로 이동하며, 기존 슬롯은 자동으로 다시 열린다. notify가 true(기본)이면
 * 새 일시로 일정 변경 안내 알림톡을 보낸다.
 * 서버 액션은 바깥에서도 호출될 수 있어 관리자 로그인을 한 번 더 확인한다.
 */
export async function rescheduleReservation(input: {
  fromDateStr: string;
  fromTime: string;
  toDateStr: string;
  toTime: string;
  notify?: boolean;
}) {
  const auth = await (await createClient()).auth.getUser();
  if (!auth.data.user) return { ok: false, error: "로그인이 필요합니다." };

  const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!isDate(input.fromDateStr) || !isDate(input.toDateStr) || !TIMES.includes(input.fromTime) || !TIMES.includes(input.toTime)) {
    return { ok: false, error: "예약 일시가 올바르지 않습니다." };
  }
  if (input.fromDateStr === input.toDateStr && input.fromTime === input.toTime) {
    return { ok: false, error: "현재 예약과 같은 일시입니다. 다른 날짜나 시간을 선택해주세요." };
  }
  const [ty, tm, td] = input.toDateStr.split("-").map(Number);
  if (isClosedDay(new Date(ty, tm - 1, td))) return { ok: false, error: "휴진일로는 옮길 수 없습니다." };
  if (isSlotInPast(input.toDateStr, input.toTime)) return { ok: false, error: "이미 지난 시간으로는 옮길 수 없습니다." };

  await expireStaleHeldReservations();

  const supabase = createAdminClient();
  const from = findSlotDate(input.fromDateStr, input.fromTime);
  const to = findSlotDate(input.toDateStr, input.toTime);

  const { data: fromSlot } = await supabase
    .from("reservation_slots")
    .select(
      "id, reservations(id, status, consultation_id, patient_id, procedure_name, patients(name, phone), consultations(source))",
    )
    .eq("staff_id", DOCTOR_ID)
    .eq("start_at", from.start.toISOString())
    .maybeSingle();
  if (!fromSlot) return { ok: false, error: "기존 예약을 찾을 수 없습니다. 새로고침 후 다시 시도해주세요." };

  type Joined<T> = T | T[] | null;
  type Resv = {
    id: string;
    status: string;
    consultation_id: string;
    patient_id: string;
    procedure_name: string | null;
    patients: Joined<{ name: string; phone: string }>;
    consultations: Joined<{ source: string }>;
  };
  const one = <T,>(v: Joined<T>): T | undefined => (Array.isArray(v) ? v[0] : (v ?? undefined));
  const resvList = (Array.isArray(fromSlot.reservations) ? fromSlot.reservations : fromSlot.reservations ? [fromSlot.reservations] : []) as unknown as Resv[];
  const reservation = resvList.find((r) => r.status === "confirmed");
  if (!reservation) return { ok: false, error: "확정된 예약만 날짜를 옮길 수 있습니다." };
  const patient = one(reservation.patients);

  const { data: procedure } = await supabase.from("procedures").select("id").eq("is_active", true).limit(1).maybeSingle();
  if (!procedure) return { ok: false, error: "시술 정보를 찾을 수 없습니다." };

  // 새 슬롯 확보 — 이미 있는 슬롯은 '열림'일 때만, 없으면 새로 만든다.
  const { data: targetSlot } = await supabase
    .from("reservation_slots")
    .select("id, status")
    .eq("staff_id", DOCTOR_ID)
    .eq("start_at", to.start.toISOString())
    .maybeSingle();
  if (targetSlot && targetSlot.status !== "open") {
    return { ok: false, error: "옮기려는 시간이 이미 예약되었거나 막혀 있습니다." };
  }

  let newSlotId: string;
  let createdNewSlot = false;
  if (targetSlot) {
    const { data: claimed } = await supabase
      .from("reservation_slots")
      .update({ status: "booked" })
      .eq("id", targetSlot.id)
      .eq("status", "open")
      .select("id")
      .maybeSingle();
    if (!claimed) return { ok: false, error: "방금 다른 예약이 들어온 시간입니다. 새로고침 후 다시 시도해주세요." };
    newSlotId = claimed.id;
  } else {
    const { data: inserted, error: insertErr } = await supabase
      .from("reservation_slots")
      .insert({
        procedure_id: procedure.id,
        staff_id: DOCTOR_ID,
        start_at: to.start.toISOString(),
        end_at: to.end.toISOString(),
        status: "booked",
      })
      .select("id")
      .single();
    if (insertErr || !inserted) {
      return {
        ok: false,
        error: insertErr?.code === "23505" ? "방금 다른 예약이 들어온 시간입니다. 새로고침 후 다시 시도해주세요." : "예약 시간 등록에 실패했습니다.",
      };
    }
    newSlotId = inserted.id;
    createdNewSlot = true;
  }

  const { error: moveErr } = await supabase.from("reservations").update({ slot_id: newSlotId }).eq("id", reservation.id);
  if (moveErr) {
    if (createdNewSlot) await supabase.from("reservation_slots").delete().eq("id", newSlotId);
    else await supabase.from("reservation_slots").update({ status: "open" }).eq("id", newSlotId);
    return { ok: false, error: "예약 날짜 변경에 실패했습니다." };
  }

  // 기존 시간은 다시 열고, 이전 날짜 기준으로 이미 나간 하루 전·일주일 전 안내 기록은 지워
  // 새 날짜에 맞춰 안내가 다시 나가도록 한다(중복 발송 방지가 이 기록으로 동작한다).
  await supabase.from("reservation_slots").update({ status: "open" }).eq("id", fromSlot.id);
  await supabase.from("notifications").delete().eq("reservation_id", reservation.id).in("template_key", ["reminder_d1", "reminder_d7"]);

  await supabase.from("admin_alerts").insert({
    reservation_id: reservation.id,
    message: `${patient?.name ?? "환자"}님 예약 날짜 변경 · ${formatDateTimeKST(from.start.toISOString())} → ${formatDateTimeKST(to.start.toISOString())}`,
  });

  if (input.notify === false || !patient?.phone) return { ok: true };

  const { dateLabel, timeLabel } = alimtalkLabels(to.start.toISOString());
  const sent = await sendRescheduledAlimtalk({ phone: patient.phone, date: dateLabel, time: timeLabel });
  await supabase.from("notifications").insert({
    reservation_id: reservation.id,
    consultation_id: reservation.consultation_id,
    recipient_patient_id: reservation.patient_id,
    channel: "alimtalk",
    template_key: "rescheduled",
    status: sent.ok ? "sent" : "failed",
    sent_at: sent.ok ? new Date().toISOString() : null,
  });
  if (!sent.ok) {
    console.error("예약 날짜 변경 안내 발송 실패:", sent.error);
    return {
      ok: true,
      error: "날짜는 변경됐지만 환자에게 보내는 안내 발송에 실패했습니다. 알림톡 발송 화면에서 다시 보내주세요.",
    };
  }
  return { ok: true };
}

export type SlotRef = { dateStr: string; time: string };

/** 여러 슬롯을 한 번에 막는다. 이미 예약된 슬롯 등 실패한 항목은 건너뛰고 첫 오류 메시지를 함께 돌려준다. */
export async function blockSlots(items: SlotRef[]) {
  const results = await Promise.all(items.map((it) => blockSlot(it.dateStr, it.time)));
  const failed = results.filter((r) => !r.ok);
  return { ok: failed.length === 0, error: failed[0]?.error, failedCount: failed.length };
}

/** 여러 슬롯의 차단을 한 번에 푼다. */
export async function reopenSlots(items: SlotRef[]) {
  await Promise.all(items.map((it) => reopenSlot(it.dateStr, it.time)));
  return { ok: true };
}

// ───────────────────────── 환자 관리 ─────────────────────────

async function patientAccess() {
  const { data, error } = await (await createClient()).auth.getUser();
  if (error || !data.user || data.user.is_anonymous) return null;
  // 사용자가 직접 수정할 수 있는 user_metadata는 권한 판단에 쓰지 않는다.
  return { canRevealPhones: data.user.app_metadata?.role === "admin" };
}

function maskPatientPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (/^01\d{8,9}$/.test(digits)) return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
  return digits.length > 4 ? `****-${digits.slice(-4)}` : "****";
}

// 현재 목록 또는 상세에서 요청한 번호만 반환한다. 매 요청마다 서버에서 권한을 재확인한다.
export async function revealPatientPhones(
  scope: "active" | "archived" | { patientId: string },
): Promise<Record<string, string> | null> {
  if (!(await patientAccess())?.canRevealPhones) return null;
  let query = createAdminClient().from("patients").select("id, phone");
  if (scope === "active") query = query.is("archived_at", null);
  else if (scope === "archived") query = query.not("archived_at", "is", null);
  else if (typeof scope?.patientId === "string" && scope.patientId) query = query.eq("id", scope.patientId);
  else return null;

  const { data, error } = await query;
  if (error || !data) return null;
  return Object.fromEntries(data.map((p) => [p.id, p.phone as string]));
}

export type PatientListRow = {
  id: string;
  name: string;
  phone: string;
  visits: number;
  reservations: number;
  /** 가장 가까운 예정 예약(없으면 가장 최근 지난 예약). 취소된 예약뿐이면 "(취소)"를 붙이고, 없으면 "-". */
  reservationDate: string;
  last: string;
  needsReview: boolean;
};

function pickReservationDate<T extends { status: string; reservation_slots: unknown }>(
  reservations: T[],
  nowMs: number,
  startOf: (r: T) => string | null,
): string {
  const dated = reservations.map((r) => ({ status: r.status, startAt: startOf(r) })).filter((r) => r.startAt) as {
    status: string;
    startAt: string;
  }[];
  const active = dated.filter((r) => r.status !== "cancelled");
  const time = (r: { startAt: string }) => new Date(r.startAt).getTime();
  const upcoming = active.filter((r) => time(r) >= nowMs).sort((a, b) => time(a) - time(b))[0];
  const latestPast = active.sort((a, b) => time(b) - time(a))[0];
  const chosen = upcoming ?? latestPast;
  if (chosen) return formatDateTimeKST(chosen.startAt);
  const cancelled = dated.sort((a, b) => time(b) - time(a))[0];
  return cancelled ? `${formatDateTimeKST(cancelled.startAt)} (취소)` : "-";
}

export async function getPatientsList(options?: { includeArchived?: boolean }) {
  const access = await patientAccess();
  if (!access) return null;
  const supabase = createAdminClient();
  let patientsQuery = supabase.from("patients").select("id, name, phone, created_at, archived_at");
  patientsQuery = options?.includeArchived
    ? patientsQuery.not("archived_at", "is", null)
    : patientsQuery.is("archived_at", null);

  const [{ data: patients }, { data: consultations }, { data: reservations }] = await Promise.all([
    patientsQuery,
    supabase.from("consultations").select("id, patient_id, status, created_at"),
    supabase.from("reservations").select("id, patient_id, created_at, status, reservation_slots(start_at)"),
  ]);
  if (!patients) return null;

  const nowMs = Date.now();
  const startOf = (r: { reservation_slots: unknown }) => {
    const slot = r.reservation_slots as { start_at: string } | { start_at: string }[] | null;
    return (Array.isArray(slot) ? slot[0] : slot)?.start_at ?? null;
  };

  const rows: PatientListRow[] = patients
    .map((p) => {
      const myConsultations = (consultations ?? []).filter((c) => c.patient_id === p.id);
      const myReservations = (reservations ?? []).filter((r) => r.patient_id === p.id);
      // "최근 활동"은 실제 상담/예약 활동 기준. 둘 다 없으면 환자 등록일로 대체.
      const activityDates = [...myConsultations.map((c) => c.created_at as string), ...myReservations.map((r) => r.created_at as string)];
      const lastActivity = activityDates.length > 0 ? activityDates.sort().at(-1)! : (p.created_at as string);
      return {
        id: p.id as string,
        name: p.name as string,
        phone: maskPatientPhone(p.phone),
        visits: myConsultations.length,
        reservations: myReservations.length,
        reservationDate: pickReservationDate(myReservations, nowMs, startOf),
        last: formatDateDotKST(lastActivity),
        lastActivityRaw: lastActivity,
        needsReview: myConsultations.some((c) => c.status === "needs_review"),
      };
    })
    .sort((a, b) => (a.lastActivityRaw < b.lastActivityRaw ? 1 : -1))
    .map(({ lastActivityRaw, ...rest }) => {
      void lastActivityRaw;
      return rest;
    });
  return { ...access, rows };
}

/** 완전 삭제 대신 목록에서만 숨긴다 — 상담·예약·결제 이력은 보존됨. */
export async function archivePatient(patientId: string) {
  const supabase = createAdminClient();
  const { error } = await supabase.from("patients").update({ archived_at: new Date().toISOString() }).eq("id", patientId);
  return { ok: !error };
}

export async function restorePatient(patientId: string) {
  const supabase = createAdminClient();
  const { error } = await supabase.from("patients").update({ archived_at: null }).eq("id", patientId);
  return { ok: !error };
}

export type PatientDetail = {
  canRevealPhones: boolean;
  id: string;
  name: string;
  phone: string;
  email: string | null;
  archivedAt: string | null;
  visits: number;
  reservationsCount: number;
  concern: string;
  hope: string;
  history: string;
  ai: { severity: number; label: string; areas: string[]; needsReview: boolean; hasData: boolean };
  reservationList: { when: string; status: "confirmed" | "pending" | "cancelled"; label: string }[];
  paymentList: { type: string; amount: number; currency: "KRW" | "USD"; status: string; date: string }[];
  photos: number;
};

export async function getPatientDetail(patientId: string): Promise<PatientDetail | null> {
  const access = await patientAccess();
  if (!access) return null;
  const supabase = createAdminClient();
  const { data: patient } = await supabase.from("patients").select("id, name, phone, email, archived_at").eq("id", patientId).single();
  if (!patient) return null;

  const { data: consultations } = await supabase
    .from("consultations")
    .select("id, status")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });
  const consultationIds = (consultations ?? []).map((c) => c.id as string);

  const { data: answers } = consultationIds.length
    ? await supabase
        .from("consultation_answers")
        .select("answer_text, questionnaire_fields(label)")
        .in("consultation_id", consultationIds)
    : { data: [] as { answer_text: string | null; questionnaire_fields: { label: string } | { label: string }[] | null }[] };

  function answerFor(label: string) {
    const row = (answers ?? []).find((a) => {
      const f = a.questionnaire_fields as unknown as { label: string } | { label: string }[] | null;
      const fLabel = Array.isArray(f) ? f[0]?.label : f?.label;
      return fLabel === label;
    });
    return row?.answer_text?.trim() || "미입력";
  }

  const { data: photos } = consultationIds.length
    ? await supabase.from("consultation_photos").select("id").in("consultation_id", consultationIds)
    : { data: [] as { id: string }[] };
  const photoIds = (photos ?? []).map((p) => p.id as string);

  const { data: aiRows } = photoIds.length
    ? await supabase.from("ai_photo_analyses").select("severity_score, severity_label, concern_areas, needs_review").in("consultation_photo_id", photoIds)
    : { data: [] as { severity_score: number | null; severity_label: string | null; concern_areas: string[]; needs_review: boolean }[] };
  const ai = (aiRows ?? [])[0];

  const { data: reservations } = await supabase
    .from("reservations")
    .select("id, status, reservation_slots(start_at)")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });
  const reservationIds = (reservations ?? []).map((r) => r.id as string);

  const { data: payments } = reservationIds.length
    ? await supabase.from("payments").select("type, amount, currency, status, paid_at, created_at, refundable").in("reservation_id", reservationIds)
    : { data: [] as { type: string; amount: number; currency: string | null; status: string; paid_at: string | null; created_at: string; refundable: boolean }[] };

  const RES_STATUS: Record<string, { status: "confirmed" | "pending" | "cancelled"; label: string }> = {
    confirmed: { status: "confirmed", label: "확정" },
    pending_payment: { status: "pending", label: "결제대기" },
    changed: { status: "confirmed", label: "일정변경" },
    cancelled: { status: "cancelled", label: "취소" },
    completed: { status: "confirmed", label: "완료" },
    no_show: { status: "cancelled", label: "노쇼" },
  };

  const PAY_STATUS_LABEL: Record<string, string> = {
    pending: "대기",
    paid: "결제완료",
    cancelled: "취소",
    refunded: "환불",
    failed: "실패",
  };

  return {
    ...access,
    id: patient.id as string,
    name: patient.name as string,
    phone: maskPatientPhone(patient.phone),
    email: (patient.email as string | null) ?? null,
    archivedAt: patient.archived_at as string | null,
    visits: consultations?.length ?? 0,
    reservationsCount: reservations?.length ?? 0,
    concern: answerFor("고민 부위"),
    hope: answerFor("희망 사항"),
    history: answerFor("기존 시술 이력"),
    ai: {
      severity: ai?.severity_score ?? 0,
      label: ai?.severity_label === "mild" ? "경미" : ai?.severity_label === "severe" ? "심함" : ai?.severity_label === "moderate" ? "중등도" : "분석 대기중",
      areas: ai?.concern_areas ?? [],
      needsReview: ai?.needs_review ?? false,
      hasData: !!ai,
    },
    reservationList: (reservations ?? []).map((r) => {
      const slot = r.reservation_slots as unknown as { start_at: string } | { start_at: string }[] | null;
      const startAt = Array.isArray(slot) ? slot[0]?.start_at : slot?.start_at;
      const meta = RES_STATUS[r.status as string] ?? { status: "pending" as const, label: r.status as string };
      return { when: startAt ? formatDateTimeKST(startAt) : "-", status: meta.status, label: meta.label };
    }),
    paymentList: (payments ?? []).map((p) => ({
      type: p.type === "deposit" ? "예약금" : "시술비",
      amount: p.amount,
      currency: p.currency === "USD" ? ("USD" as const) : ("KRW" as const),
      status: PAY_STATUS_LABEL[p.status] ?? p.status,
      date: p.paid_at ? formatDateDotKST(p.paid_at) : "-",
    })),
    photos: photoIds.length,
  };
}

// ───────────────────────── 결제·매출 관리 ─────────────────────────

export type PaymentRow = {
  id: string;
  patient: string;
  type: "예약금" | "시술비";
  amount: number;
  currency: "KRW" | "USD";
  method: string;
  date: string;
  status: "pending" | "paid" | "refunded" | "failed" | "cancelled";
  statusLabel: string;
  refundable: boolean;
};

export type PaymentStats = { totalRevenue: number; totalCount: number; refundedSum: number; successRate: number };

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function getPayments(options?: {
  includeArchived?: boolean;
  /** 조회 기간 시작일 (KST, YYYY-MM-DD, 포함). from/to 중 하나라도 있으면 기간 조회로 본다. */
  from?: string;
  /** 조회 기간 마지막 날 (KST, YYYY-MM-DD, 포함) */
  to?: string;
}): Promise<{ rows: PaymentRow[]; revenue: { d: string; v: number }[]; stats: PaymentStats }> {
  const supabase = createAdminClient();
  const { data: allData, error } = await supabase
    .from("payments")
    .select(
      "id, type, amount, currency, status, pg_provider, paid_at, created_at, refundable, reservations(patients(name), reservation_slots(start_at))",
    )
    .order("created_at", { ascending: false });

  if (error || !allData) return { rows: [], revenue: [], stats: { totalRevenue: 0, totalCount: 0, refundedSum: 0, successRate: 0 } };

  // 기간 조회: 결제일(결제 승인 시각, 없으면 생성 시각)이 KST 기준 from~to 날짜에 드는 결제만 본다.
  // 기간을 정하면 그 기간의 내역을 빠짐없이 봐야 하므로 보관 여부와 상관없이 목록에 모두 보여주고,
  // 상단 지표도 그 기간 기준으로 계산한다. 최근 7일 매출 추이 그래프는 기간과 상관없이 그대로 둔다.
  const from = options?.from && DATE_ONLY_RE.test(options.from) ? new Date(`${options.from}T00:00:00+09:00`).getTime() : null;
  const to = options?.to && DATE_ONLY_RE.test(options.to) ? new Date(`${options.to}T00:00:00+09:00`).getTime() + 24 * 60 * 60 * 1000 : null;
  const ranged = from !== null || to !== null;
  const data = ranged
    ? allData.filter((p) => {
        const at = new Date((p.paid_at ?? p.created_at) as string).getTime();
        return (from === null || at >= from) && (to === null || at < to);
      })
    : allData;

  const STATUS_LABEL: Record<string, string> = {
    pending: "대기",
    paid: "결제완료",
    refunded: "환불",
    failed: "실패",
    cancelled: "취소",
  };

  // 매출 추이는 보관 여부와 무관하게 전체 결제 기록 기준으로 계산한다 — 목록에서만 숨기고
  // 통계는 왜곡되지 않도록. 목록은 예약일이 7일 넘게 지난 결제를 숨긴다. (상담 관리의 보관 여부와는
  // 따로 본다: 취소된 예약의 예약금처럼 상담 목록에서는 바로 사라져도 결제 내역은 정산을 위해 남아 있어야 한다.)
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const rows: PaymentRow[] = data
    .filter((p) => {
      const resv = p.reservations as unknown as
        | { reservation_slots: { start_at: string } | { start_at: string }[] | null }
        | { reservation_slots: { start_at: string } | { start_at: string }[] | null }[]
        | null;
      const reservation = Array.isArray(resv) ? resv[0] : resv;
      const slot = reservation?.reservation_slots;
      const startAt = (Array.isArray(slot) ? slot[0] : slot)?.start_at;
      const archived = !!startAt && new Date(startAt).getTime() < cutoff;
      if (ranged) return true;
      return options?.includeArchived ? archived : !archived;
    })
    .map((p) => {
      const resv = p.reservations as unknown as
        | { patients: { name: string } | { name: string }[] | null }
        | { patients: { name: string } | { name: string }[] | null }[]
        | null;
      const reservation = Array.isArray(resv) ? resv[0] : resv;
      const patient = reservation?.patients;
      const patientObj = Array.isArray(patient) ? patient[0] : patient;
      return {
        id: p.id as string,
        patient: patientObj?.name ?? "-",
        type: p.type === "deposit" ? "예약금" : "시술비",
        amount: p.amount as number,
        currency: p.currency === "USD" ? ("USD" as const) : ("KRW" as const),
        method: p.pg_provider ?? "-",
        date: p.paid_at ? formatDateDotKST(p.paid_at) : p.created_at ? formatDateDotKST(p.created_at) : "-",
        status: p.status as PaymentRow["status"],
        statusLabel: STATUS_LABEL[p.status as string] ?? p.status,
        refundable: p.refundable as boolean,
      };
    });

  // 최근 7일(KST) 매출 추이
  const days: { d: string; v: number }[] = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const dayStart = startOfTodayKST(new Date(now.getTime() - i * 24 * 60 * 60 * 1000));
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const sum = allData
      .filter((p) => p.status === "paid" && p.currency !== "USD" && p.paid_at && new Date(p.paid_at) >= dayStart && new Date(p.paid_at) < dayEnd)
      .reduce((acc, p) => acc + (p.amount as number), 0);
    const kst = new Date(dayStart.getTime() + 9 * 60 * 60 * 1000);
    days.push({ d: `${kst.getUTCMonth() + 1}/${kst.getUTCDate()}`, v: sum });
  }

  // 상단 요약 지표(누적 매출 등)는 보관함 토글과 무관하게 항상 전체 결제 기록 기준으로 낸다 —
  // 목록에서 오래된 건을 숨긴다고 해서 누적 매출이 줄어든 것처럼 보이면 안 되기 때문.
  // (기간을 정했으면 data가 이미 그 기간으로 좁혀져 있어 기간 지표가 된다.)
  // 매출 합계는 원화(KRW) 결제만 — 영어 예약금($)은 목록에만 표시한다.
  const paidAll = data.filter((p) => p.status === "paid" && p.currency !== "USD");
  const krwCount = data.filter((p) => p.currency !== "USD").length;
  const stats = {
    totalRevenue: paidAll.reduce((sum, p) => sum + (p.amount as number), 0),
    totalCount: data.filter((p) => p.currency !== "USD").length,
    refundedSum: data.filter((p) => p.status === "refunded" && p.currency !== "USD").reduce((sum, p) => sum + (p.amount as number), 0),
    successRate: krwCount > 0 ? Math.round((paidAll.length / krwCount) * 1000) / 10 : 0,
  };

  return { rows, revenue: days, stats };
}

export async function refundPayment(paymentId: string) {
  const supabase = createAdminClient();
  await supabase.from("payments").update({ status: "refunded" }).eq("id", paymentId);
  return { ok: true };
}

// ───────────────────────── 설정 · 시술 항목 ─────────────────────────

export async function getProcedureSettings() {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("procedures")
    .select("id, name, base_price, deposit_amount, is_active")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  return data;
}

export async function updateProcedureSettings(input: { id: string; name: string; base_price: number; deposit_amount: number; is_active: boolean }) {
  const supabase = createAdminClient();
  const { error } = await supabase
    .from("procedures")
    .update({
      name: input.name,
      base_price: input.base_price,
      deposit_amount: input.deposit_amount,
      is_active: input.is_active,
    })
    .eq("id", input.id);
  return { ok: !error, error: error?.message };
}

/** 언어별 안내 영상. 한국어(ko) 화면과 영어(en) 화면이 서로 다른 영상을 쓴다. */
export async function getActiveVideo(lang: Lang = "ko") {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("procedure_videos")
    .select("id, title, duration_sec, is_active, video_url")
    .eq("is_active", true)
    .eq("lang", lang)
    .order("sort_order", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data;
}

export async function updateVideoTitle(id: string, title: string) {
  const supabase = createAdminClient();
  const { error } = await supabase.from("procedure_videos").update({ title }).eq("id", id);
  return { ok: !error, error: error?.message };
}

// ───────────────────────── 통계 · 퍼널 ─────────────────────────

const FUNNEL_STAGE_META: { key: string; label: string }[] = [
  { key: "home", label: "홈 화면 방문" },
  { key: "intro_video", label: "수술 방법 안내 시청" },
  { key: "steps", label: "진행 과정 확인" },
  { key: "simulation", label: "AI 시뮬레이션" },
  { key: "schedule", label: "예약 일정 선택" },
  { key: "reservation_created", label: "예약 신청(결제 화면 진입)" },
  { key: "payment_confirmed", label: "예약금 결제 완료" },
];

export type FunnelStage = { key: string; label: string; count: number; pct: number };

/**
 * 주어진 기간(KST 기준, from~to 둘 다 포함) 동안 방문자가 각 단계까지 얼마나 왔는지를
 * 전체와 언어별(한국어·영어·중국어·러시아어)로 집계한다. 각 언어에서 home 단계 방문자 수를 100%로 둔다.
 * home~schedule은 익명 방문 추적(funnel_events), 예약 신청/결제 완료는 실제 reservations
 * 테이블 기준이다. 언어 구분 이전에 쌓인 방문 기록(lang이 비어 있음)은 "전체"에만 들어간다.
 */
export async function getFunnelStats(fromDate: string, toDate: string): Promise<Record<FunnelLang, FunnelStage[]>> {
  const supabase = createAdminClient();

  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const start = kstMidnightUTC(fy, fm - 1, fd);
  const end = kstMidnightUTC(ty, tm - 1, td + 1); // to일 끝까지 포함(다음날 0시 미만)

  const { data: events } = await supabase
    .from("funnel_events")
    .select("session_id, event, lang")
    .gte("created_at", start.toISOString())
    .lt("created_at", end.toISOString());

  // 언어 → 이벤트 → 방문자 집합
  const visitors = new Map<FunnelLang, Map<string, Set<string>>>();
  const add = (lang: FunnelLang, event: string, sid: string) => {
    if (!visitors.has(lang)) visitors.set(lang, new Map());
    const m = visitors.get(lang)!;
    if (!m.has(event)) m.set(event, new Set());
    m.get(event)!.add(sid);
  };
  for (const row of events ?? []) {
    add("all", row.event, row.session_id);
    if (row.lang) add(row.lang as FunnelLang, row.event, row.session_id);
  }

  const { data: reservations } = await supabase
    .from("reservations")
    .select("patient_id, status, lang")
    .gte("created_at", start.toISOString())
    .lt("created_at", end.toISOString());

  const created = new Map<FunnelLang, Set<string>>();
  const confirmed = new Map<FunnelLang, Set<string>>();
  const put = (map: Map<FunnelLang, Set<string>>, lang: FunnelLang, id: string) => {
    if (!map.has(lang)) map.set(lang, new Set());
    map.get(lang)!.add(id);
  };
  for (const r of reservations ?? []) {
    const lang = parseLang(r.lang);
    put(created, "all", r.patient_id);
    put(created, lang, r.patient_id);
    if (r.status === "confirmed") {
      put(confirmed, "all", r.patient_id);
      put(confirmed, lang, r.patient_id);
    }
  }

  const result = {} as Record<FunnelLang, FunnelStage[]>;
  for (const lang of FUNNEL_LANGS) {
    const counts: Record<string, number> = {};
    for (const key of ["home", "intro_video", "steps", "simulation", "schedule"]) {
      counts[key] = visitors.get(lang)?.get(key)?.size ?? 0;
    }
    counts.reservation_created = created.get(lang)?.size ?? 0;
    counts.payment_confirmed = confirmed.get(lang)?.size ?? 0;
    const base = counts.home || Math.max(...Object.values(counts), 1);
    result[lang] = FUNNEL_STAGE_META.map((s) => {
      const count = counts[s.key] ?? 0;
      return { key: s.key, label: s.label, count, pct: base > 0 ? Math.round((count / base) * 1000) / 10 : 0 };
    });
  }
  return result;
}

// ───────────────────────── 통계 · AI 접근 ─────────────────────────

export type AiAccessRow = { day: string; aiName: string; kind: "referral" | "crawler" | "search"; site: string; count: number };

/**
 * 주어진 기간(KST, from~to 포함) 동안 AI를 통한 접근을 (날짜 × AI × 구분 × 사이트)별 건수로 돌려준다.
 * kind: referral = AI 답변 링크를 눌러 들어온 방문, crawler = AI 봇이 페이지를 읽어 간 요청, search = 구글·네이버·빙 검색 봇이 읽어 간 요청.
 */
export async function getAiAccessStats(fromDate: string, toDate: string): Promise<AiAccessRow[]> {
  const supabase = createAdminClient();
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const start = kstMidnightUTC(fy, fm - 1, fd);
  const end = kstMidnightUTC(ty, tm - 1, td + 1);

  const { data } = await supabase.rpc("ai_access_daily", {
    p_from: start.toISOString(),
    p_to: end.toISOString(),
  });

  return (data ?? []).map((r: { day: string; ai_name: string; kind: string; site: string; cnt: number | string }) => ({
    day: r.day,
    aiName: r.ai_name,
    kind: r.kind === "crawler" || r.kind === "search" ? (r.kind as "crawler" | "search") : ("referral" as const),
    site: r.site,
    count: Number(r.cnt),
  }));
}

// ───────────────────────── 통계 · 홈페이지 방문 ─────────────────────────

export type HomepageVisitSummary = { site: string; visitors: number; views: number };
export type HomepageVisitDaily = { day: string; site: string; visitors: number; views: number };

/**
 * 주어진 기간(KST, from~to 포함) 동안 홈페이지(imweb 4개 사이트)의 일반 방문을
 * 사이트별 합계(기간 중 고유 방문자 · 페이지뷰)와 날짜별로 돌려준다.
 */
export async function getHomepageVisitStats(
  fromDate: string,
  toDate: string,
): Promise<{ summary: HomepageVisitSummary[]; daily: HomepageVisitDaily[] }> {
  const supabase = createAdminClient();
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const args = {
    p_from: kstMidnightUTC(fy, fm - 1, fd).toISOString(),
    p_to: kstMidnightUTC(ty, tm - 1, td + 1).toISOString(),
  };

  const [sum, day] = await Promise.all([
    supabase.rpc("homepage_visit_summary", args),
    supabase.rpc("homepage_visit_daily", args),
  ]);

  type Row = { day?: string; site: string; visitors: number | string; views: number | string };
  return {
    summary: ((sum.data ?? []) as Row[]).map((r) => ({ site: r.site, visitors: Number(r.visitors), views: Number(r.views) })),
    daily: ((day.data ?? []) as Row[]).map((r) => ({
      day: r.day as string,
      site: r.site,
      visitors: Number(r.visitors),
      views: Number(r.views),
    })),
  };
}
