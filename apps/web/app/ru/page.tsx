import { ClinicJsonLd } from "@/lib/seo/ClinicJsonLd";
import HomeClient from "../HomeClient";

export default function RuHome() {
  return (
    <>
      <ClinicJsonLd lang="ru" />
      <HomeClient basePrice={0} lang="ru" />
    </>
  );
}
