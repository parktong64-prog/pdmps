import type { Metadata } from "next";
import { getProcedureSteps } from "@/lib/admin/media";
import StepsClient from "../../../consult/steps/StepsClient";

export const metadata: Metadata = {
  title: "Как проходит подтяжка лица | Клиника PDM",
  description: "Поэтапно посмотрите, как проходит подтяжка лица, вместе с доктором Пак Дон Ман из клиники PDM в Сеуле.",
  alternates: { canonical: "/ru/consult/steps" },
};

// 관리자가 단계별 사진/영상을 업로드하면 바로 반영되어야 하므로 정적 캐싱을 끈다.
export const dynamic = "force-dynamic";

export default async function RuStepsPage() {
  // 숨김 처리한 단계는 환자 화면에 보이지 않는다. 단계별 영상은 영어 나레이션본이 있으면 그것을 쓴다.
  const steps = (await getProcedureSteps())
    .filter((s) => !s.hidden)
    .map((s) => (s.media_url_en ? { ...s, media_url: s.media_url_en } : s));
  return <StepsClient steps={steps} lang="ru" />;
}
