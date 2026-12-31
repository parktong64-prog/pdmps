import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTimeKST } from "@/lib/admin/time";

const labels: Record<string, string> = {
  waiting: "발송 대기", sending: "발송 중", accepted: "발송 접수", delivered: "전달 완료",
  failed: "발송 실패", unknown: "결과 확인 필요", skipped: "발송 제외",
};

export default async function PaymentNoticeHistory() {
  const { data: { user }, error: authError } = await (await createClient()).auth.getUser();
  if (authError || !user || user.is_anonymous) return <p>로그인이 필요합니다.</p>;
  const { data, error } = await createAdminClient().from("payment_failure_notices")
    .select("state, failed_at, submitted_at, claimed_at")
    .not("failed_at", "is", null).order("failed_at", { ascending: false }).limit(100);
  return (
    <div>
      <Link className="text-sm underline underline-offset-4" href="/admin/alimtalk">‹ 문자·알림톡 발송</Link>
      <h1 className="mt-4 text-[1.4rem] font-bold">결제 안내 문자 발송 내역</h1>
      <p className="mt-2 mb-5 text-sm leading-relaxed text-[var(--ink-soft)]">
        최근 100건을 한국 시간으로 표시합니다. 이름과 전화번호는 표시하지 않습니다.<br />
        발송 접수는 문자 업체가 요청을 받은 상태이며, 전달 완료는 통신사가 전달을 확인한 상태입니다.
      </p>
      <div className="overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-4">
        {error || !data ? <p role="alert">발송 내역을 불러오지 못했습니다.</p> : !data.length ?
          <p className="py-8 text-center text-sm text-[var(--ink-soft)]">결제 안내 문자 발송 내역이 없습니다.</p> :
          <table className="w-full min-w-[480px] text-left text-sm tabular-nums">
            <thead><tr>{["결제 실패 확인", "발송 상태", "발송 접수 시각"].map(h =>
              <th className="px-3 pb-3 text-xs text-[var(--ink-soft)]" key={h}>{h}</th>)}</tr></thead>
            <tbody>{data.map((row, i) => (
              <tr className="border-t border-[var(--line)]" key={i}>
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
