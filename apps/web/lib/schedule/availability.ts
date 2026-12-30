import "server-only";
import { getBlockConfig, verifyBlock, type Change, type SlotProof, type SlotResult } from "./verification";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { TIMES, kstInstant } from "@/lib/booking";

// 예약 달력과 관리자 예약은 같은 담당의, 같은 한국 시각을 사용한다.
export const DOCTOR_ID = "00000000-0000-0000-0000-000000000001";
const SLOT_DURATION_MIN = 90;
export function findSlotDate(dateStr: string, time: string) {
  const start = kstInstant(dateStr, time);
  const end = new Date(start.getTime() + SLOT_DURATION_MIN * 60 * 1000);
  return { start, end };
}

async function currentUserId() {
  const { data, error } = await (await createClient()).auth.getUser();
  const user = data.user;
  if (error || !user?.id || user.is_anonymous) return null;
  return user.id;
}

export async function slotAccess() {
  const id = await currentUserId();
  return !!id && !!(await getBlockConfig(id));
}

export type SlotRef = Pick<Change, "dateStr" | "time">;
const saveError = "일정을 저장하지 못했어요. 새로고침 후 다시 시도해 주세요.";

// 개별, 다중, 날짜, 요일 변경 모두 쓰기 전에 요청 전체를 한 번 검증한다.
// 이 함수는 브라우저에 직접 공개하지 않는다. 권한은 요청마다 서버에서 확인한다.
export async function changeAvailability(changes: Change[], skipReserved = false, proof?: SlotProof): Promise<SlotResult> {
  const reject = (error: string) => ({ ok: false, error, failedCount: changes.length });
  const userId = await currentUserId();
  if (!userId) return reject("다시 로그인해 주세요.");
  if (changes.some(({ dateStr, time, blocked }) => {
    if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      || !TIMES.includes(time) || typeof blocked !== "boolean") return true;
    const day = new Date(dateStr);
    return !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== dateStr;
  })) return reject("예약 날짜와 시간을 확인해 주세요.");

  if (changes.some((c) => c.blocked)) {
    try {
      const result = await verifyBlock(userId, changes, skipReserved, proof);
      if (!result.ok) return result;
    } catch {
      return reject("문자 인증을 진행할 수 없어요. 잠시 후 다시 시도해 주세요.");
    }
  }

  const db = createAdminClient();
  async function changeOne({ dateStr, time, blocked }: Change) {
    const { start, end } = findSlotDate(dateStr, time);
    const startAt = start.toISOString();
    if (!blocked) {
      const { error } = await db.from("reservation_slots").update({ status: "open" })
        .eq("staff_id", DOCTOR_ID).eq("start_at", startAt).eq("status", "blocked");
      return error ? saveError : null;
    }
    const { data: slot, error } = await db.from("reservation_slots").select("id, status")
      .eq("staff_id", DOCTOR_ID).eq("start_at", startAt).maybeSingle();
    if (error) return saveError;
    if (slot) {
      if (slot.status === "blocked") return null;
      if (slot.status !== "open") return skipReserved ? null : "예약 또는 결제 대기 중인 시간은 막을 수 없어요.";
      // 조회 직후에 환자가 결제를 시작해도 덮어쓰지 않는다.
      const result = await db.from("reservation_slots").update({ status: "blocked" })
        .eq("id", slot.id).eq("status", "open").select("id").maybeSingle();
      if (result.error) return saveError;
      return result.data ? null : "예약 상태가 변경됐어요. 일정을 다시 확인해 주세요.";
    }
    const procedure = await db.from("procedures").select("id").eq("is_active", true).limit(1).maybeSingle();
    if (procedure.error) return saveError;
    const result = await db.from("reservation_slots").insert({
      procedure_id: procedure.data?.id ?? null,
      staff_id: DOCTOR_ID,
      start_at: startAt,
      end_at: end.toISOString(),
      status: "blocked",
    });
    return result.error ? saveError : null;
  }

  const errors = (await Promise.all(changes.map(changeOne))).filter(Boolean);
  return { ok: errors.length === 0, error: errors[0] ?? undefined, failedCount: errors.length };
}
