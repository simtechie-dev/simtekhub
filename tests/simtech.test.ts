import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const source = html.match(/<script id="simtech-core">([\s\S]*?)<\/script>/)?.[1];
assert.ok(source, "SimtechCore script should exist in the single-page application");
const sandbox: { SimtechCore?: Record<string, (...args: any[]) => any> } = {};
runInNewContext(source, sandbox);
const core = sandbox.SimtechCore!;

const validIdentity = {
  serviceId: "nin-validation",
  category: "Identity & Verification",
  serviceName: "NIN Validation",
  customerName: "Ada Lovelace",
  phone: "09038868629",
  quantity: 1,
  unitPrice: 500,
  identityMethod: "nin",
  identityData: { nin: "12345678901" }
};

test("validates NIN, linked phone, and assisted personal-info lookups", () => {
  assert.equal(core.validateIdentityLookup("nin", { nin: "12345678901" }).valid, true);
  assert.equal(core.validateIdentityLookup("tel", { tel: "09038868629" }).valid, true);
  assert.equal(core.validateIdentityLookup("info", {
    fullName: "Ada Lovelace",
    dateOfBirth: "1990-01-15",
    state: "Lagos"
  }).valid, true);
});

test("rejects malformed or incomplete identity input", () => {
  assert.equal(core.validateIdentityLookup("nin", { nin: "1234" }).valid, false);
  assert.equal(core.validateIdentityLookup("tel", { tel: "123456789" }).valid, false);
  assert.equal(core.validateIdentityLookup("tel", { tel: "0903ABC8868629" }).valid, false);
  assert.equal(core.validateIdentityLookup("info", {
    fullName: "Ada",
    dateOfBirth: "2030-01-01",
    state: "Atlantis"
  }).valid, false);
  assert.equal(core.validateIdentityLookup("unknown", {}).valid, false);
});

test("validates only the selected identity method's active fields", () => {
  const nin = core.validateIdentityLookup("nin", { nin: "12345678901", tel: "bad", fullName: "" });
  assert.equal(nin.valid, true);
  assert.deepEqual(Object.keys(nin.data), ["nin"]);
  const tel = core.validateIdentityLookup("tel", { tel: "09038868629", nin: "bad" });
  assert.deepEqual(Object.keys(tel.data), ["tel"]);
});

test("non-identity orders do not require identity information", () => {
  const result = core.validateOrderInput({
    serviceId: "flyers", category: "Print, Design & Digital",
    customerName: "Ada Lovelace", phone: "09038868629",
    quantity: 2, unitPrice: 1500
  });
  assert.equal(result.valid, true);
  assert.deepEqual(Object.keys(result.activeIdentityFields), []);
  assert.equal(result.estimatedTotal, 3000);
  assert.equal(core.validateOrderInput({
    serviceId: "flyers", customerName: "Ada Lovelace", phone: "09038868629",
    quantity: 1, unitPrice: 500, delivery: "Pickup in Lekki"
  }).valid, false);
});

test("creates a unique-format order with only masked active identity data", () => {
  const record = core.createOrderRecord(validIdentity, {
    now: new Date("2026-01-02T03:04:05.000Z"),
    random: () => 0,
    trackingCode: "STH-A2B3"
  });
  assert.match(record.trackingCode, /^STH-[A-Z0-9]{4}$/);
  assert.equal(record.verification.method, "nin");
  assert.equal(record.verification.summary, "•••••••8901");
  assert.equal(record.estimatedTotal, 500);
  assert.equal(record.status, "Received");
  assert.equal(record.paymentStatus, "Estimate only");
  assert.equal(JSON.stringify(record).includes("12345678901"), false);
  assert.equal(JSON.stringify(record).includes("09038868629"), false);
  assert.equal(JSON.stringify(record).includes("Ada Lovelace"), false);
});

test("preserves only fields for the selected method and masks personal information", () => {
  const record = core.createOrderRecord({
    ...validIdentity,
    identityMethod: "info",
    identityData: { fullName: "Ada Lovelace", dateOfBirth: "1990-01-15", state: "Lagos", nin: "12345678901" }
  }, { trackingCode: "STH-C4D5" });
  assert.equal(record.verification.method, "info");
  assert.match(record.verification.summary, /DOB hidden/);
  assert.equal(JSON.stringify(record).includes("1990-01-15"), false);
  assert.equal(JSON.stringify(record).includes("12345678901"), false);
});

test("rejects invalid customer data and identity orders without active verification", () => {
  assert.equal(core.validateOrderInput({ ...validIdentity, identityData: {} }).valid, false);
  assert.equal(core.validateOrderInput({ ...validIdentity, phone: "12" }).valid, false);
  assert.throws(() => core.createOrderRecord({ ...validIdentity, identityData: {} }), /Order details are invalid/);
});

test("requires and records a valid slip type for NIN Slip & Digital ID", () => {
  const ninSlip = {
    ...validIdentity,
    serviceId: "nin-slip",
    serviceName: "NIN Slip & Digital ID",
    slipType: "Long Slip"
  };
  assert.equal(core.validateOrderInput(ninSlip).valid, true);
  assert.equal(core.validateOrderInput({ ...ninSlip, slipType: "" }).valid, false);

  const record = core.createOrderRecord(ninSlip, { trackingCode: "STH-L0NG" });
  assert.equal(record.slipType, "Long Slip");
  assert.equal(JSON.stringify(record).includes("12345678901"), false);
});

test("deduplicates services and client-side actions cannot credit the wallet", () => {
  assert.deepEqual(Array.from(core.removeDuplicateServices([
    { id: "exam-pins", name: "Exam support" },
    { id: "exam-pins", name: "Duplicate exam support" },
    { id: "flyers", name: "Flyers" }
  ]).map((service: { id: string }) => service.id)), ["exam-pins", "flyers"]);
  assert.equal(core.applyClientWalletAction(1250), 1250);
  assert.equal(core.applyClientWalletAction(0), 0);
});

test("generates a tracking code when one is not supplied", () => {
  const record = core.createOrderRecord({
    ...validIdentity,
    serviceId: "flyers",
    category: "Print, Design & Digital",
    identityMethod: "",
    identityData: {}
  }, { random: () => 0.1 });
  assert.match(record.trackingCode, /^STH-[A-Z0-9]{4}$/);
});

test("catalogue excludes airtime and data top-ups and contains one combined exam-pins service", () => {
  const catalogue = html.match(/const SERVICES = SimtechCore\.removeDuplicateServices\(\[([\s\S]*?)\n      \]\);/)?.[1] || "";
  assert.ok(catalogue);
  assert.doesNotMatch(catalogue, /airtime|data top.?up/i);
  assert.doesNotMatch(html, /Lekki|Pickup in Lekki|Flex Banners|A4 Prints and Copies/i);
  assert.equal((catalogue.match(/id: "exam-pins"/g) || []).length, 1);
  assert.match(catalogue, /NIN Slip & Digital ID/);
  assert.match(catalogue, /Digital Flyers/);
  assert.match(catalogue, /Digital Business Cards/);
  assert.match(catalogue, /Remote Tech & Office Support/);
  assert.match(html, /Long Slip.*Improved Slip.*Premium Slip.*Basic Slip/s);
  assert.match(html, /<option>Digital \/ online<\/option><option>Discuss with support<\/option>/);
  const ids = [...catalogue.matchAll(/id: "([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});
