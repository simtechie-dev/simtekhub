const assert = require("node:assert/strict");
const { test } = require("node:test");
const app = require("../server");
const { supabaseAdmin } = require("../server/lib/supabase");
const orderStore = require("../server/storage/orderStore");
const walletStore = require("../server/storage/walletStore");

function installSupabaseFake() {
  const tables = {
    wallets: [],
    wallet_transactions: [],
    orders: []
  };
  const originalFrom = supabaseAdmin.from;
  const originalRpc = supabaseAdmin.rpc;

  function makeQuery(table) {
    let action = "select";
    let values;
    let filters = [];
    let sort;
    let rowLimit;

    const query = {
      upsert(input) { action = "upsert"; values = input; return this; },
      insert(input) { action = "insert"; values = input; return this; },
      update(input) { action = "update"; values = input; return this; },
      select() { return this; },
      eq(column, value) { filters.push((row) => row[column] === value); return this; },
      neq(column, value) { filters.push((row) => row[column] !== value); return this; },
      order(column, options = {}) { sort = { column, ascending: options.ascending !== false }; return this; },
      limit(value) { rowLimit = value; return this; },
      single() { return execute(true); },
      maybeSingle() { return execute(true, true); },
      then(resolve, reject) { return execute(false).then(resolve, reject); }
    };

    async function execute(single = false, maybe = false) {
      const rows = tables[table];
      if (!rows) return { data: null, error: { code: "42P01", message: `Table ${table} does not exist.` } };
      if (action === "upsert") {
        let row = rows.find((item) => item.clerk_user_id === values.clerk_user_id);
        if (row) Object.assign(row, values);
        else {
          row = { id: `${table}-${rows.length + 1}`, balance: 0, ...values };
          rows.push(row);
        }
        return { data: { ...row }, error: null };
      }
      if (action === "insert") {
        const inserts = Array.isArray(values) ? values : [values];
        const added = [];
        for (const input of inserts) {
          if (input.reference && rows.some((item) => item.reference === input.reference)) {
            return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
          }
          if (input.tracking_code && rows.some((item) => item.tracking_code === input.tracking_code)) {
            return { data: null, error: { code: "23505", message: "duplicate tracking code" } };
          }
          const row = {
            id: `${table}-${rows.length + 1}`,
            created_at: new Date().toISOString(),
            wallet_claimed_at: null,
            ...input
          };
          rows.push(row);
          added.push(row);
        }
        const result = single ? added[0] || null : added;
        return { data: result, error: single && !maybe && !result ? { code: "PGRST116", message: "No row returned." } : null };
      }
      const matching = rows.filter((row) => filters.every((filter) => filter(row)));
      if (action === "update") {
        matching.forEach((row) => Object.assign(row, values));
      }
      let result = action === "update" ? matching : matching.slice();
      if (sort) {
        result.sort((left, right) => {
          const comparison = String(left[sort.column] || "").localeCompare(String(right[sort.column] || ""));
          return sort.ascending ? comparison : -comparison;
        });
      }
      if (rowLimit !== undefined) result = result.slice(0, rowLimit);
      if (single) {
        const row = result[0] || null;
        if (!row && !maybe) return { data: null, error: { code: "PGRST116", message: "No row returned." } };
        return { data: row ? { ...row } : null, error: null };
      }
      return { data: result.map((row) => ({ ...row })), error: null };
    }

    return query;
  }

  supabaseAdmin.from = (table) => makeQuery(table);
  supabaseAdmin.rpc = async (name, args) => {
    const wallet = tables.wallets.find((row) => row.clerk_user_id === args.p_clerk_user_id);
    const transaction = tables.wallet_transactions.find((row) => row.reference === args.p_reference);
    if (!wallet) return { data: null, error: { code: "P0002", message: "wallet_not_found" } };
    if (name === "credit_wallet_once") {
      if (!transaction || transaction.status !== "pending" || transaction.amount !== args.p_amount) {
        if (transaction?.status === "completed" && transaction.amount === args.p_amount) return { data: wallet, error: null };
        return { data: null, error: { code: "P0002", message: "funding_reference_not_found" } };
      }
      wallet.balance += args.p_amount;
      transaction.status = "completed";
      return { data: wallet, error: null };
    }
    if (name === "debit_wallet_if_sufficient") {
      if (transaction?.status === "completed" && transaction.amount === args.p_amount) return { data: wallet, error: null };
      if (wallet.balance < args.p_amount) return { data: null, error: { code: "P0001", message: "insufficient_balance" } };
      wallet.balance -= args.p_amount;
      tables.wallet_transactions.push({
        id: `wallet_transactions-${tables.wallet_transactions.length + 1}`,
        wallet_id: wallet.id,
        clerk_user_id: args.p_clerk_user_id,
        email: args.p_email,
        type: "debit",
        amount: args.p_amount,
        reference: args.p_reference,
        description: args.p_description,
        status: "completed",
        created_at: new Date().toISOString()
      });
      return { data: wallet, error: null };
    }
    return { data: null, error: { code: "42883", message: `Unexpected RPC ${name}` } };
  };

  return {
    tables,
    restore() {
      supabaseAdmin.from = originalFrom;
      supabaseAdmin.rpc = originalRpc;
    }
  };
}

