import { createAdminClient } from "@/lib/supabase/admin";
import { runPaymentNotices } from "@/lib/notifications/payment-failure";

export const maxDuration = 45;

export async function POST(request: Request) {
  const ticket = (await request.json().catch(() => null))?.ticket;
  if (typeof ticket !== "string" || !/^[a-f0-9-]{36}$/.test(ticket)) return new Response(null, { status: 401 });
  const db = createAdminClient();
  const { data, error } = await db.from("payment_notice_ticks").delete().eq("id", ticket)
    .gt("expires_at", new Date().toISOString()).select("id").maybeSingle();
  if (error || !data) return new Response(null, { status: 401 });
  try {
    await runPaymentNotices(db);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
