import { expect } from "@playwright/test";
import { CURRENCY, newBackendGet } from "./envConfig.js";

export async function captureLandingBannerFileName(page, gameName, baseUrl) {
  const landingBannerImg = page.getByRole("img", { name: new RegExp(gameName, "i") }).first();
  await expect(landingBannerImg).toBeVisible();
  const landingBannerSrc = await landingBannerImg.getAttribute("src");
  expect(landingBannerSrc).toBeTruthy();
  return new URL(landingBannerSrc, baseUrl).pathname.split("/").pop();
}

export async function verifyBannerMatchesLanding(page, landingBannerFileName, baseUrl) {
  const bannerImg = page.getByRole("img", { name: "banner" }).first();
  const bannerVisible = await bannerImg.isVisible();
  console.log(`Banner visible on page: ${bannerVisible}`);
  await expect(bannerImg).toBeVisible();
  const bannerSrc = await bannerImg.getAttribute("src");
  expect(bannerSrc).toBeTruthy();
  const bannerFileName = new URL(bannerSrc, baseUrl).pathname.split("/").pop();
  const isBannerCorrect = bannerFileName === landingBannerFileName;
  console.log(
    `Banner verification: ${isBannerCorrect ? "correct" : "incorrect"} (expected=${landingBannerFileName}, actual=${bannerFileName})`,
  );
  expect(bannerFileName).toBe(landingBannerFileName);
}

export async function continueToFnbAndGetConcessionsResponse(page, loginAndCaptureTokenGames, cinemaId = null) {
  let capturedResponse = null;
  const concessionsListener = (response) => {
    const url = response.url();
    if (
      (/\/api\/booking\/concessions\/cinema\/\d+/.test(url) ||
       /\/cinemas\/\d+\/concessions/.test(url) ||
       url.includes("/concessions")) &&
      !url.includes("/trending") &&
      response.request().method() === "GET"
    ) {
      capturedResponse = response;
    }
  };

  page.on("response", concessionsListener);

  const continueBtn = page.locator("button:visible").filter({ hasText: /^Continue$/i }).first();
  await expect(continueBtn).toBeVisible({ timeout: 5000 });
  await expect(continueBtn).toBeEnabled({ timeout: 5000 });
  await continueBtn.click();
  await loginAndCaptureTokenGames(page);

  if (!page.url().includes("/games/fnb")) {
    await page.waitForURL(/\/games\/fnb/, { timeout: 30000 });
  }
  await page.waitForLoadState("domcontentloaded");

  page.off("response", concessionsListener);

  if (capturedResponse) {
    console.log(`Concessions API captured from browser: ${capturedResponse.url()}`);
    return capturedResponse;
  }

  // If frontend rendered concessions server-side (Next.js RSC), fetch directly from New Backend API
  const extractedCinemaId = page.url().match(/\/games\/fnb\/(\d+)/)?.[1] || cinemaId || 1;
  console.log(`Fetching concessions from New Backend API for cinema: ${extractedCinemaId}`);
  const apiResponse = await newBackendGet(`/cinemas/${extractedCinemaId}/concessions`);
  expect(apiResponse.status).toBe(200);
  return apiResponse;
}

export async function getBookingDetailsPanel(page, gameName, expectedCinemaName) {
  await expect(page.getByText("Booking Details").first()).toBeVisible();
  const bookingDetailsPanel = page
    .locator("div")
    .filter({
      hasText: expectedCinemaName
        ? new RegExp(`Booking Details\\s*${gameName}\\s*${expectedCinemaName}`, "i")
        : new RegExp(`Booking Details\\s*${gameName}`, "i"),
    })
    .filter({ hasText: /Total Price/ })
    .last();
  await expect(bookingDetailsPanel).toBeVisible();
  return bookingDetailsPanel;
}

export async function continueToCheckoutAndGetOnlyConcessionData(page, bookingDetailsPanel) {
  const onlyConcessionResponsePromise = page.waitForResponse(
    (response) =>
      (response.url().includes("/standalone-concessions") ||
       response.url().includes("/api/booking/concessions/only-concession")) &&
      response.request().method() === "POST",
  );

  const checkoutContinueBtn = bookingDetailsPanel.getByRole("button", { name: "Continue" }).first();
  await expect(checkoutContinueBtn).toBeVisible();

  await Promise.all([
    checkoutContinueBtn.click(),
    page.waitForURL(/\/games\/payment\/[a-zA-Z0-9-]+/, { timeout: 30000 }),
  ]);

  const onlyConcessionResponse = await onlyConcessionResponsePromise;
  expect(onlyConcessionResponse.ok()).toBeTruthy();
  const onlyConcessionData = await onlyConcessionResponse.json();

  const reservationId = onlyConcessionData?.data?.reservationId || onlyConcessionData?.data?.reservation_id;
  expect(reservationId).toBeTruthy();
  console.log(`Reservation response captured, reservationId: ${reservationId}`);
  await expect(page).toHaveURL(new RegExp(`/games/payment/${reservationId}$`));
  console.log(`Final checkout page reached: ${page.url()}`);

  return onlyConcessionData;
}

