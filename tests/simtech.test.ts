import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const source = html.match(/<script id="simtech-core">([\s\S]*?)<\/script>/)?.[1];
assert.ok(source, "SimtechCore script should exist");
const sandbox: { SimtechCore?: Record<string, (...args: any[]) => any> } = {};
runInNewContext(source, sandbox);
const core = sandbox.SimtechCore!;
const catalogue = html.match(/const SERVICES = SimtechCore\.removeDuplicateServices\(\[([\s\S]*?)\n      \]\);/)?.[1] || "";

test("catalogue contains only the exact 19 approved services and prices", () => {
  const expected = [
    ["NIN Search / Slip", 400],
    ["NIN Personalisation", 1200],
    ["NIN Delinking", 9000],
    ["IPE Clearance (Enrollment)", 2200],
    ["IPE Clearance (Modification)", 2500],
    ["NIN Validation (No Record / Photo Error)", 2200],
    ["NIN Validation (vNIN)", 2500],
    ["NIN Validation (Modification)", 4000],
    ["CAC Name Reservation", 5000],
    ["CAC Business Name Registration", 45000],
    ["CAC Company Registration", 85000],
    ["TIN / TaxID Retrieval", 3000],
    ["TIN Registration (JTB / FIRS)", 7500],
    ["TaxID Certificate", 7000],
    ["WAEC Result Checker PIN", 6000],
    ["NECO Result Checker PIN", 1200],
    ["NABTEB Result Checker PIN", 1800],
    ["NBAIS Result Checker PIN", 6000],
    ["Past Exam PDFs", 1000]
  ];
  assert.ok(catalogue);
  const entries = [...catalogue.matchAll(/name: "([^"]+)", category: "[^"]+", icon: "[^"]+", price: (\d+)/g)]
    .map((match) => [match[1], Number(match[2])] as [string, number]);
  assert.deepEqual(entries, expected);
  assert.doesNotMatch(catalogue, /BVN|International Passport|NIN Modification|NIN Slip & Digital ID|Digital Flyers|Website Setup/i);
});

