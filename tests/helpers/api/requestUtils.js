/**
 * Normalizes request body and headers for JSON, FormData, URLSearchParams, and binary payloads.
 *
 * @param {*} data - Request payload
 * @param {Object} [headers={}] - Initial request headers
 * @returns {{ body: *, headers: Object }} Normalized body and headers
 */
export function prepareRequestBodyAndHeaders(data, headers = {}) {
  const normalizedHeaders = { ...headers };

  if (data === undefined || data === null) {
    return { body: undefined, headers: normalizedHeaders };
  }

  // 1. FormData handling: do NOT set Content-Type header (browser/fetch must add multipart boundary)
  const isFormData =
    (typeof FormData !== "undefined" && data instanceof FormData) ||
    (data && typeof data.append === "function" && typeof data.getHeaders === "function");

  if (isFormData) {
    if (typeof data.getHeaders === "function") {
      Object.assign(normalizedHeaders, data.getHeaders());
    } else {
      delete normalizedHeaders["Content-Type"];
      delete normalizedHeaders["content-type"];
    }
    return { body: data, headers: normalizedHeaders };
  }

  // 2. URLSearchParams handling
  if (data instanceof URLSearchParams) {
    if (!normalizedHeaders["Content-Type"] && !normalizedHeaders["content-type"]) {
      normalizedHeaders["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
    }
    return { body: data.toString(), headers: normalizedHeaders };
  }

  // 3. Buffer, Blob, ArrayBuffer handling
  const isBinary =
    (typeof Buffer !== "undefined" && Buffer.isBuffer(data)) ||
    (typeof Blob !== "undefined" && data instanceof Blob) ||
    (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer);

  if (isBinary) {
    return { body: data, headers: normalizedHeaders };
  }

  // 4. Plain Object / Array handling -> JSON serialize
  if (typeof data === "object") {
    if (!normalizedHeaders["Content-Type"] && !normalizedHeaders["content-type"]) {
      normalizedHeaders["Content-Type"] = "application/json";
    }
    return { body: JSON.stringify(data), headers: normalizedHeaders };
  }

  // 5. String or other primitive
  return { body: data, headers: normalizedHeaders };
}
