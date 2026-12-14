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
const catalogueMatch = html.match(/const SERVICES = SimtechCore\.removeDuplicateServices\(\[([\s\S]*?)\n      \]\.map\(\(service\) => \(\{ \.\.\.service, price: SERVICE_PRICES\[service\.name\] \?\? 0 \}\)\)\);/);
const catalogue = catalogueMatch?.[1] || "";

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

test("calculates area, batch, and per-page services using their pricing units", () => {
  assert.equal(core.getPricingMode("banners"), "area");
  assert.equal(core.getPricingMode("stickers"), "area");
  assert.equal(core.getPricingMode("thank-you-cards"), "batch");
  assert.equal(core.getPricingMode("delivery-stickers"), "batch");
  assert.equal(core.getPricingMode("complementary-cards-50"), "batch");
  assert.equal(core.getPricingMode("complementary-cards-100"), "batch");
  assert.equal(core.getPricingMode("document-typing"), "pages");
  assert.equal(core.getPricingMode("document-editing"), "pages");

  assert.equal(core.calculateOrderTotal({
    serviceId: "banners", quantity: 2, width: 3, height: 4, unitPrice: 400
  }), 9600);
  assert.equal(core.calculateOrderTotal({
    serviceId: "stickers", quantity: 3, width: 2, height: 1.5, unitPrice: 500
  }), 4500);
  assert.equal(core.calculateOrderTotal({
    serviceId: "thank-you-cards", quantity: 2, unitPrice: 12500
  }), 25000);
  assert.equal(core.calculateOrderTotal({
    serviceId: "complementary-cards-50", quantity: 2, unitPrice: 30000
  }), 60000);
  assert.equal(core.calculateOrderTotal({
    serviceId: "complementary-cards-100", quantity: 3, unitPrice: 50000
  }), 150000);
  assert.equal(core.calculateOrderTotal({
    serviceId: "document-typing", quantity: 4, unitPrice: 1000
  }), 4000);
});

test("supports the admin pricing types for newly created services", () => {
  assert.equal(core.getPricingMode("custom-banner", "area"), "area");
  assert.equal(core.calculateOrderTotal({
    serviceId: "custom-banner", pricingMode: "area", quantity: 2, width: 3, height: 4, unitPrice: 400
  }), 9600);
  assert.equal(core.calculateOrderTotal({
    serviceId: "custom-batch", pricingMode: "batch", quantity: 3, unitPrice: 2500
  }), 7500);
  const record = core.createOrderRecord({
    serviceId: "custom-banner", serviceName: "Custom banner", category: "Online Digital & Creative Services",
    pricingMode: "area", customerName: "Ada Lovelace", phone: "09038868629",
    quantity: 2, width: 3, height: 4, unitPrice: 400
  }, { trackingCode: "STH-CSTM" });
  assert.equal(record.pricingMode, "area");
  assert.equal(record.width, 3);
  assert.equal(record.estimatedTotal, 9600);
});

test("validates and stores area dimensions with the matching order estimate", () => {
  const banner = {
    serviceId: "banners", serviceName: "Banners (per sq. ft.)",
    customerName: "Ada Lovelace", phone: "09038868629", quantity: 2,
    width: 3, height: 4, unitPrice: 400
  };
  assert.equal(core.validateOrderInput(banner).estimatedTotal, 9600);
  assert.equal(core.validateOrderInput({ ...banner, width: 0 }).valid, false);
  const record = core.createOrderRecord(banner, { trackingCode: "STH-B4NN" });
  assert.equal(record.width, 3);
  assert.equal(record.height, 4);
  assert.equal(record.estimatedTotal, 9600);
});

