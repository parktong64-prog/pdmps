import "server-only";
import { createHmac } from "node:crypto";
import { SITE_URL } from "@/lib/business";
import type { createAdminClient } from "@/lib/supabase/admin";
import { sendSms, smsDelivery } from "./sms";

type DB = ReturnType<typeof createAdminClient>;
const table = "payment_failure_notices";
const minute = 60_000;
const after = (minutes: number) => new Date(Date.now() + minutes * minute).toISOString();
const text = `[박동만성형외과]
상담비 결제가 완료되지 않아 예약이 확정되지 않았습니다. 불편을 드려 진심으로 사과드립니다.

승인 또는 출금 내역이 있다면 중복 결제를 피하기 위해 다시 결제하지 마시고 병원으로 문의해 주세요.

온라인 결제 시스템을 개선했습니다. 승인·출금 내역이 없고 예약을 계속 진행하시려면, 번거로우시겠지만 예약 가능한 일시를 다시 선택한 뒤 상담비를 결제해 주세요.

예약 및 상담비 결제 바로가기
${SITE_URL}/consult/schedule

문의 010-5617-8888`;

function liveKey() {
  const key = process.env.TOSS_SECRET_KEY?.trim();
  return process.env.VERCEL_ENV === "production" && key?.startsWith("live_") ? key : null;
}

function recipientTag(phone: string, key: string) {
  return createHmac("sha256", key).update("payment-notice:" + phone).digest("hex");
}

export async function registerPaymentCheck(db: DB, order: string, patient: string, phone: string, name: string, amount: number) {
  const key = liveKey();
  if (!key || !/^010-[2-9]\d{3}-\d{4}$/.test(phone) || /테스트|시험용|test|dummy|가상환자/i.test(name)) return;
  const { error } = await db.from(table).insert({
    order_id: order, patient_id: patient, recipient_tag: recipientTag(phone, key), amount,
  });
  if (error) throw new Error("registration failed");
}

// 토스 승인 API가 이 주문을 명시적으로 거절한 경우에만 기록한다. 실패 URL은 사용하지 않는다.
export async function recordDecline(db: DB, order: string, code: string) {
  if (!liveKey() || !["REJECT_ACCOUNT_PAYMENT", "REJECT_CARD_PAYMENT", "REJECT_CARD_COMPANY"].includes(code)) return;
  const { error } = await db.from(table).update({ declined: true, next_at: after(0) })
    .eq("order_id", order).eq("state", "checking");
  if (error) throw new Error("decline update failed");
}

type Job = {
  order_id: string; created_at: string; amount: number; recipient_tag: string; declined: boolean;
  state: "checking" | "waiting" | "accepted"; failed_at: string | null; submitted_at: string | null; message_id: string | null;
};

async function lookup(job: Job, key: string) {
  const res = await fetch(`https://api.tosspayments.com/v1/payments/orders/${encodeURIComponent(job.order_id)}`, {
    headers: { Authorization: "Basic " + Buffer.from(key + ":").toString("base64") },
    cache: "no-store", signal: AbortSignal.timeout(4500),
  });
  const payment = await res.json();
  // 미승인 주문은 조회되지 않을 수 있다. 404만으로는 실패로 판정하지 않는다.
  if (!res.ok) return res.status === 404 && payment?.code === "NOT_FOUND_PAYMENT" && job.declined ? "failed" : "unknown";
  if (payment?.orderId !== job.order_id || payment.currency !== "KRW" || payment.totalAmount !== job.amount) return "stop";
  if (payment.status === "ABORTED") return "failed";
  return ["READY", "IN_PROGRESS"].includes(payment.status) ? "unknown" : "stop";
}

function dayTime() {
  const hour = (new Date(Date.now()).getUTCHours() + 9) % 24;
  return hour >= 9 && hour < 20;
}

async function processNotice(db: DB, job: Job, key: string) {
  async function save(state: string, next_at: string | null = null, fields = {}, from: string = job.state) {
    const { error } = await db.from(table).update({ state, next_at, ...fields }).eq("order_id", job.order_id).eq("state", from);
    if (error) throw new Error("notice update failed");
  }
  if (job.state === "accepted") {
    const result = job.message_id && await smsDelivery(job.message_id).catch(() => null);
    if (result) return save(result);
    const age = (Date.now() - Date.parse(job.submitted_at!)) / minute;
    return save("accepted", age < 1440 ? after(age < 10 ? 2 : 60) : null);
  }
  if (job.state === "waiting" && Date.now() - Date.parse(job.failed_at!) > 72 * 60 * minute) return save("skipped");
  if (job.state === "waiting" && (!dayTime() || !(Date.parse(job.failed_at!) <= Date.now() - 2880 * minute))) return;
  const status = await lookup(job, key).catch(() => "unknown");
  if (job.state === "checking") {
    if (status === "failed") {
      const failed = Date.now();
      return save("waiting", new Date(failed + 48 * 60 * minute).toISOString(), { failed_at: new Date(failed).toISOString() });
    }
    const age = (Date.now() - Date.parse(job.created_at)) / minute;
    if (status === "unknown" && age < 35) return save("checking", after(age < 12 ? 5 : 12));
    return save("closed");
  }
  if (status === "unknown" && Date.now() - Date.parse(job.failed_at!) < 72 * 60 * minute) {
    return save("waiting", after(15));
  }
  if (status !== "failed") return save("skipped");
  if (!dayTime()) return;
  const { data: phone, error } = await db.rpc("claim_payment_notice", { target: job.order_id });
  if (error) throw new Error("claim failed");
  if (!phone) {
    if (dayTime()) await save("skipped");
    return;
  }
  if (!dayTime() || recipientTag(phone, key) !== job.recipient_tag) return save("skipped", null, {}, "sending");
  const result = await sendSms({ to: phone, text });
  if (!result.ok) return save(result.uncertain ? "unknown" : "failed", null, {}, "sending");
  if (!result.messageId) return save("unknown", null, {}, "sending");
  const delivered = result.statusCode === "4000";
  return save(delivered ? "delivered" : "accepted", delivered ? null : after(1), {
    submitted_at: after(0), message_id: result.messageId,
  }, "sending");
}

export async function runPaymentNotices(db: DB) {
  const key = liveKey();
  if (!key || !process.env.SOLAPI_API_KEY || !process.env.SOLAPI_API_SECRET || !process.env.SOLAPI_SENDER_PHONE) {
    throw new Error("missing production configuration");
  }
  const { data, error } = await db.from(table).select("*")
    .in("state", dayTime() ? ["checking","waiting","accepted"] : ["checking","accepted"])
    .lte("next_at", after(0)).order("next_at").limit(5);
  if (error || !data) throw new Error("notice read failed");
  await Promise.all(data.map(job => processNotice(db, job, key)));
}
