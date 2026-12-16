const express = require("express");
const axios = require("axios");
const { requireClerkCustomer } = require("../middleware/clerkCustomer");
const {
  getService,
  getPricingMode,
  calculateOrderTotal,
  normalizeDetails,
  validateOrder
} = require("../config/services");
const orderStore = require("../storage/orderStore");
const walletStore = require("../storage/walletStore");
const ideefied = require("../services/ideefiedService");

const router = express.Router();
const PAYSTACK_BASE_URL = "https://api.paystack.co";

router.use(requireClerkCustomer);

function paystackHeaders() {
  return {
    Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
    "Content-Type": "application/json"
  };
}

function normalizeStatus(status) {
  const value = String(status || "").trim().toLowerCase();
  if (["pending", "received", "queued"].includes(value)) return "Received";
  if (["processing", "in progress", "in_progress", "started"].includes(value)) return "In Progress";
  if (["completed", "complete", "success", "successful", "done"].includes(value)) return "Completed";
  if (["failed", "failure", "cancelled", "canceled", "closed"].includes(value)) return "Failed";
  return status ? "In Progress" : "Received";
}

function isTerminal(status) {
  return ["Completed", "Failed"].includes(status);
}

function findNestedResult(payload) {
  if (!payload || typeof payload !== "object") return null;
  if (payload.data && typeof payload.data === "object") return payload.data;
  return payload;
}

function publicOrder(order) {
  if (!order) return null;
  const publicKeys = [
    "trackingCode", "serviceId", "serviceName", "category", "pricingMode", "quantity", "unitPrice",
    "total", "status", "paymentMethod", "paymentStatus", "fulfillmentMode",
    "createdAt", "paidAt", "ideefiedStatus", "lastCheckedAt", "fulfillmentMessage"
  ];
  return Object.fromEntries(publicKeys.filter((key) => order[key] !== undefined).map((key) => [key, order[key]]));
}

async function submitIdeefiedJob(order) {
  const details = order.fulfillmentDetails || order.serviceDetails || {};
  switch (order.serviceId) {
    case "nin-search-slip":
      return ideefied.searchNin(details);
    case "nin-personalisation":
      return ideefied.submitNinPersonalisation(details);
    case "ipe-clearance-enrollment":
    case "ipe-clearance-modification":
      return ideefied.submitIpeClearance(details);
    case "nin-validation-no-record-photo":
    case "nin-validation-vnin":
    case "nin-validation-modification":
      return ideefied.submitNinValidation(details);
    case "cac-business-registration":
    case "cac-company-registration":
      return ideefied.submitCacRegistration(details);
    default:
      return {
        success: false,
        refId: null,
        status: "manual",
        data: null,
        message: "No Ideefied handler configured for this service."
      };
  }
}

async function pollIdeefiedJob(order) {
  if (!order.ideefiedRefId) return { order, result: null };
  switch (order.serviceId) {
    case "nin-personalisation":
      return { order, result: await ideefied.checkNinPersonalisationStatus(order.ideefiedRefId) };
    case "ipe-clearance-enrollment":
    case "ipe-clearance-modification":
      return { order, result: await ideefied.checkIpeClearanceStatus(order.ideefiedRefId) };
    case "nin-validation-no-record-photo":
    case "nin-validation-vnin":
    case "nin-validation-modification":
      return { order, result: await ideefied.checkNinValidationStatus(order.ideefiedRefId) };
    case "cac-business-registration":
    case "cac-company-registration":
      return { order, result: await ideefied.checkCacRegistrationStatus(order.ideefiedRefId) };
    default:
      return { order, result: null };
  }
}

