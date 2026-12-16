const SERVICES = Object.freeze({
  "nin-search-slip": {
    id: "nin-search-slip",
    name: "NIN Search / Slip",
    category: "NIN Services",
    price: 400,
    allowQuantity: false,
    formType: "ninSearchSlip",
    fulfillmentMode: "instant_api",
    ideefiedEndpoint: "/api/verification-services/nin-kyc"
  },
  "nin-personalisation": {
    id: "nin-personalisation",
    name: "NIN Personalisation",
    category: "NIN Services",
    price: 1200,
    allowQuantity: false,
    formType: "tracking",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/nin-personalisation",
    ideefiedStatusEndpoint: "/api/verification-services/status/nin-personalisation"
  },
  "nin-delinking": {
    id: "nin-delinking",
    name: "NIN Delinking",
    category: "NIN Services",
    price: 9000,
    allowQuantity: false,
    formType: "ninDelinking",
    fulfillmentMode: "manual"
  },
  "ipe-clearance-enrollment": {
    id: "ipe-clearance-enrollment",
    name: "IPE Clearance (Enrollment)",
    category: "Clearance & Validation",
    price: 2200,
    allowQuantity: false,
    formType: "ipe",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/ipe-clearance",
    ideefiedStatusEndpoint: "/api/verification-services/status/ipe-clearance",
    options: ["Inprocessing error", "Still being processed", "New enrollment for old tracking ID"]
  },
  "ipe-clearance-modification": {
    id: "ipe-clearance-modification",
    name: "IPE Clearance (Modification)",
    category: "Clearance & Validation",
    price: 2500,
    allowQuantity: false,
    formType: "tracking",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/ipe-clearance",
    ideefiedStatusEndpoint: "/api/verification-services/status/ipe-clearance"
  },
  "nin-validation-no-record-photo": {
    id: "nin-validation-no-record-photo",
    name: "NIN Validation (No Record / Photo Error)",
    category: "Clearance & Validation",
    price: 2200,
    allowQuantity: false,
    formType: "ninLookup",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/nin-validation",
    ideefiedStatusEndpoint: "/api/verification-services/status/nin-validation",
    options: ["No Record Found", "Photo Error"]
  },
  "nin-validation-vnin": {
    id: "nin-validation-vnin",
    name: "NIN Validation (vNIN)",
    category: "Clearance & Validation",
    price: 2500,
    allowQuantity: false,
    formType: "ninLookup",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/nin-validation",
    ideefiedStatusEndpoint: "/api/verification-services/status/nin-validation"
  },
  "nin-validation-modification": {
    id: "nin-validation-modification",
    name: "NIN Validation (Modification)",
    category: "Clearance & Validation",
    price: 4000,
    allowQuantity: false,
    formType: "ninLookup",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/nin-validation",
    ideefiedStatusEndpoint: "/api/verification-services/status/nin-validation",
    modifiedFieldOptions: ["Name", "Date of Birth", "Address", "Phone Number"]
  },
  "cac-name-reservation": {
    id: "cac-name-reservation",
    name: "CAC Name Reservation",
    category: "Business & Tax",
    price: 5000,
    allowQuantity: false,
    formType: "cacName",
    fulfillmentMode: "manual"
  },
  "cac-business-registration": {
    id: "cac-business-registration",
    name: "CAC Business Name Registration",
    category: "Business & Tax",
    price: 45000,
    allowQuantity: false,
    formType: "cacBusiness",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/cac-registration",
    ideefiedStatusEndpoint: "/api/verification-services/status/cac-registration"
  },
  "cac-company-registration": {
    id: "cac-company-registration",
    name: "CAC Company Registration",
    category: "Business & Tax",
    price: 85000,
    allowQuantity: false,
    formType: "cacCompany",
    fulfillmentMode: "async_api",
    ideefiedEndpoint: "/api/verification-services/cac-registration",
    ideefiedStatusEndpoint: "/api/verification-services/status/cac-registration"
  },
  "tin-retrieval": {
    id: "tin-retrieval",
    name: "TIN / TaxID Retrieval",
    category: "Business & Tax",
    price: 3000,
    allowQuantity: false,
    formType: "taxRetrieval",
    fulfillmentMode: "manual"
  },
  "tin-registration": {
    id: "tin-registration",
    name: "TIN Registration (JTB / FIRS)",
    category: "Business & Tax",
    price: 7500,
    allowQuantity: false,
    formType: "taxRegistration",
    fulfillmentMode: "manual"
  },
  "tax-certificate": {
    id: "tax-certificate",
    name: "TaxID Certificate",
    category: "Business & Tax",
    price: 7000,
    allowQuantity: false,
    formType: "taxCertificate",
    fulfillmentMode: "manual"
  },
  "waec-pin": {
    id: "waec-pin",
    name: "WAEC Result Checker PIN",
    category: "Education",
    price: 6000,
    allowQuantity: true,
    formType: "examPin",
    fulfillmentMode: "manual"
  },
  "neco-pin": {
    id: "neco-pin",
    name: "NECO Result Checker PIN",
    category: "Education",
    price: 1200,
    allowQuantity: true,
    formType: "examPin",
    fulfillmentMode: "manual"
  },
  "nabteb-pin": {
    id: "nabteb-pin",
    name: "NABTEB Result Checker PIN",
    category: "Education",
    price: 1800,
    allowQuantity: true,
    formType: "examPin",
    fulfillmentMode: "manual"
  },
  "nbais-pin": {
    id: "nbais-pin",
    name: "NBAIS Result Checker PIN",
    category: "Education",
    price: 6000,
    allowQuantity: true,
    formType: "examPin",
    fulfillmentMode: "manual"
  },
  "past-exam-pdfs": {
    id: "past-exam-pdfs",
    name: "Past Exam PDFs",
    category: "Education",
    price: 1000,
    allowQuantity: false,
    formType: "examPdf",
    fulfillmentMode: "digital"
  }
});

