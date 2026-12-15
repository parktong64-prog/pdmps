import { SITE_URL } from "@/lib/business";
import { foreignDepositUsd, isForeign } from "@/lib/i18n/patient";

type Lang = "ko" | "en" | "zh" | "ru";

const OG = `${SITE_URL}/og-image.jpg`;
const IG = "https://www.instagram.com/dr.dongmanpark";
const HOMEPAGES = ["https://parkdongman.com/", "https://en.parkdongman.com/", "https://pdmzh.imweb.me/", "https://pdmru.imweb.me/"];

const PATH: Record<Lang, string> = { ko: "/", en: "/en", zh: "/zh", ru: "/ru" };

// 홈페이지(imweb)의 병원 소개 문구·약력과 같은 내용만 담는다. 의료 효과나 가격 비교 같은 표현은 넣지 않는다.
const T: Record<
  Lang,
  {
    name: string;
    legal: string;
    desc: string;
    addr: { streetAddress: string; addressLocality: string; addressRegion: string };
    know: string[];
    svc: string[];
    reserve: string;
    offer: string;
    doc: { name: string; job: string; desc: string; univ: string };
  }
> = {
  ko: {
    name: "PDM 박동만성형외과",
    legal: "박동만(pdm)성형외과의원",
    desc: "서울 신사역 인근에서 안면거상술(페이스리프트)·목거상 등 중년·동안 성형을 특화해 진료하는 성형외과입니다. 박동만 대표원장이 상담부터 수술, 수술 후 경과 관리까지 직접 진료합니다.",
    addr: { streetAddress: "강남대로 601, 셀트리온 타워 5층", addressLocality: "서초구", addressRegion: "서울특별시" },
    know: ["안면거상술", "페이스리프트", "딥플레인 안면거상", "SMAS 거상", "목거상", "이마거상술", "중년·동안 성형", "안티에이징 수술"],
    svc: ["안면거상술(페이스리프트)", "목거상술"],
    reserve: "상담 예약",
    offer: "안면거상술 상담",
    doc: {
      name: "박동만",
      job: "대표원장 · 성형외과 전문의",
      desc: "의학박사, 성형외과전문의(No.382), 미국성형외과학회 회원(No.7317). 안면거상술과 동안성형을 특화해 진료합니다. 전 대한민국 대통령 자문의(2022.7~2025.6).",
      univ: "계명대학교 의과대학",
    },
  },
  en: {
    name: "PDM Plastic Surgery",
    legal: "Dongman Park (PDM) Plastic Surgery Clinic",
    desc: "A plastic surgery clinic near Sinsa Station in Seoul specializing in facelift (rhytidectomy), neck lift and anti-aging surgery. Dr. Dongman Park personally handles consultation, surgery and post-operative follow-up care.",
    addr: { streetAddress: "601 Gangnam-daero, Celltrion Tower 5F", addressLocality: "Seocho-gu", addressRegion: "Seoul" },
    know: ["Facelift", "Rhytidectomy", "Deep plane facelift", "SMAS facelift", "Neck lift", "Forehead lift", "Anti-aging surgery"],
    svc: ["Facelift (rhytidectomy)", "Neck lift"],
    reserve: "Book a consultation",
    offer: "Facelift consultation",
    doc: {
      name: "Dongman Park, M.D., Ph.D.",
      job: "Head Surgeon · Board-Certified Plastic Surgeon",
      desc: "M.D. and Ph.D.; Board-Certified Plastic Surgeon in Korea (No. 382); member of the American Society of Plastic Surgeons (No. 7317). Specializes in facelift and anti-aging surgery. Former Advisory Doctor to the President of Korea (2022.7–2025.6).",
      univ: "Keimyung University School of Medicine",
    },
  },
  zh: {
    name: "PDM朴东满整形外科",
    legal: "朴东满(pdm)整形外科医院",
    desc: "位于首尔新沙站附近，专注面部提升（拉皮）、颈部提升等中年及抗衰老整形的整形外科。朴东满院长亲自负责从咨询、手术到术后恢复管理的全过程。",
    addr: { streetAddress: "江南大路601号 Celltrion大厦5楼", addressLocality: "瑞草区", addressRegion: "首尔" },
    know: ["面部提升", "拉皮手术", "深层面部提升", "SMAS提升", "颈部提升", "额头提升", "抗衰老手术"],
    svc: ["面部提升（Facelift）", "颈部提升"],
    reserve: "预约咨询",
    offer: "面部提升咨询",
    doc: {
      name: "朴东满",
      job: "院长 · 整形外科专科医生",
      desc: "医学博士，韩国整形外科专科医生（No.382），美国整形外科学会会员（No.7317）。专注面部提升与抗衰老整形。曾任韩国总统顾问医生（2022.7~2025.6）。",
      univ: "启明大学医学院",
    },
  },
  ru: {
    name: "PDM Пластическая хирургия",
    legal: "Dongman Park (PDM) Plastic Surgery Clinic",
    desc: "Клиника пластической хирургии рядом со станцией метро Синса в Сеуле. Специализация: подтяжка лица (фейслифтинг), подтяжка шеи и антивозрастная хирургия. Главный врач Пак Дон Ман лично ведёт консультацию, операцию и послеоперационное наблюдение.",
    addr: { streetAddress: "601 Gangnam-daero, Celltrion Tower, 5 этаж", addressLocality: "Сочо-гу", addressRegion: "Сеул" },
    know: ["Подтяжка лица", "Фейслифтинг", "Подтяжка шеи", "Подтяжка лба", "SMAS-лифтинг", "Антивозрастная хирургия"],
    svc: ["Подтяжка лица (фейслифтинг)", "Подтяжка шеи"],
    reserve: "Записаться на консультацию",
    offer: "Консультация по подтяжке лица",
    doc: {
      name: "Пак Дон Ман",
      job: "Главный врач · пластический хирург",
      desc: "Доктор медицины (M.D., Ph.D.), сертифицированный пластический хирург Кореи (№382), член Американского общества пластических хирургов (№7317). Специализируется на подтяжке лица и антивозрастной хирургии. Ранее — врач-консультант президента Кореи (2022.7–2025.6).",
      univ: "Медицинский факультет Университета Кемён",
    },
  },
};