export function getOnlyConcessionAmounts(onlyConcessionData) {
  const apiTicketAmount = (onlyConcessionData?.data?.event_price_in_cents || 0) / 100;
  const apiFnbAmount = (onlyConcessionData?.data?.concession_price_in_cents || 0) / 100;
  const apiTotalAmount = (onlyConcessionData?.data?.total_price_in_cents || 0) / 100;
  return { apiTicketAmount, apiFnbAmount, apiTotalAmount };
}

export async function getCheckoutPanel(page) {
  await expect(page.getByText("Booking Details").first()).toBeVisible();
  const checkoutPanel = page
    .locator("div")
    .filter({ hasText: /Booking Details/ })
    .filter({ hasText: /Total Price/ })
    .last();
  await expect(checkoutPanel).toBeVisible();
  console.log("Final checkout side panel is visible");
  return checkoutPanel;
}

export async function verifyTicketAndFnbInCheckout(checkoutPanel, apiTicketAmount, apiFnbAmount) {
  await expect(checkoutPanel.getByText("Ticket").first()).toBeVisible();
  await expect(checkoutPanel.getByText(`+ ${CURRENCY} ${Math.round(apiTicketAmount)}`).first()).toBeVisible();

  if (Math.round(apiFnbAmount) > 0) {
    await expect(checkoutPanel.getByText("F&B").first()).toBeVisible();
    await expect(checkoutPanel.getByText(`+ ${CURRENCY} ${Math.round(apiFnbAmount)}`).first()).toBeVisible();
  } else {
    await expect(checkoutPanel.getByText("F&B").first()).toHaveCount(0);
  }

  console.log(
    `Final checkout amounts validated: Ticket=${CURRENCY} ${Math.round(apiTicketAmount)}, F&B=${CURRENCY} ${Math.round(apiFnbAmount)}`,
  );
}

export async function verifyTotalInCheckout(checkoutPanel, apiTotalAmount) {
  await expect(checkoutPanel.getByText("Total Price").first()).toBeVisible();
  await expect(checkoutPanel.getByText(`${CURRENCY} ${Math.round(apiTotalAmount)}`).first()).toBeVisible();
  console.log(`Final checkout total validated: ${CURRENCY} ${Math.round(apiTotalAmount)}`);
}

export async function verifyConcessionItemsInCheckout(checkoutPanel, concessionItemData, gameName, includeSocks) {
  const verifiedItems = [];
  for (const concessionItem of concessionItemData || []) {
    const concessionName = (concessionItem?.concession_name || concessionItem?.Description || "").trim();
    if (
      concessionItem?.event_id ||
      /voucher/i.test(concessionName) ||
      /billiard/i.test(concessionName) ||
      /bowling/i.test(concessionName) ||
      new RegExp(gameName, "i").test(concessionName)
    ) {
      await expect(
        checkoutPanel
          .locator("span:visible")
          .filter({ hasText: new RegExp(gameName, "i") })
          .first(),
      ).toBeVisible();
      verifiedItems.push(gameName);
      continue;
    }
    if (includeSocks && /^socks$/i.test(concessionName)) {
      await expect(checkoutPanel.getByText(/Socks:?/i).first()).toBeVisible();
      verifiedItems.push("Socks");
      continue;
    }
    await expect(checkoutPanel.getByText(new RegExp(concessionName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")).first()).toBeVisible();
    verifiedItems.push(concessionName);
  }
  console.log(`Final checkout items validated: ${verifiedItems.join(", ") || "none"}`);
}

export async function verifyReservationPayable(pageOrReservationId, reservationIdOrExpected, expectedTotalAmount) {
  let page = null;
  let reservationId = null;
  let expectedAmount = null;

  if (typeof pageOrReservationId === "object" && pageOrReservationId?.context) {
    page = pageOrReservationId;
    reservationId = reservationIdOrExpected;
    expectedAmount = expectedTotalAmount;
  } else {
    reservationId = pageOrReservationId;
    expectedAmount = reservationIdOrExpected;
  }

  let userToken = null;
  if (page) {
    const cookies = await page.context().cookies();
    userToken = cookies.find((c) => c.name === "user_token")?.value;
  }

  const headers = userToken ? { Authorization: `Bearer ${userToken}` } : {};
  const payableRes = await newBackendGet(`/reservations/${reservationId}/payable`, { headers });
  expect(payableRes.status).toBe(200);
  const payableData = await payableRes.json();
  const payableAmount = payableData?.data?.expected_amount || ((payableData?.data?.expected_amount_in_cents || 0) / 100);
  expect(Math.round(payableAmount)).toBe(Math.round(expectedAmount));
  console.log(`✅ Verified GET /reservations/${reservationId}/payable matches expected: ${CURRENCY} ${Math.round(payableAmount)}`);
  return payableData;
}