router.get("/", async (req, res, next) => {
  try {
    const orders = await orderStore.listOrders(req.customer.userId);
    return res.json({ orders: orders.map(publicOrder) });
  } catch (error) {
    return next(error);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const body = req.body || {};
    const serviceId = String(body.serviceId || "").trim().toLowerCase();
    const serviceName = String(body.serviceName || "").trim();
    const quantity = Number(body.quantity);
    const unitPrice = Number(body.unitPrice);
    const total = Number(body.estimatedTotal);
    const catalogService = getService(serviceId);
    const allowQuantity = catalogService ? catalogService.allowQuantity : body.allowQuantity !== false && body.pricingMode !== "fixed";
    if (!/^[a-z0-9-]{2,80}$/.test(serviceId) || serviceName.length < 2 || serviceName.length > 120) {
      return res.status(400).json({ message: "A valid service is required." });
    }
    if ((allowQuantity && (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000 ||
        !Number.isFinite(total) || total < 0 || total > 100000000)) ||
        !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100000000) {
      return res.status(400).json({ message: "Order quantity and estimate are invalid." });
    }
    const customerName = String(body.customerName || "").trim();
    const customerPhone = String(body.customerPhone || "").replace(/\D/g, "");
    if (customerName.length < 2 || customerName.length > 100 || !/^\d{10,15}$/.test(customerPhone)) {
      return res.status(400).json({ message: "Enter a valid customer name and phone number." });
    }
    const service = {
      id: serviceId,
      name: serviceName,
      category: String(body.category || "").trim().slice(0, 120),
      allowQuantity,
      pricingMode: getPricingMode(serviceId, String(body.pricingMode || ""), allowQuantity),
      fulfillmentMode: "manual"
    };
    const details = body.serviceDetails && typeof body.serviceDetails === "object" && !Array.isArray(body.serviceDetails)
      ? body.serviceDetails
      : {};
    const order = await orderStore.createOrder({
      userId: req.customer.userId,
      customerEmail: req.customer.email,
      customerName,
      customerPhone,
      service,
      details,
      fulfillmentDetails: {},
      quantity: allowQuantity ? quantity : 1,
      unitPrice,
      total: Math.round((allowQuantity ? total : unitPrice) * 100) / 100,
      paymentMethod: "request",
      status: "Received"
    });
    return res.status(201).json({ order: publicOrder(order) });
  } catch (error) {
    return next(error);
  }
});

