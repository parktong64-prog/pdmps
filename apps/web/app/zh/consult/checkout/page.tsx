import type { Metadata } from "next";
import CheckoutClient from "../../../consult/checkout/CheckoutClient";

export const metadata: Metadata = {
  title: "预约信息与预约金 | PDM 朴东万整形外科",
  robots: { index: false },
};

export default function ZhCheckoutPage() {
  return <CheckoutClient lang="zh" />;
}
