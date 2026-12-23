"use client";

import { useEffect } from "react";
import { clearCheckoutDraft } from "@/lib/checkout/draft";

/** 결제가 확정된 화면에서만 렌더링한다 — 임시 보관한 인적사항을 지운다. */
export default function ClearCheckoutDraft({ lang }: { lang: string }) {
  useEffect(() => {
    clearCheckoutDraft(lang);
  }, [lang]);
  return null;
}