router.post("/initialize", async (req, res, next) => {
  try {
    const { serviceId, formData, quantity } = req.body || {};
    const paymentMethod = String(req.body?.paymentMethod || "paystack");
    if (!["paystack", "wallet"].includes(paymentMethod)) {
      return res.status(400).json({ message: "Choose Paystack or wallet payment." });
    }
    if (paymentMethod === "paystack" && !process.env.PAYSTACK_PUBLIC_KEY) {
      return res.status(503).json({ message: "Paystack public key is not configured on the server." });
    }
    const service = getService(serviceId);
    if (!service) return res.status(400).json({ message: "Unknown serviceId." });

    const rawFormData = formData && typeof formData === "object" ? formData : {};
    const details = normalizeDetails(service, rawFormData);
    const resolvedQuantity = service.allowQuantity ? Number(quantity ?? rawFormData.quantity) : 1;
    const validation = validateOrder(service, { ...details, quantity: resolvedQuantity });
    if (!validation.valid) {
      return res.status(400).json({ message: "Invalid form data.", errors: validation.errors });
    }

    if (service.allowQuantity && !Number.isInteger(resolvedQuantity)) {
      return res.status(400).json({ message: "Quantity must be an integer." });
    }

    const amountNaira = calculateOrderTotal(service, { ...details, quantity: resolvedQuantity });
    const amountKobo = Math.round(amountNaira * 100);
    if (!amountKobo || amountKobo < 1) return res.status(400).json({ message: "Calculated order amount is invalid." });

    const order = await orderStore.createOrder({
      userId: req.customer.userId,
      service: { ...service, pricingMode: getPricingMode(service.id, service.pricingMode, service.allowQuantity) },
      details,
      quantity: resolvedQuantity,
      unitPrice: service.price,
      total: amountNaira,
      customerEmail: req.customer.email,
      customerName: req.body?.customerName,
      customerPhone: req.body?.customerPhone,
      paymentMethod
    });

    return res.status(201).json({
      trackingCode: order.trackingCode,
      amount: amountKobo,
      amountNaira,
      paymentMethod,
      paystackPublicKey: process.env.PAYSTACK_PUBLIC_KEY || ""
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/verify", async (req, res, next) => {
  try {
    const { paystackRef, trackingCode } = req.body || {};
    if (!paystackRef) return res.status(400).json({ message: "paystackRef is required." });

    let order = trackingCode
      ? await orderStore.findByTrackingCode(String(trackingCode).trim().toUpperCase(), req.customer.userId)
      : await orderStore.findByPaystackRef(String(paystackRef), req.customer.userId);
    if (!order) return res.status(404).json({ message: "Order was not found." });

    if (!order.paystackRef) {
      order = await orderStore.updateOrder(
        order.trackingCode,
        { paystackRef: String(paystackRef) },
        req.customer.userId
      );
    }
    if (order.paymentStatus === "paid") return res.json({ order: publicOrder(order) });
    if (order.paymentStatus === "wallet_processing") {
      return res.status(409).json({ message: "Wallet payment is currently being processed." });
    }
    if (order.paymentMethod === "wallet") {
      return res.status(409).json({ message: "This order is reserved for wallet payment." });
    }
    if (!process.env.PAYSTACK_SECRET_KEY) {
      return res.status(503).json({ message: "Paystack verification is not configured." });
    }

    let payment;
    try {
      payment = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(String(paystackRef))}`,
        { headers: paystackHeaders(), timeout: 30000 }
      );
    } catch (error) {
      const verificationError = new Error(error.response?.data?.message || "Paystack verification is temporarily unavailable.");
      verificationError.status = 502;
      throw verificationError;
    }
    const transaction = payment.data?.data;
    const expectedKobo = Math.round(Number(order.total) * 100);
    if (!transaction || transaction.status !== "success" ||
        transaction.reference !== String(paystackRef) ||
        String(transaction.currency || "").toUpperCase() !== "NGN" ||
        String(transaction.customer?.email || "").trim().toLowerCase() !== req.customer.email) {
      await orderStore.updateOrder(
        order.trackingCode,
        { paymentStatus: "failed", paystackRef: String(paystackRef) },
        req.customer.userId
      );
      return res.status(400).json({ message: "Payment was not successful.", order: publicOrder({ ...order, paymentStatus: "failed" }) });
    }
    if (Number(transaction.amount) !== expectedKobo) {
      await orderStore.updateOrder(
        order.trackingCode,
        { paymentStatus: "amount_mismatch", paystackRef: String(paystackRef) },
        req.customer.userId
      );
      return res.status(400).json({ message: "Payment amount does not match the order total." });
    }

    const service = getService(order.serviceId);
    let patch = { paymentStatus: "paid", paystackRef: String(paystackRef), status: "Received", paidAt: new Date().toISOString() };
    if (service && service.fulfillmentMode === "instant_api") {
      const submission = await submitIdeefiedJob(order);
      patch = {
        ...patch,
        ideefiedRefId: submission.refId || null,
        resultData: submission.success ? findNestedResult(submission.data) : null,
        ideefiedStatus: submission.status || "unknown",
        status: submission.success ? "Completed" : "Failed",
        fulfillmentMessage: submission.message || ""
      };
    } else if (service && service.fulfillmentMode === "async_api") {
      const submission = await submitIdeefiedJob(order);
      patch = {
        ...patch,
        ideefiedRefId: submission.refId || null,
        ideefiedStatus: submission.status || "unknown",
        status: submission.success ? "Received" : "Failed",
        fulfillmentMessage: submission.message || ""
      };
    }

    const updated = await orderStore.markOrderPaid(order.trackingCode, patch, req.customer.userId);
    return res.json({ order: publicOrder(updated?.order || updated) });
  } catch (error) {
    return next(error);
  }
});

router.post("/pay-with-wallet", async (req, res, next) => {
  const trackingCode = String(req.body?.trackingCode || "").trim().toUpperCase();
  try {
    if (!/^STH-[A-Z0-9]{4}$/.test(trackingCode)) {
      return res.status(400).json({ message: "A valid tracking code is required." });
    }
    let order = await orderStore.findByTrackingCode(trackingCode, req.customer.userId);
    if (!order) return res.status(404).json({ message: "Order was not found in your account." });
    if (order.paymentStatus === "paid") {
      if (order.paymentMethod !== "wallet") {
        return res.status(409).json({ message: "This order has already been paid using another method." });
      }
      return res.json({
        order: publicOrder(order),
        wallet: await walletStore.getWallet(req.customer.userId, req.customer.email)
      });
    }

    const claim = await orderStore.claimWalletPayment(trackingCode, req.customer.userId);
    if (!claim || !claim.canProcess) {
      return res.status(409).json({ message: "This order is already paid or being processed." });
    }
    order = claim.order;
    const wallet = await walletStore.debitWallet(
      req.customer.userId,
      req.customer.email,
      Number(order.total),
      `ORDER:${trackingCode}`,
      `Payment for ${order.serviceName}`
    );

    const paid = await orderStore.markOrderPaid(trackingCode, {
      paymentMethod: "wallet",
      status: "Received",
      paidAt: new Date().toISOString()
    }, req.customer.userId);
    if (!paid) throw new Error("Order disappeared while processing wallet payment.");
    order = paid.order;
    if (!paid.alreadyPaid) {
      const service = getService(order.serviceId);
      if (service?.fulfillmentMode === "instant_api") {
        const submission = await submitIdeefiedJob(order);
        order = await orderStore.updateOrder(trackingCode, {
          ideefiedRefId: submission.refId || null,
          resultData: submission.success ? findNestedResult(submission.data) : null,
          ideefiedStatus: submission.status || "unknown",
          status: submission.success ? "Completed" : "Failed",
          fulfillmentMessage: submission.message || ""
        }, req.customer.userId);
      } else if (service?.fulfillmentMode === "async_api") {
        const submission = await submitIdeefiedJob(order);
        order = await orderStore.updateOrder(trackingCode, {
          ideefiedRefId: submission.refId || null,
          ideefiedStatus: submission.status || "unknown",
          status: submission.success ? "Received" : "Failed",
          fulfillmentMessage: submission.message || ""
        }, req.customer.userId);
      }
    }
    return res.json({ order: publicOrder(order), wallet });
  } catch (error) {
    if (error.status === 409 && /insufficient/i.test(error.message)) {
      await orderStore.updateOrder(trackingCode, {
        paymentStatus: "pending",
        paymentMethod: "wallet",
        walletClaimedAt: null
      }, req.customer.userId);
      return res.status(409).json({
        message: "Insufficient wallet balance.",
        balance: (await walletStore.getWallet(req.customer.userId, req.customer.email)).balance
      });
    }
    return next(error);
  }
});

router.get("/:trackingCode", async (req, res, next) => {
  try {
    const trackingCode = String(req.params.trackingCode || "").trim().toUpperCase();
    const order = await orderStore.findByTrackingCode(trackingCode, req.customer.userId);
    if (!order) return res.status(404).json({ message: "Order was not found." });

    if (order.ideefiedRefId && !isTerminal(order.status)) {
      const { result } = await pollIdeefiedJob(order);
      if (result) {
        const resultData = findNestedResult(result.data) || order.resultData;
        const nextStatus = result.success ? normalizeStatus(result.status) : (order.status === "Received" ? "Received" : order.status);
        const updated = await orderStore.updateOrder(trackingCode, {
          ideefiedStatus: result.status || order.ideefiedStatus || "unknown",
          status: nextStatus,
          resultData,
          fulfillmentMessage: result.message || order.fulfillmentMessage || "",
          lastCheckedAt: new Date().toISOString()
        }, req.customer.userId);
        return res.json({ order: publicOrder(updated) });
      }
    }
    return res.json({ order: publicOrder(order) });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
