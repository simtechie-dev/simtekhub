const crypto = require("crypto");
const { supabaseAdmin } = require("../lib/supabase");

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PATCH_COLUMNS = Object.freeze({
  paystackRef: "paystack_ref",
  paymentMethod: "payment_method",
  paymentStatus: "payment_status",
  paidAt: "paid_at",
  ideefiedRefId: "ideefied_ref_id",
  ideefiedStatus: "ideefied_status",
  resultData: "result_data",
  fulfillmentMessage: "fulfillment_message",
  lastCheckedAt: "last_checked_at",
  walletClaimedAt: "wallet_claimed_at",
  status: "status"
});

function raiseDatabaseError(error) {
  const result = new Error(error?.message || "Supabase order operation failed.");
  result.name = "SupabaseDatabaseError";
  result.code = error?.code;
  result.details = error?.details;
  result.hint = error?.hint;
  result.cause = error;
  result.status = error?.code === "23505" ? 409 : 500;
  throw result;
}

function maskDigits(value) {
  return `•••••••${String(value || "").replace(/\D/g, "").slice(-4)}`;
}

function maskSensitiveDetails(details = {}) {
  if (Array.isArray(details)) return details.map(maskSensitiveDetails);
  if (!details || typeof details !== "object") return details;
  const safe = {};
  const sensitive = new Set(["nin", "lookupvalue", "tel", "phone", "phonetodelink", "identitynin", "identitytel", "email"]);
  const privateFields = new Set([
    "fullname", "dateofbirth", "state", "identityname", "identitydob", "identitystate",
    "applicantname", "proprietorname", "directorname"
  ]);
  for (const [key, value] of Object.entries(details)) {
    const normalizedKey = key.toLowerCase();
    if (sensitive.has(normalizedKey)) safe[key] = value ? maskDigits(value) : "";
    else if (!privateFields.has(normalizedKey)) {
      safe[key] = value && typeof value === "object" ? maskSensitiveDetails(value) : value;
    }
  }
  return safe;
}

function generateTrackingCode() {
  const suffix = Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
  return `STH-${suffix}`;
}

function mapOrder(row) {
  if (!row) return null;
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    userId: row.clerk_user_id,
    customerEmail: row.customer_email,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    serviceId: row.service_id,
    serviceName: row.service_name,
    category: row.category,
    formType: row.form_type,
    pricingMode: row.pricing_mode,
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    total: Number(row.total),
    status: row.status,
    fulfillmentMode: row.fulfillment_mode,
    paystackRef: row.paystack_ref,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    serviceDetails: row.service_details || {},
    fulfillmentDetails: row.fulfillment_details || {},
    ideefiedRefId: row.ideefied_ref_id,
    ideefiedStatus: row.ideefied_status,
    resultData: row.result_data,
    fulfillmentMessage: row.fulfillment_message,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    lastCheckedAt: row.last_checked_at,
    walletClaimedAt: row.wallet_claimed_at
  };
}

function toDatabaseOrder(order) {
  return {
    tracking_code: order.trackingCode,
    clerk_user_id: order.userId,
    customer_email: order.customerEmail,
    customer_name: order.customerName || "",
    customer_phone: order.customerPhone || "",
    service_id: order.serviceId,
    service_name: order.serviceName,
    category: order.category || "",
    form_type: order.formType || "",
    pricing_mode: order.pricingMode || "quantity",
    quantity: order.quantity ?? 1,
    unit_price: order.unitPrice ?? 0,
    total: order.total ?? 0,
    status: order.status || "Received",
    fulfillment_mode: order.fulfillmentMode || "manual",
    paystack_ref: order.paystackRef || null,
    payment_method: order.paymentMethod || "request",
    payment_status: order.paymentStatus || "not_required",
    service_details: maskSensitiveDetails(order.serviceDetails || {}),
    fulfillment_details: order.fulfillmentDetails || {},
    ideefied_ref_id: order.ideefiedRefId || null,
    ideefied_status: order.ideefiedStatus || null,
    result_data: order.resultData || null,
    fulfillment_message: order.fulfillmentMessage || ""
  };
}

async function createOrder({
  userId,
  service,
  details = {},
  quantity = 1,
  unitPrice = 0,
  total = 0,
  paystackRef = null,
  customerEmail,
  customerName = "",
  customerPhone = "",
  paymentMethod = "request",
  status,
  fulfillmentDetails
}) {
  const order = {
    userId: String(userId || "").trim(),
    customerEmail: String(customerEmail || "").trim().toLowerCase(),
    customerName: String(customerName || "").trim().slice(0, 100),
    customerPhone: String(customerPhone || "").replace(/\D/g, "").slice(0, 15),
    serviceId: String(service?.id || "").trim(),
    serviceName: String(service?.name || "").trim().slice(0, 120),
    category: String(service?.category || "").trim().slice(0, 120),
    formType: service?.formType || "",
    pricingMode: service?.pricingMode || "quantity",
    quantity,
    unitPrice,
    total,
    status: status || (paymentMethod === "request" ? "Received" : "Pending"),
    fulfillmentMode: service?.fulfillmentMode || "manual",
    paystackRef,
    paymentMethod,
    paymentStatus: paymentMethod === "request" ? "not_required" : "pending",
    serviceDetails: details,
    fulfillmentDetails: fulfillmentDetails === undefined ? details : fulfillmentDetails
  };
  if (!order.userId || !order.customerEmail || !order.serviceId || !order.serviceName) {
    const error = new Error("Clerk identity and service information are required to create an order.");
    error.status = 400;
    throw error;
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    order.trackingCode = generateTrackingCode();
    const { data, error } = await supabaseAdmin
      .from("orders")
      .insert(toDatabaseOrder(order))
      .select("*")
      .single();
    if (!error) return mapOrder(data);
    if (error.code !== "23505") raiseDatabaseError(error);
  }
  throw new Error("Could not generate a unique tracking code.");
}

