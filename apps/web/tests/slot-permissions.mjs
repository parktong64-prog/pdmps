// Only synthetic users and in-memory slots. No Supabase, messages, or payments.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";

const env = { SOLAPI_API_SECRET: "mock-only" };
const config = { owner_id: "a", phone: "01000000000", revision: "initial", attempts: 0 };
const messages = [];
let sending = true;
let now = Date.now();
class TestDate extends Date { static now() { return now; } }
const owner = { id: "a", email: "Director@EXAMPLE.TEST", email_confirmed_at: "2026-01-01" };
const staff = {
  id: "b", email: "other@example.test", email_confirmed_at: "2026-01-01",
  app_metadata: { role: "admin" }, user_metadata: { email: owner.email },
};
let user = null;
let session = "first";
let authError = null;
let dbCalls = 0;
const rows = [];
let beforeUpdate;
const clients = {
  createClient: () => ({ auth: {
    getUser: async () => ({ data: { user }, error: authError }),
    getClaims: async () => ({ data: { claims: { sub: user?.id, session_id: session } } }),
  } }),
  createAdminClient: () => {

    return {
      from(table) {
        if (table !== "slot_block_sms") dbCalls++;
        let matches = table === "slot_block_sms" ? [config] : table === "procedures" ? [{ id: "p", is_active: true }] : rows;
        let changes;
        return {
          select() { return this; },
          limit() { return this; },
          eq(k, v) { matches = matches.filter((r) => r[k] === v); return this; },
          insert(values) { rows.push({ id: String(rows.length), ...values }); return {}; },
          update(values) { if (table === "reservation_slots") beforeUpdate?.(); changes = values; return this; },
          maybeSingle() {
            if (changes) for (const row of matches) Object.assign(row, changes);
            return { data: matches[0] ? { ...matches[0] } : null, error: null };
          },
          then(resolve) { resolve(this.maybeSingle()); },
        };
      },
    };
  },
};
const modules = {
  "node:crypto": crypto,
  "@/lib/notifications/sms": { sendSms: async (sms) => {
    assert.equal(sms.to, config.phone);
    messages.push(sms.text);
    return { ok: sending };
  } },
  "@/lib/supabase/server": clients, "@/lib/supabase/admin": clients,
  "./holidays": { publicHolidayName: () => null },
};
function load(name) {
  const source = readFileSync(new URL("../lib/" + name + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process", "Date"])((key) => modules[key] ?? {}, exports, { env }, TestDate);
  return exports;
}
const { TIMES } = modules["@/lib/booking"] = load("booking");
modules["./verification"] = load("schedule/verification");
modules["./availability"] = modules["@/lib/schedule/availability"] = load("schedule/availability");
const schedule = load("schedule/actions");
const admin = load("admin/actions");
const day = "2099-02-02";
const ref = { dateStr: day, time: TIMES[0] };
const actions = [
  () => admin.blockSlot(day, TIMES[0]),
  () => admin.blockSlots([ref]),
  () => schedule.setTimeBlocked(day, TIMES[0], true),
  () => schedule.setDayOpen(day, false),
  () => schedule.applyDayPattern(day, []),
  () => schedule.applyDayPatterns([{ dateStr: day, openTimes: TIMES }, { dateStr: "2099-02-03", openTimes: [] }]),
  () => schedule.applyWeekdayPattern(2099, 1, 1, [TIMES[0]]),
];
for (user of [null, { ...owner, is_anonymous: true }, { ...owner, id: "spoof" }, staff]) {
  assert.equal(await schedule.canBlockSlots(), false);
  for (const fn of actions) assert.equal((await fn()).ok, false);
  if (!user || user.is_anonymous) assert.equal((await admin.reopenSlot(day, TIMES[0])).ok, false);
}
user = owner;
authError = new Error("expired");
assert.equal((await admin.blockSlots([ref])).ok, false);
authError = null;
assert.equal(messages.length, 0);
assert.equal(await schedule.canBlockSlots(), true);
assert.equal((await admin.blockSlot("2099-02-31", TIMES[0])).ok, false);
assert.equal((await admin.blockSlots([ref, { ...ref, time: "05:00" }])).ok, false);
assert.equal(dbCalls, 0);
async function request(fn) {
  now += 31000;
  const n = messages.length;
  const before = dbCalls;
  const response = await fn();
  assert.equal(response.ok, false);
  assert.ok(response.challenge);
  assert.equal(dbCalls, before);
  assert.equal(messages.length, n + 1);
  const code = messages.at(-1).match(/인증번호 (\d{6})/)[1];
  assert.ok(!JSON.stringify(response).includes(config.phone));
  return { code, challenge: response.challenge };
}

const closeDay = (proof) => schedule.setDayOpen(day, false, proof);
const block = (proof) => admin.blockSlot(day, TIMES[0], proof);
let proof = await request(closeDay);
assert.equal((await closeDay()).challenge, undefined);
assert.equal(messages.length, 1);
assert.equal((await block(proof)).ok, false); // Cannot change target.
user = staff;
assert.equal((await closeDay(proof)).ok, false);
user = owner;
session = "second";
assert.equal((await closeDay(proof)).ok, false);
session = "first";
now += 60000; // Time waiting for the SMS does not shorten the approval window.
assert.equal((await closeDay(proof)).ok, true);
assert.equal((await closeDay(proof)).ok, false);
assert.deepEqual(rows.map(r => r.status), ["blocked", "blocked", "blocked"]);
user = staff;
assert.equal((await admin.reopenSlots([{ ...ref, blocked: true }])).ok, true);
assert.deepEqual(rows.map(r => r.status), ["open", "blocked", "blocked"]);
assert.equal((await schedule.applyDayPatterns([{ dateStr: day, openTimes: TIMES }, { dateStr: "2099-02-03", openTimes: [] }])).ok, false);
assert.deepEqual(rows.map(r => r.status), ["open", "blocked", "blocked"]);
assert.equal((await schedule.setDayOpen(day, true)).ok, true);
assert.equal(messages.length, 1);
assert.deepEqual(rows.map(r => r.status), ["open", "open", "open"]);
user = { ...owner };
assert.equal(Date.parse(config.verified_at), now);
const approval = now;
now += 179999;
assert.equal((await block()).ok, true);
assert.equal(Date.parse(config.verified_at), approval);
assert.equal(messages.length, 1);
assert.equal((await admin.reopenSlot(day, TIMES[0])).ok, true);
user = staff;
assert.equal((await block()).ok, false);
assert.equal(messages.length, 1);
user = owner;
now += 1;
const expired = await block();
assert.ok(expired.challenge);
assert.equal(messages.length, 2);
assert.equal(rows[0].status, "open");
proof = await request(block);
now += 180000;
assert.equal((await block(proof)).ok, false);
proof = await request(block);
for (let i = 0; i < 5; i++) {
  const wrong = await block({ ...proof, code: "000000" });
  assert.equal(wrong.ok, false);
  assert.equal(!!wrong.challenge, i < 4);
}
assert.equal((await block(proof)).ok, false);
sending = false;
now += 31000;
assert.equal((await block()).challenge, undefined);
assert.equal(config.code_mac, null);
sending = true;
proof = await request(block);
const newer = await request(block);
assert.equal((await block(proof)).ok, false);
const outcomes = await Promise.all([block(newer), block(newer)]);
assert.equal(outcomes.filter(r => r.ok).length, 1);
assert.equal((await admin.reopenSlot(day, TIMES[0])).ok, true);
rows[1].status = "held";
rows[2].status = "booked";
const bulk = p => admin.blockSlots(TIMES.map(time => ({ dateStr: day, time })), p);
assert.equal((await bulk()).failedCount, 2);
assert.deepEqual(rows.map(r => r.status), ["blocked", "held", "booked"]);
user = staff;
assert.equal((await schedule.applyDayPattern(day, TIMES)).ok, true);
assert.deepEqual(rows.map(r => r.status), ["open", "held", "booked"]);
user = owner;
beforeUpdate = () => { rows[0].status = "held"; };
assert.equal((await block()).ok, false);
assert.equal(rows[0].status, "held");
beforeUpdate = undefined;
const weekday = p => schedule.applyWeekdayPattern(2099, 1, 1, [], p);
assert.equal((await weekday()).applied, 4);
assert.equal(rows.filter(r => r.status === "blocked").length, 9);
now += 31000;
assert.ok(config.verified_at);
session = "second";
assert.ok((await block()).challenge); // No inherited approval on another device.
session = "first";
assert.equal((await block()).challenge, undefined);
now += 180000;
config.sends = 30;
assert.match((await block()).error, /한도/);
console.log("Slot SMS 3-minute window, session isolation, permissions, replay, expiry, rate limits, reopening, batch, and booking races passed.");