const FORM_FIELDS = Object.freeze({
  ninSearchSlip: ["lookupMethod", "lookupValue", "slipType"],
  tracking: ["trackingId"],
  ninDelinking: ["nin", "phoneToDelink"],
  ipe: ["trackingId", "issueType"],
  ninLookup: ["nin", "issueType", "modifiedField"],
  cacName: ["proposedName1", "proposedName2", "businessCategory", "applicantName", "email"],
  cacBusiness: ["approvedBusinessName", "natureOfBusiness", "proprietorName", "nin", "phone", "email"],
  cacCompany: ["approvedCompanyName", "directorName", "nin", "phone", "email"],
  taxRetrieval: ["identifier", "taxpayerType"],
  taxRegistration: ["fullNameOrBusiness", "identifier", "email", "phone"],
  taxCertificate: ["tinNumber", "fullNameOrBusiness", "email"],
  examPin: ["quantity", "deliveryContact"],
  examPdf: ["examBoard", "subject", "deliveryContact"]
});

const SERVICE_LIST = Object.freeze(Object.values(SERVICES));

function getService(serviceId) {
  return SERVICES[serviceId] || null;
}

function getAllServices() {
  return SERVICE_LIST;
}

function getPricingMode(serviceId, pricingMode, allowQuantity) {
  const service = getService(serviceId);
  if (allowQuantity === false || service?.allowQuantity === false || pricingMode === "fixed") return "fixed";
  if (["quantity", "pages", "area", "batch"].includes(pricingMode)) return pricingMode;
  return "quantity";
}

function calculateOrderTotal(service, formData = {}) {
  const quantity = service.allowQuantity ? Number(formData.quantity) : 1;
  const unitPrice = Number(service.price);
  return Number.isFinite(quantity) && quantity > 0 ? unitPrice * quantity : 0;
}

function normalizeDetails(service, formData = {}) {
  const details = {};
  for (const field of FORM_FIELDS[service.formType] || []) {
    details[field] = String(formData[field] ?? "").trim();
  }
  return details;
}

