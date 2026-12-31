// Render the actual confirmation screen with synthetic data. Never contact Toss or the DB.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import * as react from "react";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";

const modules = {
  react,
  "react/jsx-runtime": jsx,
  "next/link": { default: "a" },
  "../ClearCheckoutDraft": { default: () => null },
  "@/lib/payments/toss": {
    confirmTossPayment: async ({ paymentKey }) => {
      assert.ok(paymentKey);
      if (paymentKey !== "approved") return { ok: false, error: "Declined" };
      return { ok: true, reservation: { name: "테스트", phone: "010-0000-0000", when: "1월 5일(화) 13:00" } };
    },
  },
};

function load(path) {
  const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((id) => {
    assert.ok(Object.hasOwn(modules, id), "Unexpected import " + id);
    return modules[id];
  }, exports);
  return exports;
}

modules["@/lib/business"] = load("lib/business.ts");
modules["./patient.zh"] = load("lib/i18n/patient.zh.ts");
modules["./patient.ru"] = load("lib/i18n/patient.ru.ts");
modules["@/lib/i18n/patient"] = load("lib/i18n/patient.ts");
modules["../ForeignPaymentHelp"] = load("app/consult/checkout/ForeignPaymentHelp.tsx");
modules["./guideImage"] = load("app/consult/checkout/success/guideImage.ts");
const { default: SaveGuideImage } = load("app/consult/checkout/success/SaveGuideImage.tsx");
let imageProps;
modules["./SaveGuideImage"] = {
  default(props) {
    imageProps = props;
    return react.createElement(SaveGuideImage, props);
  },
};
modules["./VisitGuide"] = load("app/consult/checkout/success/VisitGuide.tsx");
const { default: SuccessContent } = load("app/consult/checkout/success/SuccessContent.tsx");

for (const [lang, parking] of Object.entries({ ko: "주차 안내", en: "Parking", zh: "停车指南", ru: "Парковка" })) {
  if (lang !== "ko") {
    const {default:Fail} = load("app/consult/checkout/fail/FailContent.tsx");
    const page = renderToStaticMarkup(await Fail({lang,searchParams:Promise.resolve({code:"REJECT_CARD_COMPANY"})}));
    assert.ok(page.includes("/" + lang + "/consult/schedule"));
    assert.ok(page.includes("mailto:pspdm0308@naver.com") && page.includes("tel:+821056178888"));
    assert.ok(page.includes(modules["@/lib/i18n/patient"].foreignText(lang).fail.release));
  }
  const render = async (paymentKey) => renderToStaticMarkup(await SuccessContent({
    lang, searchParams: Promise.resolve({ paymentKey, orderId: "sample", amount: "50000" }),
  }));
  const html = await render("approved");
  assert.equal(imageProps.lang, lang);
  assert.equal(imageProps.guide.parking, parking);
  assert.ok(html.includes(imageProps.guide.save));
  assert.doesNotMatch(JSON.stringify(imageProps), /테스트|010-0000-0000|1월 5일|test@example|paymentKey|orderId/);
  const { ahead } = imageProps.guide;
  assert.ok(html.includes(parking) && ahead && html.includes(ahead));
  assert.ok(html.includes(`href="tel:${imageProps.phone}"`));
  assert.equal(html.match(/<ol\b.*?<\/ol>/s)?.[0].match(/<li\b/g)?.length, 3);
  assert.equal(html.match(/<ul\b.*?<\/ul>/s)?.[0].match(/<li\b/g)?.length, 3);
  if (lang === "ko") {
    for (const word of ["이미지 저장", "질문", "연예인", "10년 전", "시술·수술 이력", "문자", "무료", "기계식", "직접", "발렛", "만차", "대형 차량", "유료 주차장"]) {
      assert.ok(html.includes(word), word);
    }
  }
  for (const key of [undefined, "declined"]) {
    imageProps = undefined;
    const failure = await render(key);
    if(lang !== "ko") {
      assert.ok(failure.includes("tel:+821056178888") && !failure.includes("Declined"));
      assert.ok(!failure.includes("/consult/schedule"),"Do not ask patients to pay again for an unverified approval");
    }
    assert.equal(imageProps, undefined);
    assert.ok(!failure.includes(ahead) && !failure.includes(parking));
  }
}
console.log("Confirmed, declined and incomplete checkouts passed in all four languages.");
