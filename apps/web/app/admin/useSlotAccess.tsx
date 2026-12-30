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
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function enter(value: string) {
    if (busy) return;
    setPhone(value);
    setInvalid(false);
    if (!/^(010|\+8210)\d{8}$/.test(value.trim().replace(/[ -]/g, ""))) return;

    setBusy(true);
    const result = await loginSlotAdmin(value).catch(() => null);
    if (result?.ok) {
      finish(true);
      return;
    }
    setPhone("");
    setInvalid(true);
    setBusy(false);
  }

  return (
    <dialog
      ref={ref}
      aria-label="관리자 로그인"
      onCancel={(event) => { event.preventDefault(); if (!busy) finish(false); }}
      onClick={(event) => { if (!busy && event.target === event.currentTarget) finish(false); }}
      className="m-auto w-[min(86vw,320px)] rounded-xl border-0 bg-transparent p-0 shadow-xl backdrop:bg-black/40"
    >
      <input
        aria-label="전화번호"
        aria-invalid={invalid}
        aria-busy={busy}
        type="password"
        inputMode="numeric"
        maxLength={24}
        autoComplete="off"
        readOnly={busy}
        value={phone}
        onChange={(event) => void enter(event.target.value)}
        className="ph-no-capture block w-full rounded-xl border border-[var(--line)] bg-[var(--card-bg)] px-4 py-3 text-center text-lg tracking-wider text-[var(--ink)] outline-none focus:border-[var(--accent)]"
      />
    </dialog>
  );
}
