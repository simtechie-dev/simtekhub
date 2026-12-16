const crypto = require("crypto");
const express = require("express");
const axios = require("axios");
const { requireClerkCustomer, requireClerkAdmin } = require("../middleware/clerkCustomer");
const walletStore = require("../storage/walletStore");
const ideefiedService = require("../services/ideefiedService");

const router = express.Router();
const PAYSTACK_BASE_URL = "https://api.paystack.co";

router.use(requireClerkCustomer);

function isAdminTokenValid(token) {
  const expected = String(process.env.ADMIN_API_TOKEN || "");
  const provided = String(token || "");
  if (!expected || !provided) return false;
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length && crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}

function getErrorMessage(error, fallback) {
  return error?.response?.data?.message || fallback;
}

router.get("/balance", async (req, res, next) => {
  try {
    const wallet = await walletStore.getWallet(req.customer.userId, req.customer.email);
    return res.json(wallet);
  } catch (error) {
    return next(error);
  }
});

router.post("/fund/initialize", async (req, res, next) => {
  try {
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount < 100) {
      return res.status(400).json({ message: "The minimum wallet funding amount is ₦100." });
    }
    const funding = await walletStore.createFundingIntent(req.customer.userId, req.customer.email, amount);
    return res.status(201).json({
      reference: funding.reference,
      amount: funding.amount,
      amountKobo: Math.round(funding.amount * 100),
      paystackPublicKey: process.env.PAYSTACK_PUBLIC_KEY || ""
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/fund/verify", async (req, res, next) => {
  try {
    const paystackRef = String(req.body?.paystackRef || "").trim();
    if (!/^WLT-[A-Z0-9]{4}$/.test(paystackRef)) {
      return res.status(400).json({ message: "A valid wallet funding reference is required." });
    }
    const funding = await walletStore.getFundingIntent(paystackRef, req.customer.userId);
    if (!funding) return res.status(404).json({ message: "Wallet funding reference was not found." });

    if (funding.status !== "completed") {
      if (!process.env.PAYSTACK_SECRET_KEY) {
        return res.status(503).json({ message: "Paystack verification is not configured." });
      }
      let response;
      try {
        response = await axios.get(
          `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(paystackRef)}`,
          { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` }, timeout: 30000 }
        );
      } catch (error) {
        const verificationError = new Error(getErrorMessage(error, "Paystack verification is temporarily unavailable."));
        verificationError.status = 502;
        throw verificationError;
      }
      const transaction = response.data?.data;
      const expectedKobo = Math.round(funding.amount * 100);
      const paidEmail = String(transaction?.customer?.email || "").trim().toLowerCase();
      if (!response.data?.status || transaction?.status !== "success" ||
          transaction?.reference !== paystackRef || Number(transaction?.amount) !== expectedKobo ||
          String(transaction?.currency || "").toUpperCase() !== "NGN" || paidEmail !== funding.email) {
        return res.status(400).json({ message: "Payment could not be verified for this wallet and amount." });
      }
      await walletStore.creditWallet(
        req.customer.userId,
        req.customer.email,
        funding.amount,
        paystackRef,
        "Paystack wallet funding"
      );
    }

    const wallet = await walletStore.getWallet(req.customer.userId, req.customer.email);
    return res.json({ wallet });
  } catch (error) {
    return next(error);
  }
});

router.get("/ideefied-balance", requireClerkAdmin, async (req, res, next) => {
  try {
    if (!isAdminTokenValid(req.get("x-admin-api-token"))) {
      const status = process.env.ADMIN_API_TOKEN ? 401 : 503;
      return res.status(status).json({
        message: status === 401 ? "Admin authorization is required." : "Admin API authorization is not configured."
      });
    }
    const result = await ideefiedService.getWallet();
    const raw = result.data ?? null;
    const balanceValue = raw && typeof raw === "object"
      ? raw.balance ?? raw.walletBalance ?? raw.wallet_balance ?? raw.wallet?.balance ?? null
      : null;
    const balance = balanceValue !== null && balanceValue !== undefined && balanceValue !== "" && Number.isFinite(Number(balanceValue))
      ? Number(balanceValue)
      : null;
    if (!result.success || balance === null) {
      return res.status(502).json({ success: false, balance: null, raw, message: result.message || "Ideefied wallet balance was unavailable." });
    }
    return res.json({ success: true, balance, raw });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
