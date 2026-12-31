// No external connections. Simulate Toss, Solapi, time and competing workers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

const env = { VERCEL_ENV: "production", TOSS_SECRET_KEY: "live_mock", SOLAPI_API_KEY: "stub", SOLAPI_API_SECRET: "stub", SOLAPI_SENDER_PHONE: "stub" };
let now, row, responses, phone, outcome, calls, rebook;
let senderReady=false, mailCalls=0, mailTo, mailState, mailCurrency;
const mailSender="booking@notice.parkdongman.com";
class Clock extends Date { static now() { return now; } }
const mockFetch = async (url, init) => {
  if (url.startsWith("https://api.tosspayments.com/v1/payments/orders/")) {
    if (responses === "missing") return Response.json({code:"NOT_FOUND_PAYMENT"}, {status:404});
    return Response.json({status:responses, orderId:"o", currency:mailCurrency ?? "KRW", totalAmount:row.amount});
  }
  if (url==="https://api.resend.com/emails") {
    mailCalls++;
    const body = JSON.parse(init.body);
    assert.deepEqual(body.to,[mailTo]);
    assert.equal(body.from,"PDM Plastic Surgery <"+mailSender+">");
    assert.equal(body.reply_to,"pspdm0308@naver.com");
    assert.equal(init.headers["Idempotency-Key"],"payment-notice/o");
    const copy=modules["@/lib/i18n/patient"].foreignText(row.lang).fail;
    assert.equal(copy.subject,body.subject);
    for (const value of [copy.apology,copy.release,copy.retryHelp,"+82-10-5617-8888"]) assert.ok(body.text.includes(value));
    assert.deepEqual(body.text.match(/https?:\/\/\S+/g),["https://booking.parkdongman.com/"+row.lang+"/consult/schedule"]);
    assert.ok(!body.text.includes(mailTo) && !body.text.includes("010-") && !body.text.includes("paymentKey"));
    return Response.json({id:"mail"});
  }
  if (url==="https://api.resend.com/emails/mail") return Response.json({id:"mail",last_event:mailState});
  if (url.includes("/list?")) return Response.json({messageList:{m:{messageId:"m", statusCode:"4000"}}});
  assert.equal(url, "https://api.solapi.com/messages/v4/send");
  calls++;
  const body = JSON.parse(init.body).message;
  assert.equal(body.to, phone.replaceAll("-",""));
  assert.doesNotMatch(body.text,/할인|이벤트/);
  const schedule = "https://booking.parkdongman.com/consult/schedule";
  assert.deepEqual(body.text.match(/https?:\/\/\S+/g), [schedule]);
  assert.ok(body.text.includes(`예약 및 상담비 결제 바로가기\n${schedule}\n`));
  assert.ok(body.text.indexOf("다시 선택") < body.text.indexOf(schedule));
  assert.match(body.text,/승인 또는 출금 내역이 있다면 중복 결제.*다시 결제하지 마시고/);
  assert.match(body.text,/결제 시스템을 개선했습니다.*승인·출금 내역이 없고.*다시 선택한 뒤 상담비를 결제해 주세요/);
  assert.ok(body.text.indexOf("중복 결제") < body.text.indexOf("다시 선택"));
  assert.match(body.text,/문의 010-5617-8888$/);
  assert.equal(body.type,"LMS");
  if (outcome === "timeout") throw Error("timeout");
  return Response.json(outcome);
};
const modules = {crypto,"node:crypto":crypto};
function load(name) {
  const code = readFileSync(new URL("../lib/notifications/"+name+".ts",import.meta.url),"utf8");
  const out = ts.transpileModule(code, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const exp = {};
  compileFunction(out.outputText,["exports","require","fetch","Date","process"])(exp,k=>modules[k]??{},mockFetch,Clock,{env});
  modules["./"+name] = exp;
  return exp;
}
modules["@/lib/business"] = load("../business");
modules["./patient.zh"]=load("../i18n/patient.zh");
modules["./patient.ru"]=load("../i18n/patient.ru");
modules["@/lib/i18n/patient"]=load("../i18n/patient");
load("text-utils"); load("sms");load("payment-email");
const {registerPaymentCheck,recordDecline,runPaymentNotices} = load("payment-failure");
const db = {
  from(table) {
    if(table==="payment_notice_email_sender")return {select(){return this;},maybeSingle(){return {data:senderReady?{sender:mailSender}:null};}};
    let match = true, changes;
    return {
      insert(job) { row = {...job,created_at:new Date(now).toISOString(),state:"checking"}; return {}; },
      update(values){changes=values;return this;},
      eq(k,v){match &&= row[k]===v;return this;},
      select(){return this;}, order(){return this;}, lte(){return this;},
      in(k,values){match &&= values.includes(row[k]);return this;},
      limit(){return {data:match?[{...row}]:[]};},
      then(resolve){if(match) Object.assign(row,changes);resolve({});},
    };
  },
  rpc() {
    if(rebook || row.state!=="waiting")return {data:null};
    row.state="sending"; return {data:row.lang==="ko"?phone:mailTo};
  }
};
const hour=3600000;
const run=()=>runPaymentNotices(db);
async function start(status="ABORTED",name="가나다") {
  now=Date.parse("2027-01-01T00:00:00Z");phone="010-2345-6789";row=null;rebook=false;calls=0;
  responses=status;outcome={messageId:"m",statusCode:"2000"};
  await registerPaymentCheck(db,"o","p",phone,name,50000);
}
await start("ABORTED","테스트");assert.equal(row,null);
env.VERCEL_ENV="preview";await start();assert.equal(row,null);env.VERCEL_ENV="production";
for(const status of ["CANCELED","EXPIRED","DONE","missing","IN_PROGRESS"]) {
  await start(status);now+=hour;await run();assert.equal(row.state,"closed");assert.equal(calls,0);
}
await start("missing");await recordDecline(db,"o","REJECT_CARD_COMPANY");await run();assert.equal(row.state,"waiting");
await start();await run();assert.equal(row.state,"waiting");
now+=48*hour-1;await run();assert.equal(calls,0);
now++;await Promise.all([run(),run()]);assert.equal(calls,1);assert.equal(row.state,"accepted");
now+=hour;await run();assert.equal(row.state,"delivered");assert.equal(calls,1);
await start();now+=11*hour;await run();now+=48*hour;await run();assert.equal(calls,0);
now+=13*hour;await run();assert.equal(calls,1);
for(const test of ["paid","rebook","changed","timeout","ambiguous","refused"]) {
  await start();await run();now+=48*hour;
  if(test==="paid") responses="DONE";
  if(test==="rebook") rebook=true;
  if(test==="changed") phone="010-8888-1234";
  if(test==="timeout") outcome="timeout";
  if(test==="ambiguous") outcome={};
  if(test==="refused") outcome={statusCode:1001};
  await run();await run();
  if(["paid","rebook","changed"].includes(test)) {assert.equal(calls,0);assert.equal(row.state,"skipped");}
  else {assert.equal(calls,1);assert.equal(row.state,test==="refused"?"failed":"unknown");}
}
console.log("Payment checks, KST hours, claims, deduplication, suppression and delivery states passed.");

env.RESEND_API_KEY="stub";
delete env.SOLAPI_API_KEY;
async function setupMail(lang, address="case@clinic.invalidhost") {
  await start();
  row=null;mailCalls=0;mailTo=address;mailState="delivered";mailCurrency="USD";
  await registerPaymentCheck(db,"o","p",mailTo,"Jan",50,lang);
}
for (const lang of ["en","zh","ru"]) {
  senderReady=false;
  await setupMail(lang);
  assert.equal(row.lang,lang);
  assert.ok(!JSON.stringify(row).includes(mailTo));
  await run();assert.equal(row.state,"waiting");
  now+=48*hour;await run();assert.equal(row.state,"waiting");assert.equal(mailCalls,0);
  senderReady=true;now+=hour;await Promise.all([run(),run()]);
  assert.equal(row.state,"accepted");assert.equal(mailCalls,1);assert.equal(calls,0);
  now+=hour;await run();assert.equal(row.state,"delivered");
}
for(const failure of ["changed","paid","rebook","currency","night","early","bounce"]) {
  await setupMail("en");
  if(failure==="currency") mailCurrency="KRW";
  await run();
  now+=(failure==="early"?47:failure==="night"?59:48)*hour;
  if(failure==="changed") mailTo="other@clinic.invalidhost";
  if(failure==="paid") responses="DONE";
  if(failure==="rebook") rebook=true;
  if(failure==="bounce") mailState="bounced";
  await run();await run();
  assert.equal(mailCalls,failure==="bounce"?1:0,failure);assert.equal(calls,0);
  if(failure==="bounce") assert.equal(row.state,"failed");
}
for(const address of ["a@example.com","a@b.com,c@d.com","a@b.com\n"]){
  await setupMail("ru",address);assert.equal(row,null);
}
console.log("Foreign USD, language, sender gate, delivery and email-only suppression checks passed.");
