import type { Metadata } from "next";
import FailContent from "../../../../consult/checkout/fail/FailContent";

export const metadata: Metadata = {
  title: "预约未完成 | PDM 朴东万整形外科",
  robots: { index: false },
};

export default function ZhCheckoutFailPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; message?: string; orderId?: string }>;
}) {
  return <FailContent searchParams={searchParams} lang="zh" />;
}
