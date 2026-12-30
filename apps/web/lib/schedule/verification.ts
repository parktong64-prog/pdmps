import "server-only";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendSms } from "@/lib/notifications/sms";

export type SlotProof = { challenge: string; code: string };
export type SlotResult = {
  ok: boolean;
  error?: string;
  challenge?: string;
  failedCount?: number;
};
export type Change = { dateStr: string; time: string; blocked: boolean };
const unavailable = "인증 정보를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.";

export async function getBlockConfig(userId: string) {
  const { data, error } = await createAdminClient().from("slot_block_sms")
    .select("owner_id, phone, verified_at, verified_session, revision, challenge, code_mac, attempts, sent_at, window_start, sends")
    .eq("owner_id", userId).maybeSingle();
  if (error) throw new Error(unavailable);
  return data;
}

// A versioned update lets only one concurrent request send or consume a code.
// No phone number, code or MAC is returned to the client.
export async function verifyBlock(userId: string, changes: Change[], skipReserved: boolean,
  proof?: SlotProof): Promise<SlotResult> {
  const deny = (error: string) => ({ ok: false, error });
  const row = await getBlockConfig(userId);
  if (!row) return deny("예약 차단은 지정된 담당자만 할 수 있어요.");
  const { data, error } = await (await createClient()).auth.getClaims();
  const sessionId = data?.claims.session_id;
  if (error || !sessionId || data?.claims.sub !== userId) return deny("다시 로그인해 주세요.");
  const now = Date.now();
  // Fixed three-minute window from approval. Subsequent blocks never extend it.
  const elapsedSinceApproval = now - Date.parse(row.verified_at);
  if (row.verified_session === sessionId && elapsedSinceApproval >= 0 && elapsedSinceApproval < 180000) {
    return proof === undefined ? { ok: true } : deny("이미 인증됐어요. 일정을 다시 확인해 주세요.");
  }
  const key = process.env.SOLAPI_API_SECRET;
  if (!key || !/^010\d{8}$/.test(row.phone)) return deny(unavailable);
  const db = createAdminClient();
  const mac = (challenge: string, code: string) =>
    createHmac("sha256", key).update(JSON.stringify([
      "slot-block-window-v1", userId, sessionId, row.phone, challenge, code, skipReserved,
      changes.map(({ dateStr, time, blocked }) => [dateStr, time, blocked]),
    ])).digest();
  const save = async (values: Record<string, unknown>) => {
    const { data, error } = await db.from("slot_block_sms")
      .update({ ...values, revision: randomUUID() })
      .eq("owner_id", userId).eq("revision", row.revision)
      .select("revision").maybeSingle();
    return !error && !!data;
  };

  if (proof === undefined) {
    const elapsed = now - Date.parse(row.sent_at);
    if (elapsed < 30000) return deny(`인증번호는 ${Math.ceil((30000 - elapsed) / 1000)}초 후에 다시 요청해 주세요.`);
    const sameWindow = now - Date.parse(row.window_start) < 3600000;
    if (sameWindow && row.sends >= 30) return deny("시간당 문자 발송 한도에 도달했어요. 잠시 후 다시 시도해 주세요.");
    const challenge = randomUUID();
    const code = String(randomInt(100000, 1000000));
    const sentAt = new Date(now).toISOString();
    if (!await save({
      challenge, code_mac: mac(challenge, code).toString("hex"), attempts: 0, sent_at: sentAt,
      window_start: sameWindow ? row.window_start : sentAt, sends: sameWindow ? row.sends + 1 : 1,
    })) return deny(unavailable);
    const blocks = changes.filter((c) => c.blocked);
    const first = blocks[0];
    const label = first.dateStr.slice(5).replace("-", "/") + " " + first.time;
    const result = await sendSms({
      to: row.phone,
      text: `[박동만성형외과] 예약 차단 ${label}${blocks.length > 1 ? " 등 " + blocks.length + "건" : ""} 인증번호 ${code} (승인 후 3분) 공유금지`,
    });
    if (!result.ok) {
      await db.from("slot_block_sms").update({ code_mac: null, challenge: null, revision: randomUUID() })
        .eq("challenge", challenge);
      return deny("인증 문자를 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
    return { ok: false, challenge };
  }

  if (!proof || typeof proof.code !== "string" || !/^\d{6}$/.test(proof.code)
    || !row.challenge || proof.challenge !== row.challenge || !row.code_mac || row.attempts >= 5
    || !(now - Date.parse(row.sent_at) < 180000)) {
    return deny("유효한 인증번호가 없어요. 차단을 다시 요청해 주세요.");
  }
  const expected = Buffer.from(row.code_mac, "hex");
  const valid = expected.length === 32 && timingSafeEqual(expected, mac(row.challenge, proof.code));
  const attempts = row.attempts + 1;
  const patch = {
    attempts,
    ...(valid || attempts >= 5 ? { challenge: null, code_mac: null } : {}),
    ...(valid ? { verified_at: new Date(now).toISOString(), verified_session: sessionId } : {}),
  };
  if (!await save(patch)) return deny("이미 처리된 요청입니다. 일정을 다시 확인해 주세요.");
  if (valid) return { ok: true };
  if (attempts >= 5) return deny("인증번호를 5회 잘못 입력했어요. 차단을 다시 요청해 주세요.");
  return { ...deny(`인증번호가 맞지 않아요. ${5 - attempts}회 남았어요.`), challenge: row.challenge };
}
