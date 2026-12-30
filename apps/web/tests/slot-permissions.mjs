// Only synthetic users and in-memory slots. No Supabase, messages, or payments.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";

const env = { NEXT_PUBLIC_SUPABASE_URL: "https://example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "mock" };
const config = { owner_id: "a", phone: "01000000000", revision: "initial", attempts: 0 };
const pass = "synthetic test password";
let logins = 0;
let localLogouts = 0;
let matchId = "a";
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
  "@supabase/supabase-js": {
    createClient(url, key, { auth }) {
      assert.equal(url, env.NEXT_PUBLIC_SUPABASE_URL);
      assert.equal(key, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
      assert.deepEqual(auth, { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false });
      return { auth: {
        async signInWithPassword({ email, password }) {
          assert.equal(email, owner.email);
          logins++;
          if (password !== pass) return { error: new Error("invalid"), data: {} };
          return { data: { session: {}, user: { id: matchId } } };
        },
        async signOut(options) {
          assert.deepEqual(options, { scope: "local" });
          localLogouts++;
          return { error: null };
        },
      } };
    },
  },
  "@/lib/notifications/sms": { sendSms() { throw new Error("No SMS permitted"); } },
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
  assert.equal((await schedule.loginSlotAdmin(config.phone, pass)).ok, false);
  for (const fn of actions) assert.equal((await fn()).ok, false);
  if (!user || user.is_anonymous) assert.equal((await admin.reopenSlot(day, TIMES[0])).ok, false);
}
user = owner;
authError = new Error("expired");
assert.equal((await admin.blockSlots([ref])).ok, false);
authError = null;
assert.equal(logins, 0);
assert.equal(await schedule.canBlockSlots(), true);
assert.equal((await admin.blockSlot("2099-02-31", TIMES[0])).ok, false);
assert.equal((await admin.blockSlots([ref, { ...ref, time: "05:00" }])).ok, false);
assert.equal(dbCalls, 0);
const closeDay = () => schedule.setDayOpen(day, false);
const block = () => admin.blockSlot(day, TIMES[0]);
const login = () => schedule.loginSlotAdmin("010-0000-0000", pass);

for (const fn of actions) {
  const result = await fn();
  assert.equal(result.loginRequired, true);
  assert.equal(result.ok, false);
  assert.ok(!JSON.stringify(result).includes(config.phone));
}
assert.equal(dbCalls, 0);
assert.equal(logins, 0);
// Even a still-current approval issued by the discontinued SMS flow cannot unlock the new flow.
Object.assign(config, { sent_at: new Date(now).toISOString(), verified_at: new Date(now).toISOString(), verified_session: session });
assert.ok((await block()).loginRequired);
assert.equal((await schedule.loginSlotAdmin("01099999999", pass)).ok, false);
assert.equal(logins, 0);
assert.equal((await schedule.loginSlotAdmin(config.phone, "wrong")).ok, false);
assert.ok((await block()).loginRequired);
matchId = staff.id;
assert.equal((await login()).ok, false);
matchId = owner.id;
assert.equal(dbCalls, 0);
assert.equal((await login()).ok, true);
assert.equal(localLogouts, 2);
assert.equal(dbCalls, 0); // Login alone never changes availability.
assert.equal((await closeDay()).ok, true);
assert.ok(!JSON.stringify(config).includes(pass));
assert.deepEqual(rows.map(r => r.status), ["blocked", "blocked", "blocked"]);
user = staff;
assert.equal((await admin.reopenSlots([{ ...ref, blocked: true }])).ok, true);
assert.deepEqual(rows.map(r => r.status), ["open", "blocked", "blocked"]);
assert.equal((await schedule.applyDayPatterns([{ dateStr: day, openTimes: TIMES }, { dateStr: "2099-02-03", openTimes: [] }])).ok, false);
assert.deepEqual(rows.map(r => r.status), ["open", "blocked", "blocked"]);
assert.equal((await schedule.setDayOpen(day, true)).ok, true);
assert.equal(localLogouts, 2);
assert.deepEqual(rows.map(r => r.status), ["open", "open", "open"]);
user = { ...owner };
assert.equal(Date.parse(config.verified_at), now);
const approval = now;
now += 179999;
assert.equal((await block()).ok, true);
assert.equal(Date.parse(config.verified_at), approval);
assert.equal(localLogouts, 2);
assert.equal((await admin.reopenSlot(day, TIMES[0])).ok, true);
user = staff;
assert.equal((await block()).ok, false);
assert.equal(localLogouts, 2);
user = owner;
now += 1;
assert.ok((await block()).loginRequired);
assert.equal(rows[0].status, "open");
for (let i = 0; i < 5; i++) {
  assert.equal((await schedule.loginSlotAdmin(config.phone, "wrong")).ok, false);
}
const beforeLimit = logins;
assert.match((await login()).error, /횟수/);
assert.equal(logins, beforeLimit);
now += 300000;
const outcomes = await Promise.all([login(), login()]);
assert.equal(outcomes.filter(r => r.ok).length, 1);
assert.equal(logins, beforeLimit + 1);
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
assert.ok((await block()).loginRequired);
session = "first";
assert.equal((await block()).loginRequired, undefined);
now += 180000;
assert.ok((await block()).loginRequired);
assert.equal((await schedule.loginSlotAdmin("+82 10 0000 0000", pass)).ok, true);
assert.equal((await schedule.setDayOpen(day, false)).ok, true);
assert.doesNotMatch(readFileSync(new URL("../lib/schedule/verification.ts", import.meta.url), "utf8"), /sendSms|SOLAPI_/);
console.log("Slot admin login, 3-minute expiry, role and session isolation, rate limits, reopening and booking races passed.");
