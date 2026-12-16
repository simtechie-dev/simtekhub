const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { isAdminCustomer, requireClerkAdmin } = require("../server/middleware/clerkCustomer");
const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");

test("creator admin access matches the configured Clerk email or user ID", () => {
  const originalEmail = process.env.ADMIN_EMAIL;
  const originalUserId = process.env.ADMIN_CLERK_USER_ID;
  try {
    process.env.ADMIN_EMAIL = "simgraffix@gmail.com";
    delete process.env.ADMIN_CLERK_USER_ID;
    assert.equal(isAdminCustomer({ userId: "user_creator", email: "SIMGRAFFIX@gmail.com" }), true);
    assert.equal(isAdminCustomer({ userId: "user_customer", email: "customer@example.test" }), false);

    process.env.ADMIN_CLERK_USER_ID = "user_creator";
    assert.equal(isAdminCustomer({ userId: "user_creator", email: "other@example.test" }), true);
  } finally {
    if (originalEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = originalEmail;
    if (originalUserId === undefined) delete process.env.ADMIN_CLERK_USER_ID;
    else process.env.ADMIN_CLERK_USER_ID = originalUserId;
  }
});

test("admin middleware returns 403 to a signed-in non-creator", () => {
  const originalEmail = process.env.ADMIN_EMAIL;
  const originalUserId = process.env.ADMIN_CLERK_USER_ID;
  process.env.ADMIN_EMAIL = "simgraffix@gmail.com";
  delete process.env.ADMIN_CLERK_USER_ID;
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  let nextCalled = false;

  try {
    requireClerkAdmin(
      { customer: { userId: "user_customer", email: "customer@example.test" } },
      response,
      () => { nextCalled = true; }
    );
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.message, "Creator admin access is required.");
    assert.equal(nextCalled, false);
  } finally {
    if (originalEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = originalEmail;
    if (originalUserId === undefined) delete process.env.ADMIN_CLERK_USER_ID;
    else process.env.ADMIN_CLERK_USER_ID = originalUserId;
  }
});

test("frontend verifies creator access before mounting admin UI and removes it for other users", () => {
  assert.match(html, /async function loadCreatorProfile\(userId\)/);
  assert.match(html, /Authorization: `Bearer \$\{token\}`/);
  assert.match(html, /function removeAdminMarkup\(\)[\s\S]*?querySelectorAll\('\[data-view="admin"\]'\)[\s\S]*?\.remove\(\)/);
  assert.match(html, /state\.isAdmin = state\.adminAccessChecked && identity\.isAdmin === true/);
  assert.doesNotMatch(html, /ADMIN_PIN|admin-pin-dialog/);
});

test("reuses the Clerk token and handles authorization refresh without reloading", () => {
  assert.match(html, /cachedSessionTokenExpiresAt/);
  assert.match(html, /window\.simtechGetClerkToken/);
  assert.match(html, /response\.status === 401 && !retriedUnauthorized/);
  assert.match(html, /function restoreAdminMarkup\(\)[\s\S]*?parent\.insertBefore\(element, nextSibling\)/);
  assert.doesNotMatch(html, /window\.location\.reload\(\)/);
});

test("keeps the brand lockup in the sidebar instead of the topbar", () => {
  assert.match(html, /<aside class="sidebar"[\s\S]*?class="sidebar-brand"[\s\S]*?<\/aside>/);
  assert.doesNotMatch(html, /class="mobile-brand"/);
});
