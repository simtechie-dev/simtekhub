const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { getAllServices, getService, calculateOrderTotal, validateOrder } = require("../server/config/services");

const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
const coreSource = html.match(/<script id="simtech-core">([\s\S]*?)<\/script>/)?.[1];
assert.ok(coreSource, "SimtechCore script should exist");
const sandbox = {};
runInNewContext(coreSource, sandbox);
const core = sandbox.SimtechCore;

test("server catalogue explicitly marks fixed services and quantity-priced PINs", () => {
  const services = getAllServices();
  assert.ok(services.every((service) => typeof service.allowQuantity === "boolean"));
  assert.equal(getService("nin-validation-vnin").allowQuantity, false);
  assert.equal(getService("nin-validation-modification").allowQuantity, false);
  assert.equal(getService("waec-pin").allowQuantity, true);
  assert.equal(getService("neco-pin").allowQuantity, true);
});

test("fixed backend services ignore quantity while quantity services validate and price it", () => {
  const ninCheck = getService("nin-validation-vnin");
  assert.equal(calculateOrderTotal(ninCheck, { quantity: 75 }), ninCheck.price);
  assert.equal(validateOrder(ninCheck, { nin: "12345678901", quantity: -10 }).valid, true);

  const examPin = getService("waec-pin");
  assert.equal(calculateOrderTotal(examPin, { quantity: 3 }), examPin.price * 3);
  assert.equal(validateOrder(examPin, { quantity: 3, deliveryContact: "customer@example.test" }).valid, true);
  assert.equal(validateOrder(examPin, { quantity: 0, deliveryContact: "customer@example.test" }).valid, false);
});

test("frontend fixed pricing forces quantity one and omits the customer quantity control", () => {
  const input = {
    serviceId: "cac-reservation",
    serviceName: "CAC Name Reservation",
    category: "Business & Examination Support",
    pricingMode: "fixed",
    allowQuantity: false,
    customerName: "Ada Lovelace",
    phone: "09038868629",
    quantity: 75,
    unitPrice: 2500
  };
  assert.equal(core.calculateOrderTotal(input), 2500);
  assert.equal(core.validateOrderInput(input).valid, true);
  assert.equal(core.createOrderRecord(input, { trackingCode: "STH-A2B3" }).quantity, 1);
  assert.match(html, /\$\{allowQuantity \? `<div class="field"><label for="order-quantity"/);
  assert.match(html, /\$\("#calc-quantity-field"\)\.hidden = !allowQuantity/);
});

test("dashboard sidebar contains the single Simtek Hub brand lockup", () => {
  assert.equal((html.match(/class="sidebar-brand"/g) || []).length, 1);
  assert.match(html, /<aside class="sidebar"[^>]*>[\s\S]*?class="sidebar-brand"[^>]*><img src="simtech-logo\.png" alt="SIMTEK HUB — Computer &amp; Digital Services">/);
  assert.doesNotMatch(html, /class="mobile-brand"/);
});
