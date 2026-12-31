// Run with node tests/patient-phones.mjs. Only synthetic records and mocked clients are used.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

const records = [
  { id: "a", phone: "010-0000-1234", archived_at: null },
  { id: "b", phone: "01000005678", archived_at: null },
  { id: "c", phone: "+1 202 555 0100", archived_at: "2026-02-01" },
  { id: "d", phone: "123", archived_at: null },
].map(r => ({ ...r, consultations: [], reservations: [], created_at: "2026-01-01" }));
const pending = { consultation_id: "pending", status: "pending_payment", created_at: "2026-01-01", payments: [{ status: "pending" }] };
records[2].consultations.push({ id: "c", status: "completed" });
records[0].reservations.push({ ...pending, status: "confirmed" });
records[3].consultations.push({ id: "pending", status: "reserved", created_at: "2026-01-01" });
records[3].reservations.push(pending);
let historyError = false;
let user = null;
let reads = 0;
let authError = null;
const clients = {
  createClient: () => ({ auth: { getUser: async () => ({ data: { user }, error: authError }) } }),
  createAdminClient: () => ({
    from(table) {
      reads++;
      let data = table === "patients" ? records : [];
      return {
        get data() { return data; },
        select() { return this; },
        order() { return this; },
        range(start, end) { return historyError ? { data: null, error: {} } : { data: data.slice(start, end + 1) }; },
        eq(key, value) { data = data.filter((r) => r[key] === value); return this; },
        is(key, value) { return this.eq(key, value); },
        not(key, op, value) {
          assert.equal(op, "is");
          data = data.filter((r) => r[key] !== value);
          return this;
        },
        single() { return { data: data[0] }; },
      };
    },
  }),
  formatDateDotKST: () => "01.01",
};

const source = readFileSync(new URL("../lib/admin/actions.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const history = readFileSync(new URL("../lib/admin/patient-history.ts", import.meta.url), "utf8");
compileFunction(ts.transpileModule(history, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText, ["exports"])(clients);
const actions = {};
compileFunction(compiled.outputText, ["require", "exports"])(() => clients, actions);
const { getPatientsList, getPatientDetail, revealPatientPhones } = actions;

for (user of [null, { is_anonymous: true, app_metadata: { role: "admin" } }]) {
  assert.equal(await getPatientsList(), null);
  assert.equal(await getPatientDetail("a"), null);
  assert.equal(await revealPatientPhones("active"), null);
}
assert.equal(reads, 0);

for (user of [{}, { user_metadata: { role: "admin" } }, { app_metadata: { role: "doctor" } }]) {
  const list = await getPatientsList();
  assert.equal(list.canRevealPhones, false);
  assert.deepEqual(Object.fromEntries(list.rows.map((row) => [row.id, row.phone])), {
    a: "010-****-1234",
  });
  const detail = await getPatientDetail("c");
  assert.equal(detail.canRevealPhones, false);
  assert.equal(detail.phone, "****-0100");
  const before = reads;
  for (const scope of ["active", "incomplete", "archived", { patientId: "a" }]) {
    assert.equal(await revealPatientPhones(scope), null);
  }
  assert.equal(reads, before);
}

user = { app_metadata: { role: "admin" } };
const list = await getPatientsList({ includeArchived: true });
assert.equal(list.canRevealPhones, true);
assert.deepEqual(list.rows.map((row) => row.phone), ["****-0100"]);
const detail = await getPatientDetail("a");
assert.equal(detail.canRevealPhones, true);
assert.equal(detail.phone, "010-****-1234");
const shown = async id => (await getPatientsList()).rows.some(row => row.id === id);
assert.equal(await shown("b"), false);
assert.equal(await shown("d"), false);
assert.equal(await getPatientDetail("b"), null);
assert.equal(await revealPatientPhones({patientId:"d"}), null);
assert.deepEqual(await revealPatientPhones("active"), { a: records[0].phone });
assert.equal(await revealPatientPhones("incomplete"), null);
for (const status of ["confirmed", "cancelled", "completed", "changed", "no_show"]) {
  records[0].reservations = [{ ...pending, status }, pending];
  assert.equal(await shown("a"), true);
}
records[1].consultations.push({ id: "review", status: "needs_review", created_at: "2026-01-01" });
assert.equal(await shown("b"), true);
pending.payments[0].status = "paid";
assert.equal(await shown("d"), true);
pending.status = "confirmed";
assert.equal(await shown("d"), true);
historyError = true;
assert.equal(await getPatientsList(), null);
assert.equal(await revealPatientPhones("active"), null);
historyError = false;
assert.deepEqual(await revealPatientPhones("archived"), { c: records[2].phone });
assert.deepEqual(await revealPatientPhones({ patientId: "b" }), { b: records[1].phone });
assert.equal(await revealPatientPhones({}), null);
authError = new Error("expired");
assert.equal(await revealPatientPhones("active"), null);
authError = null;
user = { app_metadata: {} };
assert.equal(await revealPatientPhones({ patientId: "a" }), null);
console.log("Patient groups, payment transitions, phone masking, role checks and reveal scopes passed.");
