import type { Metadata } from "next";
import SuccessContent from "../../../../consult/checkout/success/SuccessContent";

export const metadata: Metadata = {
  title: "预约已确定 | PDM 朴东万整形外科",
  robots: { index: false },
};

export default function ZhCheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ paymentKey?: string; orderId?: string; amount?: string }>;
}) {
  return <SuccessContent searchParams={searchParams} lang="zh" />;
}
