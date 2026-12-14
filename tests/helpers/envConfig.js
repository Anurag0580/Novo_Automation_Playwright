import dotenv from "dotenv";
import { logStartupEnvironmentBanner } from "./envLogger.js";

dotenv.config();

const rawFrontendUrl = (process.env.FRONTEND_URL || process.env.PROD_FRONTEND_URL || "").trim();
const BASE_URL = rawFrontendUrl.replace(/\/+$/, "");
const PROD_FRONTEND_URL = BASE_URL;
const REAL_DOMAIN_URL = process.env.REAL_DOMAIN_URL;
const NEW_BACKEND_URL = (process.env.PROD_NEW_BACKEND_URL || "").trim().replace(/\/+$/, "");
const LEGACY_BACKEND_URL = (process.env.PROD_LEGACY_BACKEND_URL || "").trim().replace(/\/+$/, "");
const BACKEND_URL = (process.env.PROD_BACKEND_URL || "").trim().replace(/\/+$/, "");

if (!BASE_URL) {
  throw new Error("❌ Missing FRONTEND_URL (or PROD_FRONTEND_URL) in .env");
}

if (!NEW_BACKEND_URL) {
  throw new Error("❌ Missing PROD_NEW_BACKEND_URL in .env");
}

if (!REAL_DOMAIN_URL) {
  throw new Error("❌ Missing REAL_DOMAIN_URL in .env");
}

if (!process.env.mx_token) {
  throw new Error("❌ Missing required mx_token in environment variables (.env)");
}

let COUNTRY_ID = 1;
const NEW_BACKEND_COUNTRY_ID = 178;
let COUNTRY_NAME = process.env.COUNTRY_NAME || "QATAR";
const COUNTRY_CODE = process.env.COUNTRY_CODE || "QA";
let CURRENCY = process.env.CURRENCY || "QAR";
let FEATURES = {
  games: true,
  directFnb: true,
};

if (BASE_URL.includes("qatar") || BASE_URL.includes("qa")) {
  COUNTRY_ID = 1;
  COUNTRY_NAME = "QATAR";
  CURRENCY = "QAR";
} else {
  throw new Error("❌ Unable to detect country from BASE_URL");
}

logStartupEnvironmentBanner();

export {
  BASE_URL,
  PROD_FRONTEND_URL,
  REAL_DOMAIN_URL,
  NEW_BACKEND_URL,
  LEGACY_BACKEND_URL,
  BACKEND_URL,
  COUNTRY_ID,
  NEW_BACKEND_COUNTRY_ID,
  COUNTRY_NAME,
  COUNTRY_CODE,
  CURRENCY,
  FEATURES,
};

export {
  getGlobalSettings,
  getLegacyBackendUrl,
  getCachedLegacyBackendUrl,
  getGlobalCountryConfig,
  clearGlobalSettingsCache,
  sanitizeUrl,
  isTrustedLegacyBackendUrl,
  validateGlobalSettingsData,
} from "./api/globalSettings.js";

export {
  buildNewBackendUrl,
  newBackendRequest,
  newBackendGet,
  newBackendPost,
} from "./api/newBackendRequest.js";

export {
  buildLegacyBackendUrl,
  legacyBackendRequest,
  legacyBackendGet,
  legacyBackendPost,
} from "./api/legacyBackendRequest.js";

export {
  detectEnvironmentName,
  getConfiguredEnvironmentDetails,
  formatStartupEnvironmentBanner,
  logStartupEnvironmentBanner,
  formatTestEnvironmentInfo,
} from "./envLogger.js";

