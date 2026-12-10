// 실제 서비스 주소 (공유 링크·OG 메타태그 공통)
export const SITE_URL = "https://booking.parkdongman.com";

// 사이트 하단·약관 페이지에 표시하는 사업자 정보. 변경 시 이 파일만 고치면 된다.
export const BUSINESS = {
  // 사업자등록증·토스페이먼츠 등록 상호와 같게 쓴다 (결제 심사).
  name: "박동만(pdm)성형외과의원",
  ceo: "박동만",
  bizNo: "774-10-02660",
  address: "서울 서초구 강남대로 601 5층",
  phone: "02-512-9300",
  privacyOfficer: { name: "박동규", email: "pspdm0308@naver.com" },
  policyDate: "2026년 9월 28일",
  policyDateEn: "September 28, 2026",
} as const;
