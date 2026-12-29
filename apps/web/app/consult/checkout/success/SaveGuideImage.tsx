"use client";

import { useEffect, useState } from "react";
import { createGuideImage, type GuideImageProps } from "./guideImage";

export default function SaveGuideImage(props: GuideImageProps) {
  const { guide, lang } = props;
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => () => {
    if (image) URL.revokeObjectURL(image.url);
  }, [image]);

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(false);
    const filename = lang === "ko" ? "박동만성형외과-상담준비-주차안내.png" : `PDM-visit-guide-${lang}.png`;
    try {
      let png = image;
      if (!png) {
        const blob = await createGuideImage(props);
        png = { blob, url: URL.createObjectURL(blob) };
        setImage(png);
      }

      // The iOS share sheet offers Save Image. Pass only the PNG, never the payment URL.
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (ios && navigator.canShare && navigator.share) {
        try {
          const files = [new File([png.blob], filename, { type: "image/png" })];
          if (navigator.canShare({ files })) {
            await navigator.share({ files });
            return;
          }
        } catch (err) {
          setExpanded(true);
          if (err instanceof Error && err.name === "AbortError") return;
        }
      }

      const link = document.createElement("a");
      if (!("download" in link)) {
        setExpanded(true);
        return;
      }
      link.href = png.url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (ios) setExpanded(true);
    } catch {
      setError(true);
      setExpanded(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="text-center">
      <button
        type="button"
        disabled={busy}
        aria-busy={busy}
        onClick={save}
        className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-[#853f56] px-3 py-3 text-balance font-bold text-white hover:brightness-110 disabled:opacity-70"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
        </svg>
        {guide.save}
      </button>
      <p className="mt-2 text-[0.78rem] leading-snug text-balance text-[var(--ink-soft)] pointer-fine:hidden">{guide.saveHint}</p>
      {error && <p role="alert" className="mt-2 text-[var(--danger)]">{guide.error}</p>}
      {image && (
        <details className="mt-2 text-[0.8rem]" open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
          <summary className="cursor-pointer py-1 font-bold text-[var(--accent-ink)]">{guide.preview}</summary>
          <p className="mb-2">{guide.hint}</p>
          {/* Local blob for the native image long-press menu. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.url} alt={guide.preview} className="w-full border border-[var(--line)]" />
        </details>
      )}
    </div>
  );
}
