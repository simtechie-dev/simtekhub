const crypto = require("crypto");
const { supabaseAdmin } = require("../lib/supabase");

const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function normalizeEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    const error = new Error("A valid Clerk email address is required.");
    error.status = 400;
    throw error;
  }
  return normalized;
}

function validateIdentity(userId, email) {
  const clerkUserId = String(userId || "").trim();
  if (!clerkUserId || clerkUserId.length > 255) {
    const error = new Error("A valid Clerk user is required.");
    error.status = 401;
    throw error;
  }
  return { userId: clerkUserId, email: normalizeEmail(email) };
}

function raiseDatabaseError(error) {
  const message = String(error?.message || "Supabase wallet operation failed.");
  const result = new Error(message);
  result.name = "SupabaseDatabaseError";
  result.code = error?.code;
  result.details = error?.details;
  result.hint = error?.hint;
  result.cause = error;
  if (error?.code === "P0001" || /insufficient_balance/i.test(message)) result.status = 409;
  else if (error?.code === "23505" || /transaction_reference_conflict/i.test(message)) result.status = 409;
  else result.status = 500;
  throw result;
}

async function ensureWallet(userId, email) {
  const identity = validateIdentity(userId, email);
  const { data, error } = await supabaseAdmin
    .from("wallets")
    .upsert({ clerk_user_id: identity.userId, email: identity.email }, { onConflict: "clerk_user_id" })
    .select("id, clerk_user_id, email, balance")
    .single();
  if (error) raiseDatabaseError(error);
  if (!data) {
    const result = new Error("Supabase did not return the wallet row after creation.");
    result.status = 500;
    throw result;
  }
  return data;
}

function mapTransaction(transaction) {
  return {
    id: transaction.id,
    type: transaction.type,
    amount: Number(transaction.amount),
    reference: transaction.reference,
    description: transaction.description,
    createdAt: transaction.created_at
  };
}

async function getWallet(userId, email) {
  const wallet = await ensureWallet(userId, email);
  const { data, error } = await supabaseAdmin
    .from("wallet_transactions")
    .select("id, type, amount, reference, description, created_at")
    .eq("clerk_user_id", wallet.clerk_user_id)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) raiseDatabaseError(error);
  return {
    email: wallet.email,
    balance: Number(wallet.balance),
    transactions: (data || []).map(mapTransaction)
  };
}

async function createFundingIntent(userId, email, amount) {
  const identity = validateIdentity(userId, email);
  const wallet = await ensureWallet(identity.userId, identity.email);
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 100 || !Number.isSafeInteger(Math.round(value * 100)) ||
      Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) {
    const error = new Error("Funding amount must be at least ₦100 and use no more than two decimal places.");
    error.status = 400;
    throw error;
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = Array.from({ length: 4 }, () => REFERENCE_ALPHABET[crypto.randomInt(REFERENCE_ALPHABET.length)]).join("");
    const reference = `WLT-${suffix}`;
    const { data, error } = await supabaseAdmin
      .from("wallet_transactions")
      .insert({
        wallet_id: wallet.id,
        clerk_user_id: identity.userId,
        email: identity.email,
        type: "credit",
        amount: Math.round(value * 100) / 100,
        reference,
        description: "Paystack wallet funding",
        status: "pending"
      })
      .select("reference, amount, status, created_at")
      .single();
    if (!error) {
      return {
        reference: data.reference,
        email: identity.email,
        amount: Number(data.amount),
        status: data.status,
        createdAt: data.created_at
      };
    }
    if (error.code !== "23505") raiseDatabaseError(error);
  }
  throw new Error("Could not generate a unique wallet funding reference.");
}

async function getFundingIntent(reference, userId) {
  const cleanReference = String(reference || "").trim();
  const clerkUserId = String(userId || "").trim();
  const { data, error } = await supabaseAdmin
    .from("wallet_transactions")
    .select("reference, clerk_user_id, email, amount, status, created_at")
    .eq("reference", cleanReference)
    .eq("clerk_user_id", clerkUserId)
    .eq("type", "credit")
    .maybeSingle();
  if (error) raiseDatabaseError(error);
  if (!data) return null;
  return {
    reference: data.reference,
    userId: data.clerk_user_id,
    email: data.email,
    amount: Number(data.amount),
    status: data.status,
    createdAt: data.created_at
  };
}

async function runWalletRpc(name, userId, email, amount, reference, description) {
  const identity = validateIdentity(userId, email);
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(Math.round(value * 100)) ||
      Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) {
    const error = new Error("Transaction amount must be positive and use no more than two decimal places.");
    error.status = 400;
    throw error;
  }
  const { error } = await supabaseAdmin.rpc(name, {
    p_clerk_user_id: identity.userId,
    p_email: identity.email,
    p_amount: Math.round(value * 100) / 100,
    p_reference: String(reference || "").trim(),
    p_description: String(description || "").trim().slice(0, 240)
  });
  if (error) raiseDatabaseError(error);
  return getWallet(identity.userId, identity.email);
}

async function creditWallet(userId, email, amount, reference, description) {
  return runWalletRpc("credit_wallet_once", userId, email, amount, reference, description);
}

async function debitWallet(userId, email, amount, reference, description) {
  return runWalletRpc("debit_wallet_if_sufficient", userId, email, amount, reference, description);
}

module.exports = {
  normalizeEmail,
  validateIdentity,
  getWallet,
  createFundingIntent,
  getFundingIntent,
  creditWallet,
  debitWallet
};
