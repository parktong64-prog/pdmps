import type { Metadata } from "next";
import ScheduleClient from "../../../consult/schedule/ScheduleClient";

export const metadata: Metadata = {
  title: "预约日历 | PDM 朴东万整形外科",
  description: "选择您在首尔面诊朴东万院长的日期和时间。",
  alternates: { canonical: "/zh/consult/schedule" },
};

export default function ZhSchedulePage() {
  return <ScheduleClient lang="zh" />;
}
