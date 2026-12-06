import { test, expect } from '@playwright/test';
import { BASE_URL, BACKEND_URL, NEW_BACKEND_URL, CURRENCY, newBackendGet } from "./envConfig.js";

// ==================== CONSTANTS ====================
const TEST_CARD_NUMBER = '2000001537711200';

// Legacy API paths (retained for reference; no longer used for gift-card operations)
// const GIFT_CARDS_API_PATH = '/api/gifts-wallets/gift-cards/all';

// ── New Backend path segments (relative to NEW_BACKEND_URL) ──────────────────
// These are matched by browser waitForResponse for operations the UI performs
// against the new backend, and also used for direct backend verification calls.
const NEW_GC_BUY_PATH     = 'gift-cards/buy';
const NEW_GC_BALANCE_PATH = 'gift-cards';          // /gift-cards/{card}/balance
const NEW_GC_TOPUP_PATH   = 'gift-cards/topup';

// ==================== HELPER FUNCTIONS ====================

/**
 * Login and capture authentication token
 */
async function loginAndCaptureToken(page) {
  const EMAIL = process.env.LOGIN_EMAIL;
  const PASSWORD = process.env.LOGIN_PASSWORD;

  if (!EMAIL || !PASSWORD) {
    throw new Error('❌ LOGIN_EMAIL or LOGIN_PASSWORD is missing in .env file');
  }

  let authToken = null;
  let userDetails = null;
  const startingUrl = page.url();

  const tokenListener = (req) => {
    const headers = req.headers();
    if (headers['authorization']?.startsWith('Bearer')) {
      authToken = headers['authorization'];
    }
  };

  page.on('request', tokenListener);

  const userDetailsPromise = page
    .waitForResponse(
      response =>
        response.url().includes(`${BACKEND_URL}/api/user/user-details`) &&
        response.status() === 200,
      { timeout: 30000 }
    )
    .catch(() => null);

  await page.getByRole('textbox', { name: 'Enter your email' }).fill(EMAIL);
  await page.getByRole('textbox', { name: 'Enter your password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();

  const userDetailsResponse = await userDetailsPromise;
  if (userDetailsResponse) {
    const requestHeaders = userDetailsResponse.request().headers();
    if (!authToken && requestHeaders['authorization']?.startsWith('Bearer')) {
      authToken = requestHeaders['authorization'];
    }
    userDetails = await parseUserDetailsResponse(userDetailsResponse);
  }

  if (authToken) {
    await page.evaluate(([token]) => {
      localStorage.setItem('auth_token', token.replace('Bearer ', ''));
      localStorage.setItem('access_token', token.replace('Bearer ', ''));
      localStorage.setItem('authorization_token', token);
    }, [authToken]);
  }

  await Promise.race([
    page.waitForURL(url => url.href !== startingUrl, { timeout: 15000 }).catch(() => null),
    page.waitForLoadState('networkidle').catch(() => null),
  ]);

  page.off('request', tokenListener);
  return { authToken, userDetails };
}


/**
 * Complete payment by filling card details
 */
async function completePayment(page) {
  const creditCardOption = page.locator('div', { hasText: /^Credit Card$/ }).first();
  await expect(creditCardOption).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: 'Use a Different Card' }).click();
  
  await page.frameLocator('iframe[name="cardNumber-input"]').locator('input').fill('4111111111111111');
  await page.frameLocator('iframe[name="expiryDate-input"]').locator('input').fill('12/28');
  await page.frameLocator('iframe[name="verificationCode-input"]').locator('input').fill('123');
  
  await page.getByRole('checkbox', { name: 'I agree to the Terms and' }).check();
}

/**
 * Get user details from API response
 */
async function getUserDetailsFromAPI(page) {
  const response = await page.waitForResponse(
    res => res.url().includes(`${BACKEND_URL}/api/user/user-details`)&& res.status() === 200,
    { timeout: 30000 }
  );

  return parseUserDetailsResponse(response);
}

async function parseUserDetailsResponse(response) {
  const apiResponse = await response.json();
  if (!apiResponse.success || !apiResponse.data) {
    throw new Error('User details API response is invalid');
  }

  const userData = apiResponse.data;
  const phoneWithoutCode = userData.user_contact.replace(/^\+\d{1,3}/, '');

  return {
    email: userData.user_email,
    fullName: `${userData.user_first_name} ${userData.user_last_name}`,
    userName: userData.user_name,
    phoneNumber: userData.user_contact,
    phoneWithoutCode: phoneWithoutCode,
    userId: userData.user_id
  };
}

/**
 * Navigate to gift card flow page
 */
