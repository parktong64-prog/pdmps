// Render the server page with a fixed clock and synthetic notice rows only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const now = Date.parse("2027-02-01T00:00:00Z");
const retention = 30 * 86400000;
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}
let user = null;
let reads = 0;
let row;
const query = {
  select(fields) {
    assert.equal(fields, "state, failed_at, submitted_at, recipient_name_mask, recipient_last4, lang, recipient_email_label");
    return this;
  },
  not() { return this; }, order() { return this; },
  limit() { return {data: row ? [row] : [], error: null}; },
};
const imports = {
  "react/jsx-runtime": jsx, "next/link": {default: "a"},
  "@/lib/supabase/server": {createClient: () => ({auth:{getUser: () => ({data:{user}})}})},
  "@/lib/supabase/admin": {createAdminClient: () => ({from(table) {
    assert.equal(table, "payment_failure_notices"); reads++; return query;
  }})},
  "@/lib/admin/time": {formatDateTimeKST: v => v},
};
const source = readFileSync(new URL("../app/admin/alimtalk/payment-notices/page.tsx", import.meta.url),"utf8");
const {outputText} = ts.transpileModule(source, {compilerOptions:{
  module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022,
}});
const page = {};
compileFunction(outputText, ["require","exports","Date"])(id => imports[id], page, Clock);
const render = async () => renderToStaticMarkup(await page.default());
for (user of [null, {is_anonymous:true}]) assert.match(await render(), /로그인이 필요/);
assert.equal(reads, 0);
user = {is_anonymous:false};
assert.match(await render(), /발송 내역이 없습니다/);
const accepted = {lang:"ko",state:"delivered", failed_at:"2026-12-30", submitted_at:new Date(now-retention+1).toISOString(),
  recipient_name_mask:"김○영", recipient_last4:"1234"};
row = accepted;
assert.match(await render(),/김○영 · 010-\*\*\*\*-1234/);
row = {...accepted, submitted_at:new Date(now-retention).toISOString()};
const expired = await render();
assert.match(expired,/보관 종료/);
assert.match(expired,/전달 완료/);
assert.doesNotMatch(expired,/김○영|1234/);
for (const change of [{submitted_at:null}, {recipient_name_mask:null}, {recipient_name_mask:"김모영"},
  {recipient_last4:"01012341234"}, {submitted_at:"invalid"}]) {
  row = {...accepted, ...change};
  assert.doesNotMatch(await render(), /김○영|김모영|1234/);
}
console.log("Notice history authentication, masking and 30-day boundary passed.");

for (const [lang, label] of Object.entries({en:"영어 이메일",zh:"중국어 이메일",ru:"러시아어 이메일"})) {
  row = {...accepted,lang,recipient_email_label:"王○华 · a***@b***"};
  const receipt = await render();
  assert.ok(receipt.includes(label) && receipt.includes(row.recipient_email_label));
  assert.doesNotMatch(receipt,/010-/);
  row.submitted_at = new Date(now-retention).toISOString();
  assert.doesNotMatch(await render(),/王○华/);
  row = {...accepted,lang,recipient_email_label:"jane@clinic.invalid"};
  assert.doesNotMatch(await render(),/jane@/);
}
