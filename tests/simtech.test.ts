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

test("dashboard navigation and interactive order flows remain present", () => {
  for (const view of ["home", "services", "activity", "jobs", "menu", "admin"]) {
    assert.match(html, new RegExp(`id="view-${view}"`));
  }
  assert.match(html, /id="calculator-form"/);
  assert.match(html, /id="service-catalogue"/);
  assert.match(html, /id="order-dialog"/);
  assert.match(html, /id="tracking-form"/);
  assert.match(html, /function submitOrder\(form\)/);
  assert.match(html, /function showTracking\(code\)/);
});

test("header retains WhatsApp, hides the redundant page title, and omits the inert account icon", () => {
  const topActions = html.match(/<div class="top-actions">([\s\S]*?)<\/div>/)?.[1] || "";
  assert.match(topActions, /id="theme-toggle"/);
  assert.match(topActions, /href="https:\/\/wa\.me\/2349038868629"[^>]*>[\s\S]*?<svg class="whatsapp-icon"/);
  assert.doesNotMatch(topActions, /avatar|simtech-logo\.png|>S<\/span>/);
  assert.match(html, /\.topbar h1 \{ display: none; \}/);
});

test("balance visibility control uses an eye icon and accessible toggle labels", () => {
  assert.match(html, /id="balance-toggle"[^>]*><svg class="balance-toggle-icon" viewBox="0 0 24 24"/);
  assert.match(html, /state\.balanceHidden \? "Show balance" : "Hide balance"/);
});

test("menu icons have a theme-aware background and active state", () => {
  assert.match(html, /\.nav-icon \{[^}]*background: var\(--accent-visible\); color: white;[^}]*font-weight: 700;/);
  assert.match(html, /Simtek Hub, Your Number One Online Services Hub/);
});

test("brand text consistently uses Simtek Hub", () => {
  assert.match(html, /<title>SIMTEK HUB — Computer &amp; Digital Services<\/title>/);
  assert.match(html, /aria-label="SIMTEK HUB home"/);
  assert.match(html, /alt="SIMTEK HUB — Computer &amp; Digital Services"/);
  assert.match(html, /Simtek Hub, Your Number One Online Services Hub/);
  assert.doesNotMatch(html, /SIMTECH HUB|Simtech Hub/);
});

test("dark theme makes all text white and preserves the WhatsApp icon color", () => {
  assert.match(html, /:root\[data-theme="dark"\] \* \{ color: #fff; \}/);
  assert.match(html, /:root\[data-theme="dark"\] input::placeholder, :root\[data-theme="dark"\] textarea::placeholder \{ color: #fff; opacity: 1; \}/);
  assert.match(html, /:root\[data-theme="dark"\] \.whatsapp-icon \{ color: #25D366; \}/);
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
  assert.match(html, /\.balance-card \{[^}]*background: linear-gradient\(125deg, #5A2A83, #7345a0\);/);
  assert.doesNotMatch(html, /:root:not\(\[data-theme="dark"\]\) \.balance-card/);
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
  assert.match(html, /id="balance-toggle"[^>]*><svg class="balance-toggle-icon"[^>]*fill="currentColor"/);
  assert.match(html, /Chat with support <svg class="action-icon"[^>]*fill="currentColor"/);
  assert.match(html, /class="reference-icon"[^>]*fill="currentColor"/);
  assert.match(html, /class="menu-link-icon"[^>]*fill="currentColor"/);
  assert.match(html, /class="lock-icon"[^>]*><svg[^>]*fill="currentColor"/);
  assert.match(html, /iconMarkup\(service\.icon, "service-icon"\)/);
  assert.match(html, /iconMarkup\("close", "close-icon"\)/);
  assert.match(html, /iconMarkup\("check", "confirmation-icon"\)/);

  const catalogue = html.match(/const SERVICES = SimtechCore\.removeDuplicateServices\(\[([\s\S]*?)\n      \]\);/)?.[1] || "";
  const iconNames = new Set([...html.matchAll(/^\s{8}([A-Za-z]+): '<path/gm)].map((match) => match[1]));
  const serviceIcons = [...catalogue.matchAll(/icon: "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(serviceIcons.length > 0);
  assert.ok(serviceIcons.every((icon) => iconNames.has(icon)), "every service icon should have a filled SVG path");
});
