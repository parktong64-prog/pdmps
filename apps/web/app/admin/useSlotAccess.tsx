"use client";

import { useEffect, useRef, useState } from "react";
import { canBlockSlots, loginSlotAdmin } from "@/lib/schedule/actions";
import type { SlotResult } from "@/lib/schedule/verification";
import { PasswordInput } from "@/lib/ui/PasswordInput";

export type SlotAction = () => Promise<SlotResult>;
type Prompt = { finish: (approved: boolean) => void };

export function useSlotAccess() {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let current = true;
    async function refresh() {
      const value = await canBlockSlots().catch(() => false);
      if (current) setAllowed(value);
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      current = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  async function runVerified(action: SlotAction) {
    const result = await action();
    if (!result.loginRequired) return result;
    const approved = await new Promise<boolean>((finish) => setPrompt({ finish }));
    setPrompt(null);
    // Re-run the original selection. The server checks the grant before writing.
    return approved ? action() : null;
  }

  return {
    canBlock: allowed,
    runVerified,
    verificationDialog: prompt && <SlotLogin {...prompt} />,
  };
}

function SlotLogin({ finish }: Prompt) {
  const ref = useRef<HTMLDialogElement>(null);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !phone.trim() || !password) return;
    setBusy(true);
    setError("");
    try {
      const result = await loginSlotAdmin(phone, password);
      if (result.ok) finish(true);
      else setError(result.error || "로그인에 실패했어요.");
    } catch {
      setError("연결을 확인하고 다시 시도해 주세요.");
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} aria-labelledby="slot-auth-title" aria-describedby="slot-auth-instructions"
      onCancel={(event) => { event.preventDefault(); if (!busy) finish(false); }}
      className="m-auto w-[min(92vw,390px)] rounded-2xl bg-[var(--card-bg)] p-6 text-[var(--ink)] shadow-xl backdrop:bg-black/40">
      <form onSubmit={submit} className="ph-no-capture" autoComplete="off">
        <h2 id="slot-auth-title" className="mb-2 text-lg font-bold">슬롯 차단 관리자 로그인</h2>
        <p id="slot-auth-instructions" className="mb-5 text-sm leading-relaxed text-[var(--ink-soft)]">
          로그인하면 선택한 시간을 차단합니다. 3분 동안은 추가 로그인 없이 차단할 수 있어요.
        </p>
        <fieldset disabled={busy} className="min-w-0">
          <label htmlFor="slot-phone" className="mb-1 block text-sm font-semibold">담당자 전화번호</label>
          <input id="slot-phone" type="tel" inputMode="tel" maxLength={24} required autoComplete="off"
            placeholder="010-0000-0000" value={phone} onChange={(e) => setPhone(e.target.value)}
            className="mb-4 w-full rounded-[9px] border border-[var(--line)] px-[13px] py-[11px] text-[0.92rem] outline-none focus:border-[var(--accent)]" />
          <label htmlFor="slot-password" className="mb-1 block text-sm font-semibold">기존 예약 관리자 비밀번호</label>
          <PasswordInput id="slot-password" value={password} onChange={setPassword} autoComplete="off" required />
          {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
          <div className="mt-6 flex justify-end gap-2 text-sm">
            <button type="button" className="rounded-lg border border-[var(--line)] px-4 py-2.5"
              onClick={() => finish(false)}>취소</button>
            <button type="submit" disabled={busy || !phone.trim() || !password}
              className="rounded-lg bg-[var(--accent)] px-4 py-2.5 font-bold text-white disabled:opacity-40">
              {busy ? "확인 중…" : "로그인하고 차단"}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