/**
 * 검색엔진·AI가 병원 정보(위치·진료시간·연락처·의료진·예약 방법)를 정확히 읽도록 돕는 구조화 데이터(JSON-LD).
 * 홈페이지(imweb)와 같은 내용이며, 상담예약 사이트 홈 화면에만 넣는다.
 */
export function ClinicJsonLd({ lang, consultFeeKrw = 50000 }: { lang: Lang; consultFeeKrw?: number }) {
  const t = T[lang];
  const url = new URL(PATH[lang], SITE_URL).href;
  const clinicId = `${url}#clinic`;
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "MedicalClinic",
        "@id": clinicId,
        name: t.name,
        legalName: t.legal,
        description: t.desc,
        url,
        image: OG,
        telephone: "+82-2-512-9300",
        faxNumber: "+82-2-512-9303",
        email: "pspdm0308@naver.com",
        address: { "@type": "PostalAddress", ...t.addr, addressCountry: "KR" },
        openingHoursSpecification: [
          { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "09:30", closes: "18:00" },
        ],
        medicalSpecialty: "PlasticSurgery",
        knowsAbout: t.know,
        availableService: t.svc.map((name) => ({ "@type": "MedicalProcedure", name, procedureType: "https://schema.org/SurgicalProcedure" })),
        makesOffer: { "@type": "Offer", name: t.offer, price: isForeign(lang) ? foreignDepositUsd(lang) : consultFeeKrw, priceCurrency: isForeign(lang) ? "USD" : "KRW", url },
        potentialAction: {
          "@type": "ReserveAction",
          name: t.reserve,
          target: { "@type": "EntryPoint", urlTemplate: url, actionPlatform: ["http://schema.org/DesktopWebPlatform", "http://schema.org/MobileWebPlatform"] },
        },
        sameAs: [...HOMEPAGES, IG],
      },
      {
        "@type": "Person",
        "@id": `${url}#doctor`,
        name: t.doc.name,
        jobTitle: t.doc.job,
        description: t.doc.desc,
        worksFor: { "@id": clinicId },
        alumniOf: { "@type": "CollegeOrUniversity", name: t.doc.univ },
        knowsAbout: t.know,
      },
    ],
  };
  return (
    <script
      type="application/ld+json"
      // "<"를 이스케이프해 문자열 안의 </script> 로 태그가 끊기는 일을 막는다.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
