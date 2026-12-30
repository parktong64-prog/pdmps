"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { getSlotLoginState, loginSlotAdmin } from "@/lib/schedule/actions";
import type { SlotResult } from "@/lib/schedule/verification";

export type SlotAction = () => Promise<SlotResult>;
type Prompt = { finish: (approved: boolean) => void };

export const SlotAccessContext = createContext<() => boolean>(() => false);

export function useCanBlockNow() {
  return useContext(SlotAccessContext);
}

// The manual login is separate from the calendar. No slot action is queued.
export function useSlotAccess() {
  const [eligible, setEligible] = useState(false);
  const [open, setOpen] = useState(false);
  const expires = useRef(0);
  const request = useRef(0);

  useEffect(() => {
    let mounted = true;
    async function refresh() {
      const seq = ++request.current;
      const started = Date.now();
      const state = await getSlotLoginState().catch(() => null);
      if (!mounted || seq !== request.current) return;
      expires.current = started + (state?.remainingMs ?? 0);
      setEligible(!!state?.eligible);
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      mounted = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  function finish(approved: boolean) {
    if (approved) {
      request.current++;
      // UI shortcut only. The server independently checks the session and expiry.
      expires.current = Date.now() + 180000;
    }
    setOpen(false);
  }

  return {
    canBlockNow: () => Date.now() < expires.current,
    loginButton: eligible && (
      <button type="button" onClick={() => setOpen(true)}
        className="rounded-md px-2 py-1 underline underline-offset-2 hover:text-[var(--sidebar-ink)]">
        관리자 로그인
      </button>
    ),
    loginDialog: open && eligible && <SlotLogin finish={finish} />,
  };
}

function SlotLogin({ finish }: Prompt) {
  const ref = useRef<HTMLDialogElement>(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function submit(value: string) {
    if (busy || !value.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await loginSlotAdmin(value);
      if (result.ok) finish(true);
      else setError(result.error || "로그인에 실패했어요.");
    } catch {
      setError("연결을 확인하고 다시 시도해 주세요.");
    } finally {
      setPhone("");
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} aria-labelledby="slot-auth-title" aria-describedby="slot-auth-instructions"
      onCancel={(event) => { event.preventDefault(); if (!busy) finish(false); }}
      className="m-auto w-[min(92vw,390px)] rounded-2xl bg-[var(--card-bg)] p-6 text-[var(--ink)] shadow-xl backdrop:bg-black/40">
      <form onSubmit={(e) => { e.preventDefault(); void submit(phone); }} className="ph-no-capture" autoComplete="off">
        <h2 id="slot-auth-title" className="mb-2 text-lg font-bold">슬롯 차단 관리자 로그인</h2>
        <p id="slot-auth-instructions" className="mb-5 text-sm leading-relaxed text-[var(--ink-soft)]">
          등록한 전화번호를 입력하면 3분 동안 예약 시간을 차단할 수 있어요.
        </p>
        <fieldset disabled={busy} className="min-w-0">
          <label htmlFor="slot-phone" className="mb-1 block text-sm font-semibold">담당자 전화번호</label>
          <input id="slot-phone" type="tel" inputMode="numeric" maxLength={24} required autoComplete="off"
            placeholder="전화번호 11자리" value={phone}
            onChange={(e) => {
              const value = e.target.value;
              setPhone(value);
              setError("");
              if (/^(010|\+8210)\d{8}$/.test(value.trim().replace(/[ -]/g, ""))) void submit(value);
            }}
            className="w-full rounded-[9px] border border-[var(--line)] px-[13px] py-[11px] text-base outline-none focus:border-[var(--accent)]" />
          {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
          <div className="mt-6 flex justify-end gap-2 text-sm">
            <button type="button" className="rounded-lg border border-[var(--line)] px-4 py-2.5"
              onClick={() => finish(false)}>취소</button>
            <button type="submit" disabled={busy || !phone.trim()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2.5 font-bold text-white disabled:opacity-40">
              {busy ? "확인 중…" : "로그인"}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
