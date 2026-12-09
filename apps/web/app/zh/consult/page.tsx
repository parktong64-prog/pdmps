import type { Metadata } from "next";
import { getActiveVideo } from "@/lib/admin/actions";
import ConsultClient from "../../consult/ConsultClient";

export const metadata: Metadata = {
  title: "面部提升手术介绍 | PDM 朴东万整形外科",
  description: "观看首尔 PDM 朴东万整形外科的面部提升手术介绍视频，然后预约朴东万院长的面诊。",
  alternates: { canonical: "/zh/consult" },
};

// 관리자가 영상을 업로드하면 바로 반영되어야 하므로 정적 캐싱을 끈다.
export const dynamic = "force-dynamic";

export default async function ZhConsultPage() {
  // 중국어 영상이 아직 올라오지 않았으면 영어 영상을 대신 보여준다.
  const own = await getActiveVideo("zh");
  const video = own?.video_url ? own : await getActiveVideo("en");
  return <ConsultClient video={video} lang="zh" />;
}
