import Link from "next/link";
import { foreignText, localePath, FOREIGN_HELP_EMAIL, PAYMENT_HELP_PHONE, type ForeignLang } from "@/lib/i18n/patient";

export default function ForeignPaymentHelp({lang, retry = false}: {lang: ForeignLang; retry?: boolean}) {
  const copy = foreignText(lang).fail;
  return (
    <div lang={lang} className="mt-4 space-y-4 text-left text-[0.9rem] leading-relaxed [overflow-wrap:anywhere]">
      <p className="font-semibold text-[var(--danger)]">{copy.release}</p>
      <div className="rounded-[10px] bg-[var(--accent-soft)] px-4 py-3">
        <p className="mb-1 font-semibold">{copy.contact}</p>
        <a className="block w-fit text-[var(--accent-ink)] underline underline-offset-2" href={`tel:${PAYMENT_HELP_PHONE.replaceAll("-","")}`}>{PAYMENT_HELP_PHONE}</a>
        <a className="block w-fit text-[var(--accent-ink)] underline underline-offset-2" href={`mailto:${FOREIGN_HELP_EMAIL}`}>{FOREIGN_HELP_EMAIL}</a>
      </div>
      {retry && <>
        <p>{copy.retryHelp}</p>
        <Link className="block rounded-[10px] bg-[var(--accent)] px-4 py-3 text-center font-bold text-white"
          href={localePath(lang, "/consult/schedule")}>{copy.retry}</Link>
      </>}
    </div>
  );
}
