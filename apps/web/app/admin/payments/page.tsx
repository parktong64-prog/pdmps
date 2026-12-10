"use client";

import { useCallback, useEffect, useState } from "react";
import { StatusPill, type StatusKey } from "@/lib/admin/status";
import { getPayments, refundPayment, type PaymentRow, type PaymentStats } from "@/lib/admin/actions";

const EMPTY_STATS: PaymentStats = { totalRevenue: 0, totalCount: 0, refundedSum: 0, successRate: 0 };

const STATUS_META: Record<PaymentRow["status"], StatusKey> = {
  paid: "done",
  pending: "pending",
  failed: "cancel",
  refunded: "review",
  cancelled: "cancel",
};

const FILTERS: { key: string; label: string; match: PaymentRow["status"][] | null }[] = [
  { key: "all", label: "전체", match: null },
  { key: "paid", label: "결제완료", match: ["paid"] },
  { key: "pending", label: "대기", match: ["pending"] },
  { key: "failed", label: "실패", match: ["failed"] },
  { key: "refunded", label: "환불", match: ["refunded"] },
];

/** 오늘 날짜(KST)를 UTC 자정 Date로 — 관리자 PC 시간대와 상관없이 한국 날짜 기준으로 계산한다. */
function kstToday(): Date {
  const k = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()));
}
function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}

type Period = { from: string; to: string };

const DAY_MS = 24 * 60 * 60 * 1000;

const PERIODS: { key: string; label: string; range: () => Period }[] = [
  { key: "all", label: "전체 기간", range: () => ({ from: "", to: "" }) },
  { key: "today", label: "오늘", range: () => ({ from: ymd(kstToday()), to: ymd(kstToday()) }) },
  { key: "7d", label: "최근 7일", range: () => ({ from: ymd(new Date(kstToday().getTime() - 6 * DAY_MS)), to: ymd(kstToday()) }) },
  {
    key: "month",
    label: "이번 달",
    range: () => {
      const t = kstToday();
      return { from: ymd(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1))), to: ymd(t) };
    },
  },
  {
    key: "lastMonth",
    label: "지난 달",
    range: () => {
      const t = kstToday();
      return {
        from: ymd(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1))),
        to: ymd(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0))),
      };
    },
  },
  {
    key: "year",
    label: "올해",
    range: () => {
      const t = kstToday();
      return { from: ymd(new Date(Date.UTC(t.getUTCFullYear(), 0, 1))), to: ymd(t) };
    },
  },
];

