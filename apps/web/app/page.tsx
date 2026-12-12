import { ClinicJsonLd } from "@/lib/seo/ClinicJsonLd";
import { getProcedureSettings } from "@/lib/admin/actions";
import HomeClient from "./HomeClient";
import { SiteFooter } from "./SiteFooter";

// 관리자가 가격을 바꾸면 홈 화면에도 바로 반영되어야 하므로 정적 캐싱을 끈다.
export const dynamic = "force-dynamic";

export default async function Home() {
  const procedure = await getProcedureSettings();
  return (
    <>
      <ClinicJsonLd lang="ko" consultFeeKrw={procedure?.deposit_amount ?? 50000} />
      <HomeClient basePrice={procedure?.base_price ?? 0} depositKrw={procedure?.deposit_amount ?? 50000} />
      <SiteFooter />
    </>
  );
}