test("catalogue categories match the approved service groups", () => {
  assert.match(catalogue, /category: "NIN Services"/);
  assert.match(catalogue, /category: "Clearance & Validation"/);
  assert.match(catalogue, /category: "Business & Tax"/);
  assert.match(catalogue, /category: "Education"/);
  assert.equal((catalogue.match(/id: "[^"]+"/g) || []).length, 19);
  assert.equal(new Set([...catalogue.matchAll(/id: "([^"]+)"/g)].map((match) => match[1])).size, 19);
});

test("NIN lookup validation accepts either an 11-digit NIN or a valid phone", () => {
  const nin = core.validateOrderInput({
    serviceId: "nin-search-slip", formType: "ninLookup", customerName: "Ada Lovelace",
    phone: "09038868629", quantity: 1, unitPrice: 400,
    serviceDetails: { lookupMethod: "nin", lookupValue: "12345678901" }
  });
  assert.equal(nin.valid, true);
  const phone = core.validateOrderInput({
    serviceId: "nin-delinking", formType: "ninLookup", customerName: "Ada Lovelace",
    phone: "09038868629", quantity: 1, unitPrice: 9000,
    serviceDetails: { lookupMethod: "phone", lookupValue: "09038868629" }
  });
  assert.equal(phone.valid, true);
  assert.equal(core.validateOrderInput({
    ...nin, serviceDetails: { lookupMethod: "nin", lookupValue: "1234" }
  }).valid, false);
});

test("tracking, IPE, CAC, and exam service details validate independently", () => {
  const base = { customerName: "Ada Lovelace", phone: "09038868629", quantity: 1, unitPrice: 1000 };
  assert.equal(core.validateOrderInput({
    ...base, serviceId: "nin-personalisation", formType: "tracking",
    serviceDetails: { trackingId: "TRACK-123" }
  }).valid, true);
  assert.equal(core.validateOrderInput({
    ...base, serviceId: "ipe-clearance-enrollment", formType: "ipe", options: ["Inprocessing error", "Still being processed", "New enrollment for old tracking ID"],
    serviceDetails: { trackingId: "TRACK-123", issueType: "Inprocessing error" }
  }).valid, true);
  assert.equal(core.validateOrderInput({
    ...base, serviceId: "cac-name-reservation", formType: "cac",
    serviceDetails: { businessName: "Ada Works", proprietorName: "Ada Lovelace" }
  }).valid, true);
  assert.equal(core.validateOrderInput({
    ...base, serviceId: "waec-pin", formType: "exam",
    serviceDetails: { examBoard: "WAEC" }
  }).valid, true);
  assert.equal(core.validateOrderInput({
    ...base, serviceId: "cac-name-reservation", formType: "cac",
    serviceDetails: { businessName: "", proprietorName: "" }
  }).valid, false);
});

test("orders store service details and mask NIN lookup values", () => {
  const record = core.createOrderRecord({
    serviceId: "nin-search-slip", serviceName: "NIN Search / Slip", category: "NIN Services",
    formType: "ninLookup", customerName: "Ada Lovelace", phone: "09038868629",
    quantity: 1, unitPrice: 400,
    serviceDetails: { lookupMethod: "nin", lookupValue: "12345678901" }
  }, { trackingCode: "STH-A2B3" });
  assert.equal(record.estimatedTotal, 400);
  assert.equal(record.serviceDetails.lookupValue, "•••••••8901");
  assert.equal(JSON.stringify(record).includes("12345678901"), false);
});

test("admin UI, route, handlers, and Quick estimate are removed", () => {
  assert.doesNotMatch(html, /Admin Page|Admin access|data-view="admin"|id="view-admin"|admin-pin|renderAdmin|isAdminUnlocked|ADMIN_PIN/i);
  assert.doesNotMatch(html, /Quick estimate|id="calculator-form"|id="calc-service"|Continue to order/);
  assert.match(html, /const VALID_VIEWS = \["home", "services", "activity", "jobs", "menu"\];/);
});

test("public navigation and WhatsApp support remain available", () => {
  for (const view of ["home", "services", "activity", "jobs", "menu"]) {
    assert.match(html, new RegExp(`data-view="${view}"`));
    assert.match(html, new RegExp(`id="view-${view}"`));
  }
  assert.match(html, /https:\/\/wa\.me\/2349038868629/);
  assert.match(html, /0903 886 8629/);
  assert.match(html, /SIMTEK HUB/);
});

test("Popular services use the four requested cards and exact prices", () => {
  assert.match(html, /id: "nin-search-slip", label: "NIN Search \/ Slip", priceLabel: "₦400"/);
  assert.match(html, /id: "nin-validation-no-record-photo", label: "NIN Validation", priceLabel: "₦2,200"/);
  assert.match(html, /id: "ipe-clearance-enrollment", label: "IPE Clearance", priceLabel: "₦2,200"/);
  assert.match(html, /id: "neco-pin", label: "Exam Result Checker PINs", priceLabel: "from ₦1,200"/);
  assert.match(html, /const picks = \[([\s\S]*?)\]\.map/);
});

test("order form renders only the fields needed by each service type", () => {
  assert.match(html, /function serviceDetailsMarkup\(service\)/);
  assert.match(html, /lookupMethod|lookupValue/);
  assert.match(html, /trackingId/);
  assert.match(html, /businessName|proprietorName/);
  assert.match(html, /examBoard/);
  assert.match(html, /options\.map\(\(option\)/);
  assert.doesNotMatch(html, /identity-method|identityNin|identityTel|slip-type|NIN Modification|International Passport|BVN/i);
});

test("service catalogue and order forms retain solid icons and branding", () => {
  assert.match(html, /iconMarkup\(service\.icon, "service-icon"\)/);
  assert.match(html, /iconMarkup\("arrow", "action-icon"\)/);
  assert.match(html, /fill="currentColor"/);
  assert.match(html, /<title>SIMTEK HUB — Computer &amp; Digital Services<\/title>/);
});

test("light and dark theme surfaces remain intact", () => {
  assert.match(html, /--surface: #FFFFFF;/);
  assert.match(html, /--canvas: #FFFFFF;/);
  assert.match(html, /:root\[data-theme="dark"\] \{[\s\S]*?--surface: #211b29;/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-shortcuts \.shortcut \{[^}]*background: #2b2333;/);
});