async function navigateToGiftCardFlow(page) {
  await page.goto(`${BASE_URL}/home`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('navigation').getByRole('button').filter({ hasText: /^$/ }).nth(2).click();
  await page.getByRole('link', { name: 'Gift Cards' }).click();
  await expect(page).toHaveURL(`${BASE_URL}/giftCardFlow`);
  await page.waitForLoadState('domcontentloaded');
}

/**
 * Verify order summary details
 */
async function verifyOrderSummary(page, testData) {
  await expect(page.getByText("Order Summary")).toBeVisible({timeout: 15000});
  
  // Verify Purchased for (Recipient Type)
  await expect(page.getByText('Purchased for')).toBeVisible();
  await expect(page.getByText(testData.recipientType)).toBeVisible();
  console.log(`✅ Verified recipient type: ${testData.recipientType}`);
  
  // Verify Name
  await expect(page.getByText('Name')).toBeVisible();
  await expect(page.getByText(testData.name || testData.userName)).toBeVisible();
  console.log(`✅ Verified name: ${testData.name || testData.userName}`);
  
  // Verify Email
  await expect(page.getByText('Mail ID')).toBeVisible();
  await expect(page.getByText(testData.email, { exact: true })).toBeVisible();
  console.log(`✅ Verified email: ${testData.email}`);
  
  // Verify Phone Number
  await expect(page.getByText('Mobile Number')).toBeVisible();
  await expect(page.getByText(testData.phoneNumber)).toBeVisible();
  console.log(`✅ Verified phone number: ${testData.phoneNumber}`);
  
  // Verify Quantity - using a more specific locator
  await expect(page.getByText('Number of gift cards')).toBeVisible();
  // Find the element containing "Number of gift cards" and check its sibling/nearby text
  const quantitySection = page.locator('text="Number of gift cards"').locator('..');
  await expect(quantitySection.getByText(testData.quantity.toString())).toBeVisible();
  console.log(`✅ Verified quantity: ${testData.quantity}`);

  // Verify Total Cost
  await expect(page.getByText('Total Cost')).toBeVisible();
  await expect(page.getByText(new RegExp(`${testData.currency}\\s*${testData.price}`))).toBeVisible();
  console.log(`✅ Verified total cost: ${testData.currency} ${testData.price}`);
  
  // Verify confirmation note
  const expectedNote = `Note: Details of the gift card will be shared on ${testData.email}`;
  await expect(page.getByText(expectedNote)).toBeVisible();
  console.log(`✅ Verified confirmation note`);
}

async function selectGiftCard(page, price, currency = CURRENCY, quantity = 1) {
  await expect(page.getByText('Customize your Gift Card')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Price:')).toBeVisible();

  let selectedPrice = String(price);
  if (price) {
    await page.getByRole('button', { name: `${currency} ${price}` }).click();
  } else {
    const priceInput = page.getByRole('spinbutton').first();
    await expect(priceInput).toBeVisible();
    selectedPrice = await priceInput.inputValue();
  }

  const quantityInput = page.getByRole('spinbutton').nth(1);
  await expect(quantityInput).toBeVisible();
  await quantityInput.fill(String(quantity));

  return {
    price: selectedPrice,
    currency,
    quantity,
    actionLocator: page.getByRole('button', { name: 'Next' }).first(),
  };
}

/**
 * Capture gift card API response from the new backend.
 *
 * The UI now calls the new backend (`NEW_BACKEND_URL`), so we intercept via
 * waitForResponse using the new path segments.  The legacy BACKEND_URL paths
 * are no longer observed in browser network traffic for gift-card operations.
 *
 * Supported apiPath values (new backend path segments):
 *   'gift-cards/buy'    – purchase
 *   'gift-cards/topup'  – top-up
 *
 * Response schema contract (new backend):
 *   { success: true, data: { ... } }
 * The function validates success and that data is present, then logs a
 * sanitised summary.  It does NOT log card numbers, emails or token values.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} apiPath  New-backend path segment (e.g. 'gift-cards/buy')
 * @param {object|null} selectedCard  Object containing actionLocator if applicable
 * @returns {Promise<object>} Parsed response body
 */
async function captureGiftCardAPI(page, apiPath = NEW_GC_BUY_PATH, selectedCard = null) {
  const actionLocator =
    selectedCard?.actionLocator ||
    page.getByRole('button', { name: 'Next' }).first();

  // The new backend URL contains a query param (mx_token) appended by buildNewBackendUrl,
  // so we match by path segment inclusion rather than a full exact URL.
  const [response] = await Promise.all([
    page.waitForResponse(
      res =>
        (res.url().includes(`${BASE_URL}/api/${apiPath}`) ||
          res.url().includes(`${NEW_BACKEND_URL}/${apiPath}`)) &&
        res.request().method() === 'POST'
    ),
    actionLocator.click(),
  ]);

  const body = await response.json();

  if (response.status() !== 200 || !body.success) {
    // Sanitise: do not log raw body which may contain card or personal data
    const errorMsg = body.message || 'Unknown backend error';
    throw new Error(`Gift card API (${apiPath}) failed [HTTP ${response.status()}]: ${errorMsg}`);
  }

  expect(body.success).toBeTruthy();
  expect(body.data).toBeDefined();

  // Log only a sanitised, non-sensitive summary
  const dataKeys = Object.keys(body.data).join(', ');
  console.log(`✅ Gift card API success [${apiPath}] – response data keys: ${dataKeys}`);

  return body;
}

/**
 * Wait for the new backend balance API response triggered by a UI action.
 *
 * The browser calls the frontend proxy `/api/gift-cards/{card_number}/balance`
 * (or `${NEW_BACKEND_URL}/gift-cards/{card_number}/balance`). Captures any
 * HTTP status (including 4xx/5xx) so callers can inspect and handle API errors
 * cleanly instead of timing out.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} cardNumber  Gift card number whose balance is being checked
 * @returns {Promise<import('@playwright/test').Response|null>} Playwright Response object or null on timeout
 */
async function waitForNewBackendBalanceResponse(page, cardNumber) {
  const balancePath = `/${NEW_GC_BALANCE_PATH}/${cardNumber}/balance`;
  try {
    return await page.waitForResponse(
      res =>
        (res.url().includes(`${BASE_URL}/api${balancePath}`) ||
          res.url().includes(`${NEW_BACKEND_URL}${balancePath}`)) &&
        res.request().method() === 'GET'
    );
  } catch (error) {
    console.log(
      `⚠️ Gift card balance API wait failed for card ${cardNumber}: ${error.message}`
    );
    return null;
  }
}

/**
 * Inspect a gift card balance API response (and optional UI error modal),
 * logging any error details to console.log instead of failing immediately.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Response|null} response
 * @param {string} [contextLabel='Gift Card API']
 * @returns {Promise<{hasError: boolean, status: number|null, message: string|null, data: object|null}>}
 */
async function handleGiftCardErrorResponse(page, response, contextLabel = 'Gift Card API') {
  if (!response) {
    const closeBtn = page.getByRole('button', { name: /^close$/i });
    const modalVisible = await closeBtn.isVisible({ timeout: 2000 }).catch(() => false);
    const uiErrorMsg = modalVisible
      ? await page.locator('[data-modal-portal="true"], [role="dialog"]').first().textContent().catch(() => null)
      : null;
    const message = uiErrorMsg?.trim() || 'No response received from Gift Card balance API';
    console.log(`⚠️ [${contextLabel}] ${message}`);
    if (modalVisible) {
      await closeBtn.click().catch(() => {});
    }
    return { hasError: true, status: null, message, data: null };
  }

  const status = response.status();
  const data = await response.json().catch(() => null);

  if (status !== 200 || !data?.success) {
    const errorCode = data?.error?.code ? ` (${data.error.code})` : '';
    const message = data?.message || response.statusText() || 'Unknown API error';
    console.log(
      `⚠️ [${contextLabel}] Gift Card API error [HTTP ${status}${errorCode}]: ${message}`
    );

    const closeBtn = page.getByRole('button', { name: /^close$/i });
    if (await closeBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      console.log(`ℹ️ [${contextLabel}] Dismissing UI error modal: "${message}"`);
      await closeBtn.click().catch(() => {});
    }

    return { hasError: true, status, message, data };
  }

  return { hasError: false, status, message: null, data };
}

/**
 * Format purchase date to display format
 */
function formatPurchaseDate(isoDate) {
  const date = new Date(isoDate);
  const day = date.getDate();
  const month = date.toLocaleString('en-GB', { month: 'long' });
  
  const getSuffix = (day) => {
    if (day > 3 && day < 21) return 'th';
    switch (day % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  };
  
  return `${day}${getSuffix(day)} ${month}`;
}


// ==================== EXPORTS ====================
export {
  BASE_URL,
  BACKEND_URL,
  NEW_BACKEND_URL,
  CURRENCY,
  TEST_CARD_NUMBER,
  // New backend path constants – used by the spec to pass the correct path to captureGiftCardAPI
  NEW_GC_BUY_PATH,
  NEW_GC_BALANCE_PATH,
  NEW_GC_TOPUP_PATH,
  loginAndCaptureToken,
  completePayment,
  getUserDetailsFromAPI,
  navigateToGiftCardFlow,
  verifyOrderSummary,
  selectGiftCard,
  captureGiftCardAPI,
  waitForNewBackendBalanceResponse,
  handleGiftCardErrorResponse,
  formatPurchaseDate,
};
