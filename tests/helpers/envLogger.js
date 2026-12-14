import { getCachedLegacyBackendUrl, sanitizeUrl } from "./api/globalSettings.js";

function extractHostname(urlString) {
  if (!urlString || typeof urlString !== "string") return "";
  try {
    return new URL(urlString.trim()).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Detects whether the active configuration points to STG / UAT or PRODUCTION
 * solely from the configured frontend and backend URLs.
 *
 * @param {string} frontendUrl
 * @param {string} newBackendUrl
 * @returns {"STG / UAT" | "PRODUCTION" | "UNKNOWN"}
 */
export function detectEnvironmentName(frontendUrl, newBackendUrl) {
  const hosts = [extractHostname(frontendUrl), extractHostname(newBackendUrl)].filter(Boolean);

  if (
    hosts.some(
      (host) =>
        host.includes("stg") ||
        host.includes("uat") ||
        host.includes("preprod") ||
        host === "nuviotech.co" ||
        host.endsWith(".nuviotech.co") ||
        host === "enpointe.io" ||
        host.endsWith(".enpointe.io")
    )
  ) {
    return "STG / UAT";
  }

  if (
    hosts.some(
      (host) => host === "novocinemas.com" || host.endsWith(".novocinemas.com")
    )
  ) {
    return "PRODUCTION";
  }

  return "UNKNOWN";
}

/**
 * Resolves display-safe environment metadata from process.env and cached Global Settings.
 * Never returns or logs secrets such as mx_token, passwords, or cookies.
 */
export function getConfiguredEnvironmentDetails() {
  const frontendUrl = (process.env.FRONTEND_URL || process.env.PROD_FRONTEND_URL || "").trim();
  const newBackendUrl = (process.env.PROD_NEW_BACKEND_URL || "").trim();
  const cachedLegacyUrl = getCachedLegacyBackendUrl();

  const normalizedFrontend = frontendUrl.toLowerCase();
  const isQatar = normalizedFrontend.includes("qatar") || normalizedFrontend.includes("qa");
  const countryName = (isQatar ? "QATAR" : process.env.COUNTRY_NAME || "UNKNOWN").toUpperCase();
  const countryId = isQatar ? 1 : process.env.COUNTRY_ID || "N/A";
  const newBackendCountryId = 178;

  return {
    environment: detectEnvironmentName(frontendUrl, newBackendUrl),
    countryName,
    countryId,
    newBackendCountryId,
    frontendUrl: frontendUrl ? sanitizeUrl(frontendUrl) : "NOT CONFIGURED",
    newBackendUrl: newBackendUrl ? sanitizeUrl(newBackendUrl) : "NOT CONFIGURED",
    legacyBackendUrl: cachedLegacyUrl ? sanitizeUrl(cachedLegacyUrl) : null,
  };
}

/**
 * Formats the startup banner for terminal output.
 */
export function formatStartupEnvironmentBanner(details = getConfiguredEnvironmentDetails()) {
  const legacyDisplay = details.legacyBackendUrl
    ? `${details.legacyBackendUrl} (dynamic via /home/global-settings)`
    : "NOT RESOLVED YET (dynamic via /home/global-settings)";

  return [
    "========================================================",
    "             NOVO CINEMAS PLAYWRIGHT",
    "========================================================",
    `ACTIVE ENVIRONMENT : ${details.environment}`,
    `COUNTRY            : ${details.countryName}`,
    `COUNTRY ID         : ${details.countryId}`,
    `NEW BACKEND COUNTRY: ${details.newBackendCountryId}`,
    "",
    `FRONTEND URL       : ${details.frontendUrl} (configured)`,
    `NEW BACKEND URL    : ${details.newBackendUrl} (configured)`,
    `LEGACY BACKEND URL : ${legacyDisplay}`,
    "",
    "========================================================",
  ].join("\n");
}

/**
 * Logs the startup environment banner once per Playwright invocation / process tree.
 */
export function logStartupEnvironmentBanner() {
  if (process.env.__NOVO_ENV_BANNER_PRINTED === "1") {
    return;
  }
  process.env.__NOVO_ENV_BANNER_PRINTED = "1";
  console.log(`\n${formatStartupEnvironmentBanner()}\n`);
}

/**
 * Formats per-test environment output for terminal, Playwright UI Console, Step, and Attachment.
 *
 * @param {string|null} resolvedLegacyUrl
 */
export function formatTestEnvironmentInfo(resolvedLegacyUrl = null) {
  const details = getConfiguredEnvironmentDetails();
  const effectiveLegacy = resolvedLegacyUrl
    ? sanitizeUrl(resolvedLegacyUrl)
    : details.legacyBackendUrl;
  const legacyConsoleValue = effectiveLegacy || "NOT RESOLVED YET";
  const legacySourceNote = effectiveLegacy
    ? `${effectiveLegacy} (dynamic via /home/global-settings)`
    : "NOT RESOLVED YET (dynamic via /home/global-settings)";

  const consoleLines = [
    `[ENVIRONMENT] ${details.environment}`,
    `[FRONTEND] ${details.frontendUrl}`,
    `[NEW BACKEND] ${details.newBackendUrl}`,
    `[LEGACY BACKEND] ${legacyConsoleValue}`,
  ];

  const attachmentText = [
    `[ENVIRONMENT] ${details.environment}`,
    `[COUNTRY] ${details.countryName} | country_id=${details.countryId} | new_backend_country_id=${details.newBackendCountryId}`,
    `[FRONTEND] ${details.frontendUrl} (configured)`,
    `[NEW BACKEND] ${details.newBackendUrl} (configured)`,
    `[LEGACY BACKEND] ${legacySourceNote}`,
  ].join("\n");

  return {
    details,
    legacyConsoleValue,
    consoleLines,
    attachmentText,
  };
}
