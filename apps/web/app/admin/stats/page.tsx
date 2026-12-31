import { getFunnelStats, getAiAccessStats, getHomepageVisitStats } from "@/lib/admin/actions";
import { AI_SITES, AI_SITE_LABEL } from "@/lib/ai-traffic/classify";
import { FUNNEL_LANGS, FUNNEL_LANG_LABEL } from "@/lib/admin/stats-langs";
import BookingSources from "./BookingSources";

// 실시간 집계이므로 정적 캐싱을 끈다.
export const dynamic = "force-dynamic";

function todayKST() {
  // 서버가 UTC로 돌아도 화면 기본값은 KST 기준 오늘 날짜로 맞춘다.
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function daysAgoKST(n: number) {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000 - n * 24 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; sourceRange?: string }>;
}) {
  const params = await searchParams;
  const to = params.to || todayKST();
  const from = params.from || daysAgoKST(6);
  const allSources = params.sourceRange === "all" || (!params.from && !params.to && !params.sourceRange);

  const [funnel, allAccessRows, visits] = await Promise.all([
    getFunnelStats(from, to),
    getAiAccessStats(from, to),
    getHomepageVisitStats(from, to),
  ]);

  // AI 접근(유입·AI 크롤러)과 검색엔진 봇(구글·네이버·빙) 접근은 따로 센다.
  const aiRows = allAccessRows.filter((r) => r.kind !== "search");
  const searchRows = allAccessRows.filter((r) => r.kind === "search");
  const searchByBot = new Map<string, number>();
  for (const r of searchRows) {
    searchByBot.set(r.aiName, (searchByBot.get(r.aiName) ?? 0) + r.count);
  }
  const searchTotal = searchRows.reduce((n, r) => n + r.count, 0);

  // 홈페이지(imweb) 일반 방문: 사이트 → 합계, 날짜 → 사이트 → 값
  const HP_SITES = [
    { key: "homepage-ko", label: "한국어" },
    { key: "homepage-en", label: "영어" },
    { key: "homepage-zh", label: "중국어" },
    { key: "homepage-ru", label: "러시아어" },
  ];
  const hpSum = new Map(visits.summary.map((r) => [r.site, r]));
  const hpDays = [...new Set(visits.daily.map((r) => r.day))];
  const hpDaily = new Map(visits.daily.map((r) => [`${r.day}|${r.site}`, r]));
  const hpTotalViews = visits.summary.reduce((n, r) => n + r.views, 0);
  const stageRows = funnel.all;
  const noVisits = stageRows[0].count === 0;

  // AI별 합계(유입/크롤러 분리)
  const aiTotals = new Map<string, { referral: number; crawler: number }>();
  for (const r of aiRows) {
    const t = aiTotals.get(r.aiName) ?? { referral: 0, crawler: 0 };
    if (r.kind !== "search") t[r.kind] += r.count;
    aiTotals.set(r.aiName, t);
  }
  const aiSummary = [...aiTotals.entries()]
    .map(([name, t]) => ({ name, ...t, total: t.referral + t.crawler }))
    .sort((a, b) => b.total - a.total);
  const totalReferral = aiSummary.reduce((n, a) => n + a.referral, 0);
  const totalCrawler = aiSummary.reduce((n, a) => n + a.crawler, 0);

  // 사이트별(홈페이지 4개 + 상담예약 4개 언어) 합계
  const siteTotals = new Map<string, { referral: number; crawler: number }>();
  for (const r of aiRows) {
    const t = siteTotals.get(r.site) ?? { referral: 0, crawler: 0 };
    if (r.kind !== "search") t[r.kind] += r.count;
    siteTotals.set(r.site, t);
  }

  return (
    <div>
      <div className="mb-6 flex items-end justify-between">
        <h1 className="font-[family-name:var(--font-display)] text-[1.4rem] font-bold">통계</h1>
      </div>

      <form className="mb-6 flex flex-wrap items-end gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-4">
        <div>
          <label className="mb-1 block text-[0.72rem] font-semibold text-[var(--ink-soft)]">시작일</label>
          <input
            type="date"
            name="from"
            defaultValue={from}
            max={to}
            className="rounded-lg border border-[var(--line)] bg-[var(--card-bg)] px-3 py-2 text-[0.82rem] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div>
          <label className="mb-1 block text-[0.72rem] font-semibold text-[var(--ink-soft)]">종료일</label>
          <input
            type="date"
            name="to"
            defaultValue={to}
            max={todayKST()}
            className="rounded-lg border border-[var(--line)] bg-[var(--card-bg)] px-3 py-2 text-[0.82rem] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-[var(--accent)] px-5 py-2.5 text-[0.82rem] font-bold text-white hover:brightness-[1.06]"
        >
          조회
        </button>
      </form>

      <BookingSources from={from} to={to} allTime={allSources} />

      <div className="mb-6 rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
        <div className="mb-1 text-[0.82rem] font-bold">홈페이지 방문 현황 (언어별 4개 사이트)</div>
        <p className="mb-4 text-[0.72rem] text-[var(--ink-soft)]">
          {from} ~ {to} · <b>방문자</b>는 같은 사람(브라우저)을 한 명으로 센 수, <b>페이지뷰</b>는 페이지를 연 횟수입니다. 검색·AI 봇과
          관리자 편집 화면은 제외합니다. 날짜별 표의 방문자는 그날 기준이라, 기간 전체 방문자와 합이 다를 수 있습니다.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[0.78rem]">
            <thead>
              <tr className="border-b border-[var(--line)] text-[0.7rem] text-[var(--ink-soft)]">
                <th className="py-2 pr-3 font-semibold">사이트</th>
                <th className="py-2 pr-3 text-right font-semibold">방문자</th>
                <th className="py-2 text-right font-semibold">페이지뷰</th>
              </tr>
            </thead>
            <tbody>
              {HP_SITES.map((st) => {
                const r = hpSum.get(st.key);
                return (
                  <tr key={st.key} className="border-b border-[var(--line)]">
                    <td className="py-2 pr-3 font-semibold">홈페이지({st.label})</td>
                    <td className="py-2 pr-3 text-right font-[family-name:var(--font-mono-kr)]">{(r?.visitors ?? 0).toLocaleString()}명</td>
                    <td className="py-2 text-right font-[family-name:var(--font-mono-kr)]">{(r?.views ?? 0).toLocaleString()}회</td>
                  </tr>
                );
              })}
              <tr>
                <td className="py-2 pr-3 font-bold">합계 (페이지뷰)</td>
                <td className="py-2 pr-3" />
                <td className="py-2 text-right font-[family-name:var(--font-mono-kr)] font-bold">{hpTotalViews.toLocaleString()}회</td>
              </tr>
            </tbody>
          </table>
        </div>

        {hpDays.length === 0 ? (
          <p className="mt-4 text-[0.76rem] text-[var(--ink-soft)]">
            이 기간에 집계된 홈페이지 방문이 없습니다. (홈페이지 방문 집계는 시작한 날부터 쌓이며, 이전 기간에는 데이터가 없습니다.)
          </p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-left text-[0.78rem]">
              <thead>
                <tr className="border-b border-[var(--line)] text-[0.7rem] text-[var(--ink-soft)]">
                  <th className="py-2 pr-3 font-semibold">날짜</th>
                  {HP_SITES.map((st) => (
                    <th key={st.key} className="py-2 pr-3 text-right font-semibold">
                      {st.label} 방문자(페이지뷰)
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hpDays.map((day) => (
                  <tr key={day} className="border-b border-[var(--line)] last:border-0">
                    <td className="py-2 pr-3 font-[family-name:var(--font-mono-kr)]">{day}</td>
                    {HP_SITES.map((st) => {
                      const r = hpDaily.get(`${day}|${st.key}`);
                      return (
                        <td key={st.key} className="py-2 pr-3 text-right font-[family-name:var(--font-mono-kr)]">
                          {(r?.visitors ?? 0).toLocaleString()}
                          <span className="ml-1 text-[0.7rem] text-[var(--ink-soft)]">({(r?.views ?? 0).toLocaleString()})</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
        <div className="mb-1 text-[0.82rem] font-bold">언어별 방문 현황 (상담예약 사이트)</div>
        <p className="mb-4 text-[0.72rem] text-[var(--ink-soft)]">
          {from} ~ {to} · 한국어(/)와 영어(/en)·중국어(/zh)·러시아어(/ru) 화면별로, 각 단계까지 온 방문자 수(익명 방문자 기준)와
          그 언어의 &quot;홈 화면 방문&quot; 대비 비율입니다. 예약 신청·결제 완료는 실제 예약 건 기준입니다.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[0.78rem]">
            <thead>
              <tr className="border-b border-[var(--line)] text-[0.7rem] text-[var(--ink-soft)]">
                <th className="py-2 pr-3 font-semibold">단계</th>
                {FUNNEL_LANGS.map((l) => (
                  <th key={l} className="py-2 pr-3 text-right font-semibold">
                    {FUNNEL_LANG_LABEL[l]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stageRows.map((st, i) => (
                <tr key={st.key} className="border-b border-[var(--line)] last:border-0">
                  <td className="py-2 pr-3 font-semibold">{st.label}</td>
                  {FUNNEL_LANGS.map((l) => {
                    const c = funnel[l][i];
                    return (
                      <td key={l} className="py-2 pr-3 text-right font-[family-name:var(--font-mono-kr)]">
                        {c.count.toLocaleString()}명
                        <span className="ml-1 text-[0.7rem] text-[var(--ink-soft)]">({c.pct}%)</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {noVisits && (
          <p className="mt-4 text-[0.76rem] text-[var(--ink-soft)]">
            이 기간에 집계된 방문이 없습니다. (언어별 구분은 오늘부터 기록되어, 이전 기간의 방문은 &quot;전체&quot;에만 들어 있고 언어별로는 0으로 보입니다.)
          </p>
        )}
      </div>

      <div className="mt-6 rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
        <div className="mb-1 text-[0.82rem] font-bold">AI를 통한 접근</div>
        <p className="mb-4 text-[0.72rem] text-[var(--ink-soft)]">
          {from} ~ {to} · <b>유입</b>은 ChatGPT·Claude·Perplexity·Gemini 등 AI 답변의 링크를 눌러 홈페이지/상담예약 페이지에 들어온
          방문, <b>크롤러</b>는 AI 회사의 봇이 상담예약 페이지를 읽어 간 횟수입니다. (AI 앱에 따라 출처가 전달되지 않는 방문은
          집계되지 않을 수 있습니다.)
        </p>

        <div className="mb-5 grid grid-cols-2 gap-3">
          <div className="rounded-[10px] border border-[var(--line)] p-3">
            <div className="text-[0.7rem] text-[var(--ink-soft)]">AI 유입 방문</div>
            <div className="font-[family-name:var(--font-mono-kr)] text-[1.2rem] font-bold">{totalReferral.toLocaleString()}건</div>
          </div>
          <div className="rounded-[10px] border border-[var(--line)] p-3">
            <div className="text-[0.7rem] text-[var(--ink-soft)]">AI 크롤러 접근</div>
            <div className="font-[family-name:var(--font-mono-kr)] text-[1.2rem] font-bold">{totalCrawler.toLocaleString()}건</div>
          </div>
        </div>

        {aiRows.length === 0 ? (
          <p className="text-[0.76rem] text-[var(--ink-soft)]">
            이 기간에 집계된 AI 접근이 없습니다. (AI 접근 추적은 오늘부터 새로 시작되어, 이전 기간에는 데이터가 없습니다.)
          </p>
        ) : (
          <>
            <div className="mb-5 overflow-x-auto">
              <table className="w-full text-left text-[0.78rem]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[0.7rem] text-[var(--ink-soft)]">
                    <th className="py-2 pr-3 font-semibold">사이트</th>
                    <th className="py-2 pr-3 text-right font-semibold">유입 방문</th>
                    <th className="py-2 pr-3 text-right font-semibold">크롤러</th>
                    <th className="py-2 text-right font-semibold">합계</th>
                  </tr>
                </thead>
                <tbody>
                  {AI_SITES.map((site) => {
                    const t = siteTotals.get(site) ?? { referral: 0, crawler: 0 };
                    return (
                      <tr key={site} className="border-b border-[var(--line)] last:border-0">
                        <td className="py-2 pr-3 font-semibold">{AI_SITE_LABEL[site]}</td>
                        <td className="py-2 pr-3 text-right font-[family-name:var(--font-mono-kr)]">{t.referral.toLocaleString()}</td>
                        <td className="py-2 pr-3 text-right font-[family-name:var(--font-mono-kr)]">{t.crawler.toLocaleString()}</td>
                        <td className="py-2 text-right font-[family-name:var(--font-mono-kr)]">{(t.referral + t.crawler).toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mb-5 flex flex-col gap-2">
              {aiSummary.map((a) => (
                <div key={a.name} className="flex items-center justify-between text-[0.8rem]">
                  <span className="font-semibold">{a.name}</span>
                  <span className="font-[family-name:var(--font-mono-kr)] text-[var(--ink-soft)]">
                    합계 {a.total.toLocaleString()}건 (유입 {a.referral.toLocaleString()} · 크롤러 {a.crawler.toLocaleString()})
                  </span>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[0.78rem]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[0.7rem] text-[var(--ink-soft)]">
                    <th className="py-2 pr-3 font-semibold">날짜</th>
                    <th className="py-2 pr-3 font-semibold">AI 종류</th>
                    <th className="py-2 pr-3 font-semibold">구분</th>
                    <th className="py-2 pr-3 font-semibold">대상</th>
                    <th className="py-2 text-right font-semibold">건수</th>
                  </tr>
                </thead>
                <tbody>
                  {aiRows.map((r, i) => (
                    <tr key={`${r.day}-${r.aiName}-${r.kind}-${r.site}-${i}`} className="border-b border-[var(--line)] last:border-0">
                      <td className="py-2 pr-3 font-[family-name:var(--font-mono-kr)]">{r.day}</td>
                      <td className="py-2 pr-3 font-semibold">{r.aiName}</td>
                      <td className="py-2 pr-3">{r.kind === "referral" ? "유입 방문" : "크롤러"}</td>
                      <td className="py-2 pr-3">{AI_SITE_LABEL[r.site] ?? r.site}</td>
                      <td className="py-2 text-right font-[family-name:var(--font-mono-kr)]">{r.count.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div className="mt-6 rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
        <div className="mb-1 text-[0.82rem] font-bold">검색엔진 봇 접근 (구글·네이버·빙)</div>
        <p className="mb-4 text-[0.72rem] text-[var(--ink-soft)]">
          {from} ~ {to} · 구글(Googlebot)·네이버(Yeti)·빙(Bingbot) 검색 봇이 상담예약 페이지를 읽어 간 횟수입니다. 방문자 수에는 포함되지
          않습니다. 홈페이지(imweb)는 imweb 서버가 응답하므로 집계되지 않고, 구글 서치콘솔·네이버 서치어드바이저에서 확인합니다.
        </p>

        {searchRows.length === 0 ? (
          <p className="text-[0.76rem] text-[var(--ink-soft)]">이 기간에 집계된 검색엔진 봇 접근이 없습니다. (이 집계는 배포한 날부터 쌓입니다.)</p>
        ) : (
          <>
            <div className="mb-5 flex flex-col gap-2">
              {[...searchByBot.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([name, n]) => (
                  <div key={name} className="flex items-center justify-between text-[0.8rem]">
                    <span className="font-semibold">{name}</span>
                    <span className="font-[family-name:var(--font-mono-kr)] text-[var(--ink-soft)]">{n.toLocaleString()}건</span>
                  </div>
                ))}
              <div className="flex items-center justify-between border-t border-[var(--line)] pt-2 text-[0.8rem] font-bold">
                <span>합계</span>
                <span className="font-[family-name:var(--font-mono-kr)]">{searchTotal.toLocaleString()}건</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[0.78rem]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[0.7rem] text-[var(--ink-soft)]">
                    <th className="py-2 pr-3 font-semibold">날짜</th>
                    <th className="py-2 pr-3 font-semibold">검색엔진</th>
                    <th className="py-2 pr-3 font-semibold">대상</th>
                    <th className="py-2 text-right font-semibold">건수</th>
                  </tr>
                </thead>
                <tbody>
                  {searchRows.map((r, i) => (
                    <tr key={`${r.day}-${r.aiName}-${r.site}-${i}`} className="border-b border-[var(--line)] last:border-0">
                      <td className="py-2 pr-3 font-[family-name:var(--font-mono-kr)]">{r.day}</td>
                      <td className="py-2 pr-3 font-semibold">{r.aiName}</td>
                      <td className="py-2 pr-3">{AI_SITE_LABEL[r.site] ?? r.site}</td>
                      <td className="py-2 text-right font-[family-name:var(--font-mono-kr)]">{r.count.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
