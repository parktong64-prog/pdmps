import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTimeKST } from "@/lib/admin/time";

const labels: Record<string, string> = {
  waiting: "발송 대기", sending: "발송 중", accepted: "발송 접수", delivered: "전달 완료",
  failed: "발송 실패", unknown: "결과 확인 필요", skipped: "발송 제외",
};

const channel: Record<string,string> = {ko:"한국어 문자", en:"영어 이메일", zh:"중국어 이메일", ru:"러시아어 이메일"};
const retentionMs = 30 * 24 * 60 * 60 * 1000;

function recipientLabel(row: {
  lang: string; recipient_email_label: string | null;
  submitted_at: string | null; recipient_name_mask: string | null; recipient_last4: string | null;
}, now: number) {
  if (!row.submitted_at) return "—";
  const age = now - Date.parse(row.submitted_at);
  if (age >= retentionMs) return "보관 종료";
  // 예약 작업이 늦어져도 만료된 값이나 예상 형식이 아닌 값은 렌더링하지 않는다.
  if (!(age >= 0)) return "—";
  if (row.lang !== "ko") {
    const masked = row.recipient_email_label;
    return masked && /^[가-힣A-Za-z一-龥А-Яа-яЁё]?○[가-힣A-Za-z一-龥А-Яа-яЁё]? · [a-z0-9]?[*]{3}@[a-z0-9]?[*]{3}$/.test(masked) ? masked : "—";
  }
  if (!row.recipient_last4 || !/^\d{4}$/.test(row.recipient_last4) ||
      !row.recipient_name_mask || !/^[가-힣A-Za-z]?○[가-힣A-Za-z]?$/.test(row.recipient_name_mask)) return "—";
  return `${row.recipient_name_mask} · 010-****-${row.recipient_last4}`;
}

export default async function PaymentNoticeHistory() {
  const { data: { user }, error: authError } = await (await createClient()).auth.getUser();
  if (authError || !user || user.is_anonymous) return <p>로그인이 필요합니다.</p>;
  const { data, error } = await createAdminClient().from("payment_failure_notices")
    .select("state, failed_at, submitted_at, recipient_name_mask, recipient_last4, lang, recipient_email_label")
    .not("failed_at", "is", null).order("failed_at", { ascending: false }).limit(100);
  const now = new Date().getTime();
  return (
    <div>
      <Link className="text-sm underline underline-offset-4" href="/admin/alimtalk">‹ 문자·알림톡 발송</Link>
      <h1 className="mt-4 text-[1.4rem] font-bold">결제 안내 문자·이메일 발송 내역</h1>
      <p className="mt-2 mb-5 text-sm leading-relaxed text-[var(--ink-soft)]">
        발송 접수 후 30일 동안만 이름과 전화번호 또는 이메일 일부를 표시하며, 이후 자동 삭제합니다.<br />
        최근 100건을 한국 시간으로 표시합니다.{" "}
        발송 접수는 발송 업체가 요청을 받은 상태이며, 전달 완료는 통신사나 수신 메일 서버가 전달을 확인한 상태입니다.
      </p>
      <div className="overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-4">
        {error || !data ? <p role="alert">발송 내역을 불러오지 못했습니다.</p> : !data.length ?
          <p className="py-8 text-center text-sm text-[var(--ink-soft)]">결제 안내 문자·이메일 발송 내역이 없습니다.</p> :
          <table className="w-full min-w-[810px] text-left text-sm tabular-nums">
            <thead><tr>{["수신자", "발송 방식", "결제 실패 확인", "발송 상태", "발송 접수 시각"].map(h =>
              <th className="px-3 pb-3 text-xs text-[var(--ink-soft)]" key={h}>{h}</th>)}</tr></thead>
            <tbody>{data.map((row, i) => (
              <tr className="border-t border-[var(--line)]" key={i}>
                <td className="whitespace-nowrap p-3">{recipientLabel(row, now)}</td>
                <td className="p-3">{channel[row.lang] ?? "—"}</td>
                <td className="p-3">{formatDateTimeKST(row.failed_at)}</td>
                <td className="p-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                  ["accepted","delivered"].includes(row.state) ? "bg-emerald-50 text-emerald-800" :
                    ["failed","unknown"].includes(row.state) ? "bg-rose-50 text-rose-800" : "bg-[var(--page-bg)]"
                }`}>{labels[row.state] ?? "확인 필요"}</span></td>
                <td className="p-3">{row.submitted_at ? formatDateTimeKST(row.submitted_at) : "—"}</td>
              </tr>
            ))}</tbody>
          </table>}
      </div>
    </div>
  );
}
