import "server-only";
import { randomUUID } from "node:crypto";
import { createClient as createAuthClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type SlotResult = {
  ok: boolean;
  error?: string;
  loginRequired?: boolean;
  failedCount?: number;
};
export type Change = { dateStr: string; time: string; blocked: boolean };
const unavailable = "차단 권한을 확인할 수 없어요. 잠시 후 다시 시도해 주세요.";
const wrongLogin = "전화번호 또는 예약 관리자 비밀번호가 맞지 않아요.";
const timeout = "로그인 시도 횟수를 초과했어요. 5분 후 다시 시도해 주세요.";

// Keep the existing server-only account and phone mapping. No SMS is sent.
export async function getBlockConfig(userId: string) {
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
export async function verifyBlock(userId: string): Promise<SlotResult> {
  const row = await getBlockConfig(userId);
  if (!row) return { ok: false, error: "예약 차단은 지정된 담당자만 할 수 있어요." };
  const sessionId = await sessionFor(userId);
  if (!sessionId) return { ok: false, error: "다시 로그인해 주세요." };
  const age = Date.now() - Date.parse(row.verified_at);
  if (!row.sent_at && row.verified_session === sessionId && age >= 0 && age < 180000) {
    return { ok: true };
  }
  return { ok: false, loginRequired: true, error: "슬롯 차단 관리자 로그인이 필요해요." };
}

// Use an isolated, non-persistent client. Never replace the browser session
// or sign out any of the administrator's other sessions.
async function passwordMatches(userId: string, email: string, password: string) {
  const { auth } = createAuthClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error || !data.session) return false;
  const logout = await auth.signOut({ scope: "local" });
  return !logout.error && data.user?.id === userId;
}

export async function loginForBlocking(phone: string, password: string): Promise<SlotResult> {
  const deny = (error: string) => ({ ok: false, error });
  const { data: { user }, error } = await (await createClient()).auth.getUser();
  if (error || !user?.id || !user.email || user.is_anonymous) return deny("다시 로그인해 주세요.");
  const row = await getBlockConfig(user.id);
  if (!row) return deny("예약 차단은 지정된 담당자만 할 수 있어요.");
  const sessionId = await sessionFor(user.id);
  if (!sessionId) return deny("다시 로그인해 주세요.");
  if (typeof phone !== "string" || phone.length > 24 || typeof password !== "string"
    || !password.length || password.length > 1024) return deny(wrongLogin);

  // Reserve each attempt before verifying credentials, including concurrent requests.
  const now = Date.now();
  const inWindow = !row.sent_at && now - Date.parse(row.window_start) < 300000;
  const attempts = inWindow ? row.attempts : 0;
  if (attempts >= 5) return deny(timeout);
  const db = createAdminClient();
  const save = async (revision: string, patch: Record<string, unknown>) => {
    const { data, error } = await db.from("slot_block_sms")
      .update({ ...patch, revision: randomUUID() })
      .eq("owner_id", user.id).eq("revision", revision)
      .select("revision").maybeSingle();
    return error ? null : data?.revision;
  };
  const revision = await save(row.revision, {
    attempts: attempts + 1, window_start: inWindow ? row.window_start : new Date(now).toISOString(),
    // An old SMS approval cannot become a password approval during the transition.
    ...(row.sent_at ? {
      sent_at: null, challenge: null, code_mac: null, verified_at: null, verified_session: null,
    } : {}),
  });
  if (!revision) return deny(unavailable);
  const number = phone.trim().replace(/[ -]/g, "").replace(/^\+82/, "0");
  if (!/^010\d{8}$/.test(number) || number !== row.phone
    || !await passwordMatches(user.id, user.email, password)) {
    return deny(attempts === 4 ? timeout : wrongLogin);
  }
  const saved = await save(revision, {
    attempts: 0, window_start: null,
    verified_at: new Date(Date.now()).toISOString(), verified_session: sessionId,
  });
  return saved ? { ok: true } : deny(unavailable);
}
