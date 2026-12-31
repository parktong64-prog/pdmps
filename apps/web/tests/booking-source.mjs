import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

const modules = {};
function load(path) {
  const source = readFileSync(new URL("../lib/" + path + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((id) => {
    assert.ok(Object.hasOwn(modules, id), "Unexpected import " + id);
    return modules[id];
  }, exports);
  modules["@/lib/" + path] = exports;
  return exports;
}

load("ai-traffic/classify");
const src = load("funnel/booking-source");
const { summarizeSources } = load("admin/booking-source-summary");
const migration = readFileSync(new URL("../../../supabase/migrations/20261231124500_reservation_booking_source.sql", import.meta.url), "utf8");
assert.deepEqual(Object.keys(src.channels).sort(), Array.from(migration.matchAll(/'([a-z_]+)'/g), m => m[1]).sort());
const origin = "https://booking.parkdongman.com/";
for (const [tag, referrer, result] of [
  ["?utm_source=YouTube", "https://www.google.com/", "youtube"],
  ["?utm_source=naver-blog", "", "naver_blog"], ["?utm_source=ig", "", "instagram"],
  ["", "https://m.blog.naver.com/abc?query=x", "naver_blog"],
  ["", "https://m.place.naver.com/", "naver_place"], ["", "https://search.naver.com/", "naver"],
  ["", "https://www.google.co.kr/", "google"], ["", "https://gemini.google.com/", "gemini"],
  ["", "https://chatgpt.com/", "chatgpt"], ["", "https://youtu.be/", "youtube"],
  ["", "https://en.parkdongman.com/", "clinic"], ["", "https://pdmzh.imweb.me/", "clinic"],
  ["", "https://naver.com.example.com/", "external"], ["", "https://pay.tosspayments.com/", undefined],
  ["", "https://www.paypal.com/", undefined], ["", origin, undefined], ["", "", undefined],
]) {
  assert.equal(src.detectBookingSource(new URL(origin + tag), referrer), result);
}
for (const bad of ["admin", "app", "__proto__", "constructor", {}, null, "https://example.com/phone"]) {
  assert.equal(src.isBookingSource(bad), false);
}

const storage = new Map();
globalThis.sessionStorage = { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k) };
globalThis.location = new URL(origin + "?utm_source=kakao&query=private");
globalThis.document = { referrer: "" };
src.rememberBookingSource();
assert.deepEqual([...storage.values()], ["kakao"]);
globalThis.location = new URL(origin + "consult/checkout");
globalThis.document.referrer = origin;
src.rememberBookingSource();
assert.equal(src.readBookingSource(), "kakao");
globalThis.location = new URL(origin + "consult/checkout/fail");
globalThis.document.referrer = "https://bank.example.com/";
src.rememberBookingSource();
assert.equal(src.readBookingSource(), "kakao");
src.clearBookingSource();
assert.equal(src.readBookingSource(), "unknown");
assert.equal(storage.size, 0);

const row = (patient_id, booking_source, source = "web") => ({ patient_id, booking_source, consultations: {source} });
const summary = summarizeSources([
  row("a", null), row("b", null, "admin"), row("a", "youtube"), row("a", "youtube"), row("c", null, "app"),
  row("d", "unknown"),
]);
assert.equal(summary.total, 6);
assert.equal(summary.patients, 4);
assert.deepEqual(summary.groups[0], {label:"유튜브", patients:1, count:2, share:33.3});
for (const label of ["관리자 직접 등록", "앱", "웹 · 세부 경로 미기록", "직접 접속·출처 미상"]) {
  assert.equal(summary.groups.find(g => g.label === label)?.count, 1);
}
assert.deepEqual(summarizeSources([]), { patients:0, total:0, groups:[] });
console.log("Booking sources, allowlist, payment returns, historical channels and unique patients passed.");
