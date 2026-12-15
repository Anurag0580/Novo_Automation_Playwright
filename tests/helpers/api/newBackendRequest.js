import dotenv from "dotenv";
import { sanitizeUrl } from "./globalSettings.js";
import { prepareRequestBodyAndHeaders } from "./requestUtils.js";
import { trackAndLogVerificationApi } from "../apiTracker.js";

dotenv.config();

/**
 * Builds a full, safe URL for the New Backend with authoritative mx_token.
 *
 * Rules:
 * 1. Requires HTTPS.
 * 2. Uses process.env.mx_token as authoritative; incoming query parameters cannot override it.
 * 3. Prevents duplicate mx_token parameters.
 * 4. Preserves all other query parameters.
 * 5. Rejects absolute endpoint URLs pointing outside the configured New Backend origin and path.
 * 6. Ensures final URL remains strictly within configured origin and base path.
 *
 * @param {string} endpoint - Path, partial URL, or same-origin absolute URL
 * @param {Object} [queryParams={}] - Additional query parameters
 * @returns {URL} Safe URL object with authoritative mx_token
 */
export function buildNewBackendUrl(endpoint, queryParams = {}) {
  const token = process.env.mx_token;
  if (!token || typeof token !== "string" || !token.trim()) {
    throw new Error("❌ Missing required mx_token in environment variables (.env)");
  }

  const base = process.env.PROD_NEW_BACKEND_URL?.trim();
  if (!base) {
    throw new Error("❌ Missing required PROD_NEW_BACKEND_URL in environment variables (.env)");
  }

  let baseParsed;
  try {
    baseParsed = new URL(base);
  } catch (err) {
    throw new Error(`❌ Invalid PROD_NEW_BACKEND_URL configuration: ${err.message}`);
  }

  if (baseParsed.protocol !== "https:") {
    throw new Error(
      `❌ Insecure New Backend URL protocol (HTTPS required): ${baseParsed.protocol}`
    );
  }

  const baseNormalized = base.endsWith("/") ? base : `${base}/`;
  const basePath = baseParsed.pathname.replace(/\/$/, "");

  let fullUrl;
  const isAbsolute = /^https?:\/\//i.test(endpoint);

  if (isAbsolute) {
    let endpointParsed;
    try {
      endpointParsed = new URL(endpoint);
    } catch (err) {
      throw new Error(`❌ Invalid absolute endpoint URL: ${err.message}`);
    }

    if (
      endpointParsed.origin !== baseParsed.origin ||
      !endpointParsed.pathname.startsWith(basePath)
    ) {
      throw new Error(
        `❌ Absolute endpoint URL points outside configured New Backend: ${sanitizeUrl(endpoint)}`
      );
    }

    fullUrl = endpointParsed;
  } else {
    const cleanEndpoint = endpoint.startsWith("/") ? endpoint.slice(1) : endpoint;
    try {
      fullUrl = new URL(cleanEndpoint, baseNormalized);
    } catch (err) {
      throw new Error(`❌ Failed to construct New Backend URL: ${err.message}`);
    }
  }

  // Verify the resulting URL stays strictly within configured origin and base path
  if (
    fullUrl.origin !== baseParsed.origin ||
    !fullUrl.pathname.startsWith(basePath)
  ) {
    throw new Error(
      `❌ Resulting URL points outside configured New Backend path: ${sanitizeUrl(fullUrl)}`
    );
  }

  // Append queryParams if provided
  if (queryParams && typeof queryParams === "object") {
    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined && value !== null) {
        fullUrl.searchParams.set(key, String(value));
      }
    }
  }

  // Authoritative token handling: delete any existing mx_token entries (prevent duplicates)
  // and set to process.env.mx_token so incoming query params cannot override it
  fullUrl.searchParams.delete("mx_token");
  fullUrl.searchParams.set("mx_token", token);

  return fullUrl;
}

/**
 * Executes a request to the New Backend with automatic authoritative mx_token authentication.
 * Supports both Playwright APIRequestContext and native fetch.
 *
 * @param {string} endpoint - Path, partial URL, or same-origin URL
 * @param {Object} [options={}] - Request options
 * @param {string} [options.method='GET'] - HTTP Method
 * @param {Object} [options.params] - Additional query parameters
 * @param {Object} [options.headers] - Request headers
 * @param {*} [options.data] - Request body for POST/PUT/PATCH/DELETE
 * @param {Object} [options.requestContext] - Playwright APIRequestContext (optional)
 * @returns {Promise<Response|import('@playwright/test').APIResponse>} Response object
 */
export async function newBackendRequest(endpoint, options = {}) {
  const {
    method = "GET",
    params = {},
    headers = {},
    data = undefined,
    requestContext = null,
    ...restOptions
  } = options;

  const url = buildNewBackendUrl(endpoint, params);
  const defaultHeaders = {
    Accept: "application/json, text/plain, */*",
    ...headers,
  };

  const { body, headers: preparedHeaders } = prepareRequestBodyAndHeaders(data, defaultHeaders);

  // If Playwright APIRequestContext is provided, use it
  if (requestContext && typeof requestContext.fetch === "function") {
    trackAndLogVerificationApi(method, url.toString(), "newBackendRequest");
    const playwrightOptions = {
      method,
      headers: preparedHeaders,
      ...restOptions,
    };
    if (data !== undefined && data !== null) {
      // Playwright fetch handles objects, buffers, strings natively
      playwrightOptions.data = data;
    }
    try {
      const playwrightRes = await requestContext.fetch(url.toString(), playwrightOptions);
      return playwrightRes;
    } catch (err) {
      throw new Error(
        `❌ New Backend request failed to ${sanitizeUrl(url)}: ${sanitizeUrl(err.message)}`
      );
    }
  }

  // Otherwise, use native fetch
  const fetchOptions = {
    method,
    headers: preparedHeaders,
    ...restOptions,
  };

  if (body !== undefined) {
    fetchOptions.body = body;
  }

  trackAndLogVerificationApi(method, url.toString(), "newBackendRequest");

  try {
    const res = await fetch(url.toString(), fetchOptions);
    return res;
  } catch (err) {
    throw new Error(
      `❌ New Backend request failed to ${sanitizeUrl(url)}: ${sanitizeUrl(err.message)}`
    );
  }
}

/**
 * Convenience helper for GET requests to the New Backend.
 */
export async function newBackendGet(endpoint, options = {}) {
  return newBackendRequest(endpoint, { ...options, method: "GET" });
}

/**
 * Convenience helper for POST requests to the New Backend.
 */
export async function newBackendPost(endpoint, data, options = {}) {
  return newBackendRequest(endpoint, { ...options, method: "POST", data });
}