export default function PaymentsPage() {
  const [data, setData] = useState<{
    key: string;
    rows: PaymentRow[];
    revenue: { d: string; v: number }[];
    stats: PaymentStats;
  } | null>(null);
  const [filter, setFilter] = useState("all");
  const [showArchived, setShowArchived] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [periodKey, setPeriodKey] = useState("all");
  const [period, setPeriod] = useState<Period>({ from: "", to: "" });

  const ranged = !!(period.from || period.to);
  // 시작일을 종료일보다 늦게 고르면 두 날짜를 바꿔서 조회한다.
  const query = period.from && period.to && period.from > period.to ? { from: period.to, to: period.from } : period;
  // 기간을 정하면 보관 여부와 상관없이 그 기간 내역을 모두 보여주므로 보관함 토글은 조회에 쓰지 않는다.
  const requestKey = `${ranged ? false : showArchived}|${query.from}|${query.to}`;

  const reload = useCallback(() => {
    const [archivedStr, from, to] = requestKey.split("|");
    getPayments({ includeArchived: archivedStr === "true", from: from || undefined, to: to || undefined }).then((res) =>
      setData({ key: requestKey, ...res }),
    );
  }, [requestKey]);

  useEffect(() => {
    reload();
  }, [reload]);

  function choosePeriod(key: string) {
    const p = PERIODS.find((x) => x.key === key);
    if (!p) return;
    setPeriodKey(key);
    setPeriod(p.range());
  }

  function changeDate(field: keyof Period, value: string) {
    setPeriodKey("custom");
    setPeriod((prev) => ({ ...prev, [field]: value }));
  }

  // 처음 불러올 때만 전체 로딩 화면을 보여준다. 기간·보관함을 바꾸는 동안에는 날짜 입력칸이
  // 사라지지 않도록 이전 내용을 그대로 두고 '불러오는 중' 표시만 한다.
  const loading = !data || data.key !== requestKey;
  const payments = data?.rows ?? null;
  const revenue = data?.revenue ?? [];
  const stats = data?.stats ?? EMPTY_STATS;

  if (payments === null) {
    return <div className="py-10 text-center text-[0.84rem] text-[var(--ink-soft)]">불러오는 중…</div>;
  }

  const activeFilter = FILTERS.find((f) => f.key === filter)!;
  const rows = activeFilter.match ? payments.filter((p) => activeFilter.match!.includes(p.status)) : payments;

  // 지표는 보관함 토글과 무관하다. 기간을 정하지 않으면 전체 결제 기록, 정하면 그 기간 기준이다 (getPayments의 stats 참고).
  const tiles = [
    {
      lbl: ranged ? "기간 매출" : "누적 매출",
      val: stats.totalRevenue >= 1_000_000 ? `${(stats.totalRevenue / 1_000_000).toFixed(1)}M` : `${stats.totalRevenue.toLocaleString()}원`,
    },
    { lbl: "결제건수", val: String(stats.totalCount) },
    {
      lbl: "환불액",
      val: stats.refundedSum >= 1_000_000 ? `${(stats.refundedSum / 1_000_000).toFixed(1)}M` : `${stats.refundedSum.toLocaleString()}원`,
    },
    { lbl: "결제 성공률", val: `${stats.successRate}%` },
  ];

  const max = Math.max(1, ...revenue.map((r) => r.v));
  const baseY = 138;
  const topY = 14;
  const chartLeft = 40;
  const chartRight = 550;
  const gap = 14;
  const barW = (chartRight - chartLeft - gap * (revenue.length - 1)) / Math.max(1, revenue.length);

  async function handleRefund(id: string) {
    setPendingId(id);
    try {
      await refundPayment(id);
      reload();
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div>
      <div className="mb-4 flex items-end justify-between">
        <h1 className="font-[family-name:var(--font-display)] text-[1.4rem] font-bold">결제·매출 관리</h1>
        <div className="flex items-center gap-3">
          {loading && <span className="text-[0.72rem] text-[var(--ink-soft)]">불러오는 중…</span>}
          {!ranged && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className={`rounded-full border px-3 py-1 text-[0.72rem] font-semibold transition-colors ${
                showArchived
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                  : "border-[var(--line)] text-[var(--ink-soft)]"
              }`}
            >
              {showArchived ? "보관함 보는 중" : "보관함 보기"}
            </button>
          )}
        </div>
      </div>

      {/* 조회 기간 — 빠른 선택 버튼 또는 시작일·종료일 직접 지정 */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] px-4 py-3">
        <span className="mr-1 text-[0.78rem] font-bold">조회 기간</span>
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => choosePeriod(p.key)}
            className={`rounded-full border px-3 py-1 text-[0.74rem] font-semibold transition-colors ${
              periodKey === p.key
                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                : "border-[var(--line)] text-[var(--ink-soft)]"
            }`}
          >
            {p.label}
          </button>
        ))}
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label="시작일"
            value={period.from}
            onChange={(e) => changeDate("from", e.target.value)}
            className="rounded-lg border border-[var(--line)] bg-[var(--page-bg)] px-2 py-1 font-[family-name:var(--font-mono-kr)] text-[0.76rem]"
          />
          <span className="text-[0.76rem] text-[var(--ink-soft)]">~</span>
          <input
            type="date"
            aria-label="종료일"
            value={period.to}
            onChange={(e) => changeDate("to", e.target.value)}
            className="rounded-lg border border-[var(--line)] bg-[var(--page-bg)] px-2 py-1 font-[family-name:var(--font-mono-kr)] text-[0.76rem]"
          />
        </div>
        {ranged && (
          <span className="text-[0.72rem] text-[var(--ink-soft)]">
            {query.from || "처음"} ~ {query.to || "오늘"} 결제 기준 (보관된 내역 포함)
          </span>
        )}
      </div>

      {showArchived && !ranged && (
        <div className="mb-3 rounded-[10px] bg-[var(--accent-soft)] px-3.5 py-2.5 text-[0.76rem] text-[var(--accent-ink)]">
          예약일이 7일 넘게 지나 자동으로 보관된 결제 내역입니다. 위 지표(누적 매출 등)에는 이미 포함되어 있습니다.
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.lbl} className="rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-4">
            <div className="mb-2 text-[0.72rem] text-[var(--ink-soft)]">{t.lbl}</div>
            <div className="font-[family-name:var(--font-mono-kr)] text-[1.4rem] font-semibold tabular-nums">{t.val}</div>
          </div>
        ))}
      </div>

      <div className="mb-4 rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
        <div className="mb-4 text-[0.82rem] font-bold">
          최근 7일 매출 추이<span className="ml-1.5 font-normal text-[0.76rem] text-[var(--ink-soft)]">단위: 원</span>
        </div>
        <svg viewBox="0 0 560 170" width="100%" role="img" aria-label="최근 7일 매출 막대그래프">
          <line x1={30} y1={baseY} x2={550} y2={baseY} style={{ stroke: "var(--line)", strokeWidth: 1 }} />
          {revenue.map((r, i) => {
            const x = chartLeft + i * (barW + gap);
            const h = Math.max(4, (r.v / max) * (baseY - topY));
            const y = baseY - h;
            const isMax = r.v === max && r.v > 0;
            return (
              <g key={r.d}>
                <rect x={x} y={y} width={barW} height={h} rx={4} style={{ fill: "var(--accent)" }}>
                  <title>
                    {r.d} · {r.v.toLocaleString()}원
                  </title>
                </rect>
                {isMax && (
                  <text
                    x={x + barW / 2}
                    y={y - 6}
                    textAnchor="middle"
                    style={{ fontFamily: "var(--font-mono-kr)", fontSize: 10, fontWeight: 600, fill: "var(--ink)" }}
                  >
                    {(r.v / 10000).toLocaleString()}만
                  </text>
                )}
                <text
                  x={x + barW / 2}
                  y={152}
                  textAnchor="middle"
                  style={{ fontFamily: "var(--font-mono-kr)", fontSize: 9, fill: "var(--ink-soft)" }}
                >
                  {r.d}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
        <div className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-3.5 py-1.5 font-[family-name:var(--font-mono-kr)] text-[0.78rem] transition-colors ${
                filter === f.key
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                  : "border-[var(--line)] bg-[var(--card-bg)] text-[var(--ink-soft)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {rows.length === 0 ? (
          <div className="py-7 text-center text-[0.82rem] text-[var(--ink-soft)]">해당 결제 내역이 없습니다.</div>
        ) : (
          <table className="w-full min-w-[560px] border-collapse text-[0.82rem]">
            <thead>
              <tr>
                {["환자", "종류", "금액", "결제수단", "결제일", "상태", "액션"].map((h) => (
                  <th
                    key={h}
                    className="border-b border-[var(--line)] px-2.5 pb-2.5 text-left text-[0.7rem] font-semibold tracking-[0.03em] text-[var(--ink-soft)] uppercase"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="hover:bg-[var(--accent-soft)]">
                  <td className="border-b border-[var(--line)] px-2.5 py-3 font-semibold">{p.patient}</td>
                  <td className="border-b border-[var(--line)] px-2.5 py-3">
                    <span className="rounded-full border border-[var(--line)] bg-[var(--page-bg)] px-2 py-0.5 text-[0.68rem] text-[var(--ink-soft)]">
                      {p.type}
                    </span>
                  </td>
                  <td className="border-b border-[var(--line)] px-2.5 py-3 font-[family-name:var(--font-mono-kr)] font-semibold tabular-nums">
                    {p.currency === "USD" ? `$${p.amount.toLocaleString()}` : `${p.amount.toLocaleString()}원`}
                  </td>
                  <td className="border-b border-[var(--line)] px-2.5 py-3">{p.method}</td>
                  <td className="border-b border-[var(--line)] px-2.5 py-3">{p.date}</td>
                  <td className="border-b border-[var(--line)] px-2.5 py-3">
                    <StatusPill status={STATUS_META[p.status]} label={p.statusLabel + (p.type === "예약금" && p.status === "paid" ? " (환불불가)" : "")} />
                  </td>
                  <td className="border-b border-[var(--line)] px-2.5 py-3">
                    {p.type === "예약금" ? (
                      <span className="text-[0.7rem] text-[var(--ink-faint)]">환불 불가</span>
                    ) : p.status === "paid" && p.refundable ? (
                      <button
                        type="button"
                        disabled={pendingId === p.id}
                        onClick={() => handleRefund(p.id)}
                        className="rounded-lg bg-[var(--accent-soft)] px-3 py-1.5 text-[0.76rem] font-bold text-[var(--accent-ink)] hover:brightness-95 disabled:opacity-50"
                      >
                        환불 처리
                      </button>
                    ) : p.status === "refunded" ? (
                      <span className="text-[0.7rem] text-[var(--ink-faint)]">환불 완료</span>
                    ) : (
                      <span className="text-[0.7rem] text-[var(--ink-faint)]">-</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
