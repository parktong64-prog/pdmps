import { ClinicJsonLd } from "@/lib/seo/ClinicJsonLd";
import HomeClient from "../HomeClient";

export default function EnHome() {
  return (
    <>
      <ClinicJsonLd lang="en" />
      <HomeClient basePrice={0} lang="en" />
    </>
  );
}