async function findByTrackingCode(trackingCode, userId) {
  let query = supabaseAdmin.from("orders").select("*").eq("tracking_code", trackingCode);
  if (userId) query = query.eq("clerk_user_id", userId);
  const { data, error } = await query.maybeSingle();
  if (error) raiseDatabaseError(error);
  return mapOrder(data);
}

async function findByPaystackRef(paystackRef, userId) {
  let query = supabaseAdmin.from("orders").select("*").eq("paystack_ref", paystackRef);
  if (userId) query = query.eq("clerk_user_id", userId);
  const { data, error } = await query.maybeSingle();
  if (error) raiseDatabaseError(error);
  return mapOrder(data);
}

async function listOrders(userId) {
  if (!userId) {
    const error = new Error("Clerk identity is required to list orders.");
    error.status = 401;
    throw error;
  }
  const { data, error } = await supabaseAdmin
    .from("orders")
    .select("*")
    .eq("clerk_user_id", userId)
    .order("created_at", { ascending: false });
  if (error) raiseDatabaseError(error);
  return (data || []).map(mapOrder);
}

function mapPatch(patch) {
  const mapped = {};
  for (const [key, value] of Object.entries(patch || {})) {
    if (key === "walletClaimedAt") mapped.wallet_claimed_at = value;
    else if (PATCH_COLUMNS[key]) mapped[PATCH_COLUMNS[key]] = value;
  }
  return mapped;
}

async function updateOrder(trackingCode, patch, userId) {
  let query = supabaseAdmin
    .from("orders")
    .update(mapPatch(patch))
    .eq("tracking_code", trackingCode);
  if (userId) query = query.eq("clerk_user_id", userId);
  const { data, error } = await query.select("*").maybeSingle();
  if (error) raiseDatabaseError(error);
  return mapOrder(data);
}

async function markOrderPaid(trackingCode, patch, userId) {
  const existing = await findByTrackingCode(trackingCode, userId);
  if (!existing) return null;
  if (existing.paymentStatus === "paid") return { order: existing, alreadyPaid: true };
  const { data, error } = await supabaseAdmin
    .from("orders")
    .update({ ...mapPatch(patch), payment_status: "paid", wallet_claimed_at: null })
    .eq("tracking_code", trackingCode)
    .eq("clerk_user_id", userId)
    .neq("payment_status", "paid")
    .select("*")
    .maybeSingle();
  if (error) raiseDatabaseError(error);
  if (data) return { order: mapOrder(data), alreadyPaid: false };
  const latest = await findByTrackingCode(trackingCode, userId);
  return latest ? { order: latest, alreadyPaid: latest.paymentStatus === "paid" } : null;
}

async function claimWalletPayment(trackingCode, userId) {
  const now = new Date();
  const claimedAt = now.toISOString();
  const { data, error } = await supabaseAdmin
    .from("orders")
    .update({ payment_status: "wallet_processing", payment_method: "wallet", wallet_claimed_at: claimedAt })
    .eq("tracking_code", trackingCode)
    .eq("clerk_user_id", userId)
    .eq("payment_status", "pending")
    .select("*")
    .maybeSingle();
  if (error) raiseDatabaseError(error);
  if (data) return { order: mapOrder(data), canProcess: true };

  const existing = await findByTrackingCode(trackingCode, userId);
  if (!existing) return null;
  if (existing.paymentStatus === "paid") return { order: existing, canProcess: false };
  if (existing.paymentStatus !== "wallet_processing") return { order: existing, canProcess: false };
  const leaseExpired = !existing.walletClaimedAt || now.getTime() - Date.parse(existing.walletClaimedAt) > 120000;
  if (!leaseExpired) return { order: existing, canProcess: false };

  const { data: reclaimed, error: reclaimError } = await supabaseAdmin
    .from("orders")
    .update({ wallet_claimed_at: claimedAt })
    .eq("tracking_code", trackingCode)
    .eq("clerk_user_id", userId)
    .eq("payment_status", "wallet_processing")
    .eq("wallet_claimed_at", existing.walletClaimedAt)
    .select("*")
    .maybeSingle();
  if (reclaimError) raiseDatabaseError(reclaimError);
  return reclaimed ? { order: mapOrder(reclaimed), canProcess: true } : { order: existing, canProcess: false };
}

module.exports = {
  createOrder,
  findByTrackingCode,
  findByPaystackRef,
  listOrders,
  updateOrder,
  markOrderPaid,
  claimWalletPayment,
  maskDigits,
  maskSensitiveDetails
};
