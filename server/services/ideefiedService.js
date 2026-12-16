require("dotenv").config();
const axios = require("axios");

const client = axios.create({
  baseURL: process.env.IDEEFIED_BASE_URL || "https://ideefied.com",
  timeout: 30000,
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json"
  }
});

client.interceptors.request.use((config) => {
  if (process.env.IDEEFIED_API_KEY) {
    config.headers.Authorization = `Bearer ${process.env.IDEEFIED_API_KEY}`;
  }
  return config;
});

function normalizeResponse(data = {}) {
  const payload = data?.data ?? data;
  return {
    success: data?.success === true || data?.status === true || data?.Status === "success" || Boolean(payload),
    refId: payload?.refId || payload?.ref_id || payload?.reference || payload?.id || data?.refId || data?.reference || null,
    status: payload?.status || data?.status || data?.Status || "unknown",
    data: payload,
    message: data?.message || data?.msg || payload?.message || ""
  };
}

function errorResult(error, fallbackMessage) {
  const response = error?.response;
  const payload = response?.data;
  return {
    success: false,
    refId: payload?.data?.refId || payload?.refId || payload?.reference || null,
    status: payload?.status || payload?.Status || "failed",
    data: payload?.data ?? payload ?? null,
    message: payload?.message || payload?.msg || error?.message || fallbackMessage
  };
}

async function request(method, url, payload, fallbackMessage) {
  try {
    const response = await client.request({ method, url, ...(payload === undefined ? {} : { data: payload }) });
    return normalizeResponse(response.data);
  } catch (error) {
    return errorResult(error, fallbackMessage);
  }
}

async function getWallet() {
  try {
    const response = await client.get("/api/user/");
    const body = response.data || {};
    const data = body?.data ?? body;
    const balance = data && typeof data === "object"
      ? data.balance ?? data.walletBalance ?? data.wallet_balance ?? data.wallet?.balance
      : undefined;
    const explicitFailure = body?.success === false || body?.status === false || body?.Status === "error";
    return {
      success: !explicitFailure && balance !== undefined && balance !== null && balance !== "" && Number.isFinite(Number(balance)),
      refId: null,
      status: body?.status || body?.Status || "unknown",
      data,
      message: body?.message || body?.msg || ""
    };
  } catch (error) {
    return errorResult(error, "Could not load Ideefied wallet.");
  }
}

async function searchNin(formData) {
  const payload = {
    lookupMethod: formData.lookupMethod,
    lookupValue: formData.lookupValue,
    slipType: formData.slipType
  };
  return request("post", "/api/verification-services/nin-kyc", payload, "Could not submit NIN search.");
}

async function submitNinPersonalisation(formData) {
  return request("post", "/api/verification-services/nin-personalisation", formData, "Could not submit NIN personalisation.");
}

async function checkNinPersonalisationStatus(refId) {
  return request("post", "/api/verification-services/status/nin-personalisation", { refId }, "Could not check NIN personalisation status.");
}

async function submitNinValidation(formData) {
  return request("post", "/api/verification-services/nin-validation", formData, "Could not submit NIN validation.");
}

async function checkNinValidationStatus(refId) {
  return request("post", "/api/verification-services/status/nin-validation", { refId }, "Could not check NIN validation status.");
}

async function submitIpeClearance(formData) {
  return request("post", "/api/verification-services/ipe-clearance", formData, "Could not submit IPE clearance.");
}

async function checkIpeClearanceStatus(refId) {
  return request("post", "/api/verification-services/status/ipe-clearance", { refId }, "Could not check IPE clearance status.");
}

async function submitCacRegistration(formData) {
  return request("post", "/api/verification-services/cac-registration", formData, "Could not submit CAC registration.");
}

async function checkCacRegistrationStatus(refId) {
  return request("post", "/api/verification-services/status/cac-registration", { refId }, "Could not check CAC registration status.");
}

module.exports = {
  client,
  getWallet,
  searchNin,
  submitNinPersonalisation,
  checkNinPersonalisationStatus,
  submitNinValidation,
  checkNinValidationStatus,
  submitIpeClearance,
  checkIpeClearanceStatus,
  submitCacRegistration,
  checkCacRegistrationStatus
};
