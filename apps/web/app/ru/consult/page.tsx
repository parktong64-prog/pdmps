import type { Metadata } from "next";
import { getActiveVideo } from "@/lib/admin/actions";
import ConsultClient from "../../consult/ConsultClient";

export const metadata: Metadata = {
  title: "Об операции подтяжки лица | Клиника PDM",
  description: "Посмотрите видео об операции подтяжки лица клиники PDM в Сеуле, а затем запишитесь на консультацию к доктору Пак Дон Ман.",
  alternates: { canonical: "/ru/consult" },
};

// 관리자가 영상을 업로드하면 바로 반영되어야 하므로 정적 캐싱을 끈다.
export const dynamic = "force-dynamic";

export default async function RuConsultPage() {
  // 러시아어 영상이 아직 올라오지 않았으면 영어 영상을 대신 보여준다.
  const own = await getActiveVideo("ru");
  const video = own?.video_url ? own : await getActiveVideo("en");
  return <ConsultClient video={video} lang="ru" />;
}
