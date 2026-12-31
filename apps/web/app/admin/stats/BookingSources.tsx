import "server-only";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { summarizeSources, type SourceRow } from "@/lib/admin/booking-source-summary";
import { kstMidnightUTC } from "@/lib/admin/time";
import { SITE_URL } from "@/lib/business";

async function getSources(from: string, to: string, allTime: boolean) {
  const { data, error } = await (await createClient()).auth.getUser();
  if (error || !data.user) return null;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const start = kstMidnightUTC(fy, fm - 1, fd).toISOString();
  const end = kstMidnightUTC(ty, tm - 1, td + 1).toISOString();
  const db = createAdminClient();
  const rows: SourceRow[] = [];
  const size = 500;
  for (;;) {
    const query = db.from("reservations")
      .select("patient_id, booking_source, consultations(source)")
      .in("status", ["confirmed", "completed", "no_show"])
      .order("created_at").order("id");
    if (!allTime) query.gte("created_at", start).lt("created_at", end);
    const page = await query.range(rows.length, rows.length + size - 1);
    if (page.error) return null;
    rows.push(...page.data);
    if (page.data.length < size) break;
  }
  return summarizeSources(rows);
}

const taggedLinks = [
  ["네이버 블로그", "naver_blog"], ["네이버 카페", "naver_cafe"], ["유튜브", "youtube"],
  ["카카오톡", "kakao"], ["인스타그램", "instagram"], ["병원 홈페이지", "clinic"],
];

export default async function BookingSources({ from, to, allTime }: { from: string; to: string; allTime: boolean }) {
  const summary = await getSources(from, to, allTime);
  return (
    <section className="mb-6 rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[0.92rem] font-bold">상담 예약자 유입 경로</h2>
          <nav aria-label="유입 경로 집계 기간" className="flex rounded-lg bg-[var(--page-bg)] p-1 text-xs">
            {["조회 기간", "전체 기간"].map((title, index) => (
              <Link key={title} scroll={false} prefetch={false}
                href={{ pathname: "/admin/stats", query: { from, to, sourceRange: index ? "all" : "range" } }}
                aria-current={allTime === Boolean(index) ? "page" : undefined}
                className="rounded-md px-3 py-1.5 font-semibold aria-[current=page]:bg-[var(--accent)] aria-[current=page]:text-white">
                {title}
              </Link>
            ))}
          </nav>
        </div>
        {summary && <span className="rounded-lg bg-[var(--accent-soft)] px-3 py-1.5 text-[0.8rem] font-bold text-[var(--accent-ink)]">
          예약자 {summary.patients.toLocaleString()}명 · 예약 {summary.total.toLocaleString()}건
        </span>}
      </div>
      <p className="text-[0.75rem] text-[var(--ink-soft)]">
        {allTime ? "전체 기간" : from + " ~ " + to} · 접수일 기준으로 확정·방문 완료·노쇼를 집계합니다. 결제 대기와 취소는 제외합니다.
      </p>
      {!summary ? <p role="alert" className="my-4 text-sm text-[var(--danger)]">유입 경로를 불러오지 못했습니다. 다시 조회해 주세요.</p>
        : summary.total === 0 ? <p className="py-6 text-center text-sm">이 기간에 확정된 예약이 없습니다.</p>
        : <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[340px] text-right text-[0.8rem] tabular-nums" aria-label="경로별 상담 예약 현황">
              <thead className="text-[0.72rem] text-[var(--ink-soft)]">
                <tr className="border-b border-[var(--line)]">
                  <th className="py-2 text-left">유입 경로</th><th>예약자</th><th>예약 건수</th><th>건수 비율</th>
                </tr>
              </thead>
              <tbody>
                {summary.groups.map(row => (
                  <tr key={row.label} className="border-b border-[var(--line)] last:border-0">
                    <th scope="row" className="py-3 text-left font-semibold">{row.label}</th>
                    <td>{row.patients.toLocaleString()}명</td>
                    <td className="font-bold">{row.count.toLocaleString()}건</td>
                    <td className="w-[35%] pl-4">
                      <div className="flex items-center justify-end gap-3">
                        <div aria-hidden="true" className="hidden h-2 flex-1 overflow-hidden rounded-full bg-[var(--accent-soft)] sm:block">
                          <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: row.share + "%" }} />
                        </div>
                        <span className="w-14">{row.share}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[0.72rem] leading-relaxed text-[var(--ink-soft)]">
            같은 사람은 경로별로 한 번, 전체에서도 한 번만 셉니다. 기록 시작 전 웹 예약은 ‘세부 경로 미기록’으로 표시합니다.
          </p>
        </>}
      <details className="mt-3 border-t border-[var(--line)] pt-3 text-[0.76rem]">
        <summary className="cursor-pointer font-semibold text-[var(--accent-ink)]">유입 경로를 구분하는 방법과 채널별 예약 링크</summary>
        <p className="my-3 leading-relaxed text-[var(--ink-soft)]">
          같은 탭에서 예약 사이트로 들어온 링크의 출처 표시(utm_source)를 우선 사용하고, 없으면 직전 외부 사이트를 확인합니다.
          병원 홈페이지를 거쳐 오면 홈페이지로 집계될 수 있습니다. 출처가 전달되지 않으면 ‘직접 접속·출처 미상’으로 표시합니다.
          아래 주소를 복사해 해당 채널에 사용하면 출처가 숨겨져도 구별할 수 있습니다.
        </p>
        {taggedLinks.map(([name, code]) => (
          <div key={code} className="flex flex-wrap gap-x-3 py-1">
            <span className="w-24 font-semibold">{name}</span>
            <code className="select-all break-all">{SITE_URL}/?utm_source={code}</code>
          </div>
        ))}
      </details>
    </section>
  );
}
