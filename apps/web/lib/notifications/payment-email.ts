import "server-only";
import { SITE_URL } from "@/lib/business";
import { foreignText, localePath, FOREIGN_HELP_EMAIL, PAYMENT_HELP_PHONE, type ForeignLang } from "@/lib/i18n/patient";

export const patientSender = "booking@notice.parkdongman.com";
const endpoint = "https://api.resend.com/emails";

export function validNoticeAddress(email: string) {
  return email.length <= 100 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)
    && !/@(?:example\.(?:com|net|org)|.*\.(?:invalid|test|example)|resend\.dev)$/i.test(email);
}

export async function sendPaymentEmail(to: string, lang: ForeignLang, order: string) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !validNoticeAddress(to)) return { ok: false, uncertain: false } as const;
  const copy = foreignText(lang).fail;
  const schedule = SITE_URL + localePath(lang, "/consult/schedule");
  const text = [
    "PDM Plastic Surgery", copy.apology, copy.release, copy.retryHelp,
    copy.retry + "\n" + schedule, [copy.contact, PAYMENT_HELP_PHONE, FOREIGN_HELP_EMAIL].join("\n"),
  ].join("\n\n");
  try {
    const response = await fetch(endpoint, {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json",
        "Idempotency-Key": "payment-notice/" + order,
      },
      body: JSON.stringify({ from: `PDM Plastic Surgery <${patientSender}>`, to: [to],
        reply_to: FOREIGN_HELP_EMAIL, subject: copy.subject, text }),
    });
    if (!response.ok) return { ok: false, uncertain: response.status >= 500 } as const;
    const result = await response.json();
    if (typeof result?.id !== "string" || !result.id) return { ok: false, uncertain: true } as const;
    return { ok: true, messageId: result.id as string } as const;
  } catch {
    return { ok: false, uncertain: true } as const;
  }
}

export async function emailDelivery(messageId: string) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  const response = await fetch(endpoint + "/" + encodeURIComponent(messageId), {
    headers: { Authorization: `Bearer ${apiKey}` }, cache: "no-store", signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) return null;
  const body = await response.json();
  if (body?.id !== messageId) return null;
  if (["delivered","opened","clicked"].includes(body.last_event)) return "delivered";
  return ["bounced","failed","suppressed"].includes(body.last_event) ? "failed" : null;
}
