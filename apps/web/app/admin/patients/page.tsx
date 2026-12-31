"use client";

import { useEffect, useRef, useState } from "react";
import { StatusPill, type StatusKey } from "@/lib/admin/status";
import {
  getPatientsList,
  getPatientDetail,
  revealPatientPhones,
  archivePatient,
  restorePatient,
  type PatientDetail,
} from "@/lib/admin/actions";

const RES_STATUS_KEY: Record<PatientDetail["reservationList"][number]["status"], StatusKey> = {
  confirmed: "done",
  pending: "pending",
  cancelled: "cancel",
};

type Tab = "intake" | "reservations" | "payments" | "photos";
const TABS: { key: Tab; label: string }[] = [
  { key: "intake", label: "문진표 · AI 분석" },
  { key: "reservations", label: "예약 이력" },
  { key: "payments", label: "결제 이력" },
  { key: "photos", label: "첨부 사진" },
];

export default function PatientsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const [group, setGroup] = useState<"active" | "incomplete">("active");
  const [list, setList] = useState<Awaited<ReturnType<typeof getPatientsList>>>();
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PatientDetail | null>();
  const [tab, setTab] = useState<Tab>("intake");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const [phones, setPhones] = useState<Record<string, string> | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [phoneError, setPhoneError] = useState(false);
  const phoneRequest = useRef(0);

  function hidePhones() {
    // 화면을 전환한 뒤 늦게 도착한 응답으로 번호가 다시 나타나지 않게 한다.
    phoneRequest.current++;
    setPhones(null);
    setRevealing(false);
    setPhoneError(false);
  }

  async function togglePhones() {
    if (phones || revealing) return hidePhones();
    const request = ++phoneRequest.current;
    setRevealing(true);
    setPhoneError(false);
    const scope = selectedId ? { patientId: selectedId } : showArchived ? "archived" : group;
    const result = await revealPatientPhones(scope).catch(() => null);
    if (phoneRequest.current !== request) return;
    setRevealing(false);
    setPhones(result);
    setPhoneError(!result);
  }

  useEffect(() => {
    function onVisibilityChange() {
      if (document.hidden) hidePhones();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    let current = true;
    getPatientsList({ includeArchived: showArchived })
      .catch(() => null)
      .then((result) => {
        if (current) setList(result);
      });
    return () => {
      current = false;
    };
  }, [showArchived, revision]);

  useEffect(() => {
    if (!selectedId) return;
    let current = true;
    getPatientDetail(selectedId)
      .catch(() => null)
      .then((result) => {
        if (current) setDetail(result);
      });
    return () => {
      current = false;
    };
  }, [selectedId]);

  function openPatient(id: string) {
    hidePhones();
    setSelectedId(id);
    setTab(!showArchived && group === "incomplete" ? "payments" : "intake");
    setConfirmingDelete(false);
  }

  function backToList() {
    hidePhones();
    setSelectedId(null);
    setDetail(undefined);
    setConfirmingDelete(false);
  }

  function reloadList() {
    setList(undefined);
    setRevision((v) => v + 1);
  }

  async function handleArchive() {
    if (!selectedId) return;
    setBusy(true);
    try {
      await archivePatient(selectedId);
      reloadList();
      backToList();
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore() {
    if (!selectedId) return;
    setBusy(true);
    try {
      await restorePatient(selectedId);
      reloadList();
      backToList();
    } finally {
      setBusy(false);
    }
  }

  if (list === null) {
    return <div role="alert">환자 목록을 불러오지 못했습니다. 로그인 상태를 확인하고 다시 시도해 주세요.</div>;
  }
  if (list === undefined) {
    return <div className="py-10 text-center text-[0.84rem] text-[var(--ink-soft)]">불러오는 중…</div>;
  }

  const incomplete = !showArchived && group === "incomplete";
  const incompleteCount = list.rows.filter(p => p.incompleteReason).length;
  const patients = showArchived ? list.rows : list.rows.filter(p => Boolean(p.incompleteReason) === incomplete);
  const canReveal = selectedId ? detail?.canRevealPhones : list.canRevealPhones && patients.length > 0;
  const phoneToggle = canReveal && (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={togglePhones}
        aria-pressed={!!phones}
        className="rounded-full border border-[var(--accent)] bg-[var(--card-bg)] px-3 py-1.5 text-[0.74rem] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-soft)] aria-pressed:bg-[var(--accent)] aria-pressed:text-white"
      >
        {revealing ? "전화번호 조회 취소" : phones ? "전화번호 숨기기" : "전화번호 전체 보기"}
      </button>
      {phoneError && (
        <span role="alert" className="text-xs text-[var(--danger)]">
          번호를 불러오지 못했습니다. 관리자 권한과 연결 상태를 확인해 주세요.
        </span>
      )}
    </div>
  );

  if (!selectedId) {
    return (
      <div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-[family-name:var(--font-display)] text-[1.4rem] font-bold">환자 관리</h1>
          <div className="flex flex-wrap items-center gap-3">
            {phoneToggle}
            <button
              type="button"
              onClick={() => {
                hidePhones();
                setList(undefined);
                setShowArchived((v) => !v);
              }}
              className={`rounded-full border px-3 py-1.5 text-[0.74rem] font-semibold transition-colors ${
                showArchived
                  ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                  : "border-[var(--line)] bg-[var(--card-bg)] text-[var(--ink-soft)]"
              }`}
            >
              {showArchived ? "삭제한 환자 보는 중" : "삭제한 환자 보기"}
            </button>
            <div className="text-[0.8rem] text-[var(--ink-soft)]">전체 {list.rows.length}명</div>
          </div>
        </div>

        {!showArchived && (
          <div className="mb-4">
            <div role="group" aria-label="환자 분류" className="flex flex-wrap gap-2">
              {(["active", "incomplete"] as const).map(key => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={group === key}
                  onClick={() => {
                    hidePhones();
                    setGroup(key);
                    setRevision(v => v + 1);
                  }}
                  className="rounded-lg border border-[var(--line)] bg-[var(--card-bg)] px-4 py-2 text-[0.85rem] font-semibold text-[var(--ink-soft)] aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent-ink)]"
                >
                  {key === "active" ? "일반 환자" : "결제 미완료"}
                  <span className="ml-2 tabular-nums">{key === "active" ? list.rows.length - incompleteCount : incompleteCount}명</span>
                </button>
              ))}
            </div>
            {incomplete && (
              <p className="mt-3 text-[0.78rem] leading-relaxed text-[var(--ink-soft)]">
                결제 대기 중이거나 상담·예약 이력이 없는 분입니다. 이력이 없는 경우 결제 시도 여부는 확인할 수 없습니다.
              </p>
            )}
          </div>
        )}
        <div className="overflow-x-auto rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
          {patients.length === 0 ? (
            <div className="py-7 text-center text-[0.82rem] text-[var(--ink-soft)]">
              {showArchived ? "삭제된 환자가 없습니다." : incomplete ? "결제 미완료 환자가 없습니다." : "일반 환자가 없습니다."}
            </div>
          ) : (
            <table className="w-full min-w-[620px] border-collapse text-[0.82rem]">
              <thead>
                <tr>
                  {(incomplete ? ["환자", "전화번호", "분류 사유", "최근 활동"] : ["환자", "전화번호", "상담", "예약", "예약일", "최근 활동"]).map((h) => (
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
                {patients.map((p) => (
                  <tr key={p.id} onClick={() => openPatient(p.id)} className="cursor-pointer hover:bg-[var(--accent-soft)]">
                    <td className="border-b border-[var(--line)] px-2.5 py-3 font-semibold">
                      {p.name}
                      {p.needsReview && (
                        <span className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--st-review-soft)] px-1.5 py-0.5 text-[0.64rem] font-bold text-[var(--st-review)]">
                          AI 확인
                        </span>
                      )}
                    </td>
                    <td className="border-b border-[var(--line)] px-2.5 py-3 whitespace-nowrap tabular-nums">
                      {phones?.[p.id] ?? p.phone}
                    </td>
                    {incomplete ? (
                      <td className="border-b border-[var(--line)] px-2.5 py-3 text-[0.78rem]">
                        <span className="rounded-md bg-[var(--page-bg)] px-2 py-1">{p.incompleteReason}</span>
                      </td>
                    ) : (
                      <>
                        <td className="border-b border-[var(--line)] px-2.5 py-3">{p.visits}회</td>
                        <td className="border-b border-[var(--line)] px-2.5 py-3">{p.reservations}회</td>
                        <td className="border-b border-[var(--line)] px-2.5 py-3 font-[family-name:var(--font-mono-kr)] text-[0.78rem]">
                          {p.reservationDate}
                        </td>
                      </>
                    )}
                    <td className="border-b border-[var(--line)] px-2.5 py-3">{p.last}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={backToList}
        className="mb-4 text-[0.8rem] text-[var(--ink-soft)] underline underline-offset-2 hover:text-[var(--accent-ink)]"
      >
        ‹ 환자 목록으로
      </button>

      {detail === null ? (
        <div role="alert">환자 정보를 불러오지 못했습니다. 목록으로 돌아가 다시 시도해 주세요.</div>
      ) : !detail || detail.id !== selectedId ? (
        <div className="py-10 text-center text-[0.84rem] text-[var(--ink-soft)]">불러오는 중…</div>
      ) : (
        <div className="rounded-[14px] border border-[var(--line)] bg-[var(--card-bg)] p-[18px]">
          <div className="mb-[22px] flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-full bg-[var(--accent-soft)] text-[1.05rem] font-bold text-[var(--accent-ink)]">
                {detail.name.slice(0, 2)}
              </div>
              <div>
                <div className="font-[family-name:var(--font-display)] text-[1.2rem] font-bold">{detail.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[0.8rem] text-[var(--ink-soft)]">
                  <span className="tabular-nums">{phones?.[detail.id] ?? detail.phone}</span>
                  {phoneToggle}
                  {detail.email && <span className="break-all">{detail.email}</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <span className="rounded-full border border-[var(--line)] bg-[var(--page-bg)] px-2.5 py-1 text-[0.68rem] text-[var(--ink-soft)]">
                    상담 {detail.visits}회
                  </span>
                  <span className="rounded-full border border-[var(--line)] bg-[var(--page-bg)] px-2.5 py-1 text-[0.68rem] text-[var(--ink-soft)]">
                    예약 {detail.reservationsCount}회
                  </span>
                  {detail.ai.needsReview && (
                    <span className="rounded-full bg-[var(--st-review-soft)] px-2.5 py-1 text-[0.68rem] font-bold text-[var(--st-review)]">
                      AI 확인 필요
                    </span>
                  )}
                  {detail.archivedAt && (
                    <span className="rounded-full bg-[var(--st-cancel-soft)] px-2.5 py-1 text-[0.68rem] font-bold text-[var(--st-cancel)]">
                      삭제됨
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex-none">
              {detail.archivedAt ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRestore}
                  className="rounded-lg border border-[var(--line)] px-3.5 py-2 text-[0.78rem] font-bold text-[var(--ink-soft)] hover:border-[var(--accent)] hover:text-[var(--accent-ink)] disabled:opacity-50"
                >
                  복원
                </button>
              ) : confirmingDelete ? (
                <div className="flex items-center gap-2">
                  <span className="text-[0.74rem] text-[var(--ink-soft)]">목록에서 삭제할까요?</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleArchive}
                    className="rounded-lg bg-[var(--danger)] px-3 py-1.5 text-[0.76rem] font-bold text-white disabled:opacity-50"
                  >
                    삭제
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmingDelete(false)}
                    className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.76rem] font-bold text-[var(--ink-soft)]"
                  >
                    취소
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="rounded-lg border border-[var(--line)] px-3.5 py-2 text-[0.78rem] font-bold text-[var(--ink-soft)] hover:border-[var(--danger)] hover:text-[var(--danger)]"
                >
                  환자 삭제
                </button>
              )}
            </div>
          </div>

          {detail.archivedAt && (
            <p className="mb-[18px] rounded-lg bg-[var(--st-cancel-soft)] px-3.5 py-2.5 text-[0.76rem] text-[var(--ink-soft)]">
              이 환자는 목록에서 삭제(보관) 처리되었습니다. 상담·예약·결제 기록은 그대로 보존되어 있어요.
            </p>
          )}

          <div className="mb-[18px] flex flex-wrap gap-5 border-b border-[var(--line)]">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`border-b-2 pb-2.5 text-[0.82rem] font-semibold ${
                  tab === t.key ? "border-[var(--accent)] text-[var(--ink)]" : "border-transparent text-[var(--ink-soft)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "intake" && (
            <div>
              <dl className="mb-5 grid grid-cols-[110px_1fr] gap-x-3.5 gap-y-2.5 text-[0.84rem]">
                <dt className="text-[var(--ink-soft)]">고민 부위</dt>
                <dd className="m-0">{detail.concern}</dd>
                <dt className="text-[var(--ink-soft)]">희망 사항</dt>
                <dd className="m-0">{detail.hope}</dd>
                <dt className="text-[var(--ink-soft)]">기존 시술 이력</dt>
                <dd className="m-0">{detail.history}</dd>
              </dl>
              <div className="rounded-xl border border-[var(--line)] p-4">
                <div className="mb-2.5 flex items-center justify-between text-[0.78rem] font-bold">
                  <span>AI 사진 분석 결과</span>
                  {!detail.ai.hasData ? (
                    <StatusPill status="pending" label="분석 대기중" />
                  ) : detail.ai.needsReview ? (
                    <StatusPill status="review" label="확인필요" />
                  ) : (
                    <StatusPill status="done" label="정상 판정" />
                  )}
                </div>
                {!detail.ai.hasData ? (
                  <div className="py-4 text-center text-[0.78rem] text-[var(--ink-soft)]">
                    아직 업로드된 분석 사진이 없습니다.
                  </div>
                ) : (
                  <>
                    <div className="mb-1 h-2 overflow-hidden rounded-full bg-[var(--page-bg)]">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${detail.ai.severity}%` }} />
                    </div>
                    <div className="flex justify-between text-[0.72rem] text-[var(--ink-soft)]">
                      <span>경미</span>
                      <b className="font-[family-name:var(--font-mono-kr)] text-[var(--ink)]">
                        {detail.ai.label} · {detail.ai.severity}/100
                      </b>
                      <span>심함</span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {detail.ai.areas.map((a) => (
                        <span key={a} className="rounded-full border border-[var(--line)] bg-[var(--page-bg)] px-2.5 py-1 text-[0.68rem] text-[var(--ink-soft)]">
                          {a}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {tab === "reservations" &&
            (detail.reservationList.length === 0 ? (
              <EmptyRow text="예약 이력이 없습니다." />
            ) : (
              detail.reservationList.map((r, i) => (
                <MiniRow key={i} title="Face Lift" meta={r.when} pill={<StatusPill status={RES_STATUS_KEY[r.status]} label={r.label} />} />
              ))
            ))}

          {tab === "payments" &&
            (detail.paymentList.length === 0 ? (
              <EmptyRow text="결제 이력이 없습니다." />
            ) : (
              detail.paymentList.map((pay, i) => (
                <MiniRow
                  key={i}
                  title={`${pay.type} · ${pay.currency === "USD" ? `$${pay.amount.toLocaleString()}` : `${pay.amount.toLocaleString()}원`}`}
                  meta={pay.date}
                  pill={<StatusPill status="progress" label={pay.status} />}
                />
              ))
            ))}

          {tab === "photos" &&
            (detail.photos === 0 ? (
              <EmptyRow text="첨부된 사진이 없습니다." />
            ) : (
              <div>
                <div className="grid grid-cols-4 gap-2.5">
                  {Array.from({ length: detail.photos }).map((_, i) => (
                    <div
                      key={i}
                      className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-lg bg-[var(--page-bg)] text-[0.66rem] text-[var(--ink-soft)]"
                    >
                      <span>🔒</span>
                      <span>IMG</span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[0.72rem] text-[var(--ink-soft)]">
                  비공개 Storage에 저장되며, 서명된 URL로만 열람할 수 있습니다.
                </p>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

function MiniRow({ title, meta, pill }: { title: string; meta: string; pill: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-[var(--line)] py-2.5 text-[0.82rem] last:border-b-0">
      <div className="min-w-32">
        <div className="font-semibold">{title}</div>
        <div className="mt-0.5 text-[0.7rem] text-[var(--ink-soft)]">{meta}</div>
      </div>
      {pill}
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <div className="py-6 text-center text-[0.82rem] text-[var(--ink-soft)]">{text}</div>;
}
