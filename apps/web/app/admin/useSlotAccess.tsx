"use client";

import { useEffect, useRef, useState } from "react";
import { canBlockSlots } from "@/lib/schedule/actions";

import type { SlotProof, SlotResult } from "@/lib/schedule/verification";

export type SlotAction = (proof?: SlotProof) => Promise<SlotResult>;

type Prompt = {
  error?: string;
  finish: (code: string | null) => void;
};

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
    let result = await action();
    while (result.challenge) {
      const code = await new Promise<string | null>((finish) => setPrompt({ finish, error: result.error }));
      setPrompt(null);
      if (!code) return null;
      result = await action({ challenge: result.challenge, code });
    }
    return result;
  }

  return {
    canBlock: allowed,
    runVerified,
    verificationDialog: prompt && <CodeDialog {...prompt} />,
  };
}

function CodeDialog({ finish, error }: Prompt) {
  const ref = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="slot-auth-title" aria-describedby="slot-auth-instructions"
      onCancel={() => finish(null)}
      className="m-auto w-[min(90vw,360px)] rounded-2xl bg-[var(--card-bg)] p-6 text-[var(--ink)] shadow-xl backdrop:bg-black/40">
      <form onSubmit={(event) => { event.preventDefault(); if (code.length === 6) finish(code); }}>
        <h2 id="slot-auth-title" className="mb-2 text-lg font-bold">예약 차단 권한 최초 인증</h2>
        <p id="slot-auth-instructions" className="mb-4 text-sm text-[var(--ink-soft)]">
          담당자 휴대폰으로 보낸 6자리 번호를 3분 안에 입력해 주세요. 인증하면 선택한 일정을 차단하고, 다음부터 이 계정은 문자 인증 없이 차단할 수 있어요.
        </p>
        <input aria-label="인증번호 6자리" autoComplete="one-time-code" inputMode="numeric"
          placeholder="인증번호 6자리" value={code} maxLength={6} required pattern="[0-9]{6}"
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          className="w-full rounded-lg border border-[var(--line)] p-3 text-center text-lg tracking-widest" />
        {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
        <div className="mt-5 flex justify-end gap-2 text-sm">
          <button type="button" className="rounded-lg border border-[var(--line)] px-4 py-2.5"
            onClick={() => finish(null)}>취소</button>
          <button type="submit" disabled={code.length !== 6}
            className="rounded-lg bg-[var(--accent)] px-4 py-2.5 font-bold text-white disabled:opacity-40">
            인증하고 차단
          </button>
        </div>
      </form>
    </dialog>
  );
}
