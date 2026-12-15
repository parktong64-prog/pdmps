import type { Metadata } from "next";
import CheckoutClient from "../../../consult/checkout/CheckoutClient";

export const metadata: Metadata = {
  title: "Ваши данные и оплата консультации | Клиника PDM",
  robots: { index: false },
};

export default function RuCheckoutPage() {
  return <CheckoutClient lang="ru" />;
}