function validateOrder(service, formData = {}) {
  const errors = {};
  const details = normalizeDetails(service, formData);
  const required = (field, message) => {
    if (!details[field]) errors[field] = message;
  };
  const email = (field) => {
    if (details[field] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details[field])) errors[field] = "Enter a valid email address.";
  };
  const phone = (field) => {
    if (details[field] && !/^\d{10,15}$/.test(details[field].replace(/\D/g, ""))) errors[field] = "Enter a valid phone number.";
  };
  const nin = (field = "nin") => {
    if (details[field] && !/^\d{11}$/.test(details[field].replace(/\s/g, ""))) errors[field] = "Enter an 11-digit NIN.";
  };

  switch (service.formType) {
    case "ninSearchSlip":
      if (!["nin", "phone"].includes(details.lookupMethod)) errors.lookupMethod = "Choose NIN or Phone lookup.";
      if (details.lookupMethod === "nin" && !/^\d{11}$/.test(details.lookupValue.replace(/\s/g, ""))) errors.lookupValue = "Enter an 11-digit NIN.";
      if (details.lookupMethod === "phone" && !/^\d{11}$/.test(details.lookupValue.replace(/\D/g, ""))) errors.lookupValue = "Enter an 11-digit phone number.";
      required("slipType", "Choose a slip type.");
      break;
    case "ninDelinking":
      required("nin", "Enter an 11-digit NIN.");
      nin("nin");
      required("phoneToDelink", "Enter a valid phone number.");
      phone("phoneToDelink");
      break;
    case "tracking":
      required("trackingId", "Enter the tracking ID.");
      break;
    case "ipe":
      required("trackingId", "Enter the tracking ID.");
      required("issueType", "Choose the IPE issue type.");
      break;
    case "ninLookup":
      required("nin", "Enter an 11-digit NIN.");
      nin("nin");
      if (service.options?.length) {
        required("issueType", "Choose an issue type.");
        if (details.issueType && !service.options.includes(details.issueType)) errors.issueType = "Choose a valid issue type.";
      }
      if (service.modifiedFieldOptions?.length) {
        required("modifiedField", "Choose a modified field.");
        if (details.modifiedField && !service.modifiedFieldOptions.includes(details.modifiedField)) errors.modifiedField = "Choose a valid modified field.";
      }
      break;
    case "cacName":
      ["proposedName1", "proposedName2", "businessCategory", "applicantName", "email"].forEach((field) => required(field, `Enter ${field}.`));
      email("email");
      break;
    case "cacBusiness":
      ["approvedBusinessName", "natureOfBusiness", "proprietorName", "nin", "phone", "email"].forEach((field) => required(field, `Enter ${field}.`));
      nin("nin");
      phone("phone");
      email("email");
      break;
    case "cacCompany":
      ["approvedCompanyName", "directorName", "nin", "phone", "email"].forEach((field) => required(field, `Enter ${field}.`));
      nin("nin");
      phone("phone");
      email("email");
      break;
    case "taxRetrieval":
      required("identifier", "Enter your NIN or CAC RC number.");
      required("taxpayerType", "Choose a taxpayer type.");
      break;
    case "taxRegistration":
      ["fullNameOrBusiness", "identifier", "email", "phone"].forEach((field) => required(field, `Enter ${field}.`));
      email("email");
      phone("phone");
      break;
    case "taxCertificate":
      ["tinNumber", "fullNameOrBusiness", "email"].forEach((field) => required(field, `Enter ${field}.`));
      email("email");
      break;
    case "examPin": {
      const quantity = Number(details.quantity);
      if (service.allowQuantity && (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000)) errors.quantity = "Quantity must be between 1 and 1,000.";
      required("deliveryContact", "Enter an email address or WhatsApp number.");
      break;
    }
    case "examPdf":
      required("examBoard", "Choose an exam board.");
      required("subject", "Enter a subject.");
      required("deliveryContact", "Enter an email address or WhatsApp number.");
      break;
    default:
      errors.serviceId = "Unsupported service.";
  }

  return { valid: Object.keys(errors).length === 0, errors, details };
}

module.exports = {
  SERVICES,
  SERVICE_LIST,
  FORM_FIELDS,
  getService,
  getAllServices,
  getPricingMode,
  calculateOrderTotal,
  normalizeDetails,
  validateOrder
};
