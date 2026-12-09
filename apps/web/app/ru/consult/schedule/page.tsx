import type { Metadata } from "next";
import ScheduleClient from "../../../consult/schedule/ScheduleClient";

export const metadata: Metadata = {
  title: "Календарь записи | Клиника PDM",
  description: "Выберите дату и время консультации у доктора Пак Дон Ман в Сеуле.",
  alternates: { canonical: "/ru/consult/schedule" },
};

export default function RuSchedulePage() {
  return <ScheduleClient lang="ru" />;
}
