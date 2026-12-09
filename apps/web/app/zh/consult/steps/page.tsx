import type { Metadata } from "next";
import { getProcedureSteps } from "@/lib/admin/media";
import StepsClient from "../../../consult/steps/StepsClient";

export const metadata: Metadata = {
  title: "面部提升手术是如何进行的 | PDM 朴东万整形外科",
  description: "与首尔 PDM 朴东万整形外科的朴东万院长一起，逐步了解面部提升手术过程。",
  alternates: { canonical: "/zh/consult/steps" },
};

// 관리자가 단계별 사진/영상을 업로드하면 바로 반영되어야 하므로 정적 캐싱을 끈다.
export const dynamic = "force-dynamic";

export default async function ZhStepsPage() {
  // 숨김 처리한 단계는 환자 화면에 보이지 않는다. 단계별 영상은 영어 나레이션본이 있으면 그것을 쓴다.
  const steps = (await getProcedureSteps())
    .filter((s) => !s.hidden)
    .map((s) => (s.media_url_en ? { ...s, media_url: s.media_url_en } : s));
  return <StepsClient steps={steps} lang="zh" />;
}
