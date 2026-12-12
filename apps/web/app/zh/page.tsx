import { ClinicJsonLd } from "@/lib/seo/ClinicJsonLd";
import HomeClient from "../HomeClient";

export default function ZhHome() {
  return (
    <>
      <ClinicJsonLd lang="zh" />
      <HomeClient basePrice={0} lang="zh" />
    </>
  );
}
