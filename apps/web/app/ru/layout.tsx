import type { Metadata } from "next";
import { SiteFooter } from "../SiteFooter";

// 러시아어(해외 환자용) 화면 공통 — 모든 /ru 페이지 아래에 해당 언어 푸터를 붙인다.
export const metadata: Metadata = {
  title: "Запись на консультацию по подтяжке лица | Клиника PDM (Сеул)",
  description: "Запишитесь на консультацию по подтяжке лица к доктору Пак Дон Ман в клинике пластической хирургии PDM в Сеуле. Посмотрите видео об операции и запишитесь онлайн.",
  alternates: { canonical: "/ru", languages: { ko: "/", en: "/en", zh: "/zh", ru: "/ru" } },
  openGraph: {
    title: "Запись на консультацию по подтяжке лица | Клиника PDM (Сеул)",
    description: "Посмотрите видео об операции и запишитесь на консультацию по подтяжке лица к доктору Пак Дон Ман.",
    url: "/ru",
    siteName: "Клиника пластической хирургии PDM",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630 }],
    locale: "ru_RU",
    type: "website",
  },
  // 루트 레이아웃의 한국어 twitter 메타가 /ru 로 상속되지 않도록 러시아어로 덮어쓴다.
  twitter: {
    card: "summary_large_image",
    title: "Запись на консультацию по подтяжке лица | Клиника PDM (Сеул)",
    description: "Посмотрите видео об операции и запишитесь на консультацию по подтяжке лица к доктору Пак Дон Ман.",
    images: ["/og-image.jpg"],
  },
};

export default function RuLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div lang="ru" className="flex flex-1 flex-col">
        {children}
      </div>
      <SiteFooter lang="ru" />
    </>
  );
}
