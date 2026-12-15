import { getProcedureSettings } from "@/lib/admin/actions";
import CheckoutClient from "./CheckoutClient";

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  const procedure = await getProcedureSettings();
  return <CheckoutClient lang="ko" fee={procedure?.deposit_amount ?? 50000} />;
}