test("wallet persistence uses Clerk user IDs and idempotent Supabase RPCs", async () => {
  const fake = installSupabaseFake();
  try {
    const userId = "user_wallet_test";
    const email = "wallet-test@example.test";
    const funding = await walletStore.createFundingIntent(userId, email, 500);
    assert.match(funding.reference, /^WLT-[A-Z0-9]{4}$/);
    assert.equal(funding.status, "pending");

    const credited = await walletStore.creditWallet(userId, email, 500, funding.reference, "Verified funding");
    assert.equal(credited.balance, 500);
    assert.equal((await walletStore.creditWallet(userId, email, 500, funding.reference, "Verified funding")).balance, 500);

    const debited = await walletStore.debitWallet(userId, email, 125, "ORDER:STH-A1B2", "Test order");
    assert.equal(debited.balance, 375);
    assert.equal((await walletStore.debitWallet(userId, email, 125, "ORDER:STH-A1B2", "Test order")).balance, 375);
    await assert.rejects(walletStore.debitWallet(userId, email, 400, "ORDER:STH-C3D4", "Too large"), /insufficient_balance/i);
    assert.equal(fake.tables.wallet_transactions.filter((transaction) => transaction.status === "completed").length, 2);
  } finally {
    fake.restore();
  }
});

test("first wallet access creates a zero-balance wallet and empty order history", async () => {
  const fake = installSupabaseFake();
  try {
    const wallet = await walletStore.getWallet("user_first_login", "first-login@example.test");
    const orders = await orderStore.listOrders("user_first_login");

    assert.equal(wallet.balance, 0);
    assert.deepEqual(wallet.transactions, []);
    assert.equal(fake.tables.wallets.length, 1);
    assert.deepEqual(orders, []);
  } finally {
    fake.restore();
  }
});

test("orders persist in Supabase, are scoped by Clerk user, and mask sensitive request details", async () => {
  const fake = installSupabaseFake();
  try {
    const order = await orderStore.createOrder({
      userId: "user_order_test",
      customerEmail: "customer@example.test",
      customerName: "Customer Name",
      customerPhone: "09038868629",
      service: { id: "nin-slip", name: "NIN Slip", category: "Identity", fulfillmentMode: "manual" },
      details: { identityData: { nin: "12345678901", fullName: "Private Name" }, instructions: "Please assist" },
      fulfillmentDetails: {},
      quantity: 1,
      unitPrice: 3000,
      total: 3000,
      paymentMethod: "request",
      status: "Received"
    });

    assert.match(order.trackingCode, /^STH-[A-Z0-9]{4}$/);
    assert.deepEqual(order.serviceDetails.identityData, { nin: "•••••••8901" });
    assert.equal(JSON.stringify(order.serviceDetails).includes("Private Name"), false);
    assert.equal((await orderStore.listOrders("user_order_test")).length, 1);
    assert.equal((await orderStore.listOrders("another_user")).length, 0);
    assert.equal(await orderStore.findByTrackingCode(order.trackingCode, "another_user"), null);
  } finally {
    fake.restore();
  }
});

test("public config and CORS are available while authenticated APIs return JSON 401 without Clerk authentication", async (t) => {
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  for (const origin of ["http://127.0.0.1:5500", "http://localhost:5500"]) {
    const health = await fetch(`${baseUrl}/health`, { headers: { Origin: origin } });
    assert.equal(health.headers.get("access-control-allow-origin"), origin);
    const preflight = await fetch(`${baseUrl}/orders`, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,x-admin-api-token"
      }
    });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get("access-control-allow-headers") || "", /authorization/i);
  }

  const configResponse = await fetch(`${baseUrl}/config/public`);
  assert.equal(configResponse.status, 200);
  const config = await configResponse.json();
  assert.equal(typeof config.clerkPublishableKey, "string");
  assert.equal(Object.keys(config).length, 1);

  for (const route of ["/me", "/admin/test", "/wallet/balance", "/orders"]) {
    const response = await fetch(`${baseUrl}${route}`, {
      headers: { Accept: "application/json" }
    });
    assert.equal(response.status, 401, `${route} did not return an unauthorized response`);
    assert.match(response.headers.get("content-type") || "", /application\/json/i);
    assert.equal(typeof (await response.json()).message, "string");
  }
});
