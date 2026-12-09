import type { Metadata } from "next";
import FailContent from "../../../../consult/checkout/fail/FailContent";

export const metadata: Metadata = {
  title: "Запись не завершена | Клиника PDM",
  robots: { index: false },
};

export default function RuCheckoutFailPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; message?: string; orderId?: string }>;
}) {
  return <FailContent searchParams={searchParams} lang="ru" />;
}