test("creates a unique-format order with only masked active identity data", () => {
  const record = core.createOrderRecord({ ...validIdentity, email: "not-an-email" }, {
    now: new Date("2026-01-02T03:04:05.000Z"),
    random: () => 0,
    trackingCode: "STH-A2B3"
  });
  assert.match(record.trackingCode, /^STH-[A-Z0-9]{4}$/);
  assert.equal("email" in record, false);
  assert.equal(record.verification.method, "nin");
  assert.equal(record.verification.summary, "•••••••8901");
  assert.equal(record.estimatedTotal, 500);
  assert.equal(record.status, "Received");
  assert.equal("paymentStatus" in record, false);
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

test("deduplicates services", () => {
  assert.deepEqual(Array.from(core.removeDuplicateServices([
    { id: "exam-pins", name: "Exam support" },
    { id: "exam-pins", name: "Duplicate exam support" },
    { id: "flyers", name: "Flyers" }
  ]).map((service: { id: string }) => service.id)), ["exam-pins", "flyers"]);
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
  assert.ok(catalogue);
  assert.doesNotMatch(catalogue, /airtime|data top.?up/i);
  assert.doesNotMatch(html, /Lekki|Pickup in Lekki/i);
  assert.equal((catalogue.match(/id: "exam-pins"/g) || []).length, 1);
  assert.match(catalogue, /NIN Slip & Digital ID/);
  assert.match(catalogue, /Digital Flyers/);
  assert.match(catalogue, /Digital Business Cards/);
  assert.match(catalogue, /Remote Tech & Office Support/);
  assert.match(html, /Long Slip.*Improved Slip.*Premium Slip.*Basic Slip/s);
  assert.match(html, /<option>Digital \/ online<\/option><option>Discuss with support<\/option>/);
  const ids = [...catalogue.matchAll(/id: "([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, 30);
  assert.equal(new Set(ids).size, ids.length);
});

test("dashboard navigation and interactive order flows remain present", () => {
  for (const view of ["home", "services", "activity", "jobs", "menu"]) {
    assert.match(html, new RegExp(`id="view-${view}"`));
  }
  assert.match(html, /id="calculator-form"/);
  assert.match(html, /id="service-catalogue"/);
  assert.match(html, /id="order-dialog"/);
  assert.match(html, /id="tracking-form"/);
  assert.match(html, /function submitOrder\(form\)/);
  assert.match(html, /function showTracking\(code\)/);
});

test("active views synchronize with the URL hash and restore from localStorage", () => {
  assert.match(html, /const ACTIVE_VIEW_KEY = "simtek_active_tab";/);
  assert.match(html, /const VALID_VIEWS = \["home", "services", "activity", "jobs", "menu", "admin"\];/);
  assert.match(html, /function setView\(view, options = \{\}\)[\s\S]*?saveActiveView\(view\);[\s\S]*?window\.location\.hash = view;/);
  assert.match(html, /function getRequestedView\(\)[\s\S]*?window\.location\.hash\.slice\(1\)\.toLowerCase\(\)[\s\S]*?localStorage\.getItem\(ACTIVE_VIEW_KEY\)[\s\S]*?return "home";/);
  assert.match(html, /window\.addEventListener\("hashchange", restoreViewFromLocation\)/);
  assert.match(html, /document\.addEventListener\("DOMContentLoaded", restoreViewFromLocation, \{ once: true \}\)/);
});

test("Jobs and Activity provide persisted order controls and a global branded footer", () => {
  const activity = html.match(/<section class="view" id="view-activity">([\s\S]*?)<\/section>/)?.[1] || "";
  const jobs = html.match(/<section class="view" id="view-jobs">([\s\S]*?)<\/section>/)?.[1] || "";
  assert.match(activity, /<th>Manage<\/th>/);
  assert.match(jobs, /data-clear-orders[^>]*>Clear all test orders/);
  assert.match(html, /const JOB_MANAGEMENT_STATUSES = \["Pending", "Received", "In Progress", "Completed"\];/);
  assert.match(html, /function renderJobControls\(order, includeQuickActions = false\)[\s\S]*?data-order-status[\s\S]*?data-save-order/);
  assert.match(html, /data-set-order-status="Pending"[\s\S]*?data-set-order-status="Completed"/);
  assert.match(html, /function renderJobRow\(order, includeQuickActions = false\)[\s\S]*?renderStatus\(order\.status\)[\s\S]*?renderJobControls\(order, includeQuickActions\)/);
  assert.match(html, /function saveOrderChanges\(row\)[\s\S]*?order\.status = status;[\s\S]*?persist\(\);\s*refreshOrderViews\(true, order\.trackingCode\);/);
  assert.match(html, /function setOrderStatus\(trackingCode, status\)[\s\S]*?!isAdminUnlocked\(\)[\s\S]*?order\.status = status;[\s\S]*?persist\(\);\s*refreshOrderViews\(true\);[\s\S]*?showToast\(`Order \$\{trackingCode\} marked \$\{status\}\.`\)/);
  assert.match(html, /if \(quickStatusButton\) \{\s*setOrderStatus\(quickStatusButton\.dataset\.orderCode, quickStatusButton\.dataset\.setOrderStatus\);/);
  assert.match(html, /function renderAdminOrders\(\)[\s\S]*?const includeQuickActions = isAdminUnlocked\(\);[\s\S]*?renderJobRow\(order, includeQuickActions\)/);
  assert.match(html, /aria-pressed="\$\{currentStatus === "Pending"\}"/);
  assert.match(html, /aria-pressed="\$\{currentStatus === "Completed"\}"/);
  assert.match(html, /function deleteOrder\(trackingCode\)[\s\S]*?state\.orders\.splice\(orderIndex, 1\);\s*persist\(\);\s*refreshOrderViews\(true, trackingCode\);/);
  assert.match(html, /function clearAllTestOrders\(\)[\s\S]*?requestConfirmation\([\s\S]*?state\.orders\.splice\(0, state\.orders\.length\);\s*persist\(\);/);
  assert.match(html, /data-delete-order="\$\{escapeHtml\(order\.trackingCode\)\}"/);
  assert.match(html, /<footer class="global-footer"/);
  assert.match(html, /SIMTEK HUB[\s\S]*?Computer &amp; Digital Services[\s\S]*?Business hours: Mon–Sat, 8:00 AM – 7:00 PM WAT/);
  assert.match(html, /Digital orders delivered online\. Print &amp; physical items are available for pickup—clients arrange their own dispatch rider for delivery\./);
  assert.match(html, /Government and examination-related services are independent support services\. SIMTEK HUB is not affiliated with NIMC, CAC, JAMB, WAEC or NECO\./);
  assert.match(html, /:root\[data-theme="dark"\] \.global-footer/);
});

test("admin service and order edits require explicit Save actions", () => {
  assert.match(html, /data-save-all-services[^>]*>[\s\S]*?Save All Changes/);
  assert.match(html, /class="admin-table-wrap" role="region" aria-label="Service and price table"/);
  assert.match(html, /\.admin-table-wrap \{[^}]*max-height: 1150px; overflow-x: auto; overflow-y: auto/);
  assert.match(html, /\.admin-table thead th \{[^}]*position: sticky; top: 0; z-index: 2/);
  assert.match(html, /\.admin-table th:last-child, \.admin-table td:last-child \{[^}]*position: sticky; right: 0/);
  assert.match(html, /\.admin-table tr\.is-dirty td[^}]*background: #fff8f1/);
  assert.match(html, /data-save-service="\$\{escapeHtml\(service\.id\)\}"/);
  assert.match(html, /function saveAdminServiceRow\(row\)[\s\S]*?persist\(\);[\s\S]*?refreshCatalogViews/);
  assert.match(html, /function saveAllAdminServices\(\)[\s\S]*?persist\(\);[\s\S]*?refreshCatalogViews/);
  assert.match(html, /function updateAdminServiceDirtyState\(row\)[\s\S]*?row\.classList\.toggle\("is-dirty", dirty\)/);
  assert.doesNotMatch(html, /function updateAdminServiceField\(/);
  assert.match(html, /function updateOrderDraft\(input\)[\s\S]*?updateOrderDraftState\(row\);/);
  assert.match(html, /if \(event\.target\.matches\("\[data-order-status\]"\)\) updateOrderDraftState/);
  assert.match(html, /if \(saveOrderButton\) \{ saveOrderChanges\(saveOrderButton\.closest\("\[data-order-row\]"\)\); return; \}/);
});

test("admin summary metrics reflect saved order counts and refresh with order changes", () => {
  assert.match(html, /<div class="admin-summary-grid" aria-label="Customer request summary">/);
  assert.match(html, /Total Contacts \/ Requests/);
  assert.match(html, /id="admin-total-requests"/);
  assert.match(html, /id="admin-completed-count"/);
  assert.match(html, /id="admin-pending-count"/);
  assert.match(html, /function renderAdminSummary\(\)[\s\S]*?state\.orders\.length[\s\S]*?order\.status === "Completed"[\s\S]*?order\.status === "Pending" \|\| order\.status === "Received" \|\| order\.status === "In Progress"/);
  assert.match(html, /function renderAdminOrders\(\)[\s\S]*?renderAdminSummary\(\);/);
  assert.match(html, /state\.orders\.unshift\(order\);\s*persist\(\);\s*renderAdminSummary\(\);/);
  assert.match(html, /function saveOrderChanges\(row\)[\s\S]*?persist\(\);\s*refreshOrderViews\(true, order\.trackingCode\);/);
  assert.match(html, /function refreshOrderViews\([\s\S]*?renderAdminOrders\(\);/);
  assert.match(html, /function deleteOrder\(trackingCode\)[\s\S]*?persist\(\);\s*refreshOrderViews\(true, trackingCode\);/);
});

test("submitting an order persists it before opening a formatted WhatsApp message", () => {
  assert.match(html, /function buildWhatsAppOrderMessage\(input, order\)/);
  for (const field of ["Tracking ID", "Service", "Quantity", "Dimensions", "Estimated Total", "Customer Name", "Phone", "Delivery Preference", "Instructions"]) {
    assert.match(html, new RegExp(field));
  }
  assert.doesNotMatch(html, /customer-email|name="email"|input\.email|values\.get\("email"\)|errors\.email|`Email: /);
  assert.match(html, /<label for="customer-name">Full name<\/label>/);
  assert.match(html, /<label for="customer-phone">Phone number<\/label>/);
  assert.match(html, /function openWhatsAppOrderMessage\(message\)[\s\S]*?window\.open\(url, "_blank"\)/);
  assert.match(html, /https:\/\/wa\.me\/2349038868629\?text=\$\{encodeURIComponent\(message\)\}/);
  assert.match(html, /state\.orders\.unshift\(order\);\s*persist\(\);\s*renderAdminSummary\(\);\s*const whatsappMessage = buildWhatsAppOrderMessage\(input, order\);\s*openWhatsAppOrderMessage\(whatsappMessage\);/);
  assert.match(html, /function showConfirmation\(order, whatsappMessage\)[\s\S]*?encodeURIComponent\(whatsappMessage\)/);
  assert.match(html, /services: activeServices/);
});

test("home hero uses the branded photo, orange-highlighted headline, and customer actions", () => {
  const hero = html.match(/<div class="hero-panel">([\s\S]*?)<\/div>\s*<div class="section-heading"><h2>Quick estimate/)?.[1] || "";
  assert.ok(hero);
  assert.match(html, /\.hero-panel \{[\s\S]*?url\("simtek-hero\.png"\)/);
  assert.doesNotMatch(hero, /Fast Digital &amp; Identity Support|hero-pill/);
  assert.match(hero, /<h2 id="home-hero-title">Simtek Hub, <span class="hero-highlight-orange">Your Number One<\/span> Online Services Hub<\/h2>/);
  assert.match(hero, /<button[^>]*data-view="services">Browse services/);
  assert.match(hero, /href="https:\/\/wa\.me\/2349038868629"[^>]*>[\s\S]*Chat with support/);
  assert.match(hero, /NIN &amp; CAC Support/);
  assert.match(hero, /Exam Pins &amp; Design/);
  assert.match(hero, /Web &amp; Tech Help/);
  assert.match(hero, /id="current-date"/);
  assert.ok((hero.match(/fill="currentColor"/g) || []).length >= 5);
});

test("hero text stays solid and contrast-aware in both themes", () => {
  assert.match(html, /\.hero-panel \{[^}]*background: linear-gradient\(90deg, rgba\(255, 255, 255, \.92\)[^;]*url\("simtek-hero\.png"\)/);
  assert.match(html, /:root\[data-theme="dark"\] \.hero-panel \{ background-image: linear-gradient\(90deg, rgba\(30, 17, 44, \.92\)/);
  assert.match(html, /\.hero-panel h2 \{[^}]*color: #211a2b;/);
  assert.match(html, /\.hero-panel p \{[^}]*color: #37303d;/);
  assert.match(html, /:root\[data-theme="dark"\] \.hero-panel h2, :root\[data-theme="dark"\] \.hero-panel p \{ color: #FFFFFF; \}/);
  assert.match(html, /\.hero-panel \.hero-highlight-orange \{ color: #e85f0b; \}/);
  assert.doesNotMatch(html, /:root\[data-theme="dark"\].*hero-highlight-orange/);
  assert.match(html, /\.hero-panel \.hero-support \{ border-color: #25D366; background: #25D366; color: #FFFFFF; \}/);
  assert.match(html, /\.hero-panel \.hero-support:hover \{ border-color: #1EBE5D; background: #1EBE5D; color: #FFFFFF; \}/);
  assert.match(html, /\.side-support \.whatsapp-support \{ border-color: #25D366; background: #25D366; color: #FFFFFF; \}/);
  assert.match(html, /\.side-support \.whatsapp-support:hover \{ border-color: #1EBE5D; background: #1EBE5D; color: #FFFFFF; \}/);
  assert.doesNotMatch(html, /:root\[data-theme="dark"\] \.hero-panel \.hero-support/);
  assert.equal((html.match(/class="whatsapp-button-icon"/g) || []).length, 2);
  assert.match(html, /\.hero-chip \{[^}]*background: #5A2A83; color: #FFFFFF;/);
  assert.match(html, /\.hero-panel \.hero-chip-icon \{ color: #FFFFFF; \}/);
  assert.match(html, /:root\[data-theme="dark"\] \.hero-panel \.hero-chip \{[^}]*border-color: #F97316; background: #2B2333; color: #FFFFFF; font-weight: 700;/);
  assert.match(html, /:root\[data-theme="dark"\] \.hero-panel \.hero-chip-icon \{ color: #F97316; \}/);
  assert.doesNotMatch(html, /hero-highlight-purple/);
});

test("admin dashboard is PIN-gated and explains its front-end-only protection", () => {
  assert.match(html, /id="view-admin"/);
  assert.match(html, /data-view="admin"/);
  assert.match(html, /const ADMIN_PIN = "1234";/);
  assert.match(html, /const ADMIN_SESSION_KEY = "simtek_admin_unlocked";/);
  assert.match(html, /function readAdminSession\(\)[\s\S]*?sessionStorage\.getItem\(ADMIN_SESSION_KEY\) === "true"/);
  assert.match(html, /function writeAdminSession\(unlocked\)[\s\S]*?sessionStorage\.setItem\(ADMIN_SESSION_KEY, "true"\)[\s\S]*?sessionStorage\.removeItem\(ADMIN_SESSION_KEY\)/);
  assert.match(html, /id="admin-pin-dialog"/);
  assert.match(html, /id="admin-pin-input" type="password" inputmode="numeric"/);
  assert.match(html, /id="admin-pin-error" role="alert" hidden>Incorrect PIN/);
  assert.match(html, /if \(view === "admin" && !isAdminUnlocked\(\)\) \{\s*openAdminPinDialog\(\);\s*setView\("home"\);\s*return false;/);
  assert.match(html, /if \(requestedView === "admin" && !isAdminUnlocked\(\)\) \{\s*setView\("admin", \{ updateHash: false \}\);\s*return;/);
  assert.match(html, /#admin-pin-form"\)\.addEventListener\("submit"[\s\S]*?input\.value !== ADMIN_PIN[\s\S]*?if \(!writeAdminSession\(true\)\) return;\s*state\.adminUnlocked = true;[\s\S]*?setView\("admin"\);/);
  assert.match(html, /data-lock-admin>Lock \/ Exit Admin/);
  assert.match(html, /if \(event\.target\.closest\("\[data-lock-admin\]"\)\) \{\s*if \(!writeAdminSession\(false\)\) return;\s*state\.adminUnlocked = false;[\s\S]*?setView\("home"\);/);
  assert.match(html, /<h2 style="margin:0;font-size:22px">Admin Page<\/h2><p class="admin-access-subtitle">Restricted — Admin access only<\/p>/);
  assert.equal((html.match(/Restricted — Admin access only/g) || []).length, 3);
  assert.doesNotMatch(html, /Manage Prices &amp; Orders/);
  assert.match(html, /admin: "Admin Page"/);
  assert.match(html, /This front-end PIN is a convenience gate, not production security/);
  assert.match(html, /id="admin-services-rows"/);
  assert.match(html, /id="admin-orders-list"/);
  assert.match(html, /if \(!VALID_VIEWS\.includes\(view\) \|\| !\$\("#view-" \+ view\)\) return false;/);
  for (const publicView of ["home", "services", "activity", "jobs", "menu"]) {
    assert.match(html, new RegExp(`id="view-${publicView}"`));
  }
});

test("native browser popups are replaced with branded confirmation dialogs and icon toasts", () => {
  assert.doesNotMatch(html, /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/);
  assert.match(html, /id="confirmation-dialog"/);
  assert.match(html, /data-confirm-cancel/);
  assert.match(html, /data-confirm-action/);
  assert.match(html, /function requestConfirmation\(\{[\s\S]*?dialog\.showModal\(\)/);
  assert.match(html, /function deleteAdminService\(serviceId\)[\s\S]*?requestConfirmation\(/);
  assert.match(html, /function resetDefaultPrices\(\)[\s\S]*?requestConfirmation\(/);
  assert.match(html, /function clearAllTestOrders\(\)[\s\S]*?requestConfirmation\(/);
  assert.match(html, /requestConfirmation\(\{[\s\S]*?title: "Delete this order\?"/);
  assert.match(html, /id="toast-icon" aria-hidden="true"/);
  assert.match(html, /function showToast\(message, type = "success"\)[\s\S]*?type === "error" \? "warning" : "check"[\s\S]*?setTimeout/);
  assert.match(html, /\.app-dialog \{[^}]*border-top: 4px solid #F97316/);
  assert.match(html, /\.toast \{[^}]*background: #4B1D7A/);
});

test("header retains WhatsApp, hides the redundant page title, and omits the inert account icon", () => {
  const topActions = html.match(/<div class="top-actions">([\s\S]*?)<\/div>/)?.[1] || "";
  assert.match(topActions, /id="theme-toggle"/);
  assert.match(topActions, /href="https:\/\/wa\.me\/2349038868629"[^>]*>[\s\S]*?<svg class="whatsapp-icon"/);
  assert.doesNotMatch(topActions, /avatar|simtech-logo\.png|>S<\/span>/);
  assert.match(html, /\.topbar h1 \{ display: none; \}/);
});

test("payment and wallet UI is removed while customer flows remain available", () => {
  const home = html.match(/<section class="view active" id="view-home"[\s\S]*?<\/section>/)?.[0] || "";
  assert.ok(home);
  assert.doesNotMatch(html, /Wallet balance|Payment reference|Virtual account|account options|balance-card|account-card|paymentStatus|Payment:|not yet confirmed as paid/i);
  assert.match(home, /<h2>Quick estimate<\/h2>/);
  assert.match(home, /id="calculator-form"/);
  assert.match(home, /Continue to order/);
  assert.match(home, /<h2>Popular services<\/h2>/);
  assert.match(home, /id="recent-activity"/);
  assert.match(home, /id="recent-jobs"/);
  assert.match(html, /WhatsApp support/);
  assert.match(html, /class="price-readonly" id="calc-price" type="number" min="0" step="100" value="0" readonly tabindex="-1" aria-readonly="true" required/);
  assert.match(html, /id="calc-total" aria-live="polite">Estimate: ₦0\.00/);
  assert.match(html, /id="recent-activity"[\s\S]*Your recent activity will appear here/);
  assert.match(html, /id="jobs-list"[\s\S]*Submitted jobs will appear here/);
  assert.match(html, /orders: state\.orders/);
  assert.match(html, /state\.orders = Array\.isArray\(savedState\.orders\)/);
  assert.doesNotMatch(html, /applyClientWalletAction|This demo|demo device|demo record|demo preferences|demo data/i);
  assert.match(html, /const STORAGE_KEY = "simtech-hub-demo";/);
  assert.match(html, /const COMPAT_STORAGE_KEY = "simtek-hub-state";/);
  assert.match(html, /localStorage\.getItem\(COMPAT_STORAGE_KEY\)/);
  assert.match(html, /preferences:\s*\{[\s\S]*?balanceHidden: state\.balanceHidden/);
  assert.match(html, /merged\.preferences = \{ \.\.\.original\.preferences, \.\.\.compatible\.preferences \};/);
  assert.match(html, /const serialized = JSON\.stringify\(savedState\);/);
  assert.doesNotMatch(html, /localStorage\.removeItem\(/);
});

test("admin price and total spinners use whole-hundred steps and wheel scrolling blurs number inputs", () => {
  assert.match(html, /class="price-readonly" id="calc-price" type="number" min="0" step="100" value="0" readonly tabindex="-1" aria-readonly="true"/);
  assert.match(html, /<form class="card calculator" id="calculator-form" novalidate>/);
  assert.match(html, /id="new-service-price" name="price" type="number" min="0" step="100"/);
  assert.match(html, /id="admin-add-service-form" novalidate/);
  assert.match(html, /class="admin-price-input" type="number" min="0" step="100"/);
  assert.match(html, /function renderOrderEditor\(order\)[\s\S]*?field\("Unit price \(₦\)", "unitPrice", order\.unitPrice, "0", "100"\)[\s\S]*?field\("Total Amount \(₦\)", "total", order\.estimatedTotal, "0", "100"\)/);
  assert.match(html, /class="price-readonly" id="order-price" name="unitPrice" type="number" min="0" step="100" value="\$\{escapeHtml\(unitPrice\)\}" readonly tabindex="-1" aria-readonly="true"/);
  assert.match(html, /document\.addEventListener\("wheel", \(event\) => \{\s*const input = event\.target;\s*if \(input instanceof HTMLInputElement && input\.type === "number"\) input\.blur\(\);\s*\}, \{ capture: true, passive: true \}\)/);
  assert.match(html, /const SERVICE_RATE_CORRECTIONS = new Map\(\[\["nin-slip", 3000\], \["resume", 4000\]\]\);/);
  assert.match(html, /savedState\.serviceRateCorrectionVersion = SERVICE_RATE_CORRECTION_VERSION;/);
  assert.match(html, /if \(needsRateCorrection\) \{[\s\S]*?SERVICE_RATE_CORRECTIONS\.get\(service\.id\)[\s\S]*?savedState\.quickEstimate\.unitPrice = String\(SERVICE_RATE_CORRECTIONS\.get/);
});

test("customer unit prices are read-only while quantities and area dimensions remain editable", () => {
  assert.match(html, /class="price-readonly" id="calc-price"[^>]*readonly tabindex="-1"/);
  assert.match(html, /class="price-readonly" id="order-price"[^>]*readonly tabindex="-1"/);
  assert.match(html, /\.field input\.price-readonly\[readonly\][\s\S]*?appearance: textfield;[\s\S]*?cursor: default;/);
  assert.match(html, /\.field input\.price-readonly\[readonly\]::-webkit-inner-spin-button,[\s\S]*?::-webkit-outer-spin-button \{ -webkit-appearance: none;/);
  assert.match(html, /:root\[data-theme="dark"\] \.field input\.price-readonly\[readonly\]/);
  assert.match(html, /id="calc-quantity" type="number" min="1"/);
  assert.match(html, /id="calc-width" type="number" min="0\.01"/);
  assert.match(html, /id="calc-height" type="number" min="0\.01"/);
  assert.match(html, /id="order-quantity" name="quantity" type="number" min="1"/);
  assert.match(html, /id="order-width" name="width" type="number" min="0\.01"/);
  assert.match(html, /id="order-height" name="height" type="number" min="0\.01"/);
  assert.match(html, /class="admin-price-input" type="number" min="0" step="100"/);
  assert.match(html, /const unitPrice = service\.price \?\? 0;/);
  assert.doesNotMatch(html, /savedEstimate\.unitPrice/);
  assert.match(html, /if \(event\.target\.matches\("#order-quantity, #order-width, #order-height"\)\) updateOrderEstimate/);
});

test("quick estimate prices match the service-name price map and recalculate on selection and quantity input", () => {
  const priceBlock = html.match(/const SERVICE_PRICES = Object\.freeze\(\{([\s\S]*?)\n      \}\);/)?.[1] || "";
  const prices = Object.fromEntries([...priceBlock.matchAll(/"([^"]+)":\s*(\d+)/g)].map((match) => [match[1], Number(match[2])]));
  assert.deepEqual(prices, {
    "Brand & Graphic Design": 5000,
    "Digital Flyers": 5000,
    "Digital Business Cards": 5000,
    "Banner / Flyer Design": 5000,
    "Complementary / Business Cards (50 pcs batch)": 30000,
    "Complementary / Business Cards (100 pcs batch)": 50000,
    "Document Typing (per page)": 1000,
    "Document Editing (per page)": 1500,
    "Document Formatting": 3000,
    "Regular CV Creation": 2000,
    "Resume Creation": 4000,
    "CV & Document Formatting": 3000,
    "NIN Slip & Digital ID": 3000,
    "NIN Validation": 2500,
    "CAC Name Reservation": 3500,
    "Remote Tech & Office Support": 1500,
    "Online Browsing / Remote Support (30 mins)": 1000,
    "Online Browsing / Remote Support (1 hour)": 1500,
    "Plastic ID Cards (each)": 3000,
    "Stickers (per sq. ft.)": 500,
    "Banners (per sq. ft.)": 400,
    "A6 Thank-You Cards (50 pcs batch)": 12500,
    "A6 Delivery Stickers (50 pcs batch)": 6000
  });
  const serviceNames = [...catalogue.matchAll(/name: "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(serviceNames.length > 0);
  assert.ok(Object.keys(prices).every((name) => serviceNames.includes(name)), "every configured price should have a matching dropdown service name");
  const customQuoteServices = [
    "vNIN",
    "NIN Modification",
    "IPE / Delinking",
    "CAC Business Name Registration",
    "JAMB / WAEC / NECO Pins & Support",
    "Website Setup",
    "AI Video & Shorts"
  ];
  assert.ok(customQuoteServices.every((name) => serviceNames.includes(name) && !(name in prices)));
  assert.match(html, /const SERVICE_PRICES = Object\.freeze/);
  assert.match(html, /price: SERVICE_PRICES\[service\.name\] \?\? 0/);
  assert.match(html, /function selectCalculatorService\(\)[\s\S]*?\$\("#calc-price"\)\.value = String\(service\.price\);/);
  assert.match(html, /\["change", "input"\]\.forEach\(\(eventName\) => \{\s*\$\("#calc-service"\)\.addEventListener\(eventName, selectCalculatorService\);\s*\$\("#calc-quantity"\)\.addEventListener\(eventName, updateEstimate\);/);
  assert.match(html, /selectCalculatorService\(\);\s*const savedEstimate = savedState\.quickEstimate;/);
  assert.match(html, /function saveQuickEstimate\(\)[\s\S]*?savedState\.quickEstimate = draft;\s*persist\(\);/);
  assert.match(html, /serviceId: service\.id,\s*quantity: \$\("#calc-quantity"\)\.value,\s*unitPrice: \$\("#calc-price"\)\.value/);
  assert.match(html, /if \(getServicePricingMode\(service\) === "area"\) \{\s*draft\.width = \$\("#calc-width"\)\.value;\s*draft\.height = \$\("#calc-height"\)\.value;/);
  assert.match(html, /const savedEstimate = savedState\.quickEstimate;\s*if \(savedEstimate && serviceById\(savedEstimate\.serviceId\)\)/);
  assert.match(html, /saveQuickEstimate\(\);\s*openOrder\(service\.id/);
  assert.match(html, /const usedCodes = new Set\(state\.orders\.map\(\(order\) => order\.trackingCode\)\);/);
  assert.match(html, /state\.orders\.unshift\(order\);\s*persist\(\);/);
  assert.match(html, /addNativeTooltips\(\);/);
  assert.match(html, /const customQuote = service && service\.price === 0;/);
  assert.match(html, /Custom quote/);
  assert.match(html, /id="calc-width-field" hidden/);
  assert.match(html, /id="calc-height-field" hidden/);
  assert.match(catalogue, /id: "complementary-cards-50", name: "Complementary \/ Business Cards \(50 pcs batch\)".*batchSize: 50/);
  assert.match(catalogue, /id: "complementary-cards-100", name: "Complementary \/ Business Cards \(100 pcs batch\)".*batchSize: 100/);
  assert.match(html, /function quantityLabelFor\(service\)[\s\S]*?Batches \(\$\{service\.batchSize \|\| 50\} pcs each\)/);
  assert.match(html, /calc-quantity-label[^]*Pages/);
  assert.match(html, /\["change", "input"\]\.forEach\(\(eventName\) => \{\s*\$\("#calc-service"\)\.addEventListener\(eventName, selectCalculatorService\);\s*\$\("#calc-quantity"\)\.addEventListener\(eventName, updateEstimate\);\s*\$\("#calc-width"\)\.addEventListener\(eventName, updateEstimate\);\s*\$\("#calc-height"\)\.addEventListener\(eventName, updateEstimate\);/);
  assert.match(html, /SimtechCore\.calculateOrderTotal\(\{/);
  assert.match(html, /const unitPrice = service\.price \?\? 0/);
  assert.match(html, /value="\$\{escapeHtml\(unitPrice\)\}"/);
});

test("quick estimate action is right-aligned beneath the estimate and full-width on mobile", () => {
  assert.match(html, /\.calculator\.area-based \{ grid-template-columns: minmax\(190px, 1\.6fr\) repeat\(4, minmax\(80px, \.65fr\)\) auto; \}/);
  assert.match(html, /\.calculator > \.btn \{ grid-column: 4; justify-self: end; \}/);
  assert.match(html, /\.calculator\.area-based > \.btn \{ grid-column: 6; \}/);
  assert.match(html, /\.calculator > \.btn, \.calculator\.area-based > \.btn \{ grid-column: 2; justify-self: end; \}/);
  assert.match(html, /\.calculator > \.btn, \.calculator\.area-based > \.btn \{ grid-column: span 2; justify-self: stretch; width: 100%; \}/);
});

test("menu icons have a theme-aware background and active state", () => {
  assert.match(html, /\.nav-icon \{[^}]*background: var\(--accent-visible\); color: white;[^}]*font-weight: 700;/);
});

test("brand text consistently uses Simtek Hub", () => {
  assert.match(html, /<title>SIMTEK HUB — Computer &amp; Digital Services<\/title>/);
  assert.match(html, /aria-label="SIMTEK HUB home"/);
  assert.match(html, /alt="SIMTEK HUB — Computer &amp; Digital Services"/);
  assert.match(html, /<h2 id="home-hero-title">Simtek Hub, <span class="hero-highlight-orange">Your Number One<\/span> Online Services Hub<\/h2>/);
  assert.doesNotMatch(html, /SIMTECH HUB|Simtech Hub/);
});

test("dark theme makes all text white and preserves the WhatsApp icon color", () => {
  assert.match(html, /:root\[data-theme="dark"\] \* \{ color: #fff; \}/);
  assert.match(html, /:root\[data-theme="dark"\] input::placeholder, :root\[data-theme="dark"\] textarea::placeholder \{ color: #fff; opacity: 1; \}/);
  assert.match(html, /:root\[data-theme="dark"\] \.whatsapp-icon \{ color: #25D366; \}/);
});

test("service card surfaces, text, icons, and hover styles switch by theme", () => {
  assert.match(html, /:root:not\(\[data-theme="dark"\]\) \.service-shortcuts \.shortcut, :root:not\(\[data-theme="dark"\]\) \.service-groups \.service-item \{[^}]*background: #4B1D7A; color: #FFFFFF;/);
  assert.match(html, /:root:not\(\[data-theme="dark"\]\) \.service-shortcuts \.shortcut strong, :root:not\(\[data-theme="dark"\]\) \.service-groups \.service-item strong \{ color: #FFFFFF; \}/);
  assert.match(html, /:root:not\(\[data-theme="dark"\]\) \.service-shortcuts \.shortcut small, :root:not\(\[data-theme="dark"\]\) \.service-shortcuts \.shortcut small svg,[\s\S]*?color: #E9D5FF;/);
  assert.match(html, /:root:not\(\[data-theme="dark"\]\) \.service-shortcuts \.shortcut:hover,[\s\S]*?:root:not\(\[data-theme="dark"\]\) \.service-groups \.service-item:focus-visible \{ border-color: #F97316; background: #3B1463;/);
  assert.match(html, /:root:not\(\[data-theme="dark"\]\) \.service-shortcuts \.shortcut \.shortcut-icon,[\s\S]*?\.service-groups \.service-item \.shortcut-icon \{ border-color: #FFFFFF; background: #F97316; color: #FFFFFF; \}/);
  assert.match(html, /:root:not\(\[data-theme="dark"\]\) \.service-shortcuts \.shortcut \.shortcut-icon svg,[\s\S]*?\.service-groups \.service-item \.shortcut-icon svg \{ color: #FFFFFF; fill: currentColor; \}/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-shortcuts \.shortcut, :root\[data-theme="dark"\] \.service-groups \.service-item \{[^}]*background: #FFFFFF; color: #1E1035;/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-shortcuts \.shortcut strong, :root\[data-theme="dark"\] \.service-groups \.service-item strong \{ color: #1E1035; \}/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-shortcuts \.shortcut small, :root\[data-theme="dark"\] \.service-shortcuts \.shortcut small svg,[\s\S]*?color: #4B5563;/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-shortcuts \.shortcut:hover,[\s\S]*?:root\[data-theme="dark"\] \.service-groups \.service-item:focus-visible \{ border-color: #F97316; background: #FFFFFF;/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-shortcuts \.shortcut \.shortcut-icon,[\s\S]*?\.service-groups \.service-item \.shortcut-icon \{ border-color: #4B1D7A; background: #4B1D7A; color: #FFFFFF; \}/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-shortcuts \.shortcut \.shortcut-icon svg,[\s\S]*?\.service-groups \.service-item \.shortcut-icon svg \{ color: #FFFFFF; fill: currentColor; \}/);
  assert.match(html, /:root\[data-theme="dark"\] \.service-group \{[^}]*background: #211b29;/);
  assert.match(html, /const picks = \["nin-validation", "exam-pins", "flyers", "website-setup"\]/);
  assert.match(html, /iconMarkup\("arrow", "action-icon"\)/);
});

test("service card grids use roomier three-, two-, and one-column responsive layouts", () => {
  assert.match(html, /\.service-shortcuts \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); gap: 18px; \}/);
  assert.match(html, /\.service-grid \{ display: grid; grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); gap: 18px; \}/);
  assert.match(html, /\.shortcut \{[^}]*gap: 12px; padding: 20px;/);
  assert.match(html, /\.service-item \{[^}]*gap: 12px; padding: 20px;/);
  const tablet = html.match(/@media \(max-width: 1080px\) \{([\s\S]*?)\n    \}/)?.[1] || "";
  const mobile = html.match(/@media \(max-width: 720px\) \{([\s\S]*?)\n    \}/)?.[1] || "";
  assert.match(tablet, /\.service-shortcuts, \.service-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.match(mobile, /\.service-shortcuts, \.service-grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
});

test("theme toggle renders one mode-specific icon without changing adjacent action layout", () => {
  const themeToggle = html.match(/<button class="icon-button" id="theme-toggle"[\s\S]*?<\/button>/)?.[0] || "";
  assert.equal((themeToggle.match(/<svg\b/g) || []).length, 1);
  assert.match(html, /moon: '<path/);
  assert.match(html, /sun: '<path/);
  assert.match(html, /innerHTML = iconMarkup\(state\.theme === "dark" \? "sun" : "moon", "theme-toggle-icon"\)/);
  assert.match(html, /\.top-actions \{ display: flex; align-items: center; gap: 10px; \}/);
});

test("light page and card surfaces are pure white while dark theme surfaces remain unchanged", () => {
  const lightTheme = html.match(/:root\s*\{([^}]*)\}/)?.[1] || "";
  const darkTheme = html.match(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(lightTheme, /--surface: #FFFFFF;/);
  assert.match(lightTheme, /--canvas: #FFFFFF;/);
  assert.match(lightTheme, /--soft-purple: #FFFFFF;/);
  assert.match(lightTheme, /--soft-orange: #FFFFFF;/);
  assert.match(lightTheme, /--active-item-bg: #f2edf7;/);
  assert.match(darkTheme, /--surface: #211b29;/);
  assert.match(darkTheme, /--canvas: #17131d;/);
  assert.match(darkTheme, /--soft-purple: #30243c;/);
  assert.match(darkTheme, /--soft-orange: #3a281e;/);
  assert.match(darkTheme, /--active-item-bg: #30243c;/);
  assert.doesNotMatch(html, /balance-card|account-card/);
});

test("desktop and mobile navigation use solid currentColor SVG icons", () => {
  const sidebar = html.match(/<aside class="sidebar"[^>]*>([\s\S]*?)<\/aside>/)?.[1] || "";
  const sidebarIcons = sidebar.match(/class="nav-icon sidebar-icon"/g) || [];
  assert.equal(sidebarIcons.length, 6);
  assert.equal((sidebar.match(/class="nav-icon sidebar-icon"><svg[^>]*fill="currentColor"/g) || []).length, 6);
  assert.doesNotMatch(sidebar, /<span class="nav-icon">[⌂▦◷▣☰⚙]<\/span>/);
  assert.match(html, /\.sidebar \.sidebar-icon svg \{ display: block; width: 20px; height: 20px; fill: currentColor; \}/);
  assert.match(html, /\.nav-button:hover, \.nav-button\.active \{ background: var\(--active-item-bg\); color: var\(--accent-visible\); \}/);
  const mobileNav = html.match(/<nav class="mobile-nav"[\s\S]*?<\/nav>/)?.[0] || "";
  assert.equal((mobileNav.match(/<svg viewBox="0 0 24 24" fill="currentColor"/g) || []).length, 5);
  assert.doesNotMatch(mobileNav, /<span class="nav-icon">[⌂▦◷▣☰]<\/span>/);
});

test("header, actions, dialogs, menu, and service tiles use solid SVG icon markup", () => {
  const themeToggle = html.match(/<button class="icon-button" id="theme-toggle"[\s\S]*?<\/button>/)?.[0] || "";
  assert.equal((themeToggle.match(/fill="currentColor"/g) || []).length, 1);
  assert.match(html, /id="sidebar-toggle"[^>]*><svg class="sidebar-toggle-icon"[^>]*fill="currentColor"/);
  assert.match(html, /class="[^"]*whatsapp-support"[^>]*href="https:\/\/wa\.me\/2349038868629"[^>]*><svg class="whatsapp-button-icon"[^>]*fill="currentColor"/);
  assert.match(html, /class="[^"]*hero-support"[^>]*href="https:\/\/wa\.me\/2349038868629"[^>]*><svg class="whatsapp-button-icon"[^>]*fill="currentColor"/);
  assert.match(html, /class="menu-link-icon"[^>]*fill="currentColor"/);
  assert.match(html, /iconMarkup\(service\.icon, "service-icon"\)/);
  assert.match(html, /iconMarkup\("close", "close-icon"\)/);
  assert.match(html, /iconMarkup\("check", "confirmation-icon"\)/);

  const iconNames = new Set([...html.matchAll(/^\s{8}([A-Za-z]+): '<path/gm)].map((match) => match[1]));
  const serviceIcons = [...catalogue.matchAll(/icon: "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(serviceIcons.length > 0);
  assert.ok(serviceIcons.every((icon) => iconNames.has(icon)), "every service icon should have a filled SVG path");
});
