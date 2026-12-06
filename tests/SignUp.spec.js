import { test, expect } from './fixtures/home-popup.fixture.js';
import { NEW_BACKEND_COUNTRY_ID } from './helpers/envConfig.js';
import {
  navigateToSignup,
  generateSignupUser,
  fillSignupForm,
  verifyNewBackendNationalities,
  verifyNewBackendDuplicateEmailRejection,
  verifyNewBackendOtpEndpointContract,
} from './helpers/signup.helper.js';

const Email = process.env.LOGIN_EMAIL ? process.env.LOGIN_EMAIL.trim() : '';

test.describe('User Registration – Sign Up Flow and Validation Flows', () => {
  test('TC_01_Verify user can navigate to Sign-Up page from Home', async ({ page }) => {
    // 1. Validate New Backend nationalities API directly (centralized mx_token injection)
    const apiNationalities = await verifyNewBackendNationalities();
    expect(apiNationalities.some((n) => n.label === 'Indian')).toBe(true);

    // 2. Navigate via UI and verify frontend /api/nationalities proxy + Sign Up modal fields
    await navigateToSignup(page);

    await expect(page.getByText('+974', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: /first name/i })).toBeVisible();
    await expect(page.getByRole('textbox', { name: /last name/i })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Enter your email' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Enter your password' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Confirm your password' })).toBeVisible();
    await expect(page.locator('form').getByRole('button', { name: 'Sign Up' })).toBeVisible();
  });

  test('TC_02_Verify successful user registration with valid and unique details', async ({ page }) => {
    const user = generateSignupUser();

    // Preserve existing OTP-verification mock strategy for external email OTP delivery
    // Migrated from legacy **/api/verify-otp* to new frontend proxy **/api/auth/verify-email-otp*
    let capturedOtpEmailMatched = false;
    let capturedOtpLengthValid = false;

    await page.route('**/api/auth/verify-email-otp*', async (route) => {
      try {
        const postBody = route.request().postDataJSON();
        capturedOtpEmailMatched =
          Boolean(postBody?.email) &&
          postBody.email.toLowerCase() === user.email.toLowerCase();
        capturedOtpLengthValid =
          typeof postBody?.otp === 'string' && /^\d{4}$/.test(postBody.otp);
      } catch {
        capturedOtpEmailMatched = false;
        capturedOtpLengthValid = false;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          statusCode: 200,
          success: true,
          message: 'Email verified successfully',
          data: {},
        }),
      });
    });

    await navigateToSignup(page);
    await fillSignupForm(page, user);

    // Monitor real browser requests to frontend proxies (/api/auth/register & /api/auth/email-verification-otp)
    const registerPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/auth/register') &&
        res.request().method() === 'POST'
    );

    const emailOtpPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/auth/email-verification-otp') &&
        res.request().method() === 'POST'
    );

    await page.locator('form').getByRole('button', { name: 'Sign Up' }).click();

    // 1. Validate real registration API request & response
    const registerResponse = await registerPromise;
    expect(registerResponse.url()).toContain(`country_id=${NEW_BACKEND_COUNTRY_ID}`);
    expect([200, 201]).toContain(registerResponse.status());

    let registerReqPayload = null;
    try {
      registerReqPayload = registerResponse.request().postDataJSON();
    } catch {
      registerReqPayload = null;
    }

    expect(registerReqPayload).not.toBeNull();
    expect(registerReqPayload.first_name).toBe(user.firstName);
    expect(registerReqPayload.last_name).toBe(user.lastName);
    expect(registerReqPayload.gender).toBe(user.gender);
    expect(registerReqPayload.nationality).toBe(user.nationality);
    expect(registerReqPayload.signed_news_letter).toBe(true);
    expect(registerReqPayload.user_contact.startsWith('+974')).toBe(true);
    expect(
      Boolean(
        registerReqPayload.user_email &&
          registerReqPayload.user_email.toLowerCase() === user.email.toLowerCase()
      ),
      'Submitted registration email must match generated test user'
    ).toBe(true);
    expect(
      Boolean(
        registerReqPayload.user_password &&
          registerReqPayload.user_password.length >= 12
      ),
      'Submitted password must meet minimum 12-character policy'
    ).toBe(true);

    const registerJson = await registerResponse.json();
    expect(registerJson.success).toBe(true);
    expect([200, 201]).toContain(registerJson.statusCode);

    // 2. Validate real email OTP initiation & OTP screen unless registration directly issued a token
    if (!registerJson?.data?.token) {
      const emailOtpResponse = await emailOtpPromise;
      expect(emailOtpResponse.url()).toContain(`country_id=${NEW_BACKEND_COUNTRY_ID}`);
      expect(emailOtpResponse.status()).toBe(200);

      const emailOtpJson = await emailOtpResponse.json();
      expect(emailOtpJson.success).toBe(true);
      expect(emailOtpJson.statusCode).toBe(200);

      // OTP screen UI validation
      await expect(page.getByText(/please check your email/i)).toBeVisible();
      await expect(page.getByRole('button', { name: /verify/i })).toBeVisible();

      // Fill OTP inputs (mocked verification endpoint for external email OTP delivery)
      const otpInputs = page.locator('input[name^="otp"]');
      await expect(otpInputs).toHaveCount(4);
      for (let i = 0; i < 4; i++) {
        await otpInputs.nth(i).fill(`${i + 1}`);
      }

      const verifyOtpPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/auth/verify-email-otp') &&
          res.request().method() === 'POST'
      );

      await page.getByRole('button', { name: /verify/i }).click();

      const verifyOtpResponse = await verifyOtpPromise;
      expect(verifyOtpResponse.status()).toBe(200);
      expect(
        capturedOtpEmailMatched,
        'OTP verification payload must target the registered user email'
      ).toBe(true);
      expect(
        capturedOtpLengthValid,
        'OTP verification payload must contain a 4-digit OTP'
      ).toBe(true);

      // Post-verification UI confirmation (modal closes after verification success)
      await expect(page.getByRole('button', { name: /^verify$/i })).toBeHidden();
    }

    // Note: Post-OTP authenticated UI (`Hey, ${user.firstName}`) requires a real backend JWT
    // issued after verifying the actual email OTP delivered to an external inbox.
  });

  test('TC_03_Verify validation message is displayed for already registered email', async ({ page }) => {
    test.skip(!Email, 'LOGIN_EMAIL is required for duplicate email validation test.');

    const birthYear = (new Date().getFullYear() - 25).toString();
    const duplicateUser = {
      firstName: 'Test',
      lastName: 'User',
      email: Email,
      password: 'Anurag@12345',
      phone: '5465657674',
      gender: 'Male',
      nationality: 'Indian',
      dob: {
        year: birthYear,
        month: 'January',
        day: '10',
      },
      subscribeNewsletter: false,
    };

    // 1. Validate direct New Backend duplicate email rejection (409 CONFLICT) & OTP endpoint contract
    await verifyNewBackendDuplicateEmailRejection(Email, {
      ...duplicateUser,
      phone: `+974${duplicateUser.phone}`,
      birthDay: `10/01/${birthYear}`,
    });
    await verifyNewBackendOtpEndpointContract();

    // 2. Validate frontend Sign Up UI duplicate email flow
    await navigateToSignup(page);
    await fillSignupForm(page, duplicateUser);

    const registerPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/auth/register') &&
        res.request().method() === 'POST'
    );

    await page.locator('form').getByRole('button', { name: 'Sign Up' }).click();

    const registerResponse = await registerPromise;
    expect(registerResponse.url()).toContain(`country_id=${NEW_BACKEND_COUNTRY_ID}`);
    expect(registerResponse.status()).toBe(409);

    const registerJson = await registerResponse.json();
    expect(registerJson.success).toBe(false);
    expect(registerJson.statusCode).toBe(409);
    expect(registerJson.error?.code).toBe('CONFLICT');
    expect(registerJson.message).toMatch(/already registered/i);

    await expect(
      page.getByText('The email address is already')
    ).toBeVisible();
  });
});
