import type { Metadata } from "next";
import { SiteFooter } from "../SiteFooter";

// 중국어(해외 환자용) 화면 공통 — 모든 /zh 페이지 아래에 해당 언어 푸터를 붙인다.
export const metadata: Metadata = {
  title: "面部提升面诊预约 | PDM 朴东万整形外科（首尔）",
  description: "在首尔 PDM 朴东万整形外科，在线观看手术介绍视频并预约朴东万院长的面部提升面诊。",
  alternates: { canonical: "/zh", languages: { ko: "/", en: "/en", zh: "/zh", ru: "/ru" } },
  openGraph: {
    title: "面部提升面诊预约 | PDM 朴东万整形外科（首尔）",
    description: "观看手术介绍视频，预约朴东万院长的面部提升面诊。",
    url: "/zh",
    siteName: "PDM 朴东万整形外科",
    images: [{ url: "/og-image.jpg", width: 1200, height: 630 }],
    locale: "zh_CN",
    type: "website",
  },
  // 루트 레이아웃의 한국어 twitter 메타가 /zh 로 상속되지 않도록 중국어로 덮어쓴다.
  twitter: {
    card: "summary_large_image",
    title: "面部提升面诊预约 | PDM 朴东万整形外科（首尔）",
    description: "观看手术介绍视频，预约朴东万院长的面部提升面诊。",
    images: ["/og-image.jpg"],
  },
};

export default function ZhLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div lang="zh" className="flex flex-1 flex-col">
        {children}
      </div>
      <SiteFooter lang="zh" />
    </>
  );
}
