import { expect } from '@playwright/test';
import {
  BASE_URL,
  NEW_BACKEND_COUNTRY_ID,
  newBackendGet,
  newBackendPost,
} from './envConfig.js';
import { closePosterIfVisible } from './home_helpers.js';

/**
 * Validate the New Backend GET /nationalities endpoint directly.
 */
export async function verifyNewBackendNationalities() {
  const res = await newBackendGet('/nationalities', {
    params: {
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: 'web',
    },
  });

  expect(res.status).toBe(200);
  const json = await res.json();
  expect(json.success).toBe(true);
  expect(json.statusCode).toBe(200);
  expect(Array.isArray(json.data)).toBe(true);
  expect(json.data.length).toBeGreaterThan(0);

  const sample = json.data[0];
  expect(typeof sample.value).toBe('string');
  expect(typeof sample.label).toBe('string');

  return json.data;
}

/**
 * Verify New Backend POST /auth/register rejects an already registered email (409 CONFLICT).
 * Safe non-mutating check: does not create a user account or send an OTP.
 */
export async function verifyNewBackendDuplicateEmailRejection(email, userDetails = {}) {
  const res = await newBackendPost('/auth/register', {
    user_email: email,
    user_password: userDetails.password || 'TempUser@1234',
    first_name: userDetails.firstName || 'Test',
    last_name: userDetails.lastName || 'User',
    user_contact: userDetails.phone || '+9745465657674',
    user_birth_day: userDetails.birthDay || '10/01/2001',
    nationality: userDetails.nationality || 'Indian',
    gender: userDetails.gender || 'Male',
    country_code: '+974',
    country_id: NEW_BACKEND_COUNTRY_ID,
    signed_news_letter: false,
  });

  expect(res.status).toBe(409);
  const json = await res.json();
  expect(json.success).toBe(false);
  expect(json.statusCode).toBe(409);
  expect(json.error?.code).toBe('CONFLICT');
  expect(json.message).toMatch(/already registered/i);

  return json;
}

/**
 * Verify New Backend POST /auth/verify-email-otp contract against an unknown probe account.
 * Confirms the endpoint is active on New Backend without triggering OTPs or modifying real accounts.
 */
export async function verifyNewBackendOtpEndpointContract() {
  const res = await newBackendPost('/auth/verify-email-otp', {
    email: 'nonexistent_contract_probe@invalid.example',
    otp: '0000',
  });

  expect(res.status).toBe(400);
  const json = await res.json();
  expect(json.success).toBe(false);
  expect(json.statusCode).toBe(400);
  expect(json.error?.code).toBe('BAD_REQUEST');
  expect(json.message).toMatch(/user not found/i);

  return json;
}

/**
 * Navigate to Sign Up modal from Home and validate the nationalities proxy call.
 */
export async function navigateToSignup(page) {
  await page.goto(`${BASE_URL}/home`, {
    waitUntil: 'domcontentloaded',
  });

  await closePosterIfVisible(page);

  const navButton = page
    .getByRole('navigation')
    .getByRole('button')
    .filter({ hasText: /^$/ })
    .nth(1);

  await expect(navButton).toBeVisible();
  await navButton.click();

  const signUpTrigger = page.getByRole('button', { name: 'Sign Up' });
  try {
    await expect(signUpTrigger).toBeVisible({ timeout: 3000 });
  } catch {
    await navButton.click();
    await expect(signUpTrigger).toBeVisible();
  }

  const nationalitiesPromise = page.waitForResponse(
    (res) =>
      res.url().includes('/api/nationalities') &&
      res.request().method() === 'GET'
  );

  await signUpTrigger.click();

  await expect(
    page.getByRole('heading', { name: 'Sign Up', exact: true })
  ).toBeVisible();

  const natRes = await nationalitiesPromise;
  expect(natRes.status()).toBe(200);
  expect(natRes.url()).toContain(`country_id=${NEW_BACKEND_COUNTRY_ID}`);
  const natJson = await natRes.json();
  expect(natJson.success).toBe(true);
  expect(natJson.statusCode).toBe(200);
  expect(Array.isArray(natJson.data)).toBe(true);
  expect(natJson.data.length).toBeGreaterThan(0);
}

/**
 * Generate dynamic user data for signup.
 */
export function generateSignupUser() {
  const timestamp = Date.now();

  return {
    firstName: 'Test',
    lastName: 'User',
    email: `testuser_${timestamp}@temp.com`,
    password: 'TempUser@123',
    phone: `9${Math.floor(100000000 + Math.random() * 900000000)}`,
    gender: Math.random() > 0.5 ? 'Male' : 'Female',
    nationality: 'Indian',
    dob: {
      year: (new Date().getFullYear() - 25).toString(),
      month: 'January',
      day: '10',
    },
    subscribeNewsletter: true,
  };
}

/**
 * Fill signup form with provided user data.
 */
export async function fillSignupForm(page, user) {
  await page.getByRole('textbox', { name: /first name/i }).fill(user.firstName);
  await page.getByRole('textbox', { name: /last name/i }).fill(user.lastName);
  await page.getByRole('textbox', { name: 'Enter your email' }).fill(user.email);
  await page.getByRole('textbox', { name: 'Enter your password' }).fill(user.password);
  await page.getByRole('textbox', { name: 'Confirm your password' }).fill(user.password);

  // DOB dropdowns
  await page.locator('div').filter({ hasText: /^Year$/ }).nth(1).getByRole('combobox').click();
  await page.getByRole('option', { name: user.dob.year }).click();

  await page.locator('div').filter({ hasText: /^Month$/ }).nth(2).getByRole('combobox').click();
  await page.getByRole('option', { name: user.dob.month }).click();

  await page.locator('div').filter({ hasText: /^Day$/ }).nth(2).getByRole('combobox').click();
  await page.getByRole('option', { name: user.dob.day }).click();

  await page.getByRole('textbox', { name: /phone/i }).fill(user.phone);

  // Nationality
  await page.locator('div').filter({ hasText: /^Select your nationality$/ }).nth(1).getByRole('combobox').click();
  await page.getByRole('option', { name: user.nationality || 'Indian' }).click();

  // Gender
  await page.getByRole('radio', { name: user.gender, exact: true }).click();

  // Newsletter
  if (user.subscribeNewsletter !== false) {
    await page.getByRole('checkbox').check();
  }
}
