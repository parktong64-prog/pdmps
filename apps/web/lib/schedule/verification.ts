import "server-only";
import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type SlotResult = {
  ok: boolean;
  error?: string;
  ignored?: boolean;
  failedCount?: number;
};
export type Change = { dateStr: string; time: string; blocked: boolean };
const unavailable = "차단 권한을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.";
const wrongLogin = "전화번호를 확인해 주세요.";
const timeout = "로그인 시도 횟수를 초과했어요. 5분 후 다시 시도해 주세요.";

// Keep the existing server-only account and phone mapping. No SMS is sent.
async function getBlockConfig(userId: string) {
  const { data, error } = await createAdminClient().from("slot_block_sms")
    .select("owner_id, phone, verified_at, verified_session, revision, attempts, window_start, sent_at")
    .eq("owner_id", userId).maybeSingle();
  if (error) throw new Error(unavailable);
  return data;
}

async function sessionFor(userId: string) {
  const { data, error } = await (await createClient()).auth.getClaims();
  return !error && data?.claims.sub === userId ? data.claims.session_id : null;
}

// Only a login can set the timestamp. Reading it never prolongs the window.
export async function blockAccess(userId: string) {
  const row = await getBlockConfig(userId);
  if (!row) return { eligible: false, remainingMs: 0 };
  const sessionId = await sessionFor(userId);
  if (!sessionId) return { eligible: false, remainingMs: 0 };
  const age = Date.now() - Date.parse(row.verified_at);
  const active = !row.sent_at && row.verified_session === sessionId && age >= 0 && age < 180000;
  return { eligible: true, remainingMs: active ? 180000 - age : 0 };
}

export async function loginForBlocking(phone: string): Promise<SlotResult> {
  const deny = (error: string) => ({ ok: false, error });
  const { data: { user }, error } = await (await createClient()).auth.getUser();
  if (error || !user?.id || user.is_anonymous) return deny("다시 로그인해 주세요.");
  const row = await getBlockConfig(user.id);
  if (!row) return deny("예약 차단은 지정된 담당자만 할 수 있어요.");
  const sessionId = await sessionFor(user.id);
  if (!sessionId) return deny("다시 로그인해 주세요.");
  if (typeof phone !== "string" || phone.length > 24) return deny(wrongLogin);

  // The original authenticated user and session are mandatory. A phone number
  // alone must never sign someone into the site or authorize another account.
  const now = Date.now();
  const inWindow = !row.sent_at && now - Date.parse(row.window_start) < 300000;
  const attempts = inWindow ? row.attempts : 0;
  if (attempts >= 5) return deny(timeout);
  const number = phone.trim().replace(/[ -]/g, "").replace(/^\+82/, "0");
  const valid = /^010\d{8}$/.test(number) && number === row.phone;
  const stamp = new Date(now).toISOString();
  const patch = valid
    ? { attempts: 0, window_start: null, verified_at: stamp, verified_session: sessionId }
    : { attempts: attempts + 1, window_start: inWindow ? row.window_start : stamp,
        ...(row.sent_at ? { verified_at: null, verified_session: null } : {}) };
  const { data, error: writeError } = await createAdminClient().from("slot_block_sms")
    .update({ ...patch, revision: randomUUID(), sent_at: null, challenge: null, code_mac: null })
    .eq("owner_id", user.id).eq("revision", row.revision)
    .select("revision").maybeSingle();
  if (writeError || !data) return deny(unavailable);
  if (!valid) return deny(attempts === 4 ? timeout : wrongLogin);
  return { ok: true };
}
