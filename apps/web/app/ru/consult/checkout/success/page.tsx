import type { Metadata } from "next";
import SuccessContent from "../../../../consult/checkout/success/SuccessContent";

export const metadata: Metadata = {
  title: "Запись подтверждена | Клиника PDM",
  robots: { index: false },
};

export default function RuCheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ paymentKey?: string; orderId?: string; amount?: string }>;
}) {
  return <SuccessContent searchParams={searchParams} lang="ru" />;
}
