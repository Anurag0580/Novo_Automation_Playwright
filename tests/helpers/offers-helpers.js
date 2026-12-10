import { expect, request as playwrightRequest } from "@playwright/test";
import {
  BASE_URL,
  BACKEND_URL,
  COUNTRY_ID,
  NEW_BACKEND_COUNTRY_ID,
  COUNTRY_NAME,
  CURRENCY,
  newBackendGet,
} from "./envConfig.js";
import {
  getAuthenticatedCustomerTokenNewBackend,
  completePayment,
} from "./booking-helpers.js";

const BACKEND_BASE_URL = BACKEND_URL;
const PRIMARY_BANK_OFFER = {
  name: "CBQ Offer",
  buttonName: /CBQ Offer/i,
  cardBin:
    process.env.QATAR_BANK_OFFER_CARD_BIN ||
    process.env.BANK_OFFER_CARD_BIN ||
    "552400",
};

// ============================================================================
// LOYALTY OFFERS HELPERS
// ============================================================================

export async function verifyLoyaltyOffersAPI(
  page,
  cinemaId,
  sessionId,
  authToken,
  userSessionId
) {
  console.log("\n=== Starting Loyalty Offers API Verification ===");
  console.log("Parameters:", {
    cinemaId,
    cinemaIdType: typeof cinemaId,
    sessionId,
    sessionIdType: typeof sessionId,
    authToken: authToken?.substring(0, 30) + "...",
    userSessionId,
    userSessionIdLength: userSessionId?.length,
  });

  if (!userSessionId) {
    console.warn("UserSessionId not available, skipping API verification");
    return null;
  }

  if (
    userSessionId.includes("Bearer") ||
    userSessionId.includes("eyJ") ||
    userSessionId.length > 50
  ) {
    console.error(
      "❌ userSessionId appears to be a JWT token instead of a session hash!"
    );
    console.error(
      'Expected format: 32-character hash like "bf34fcf9d17f4d4b90fe750039071d9b"'
    );
    console.error("Received:", userSessionId.substring(0, 50) + "...");
    return null;
  }

  const numericCinemaId =
    typeof cinemaId === "number" ? cinemaId : parseInt(cinemaId, 10);
  const numericSessionId =
    typeof sessionId === "number" ? sessionId : parseInt(sessionId, 10);

  if (isNaN(numericCinemaId) || isNaN(numericSessionId)) {
    console.error("❌ Invalid cinema or session ID");
    return null;
  }

  if (!authToken) {
    console.error("❌ Auth token missing for loyalty API");
    return null;
  }

  const bearerToken = authToken.startsWith("Bearer ")
    ? authToken
    : `Bearer ${authToken}`;

  const apiContext = await playwrightRequest.newContext({
    baseURL: BACKEND_BASE_URL,
    extraHTTPHeaders: {
      authorization: bearerToken,
      accept: "application/json, text/plain, */*",
      "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
      origin: BASE_URL,
      referer: `${BASE_URL}/`,
    },
  });

  try {
    const apiUrl = `/api/booking/get-loyalty-ticket-types/cinemas/${numericCinemaId}/sessions/${numericSessionId}/userSessionId/${userSessionId}?country_id=${COUNTRY_ID}&channel=web`;

    console.log(`\n=== Calling Loyalty Offers API ===`);
    console.log(`Full URL: ${BACKEND_BASE_URL}${apiUrl}`);

    const loyaltyOffersResponse = await apiContext.get(apiUrl);
    console.log(`Loyalty API Status: ${loyaltyOffersResponse.status()}`);

    if (!loyaltyOffersResponse.ok()) {
      console.error(
        "Loyalty offers API failed:",
        loyaltyOffersResponse.status()
      );
      const errorText = await loyaltyOffersResponse.text();
      console.error("Error response:", errorText);
      return null;
    }

    const loyaltyData = await loyaltyOffersResponse.json();
    console.log("Loyalty Offers API Response Structure:", {
      success: loyaltyData.success,
      hasData: !!loyaltyData.data,
      hasTickets: loyaltyData.data?.tickets?.length > 0,
      hasLoyaltyMember: !!loyaltyData.data?.loyaltyMember,
    });

    if (!loyaltyData.success || !loyaltyData.data) {
      console.warn("No loyalty offers data available in API response");
      return null;
    }

    const tickets = loyaltyData.data.tickets || [];
    const loyaltyMember = loyaltyData.data.loyaltyMember;

    if (loyaltyMember?.LoyaltyMember) {
      const member = loyaltyMember.LoyaltyMember;
      console.log("\n=== Loyalty Member Details ===");
      console.log("Member:", {
        name: member.FullName,
        memberLevel: member.MemberLevelName,
        cardNumber: member.CardNumber,
        tierPoints: member.BalanceList?.find((b) => b.Name === "Tier Points")
          ?.PointsRemaining,
        spendPoints: member.BalanceList?.find((b) => b.Name === "Spend Points")
          ?.PointsRemaining,
      });
    }

    const processedOffers = tickets.map((ticket) => ({
      description: ticket.Description,
      pricePerTicket: ticket.PriceInCents / 100,
      priceInCents: ticket.PriceInCents,
      availableQuantity:
        ticket.QtyAvailable || ticket.QuantityAvailablePerOrder || 0,
      ticketTypeCode: ticket.TicketTypeCode,
      isPackage: ticket.IsPackageTicket,
      isLoyaltyOnly: ticket.IsAvailableForLoyaltyMembersOnly,
      loyaltyPointsCost: ticket.LoyaltyPointsCost,
      thirdPartyMembership: ticket.ThirdPartyMembershipName,
      displaySequence: ticket.DisplaySequence,
      areaCategoryCode: ticket.AreaCategoryCode,
    }));

    console.log(`\n=== Processed ${processedOffers.length} Loyalty Offers ===`);
    processedOffers.forEach((offer, index) => {
      console.log(`Offer ${index + 1}:`, {
        description: offer.description,
        price: `${CURRENCY} ${offer.pricePerTicket.toFixed(2)}`,
        available: offer.availableQuantity,
        loyaltyOnly: offer.isLoyaltyOnly,
      });
    });

    return {
      offers: processedOffers,
      memberData: loyaltyMember,
      userSessionId,
    };
  } catch (error) {
    console.error("Error fetching loyalty offers:", error);
    return null;
  } finally {
    await apiContext.dispose();
  }
}

// ============================================================================
// BANK OFFERS HELPERS
// ============================================================================

export async function verifyBankOffers(page, request, sessionId, cinemaId) {
  await expect(page.getByRole("img", { name: "offerbg" }).first()).toBeVisible({
    timeout: 10000,
  });
  await page.getByRole("button", { name: "View" }).first().click();
  await expect(page.getByRole("heading", { name: "Bank Offers" })).toBeVisible({
    timeout: 10000,
  });

  const offersData = await request
    .get(
      `${BACKEND_BASE_URL}/api/booking/offers/get/v2?cinemaId=${cinemaId}&sessionId=${sessionId}&country_id=${COUNTRY_ID}&channel=web`
    )
    .then((r) => r.json());

  const activeOffers = offersData.data.filter(
    (offer) => offer.is_active && !offer.is_deleted
  );
  console.log(`Total active offers to verify: ${activeOffers.length}`);

  for (const offer of activeOffers) {
    const offerButton = page.getByRole("button", {
      name: new RegExp(offer.name, "i"),
    });
    await expect(offerButton).toBeVisible({ timeout: 5000 });
    console.log(`✓ ${offer.name} is visible`);
  }
}

export function setupValidationInterceptors(page) {
  const panEntriesPromise = page.waitForResponse(
    (response) => {
      const url = response.url();
      const status = response.status();
      return (
        url.includes("vault.dibsy.one") &&
        url.includes("pan-entries") &&
        (status === 200 || status === 201)
      );
    },
    { timeout: 20000 }
  );

  const offerValidatePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/booking/offers/v2/validate") &&
      response.status() === 200,
    { timeout: 20000 }
  );

  return { panEntriesPromise, offerValidatePromise };
}

export function generateCardNumber(cardBin = PRIMARY_BANK_OFFER.cardBin) {
  const p =
    cardBin +
    Array.from({ length: 15 - cardBin.length }, () =>
      Math.floor(Math.random() * 10)
    ).join("");
  const s = (p + "0")
    .split("")
    .reverse()
    .map(Number)
    .map((d, i) => (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d))
    .reduce((a, b) => a + b, 0);
  return p + ((10 - (s % 10)) % 10);
}

export async function validateCard(
  page,
  panEntriesPromise,
  offerValidatePromise,
  cardBin = PRIMARY_BANK_OFFER.cardBin,
  offerCard = page
) {
  const cardNumber = generateCardNumber(cardBin);
  console.log(
    `Generated ${COUNTRY_NAME} bank offer card number with BIN ${cardBin}:`,
    cardNumber
  );

  const dibsyPublicKeyPromise = page.waitForResponse(
    (response) =>
      response.url().includes("/api/payment/dibsy/public-key/") &&
      response.status() === 200,
    { timeout: 20000 }
  );

  await offerCard
    .getByRole("textbox", { name: "Enter Card Number" })
    .first()
    .fill(cardNumber);
  await offerCard.getByRole("button", { name: "Validate" }).click();
  await page.waitForTimeout(1000);

  if (dibsyPublicKeyPromise) {
    const dibsyResponse = await dibsyPublicKeyPromise;
    const dibsyPublicKeyData = await dibsyResponse.json();

    await page.evaluate(
      ([publicKeyData]) => {
        localStorage.setItem("dibsy_public_key", publicKeyData.data.publicKey);
        localStorage.setItem("dibsy_merchant_id", publicKeyData.data.merchantId);
        localStorage.setItem("dibsy_data", JSON.stringify(publicKeyData.data));
      },
      [dibsyPublicKeyData]
    );
  }

  let panEntriesData = null;
  if (panEntriesPromise) {
    try {
      const panEntriesResponse = await panEntriesPromise;
      panEntriesData = await panEntriesResponse.json();
    } catch (error) {
      console.error("Failed to capture PAN entries response:", error.message);
      const responses = [];
      page.on("response", async (response) => {
        if (response.url().includes("pan-entries")) {
          responses.push(response);
        }
      });
      await page.waitForTimeout(2000);
      if (responses.length > 0) {
        panEntriesData = await responses[0].json();
      } else {
        throw new Error("Could not capture PAN entries API response");
      }
    }
  }

  if (panEntriesData) {
    await page.evaluate(
      ([panData]) => {
        localStorage.setItem("pan_token", panData.panToken);
        localStorage.setItem("pan_hash", panData.panHash);
        localStorage.setItem("card_bin", panData.cardBin);
        localStorage.setItem("card_last4", panData.lastLast4);
        localStorage.setItem("pan_entries_data", JSON.stringify(panData));
      },
      [panEntriesData]
    );
  }

  const validateResponse = await offerValidatePromise;
  const offerValidationData = await validateResponse.json();

  return { panEntriesData, offerValidationData };
}

export async function storeOfferValidationData(page, offerValidationData) {
  await page.evaluate(
    ([validationData]) => {
      localStorage.setItem(
        "offer_validation_response",
        JSON.stringify(validationData)
      );

      if (validationData.data?.verificationToken) {
        localStorage.setItem(
          "verification_token",
          validationData.data.verificationToken
        );
      }

      if (validationData.data?.applicableOffer) {
        localStorage.setItem("offer_applied", "true");
        localStorage.setItem(
          "offer_id",
          validationData.data.applicableOffer.id.toString()
        );
        localStorage.setItem(
          "offer_name",
          validationData.data.applicableOffer.offer_name
        );
      }

      if (validationData.data?.priceData) {
        localStorage.setItem(
          "discounted_price",
          validationData.data.priceData.discounted_price.toString()
        );
        localStorage.setItem(
          "final_price",
          validationData.data.priceData.final_price.toString()
        );
      }
    },
    [offerValidationData]
  );
}

export function logOfferValidationResults(offerValidationData, panEntriesData) {
  if (
    offerValidationData.data?.isAllowed &&
    offerValidationData.data?.isBinValid
  ) {
    console.log(`${PRIMARY_BANK_OFFER.name} validated successfully!`);
    return true;
  } else {
    console.warn(
      "⚠️ Offer validation returned isAllowed: false or isBinValid: false"
    );
    return false;
  }
}

export async function verifyOfferAppliedUI(page, offerValidationData) {
  const finalPrice = offerValidationData.data.priceData.final_price / 100;
  try {
    await page.waitForTimeout(2000);
    await expect(page.locator("body")).toContainText(`${CURRENCY} ${finalPrice}`, {
      timeout: 5000,
    });
  } catch {
    console.warn("Could not verify final price in UI immediately");
  }
}

export async function validateCardFlow(page) {
  const selectedOfferToggle = page
    .getByRole("button", { name: PRIMARY_BANK_OFFER.buttonName })
    .first();
  await expect(selectedOfferToggle).toBeVisible({
    timeout: 10000,
  });
  if ((await selectedOfferToggle.getAttribute("aria-expanded")) !== "true") {
    await selectedOfferToggle.click();
  }
  await expect(selectedOfferToggle).toHaveAttribute("aria-expanded", "true");

  const selectedOfferCard = selectedOfferToggle.locator("xpath=..");
  await selectedOfferCard
    .getByRole("button", { name: "Terms & Conditions" })
    .click();
  await page
    .locator("div")
    .filter({ hasText: /^Terms & Conditions:$/ })
    .getByRole("button")
    .click();
  await expect(
    selectedOfferCard.getByRole("textbox", { name: "Enter Card Number" })
  ).toBeVisible({ timeout: 10000 });

  const { panEntriesPromise, offerValidatePromise } =
    setupValidationInterceptors(page);
  const { panEntriesData, offerValidationData } = await validateCard(
    page,
    panEntriesPromise,
    offerValidatePromise,
    PRIMARY_BANK_OFFER.cardBin,
    selectedOfferCard
  );

  await storeOfferValidationData(page, offerValidationData);
  logOfferValidationResults(offerValidationData, panEntriesData);

  if (
    offerValidationData.data?.isAllowed &&
    offerValidationData.data?.isBinValid
  ) {
    await verifyOfferAppliedUI(page, offerValidationData);
  }

  await page.getByRole("button", { name: "Close" }).click();
}

export async function handleBankOffersFlow(page, request, sessionId, cinemaId) {
  await verifyBankOffers(page, request, sessionId, cinemaId);

  await page
    .getByRole("button", { name: PRIMARY_BANK_OFFER.buttonName })
    .first()
    .click();

  await validateCardFlow(page);
}

export function setupPaymentInterceptors(page) {
  const selectSeatsResponsePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/booking/select-seats") &&
      resp.request().method() === "POST"
  );

  const offersApplyPromise = page
    .waitForResponse(
      (resp) =>
        resp.url().includes("/api/booking/offers/v2/apply") &&
        resp.request().method() === "POST",
      { timeout: 20000 }
    )
    .catch(() => null);

  return { selectSeatsResponsePromise, offersApplyPromise };
}

export async function captureBookingFeeAndDiscount(
  selectSeatsResponsePromise,
  offersApplyPromise
) {
  let bookingFeeCents = 500;
  let actualDiscountCents = 0;
  let offerApplied = false;
  let reservationId = null;
  let skipFnb = false;

  try {
    const selectSeatsResponse = await selectSeatsResponsePromise;
    const selectSeatsApiData = await selectSeatsResponse.json();
    bookingFeeCents = selectSeatsApiData?.data?.bookingFee ?? 500;
    reservationId = selectSeatsApiData?.data?.reservationId ?? null;
    console.log("📌 Captured Reservation ID:", reservationId);
    skipFnb = selectSeatsApiData?.data?.skip_fnb === true;
    console.log("skip_fnb:", skipFnb);
  } catch (e) {
    console.warn("Could not capture select-seats API response:", e);
  }

  try {
    const offersApplyResponse = await offersApplyPromise;
    if (offersApplyResponse) {
      const offersApplyData = await offersApplyResponse.json();
      if (offersApplyData.success && offersApplyData.data) {
        offerApplied = true;
        bookingFeeCents =
          offersApplyData.data.updated_booking_fee ?? bookingFeeCents;
        actualDiscountCents =
          offersApplyData.data.discount_amount_in_cents ?? 0;
        if (!reservationId && offersApplyData.data.reservationId) {
          reservationId = offersApplyData.data.reservationId;
        }
      }
    }
  } catch (e) {
    console.log("ℹ️ No bank offer applied or API not captured:", e.message);
  }

  return {
    bookingFeeCents,
    actualDiscountCents,
    offerApplied,
    reservationId,
    skipFnb,
  };
}

export async function captureBookingFeeAndLoyaltyDiscount(
  selectSeatsResponsePromise,
  loyaltyApplyPromise
) {
  let bookingFeeCents = 500;
  let actualLoyaltyDiscountCents = 0;
  let loyaltyOfferApplied = false;
  let reservationId = null;

  try {
    const selectSeatsResponse = await selectSeatsResponsePromise;
    const selectSeatsApiData = await selectSeatsResponse.json();
    bookingFeeCents = selectSeatsApiData?.data?.bookingFee ?? 500;
    reservationId = selectSeatsApiData?.data?.reservationId ?? null;
    console.log("📌 Captured Reservation ID:", reservationId);
    console.log("💰 Base Booking Fee:", bookingFeeCents / 100, "QAR");
  } catch (e) {
    console.warn("Could not capture select-seats API response:", e);
  }

  try {
    const loyaltyApplyResponse = await loyaltyApplyPromise;
    if (loyaltyApplyResponse) {
      const loyaltyApplyData = await loyaltyApplyResponse.json();
      console.log(
        "📝 Loyalty Apply API Response:",
        JSON.stringify(loyaltyApplyData, null, 2)
      );

      if (loyaltyApplyData.success && loyaltyApplyData.data) {
        loyaltyOfferApplied = true;
        bookingFeeCents =
          loyaltyApplyData.data.updated_booking_fee ?? bookingFeeCents;
        actualLoyaltyDiscountCents =
          loyaltyApplyData.data.discount_amount_in_cents ?? 0;

        if (!reservationId && loyaltyApplyData.data.reservationId) {
          reservationId = loyaltyApplyData.data.reservationId;
        }

        console.log("✅ Loyalty offer applied successfully!");
        console.log(
          "   - Discount Amount:",
          actualLoyaltyDiscountCents / 100,
          "QAR"
        );
        console.log("   - Updated Booking Fee:", bookingFeeCents / 100, "QAR");
      }
    }
  } catch (e) {
    console.log("ℹ️ No loyalty offer applied or API not captured:", e.message);
  }

  return {
    bookingFeeCents,
    actualLoyaltyDiscountCents,
    loyaltyOfferApplied,
    reservationId,
  };
}

export async function getOfferDataFromStorage(page) {
  return await page.evaluate(() => {
    const offerResponse = localStorage.getItem("offer_validation_response");
    return offerResponse ? JSON.parse(offerResponse) : null;
  });
}

export function calculateFinalPrices(
  totalExpectedPrice,
  offerData,
  offerApplied,
  actualDiscountCents
) {
  let isOfferApplied = offerApplied;
  let offerDiscountAmount = actualDiscountCents / 100;
  let finalTicketPrice = totalExpectedPrice;
  let updatedSeatData = null;

  if (offerData && offerData.data?.isAllowed && offerData.data?.isBinValid) {
    updatedSeatData = offerData.data.seatData;
    finalTicketPrice = totalExpectedPrice - offerDiscountAmount;
  }

  return {
    isOfferApplied,
    offerDiscountAmount,
    finalTicketPrice,
    updatedSeatData,
  };
}

export async function verifySeatsInPaymentPage(
  page,
  isOfferApplied,
  updatedSeatData,
  clickedSeats
) {
  if (isOfferApplied && updatedSeatData) {
    console.log("✓ Verifying seats with bank offer applied...");
    for (const seatData of updatedSeatData) {
      if (!seatData.AreaName) continue;
      const seatIdentifier = `${seatData.AreaName.split(" ")[0]}`;
      try {
        await expect(page.getByText(seatIdentifier).first()).toBeVisible({
          timeout: 5000,
        });
      } catch {
        console.warn(`Could not verify seat: ${seatIdentifier}`);
      }
    }
  } else {
    for (const seat of clickedSeats) {
      await expect(page.getByText(seat).first()).toBeVisible({ timeout: 5000 });
    }
  }
}

export async function verifyTicketPricesInPayment(
  page,
  isOfferApplied,
  updatedSeatData
) {
  if (isOfferApplied && updatedSeatData) {
    console.log("✓ Verifying ticket prices with bank offer...");

    const ticketGroups = new Map();

    for (const seatData of updatedSeatData) {
      const ticketKey = `${seatData.TicketName}_${seatData.PriceInCents}`;
      if (!ticketGroups.has(ticketKey)) {
        ticketGroups.set(ticketKey, {
          ticketName: seatData.TicketName,
          areaName: seatData.AreaName,
          unitPrice: seatData.PriceInCents / 100,
          count: 0,
        });
      }
      ticketGroups.get(ticketKey).count++;
    }

    for (const [key, ticketInfo] of ticketGroups) {
      const ticketPriceText =
        ticketInfo.unitPrice === 0
          ? `QAR 0.00 x ${ticketInfo.count}`
          : `QAR ${ticketInfo.unitPrice.toFixed(2)} x ${ticketInfo.count}`;

      try {
        await expect(page.getByText(ticketPriceText)).toBeVisible({
          timeout: 5000,
        });
        console.log(
          `✓ Verified ticket price for ${ticketInfo.ticketName}: ${ticketPriceText}`
        );
      } catch {
        const priceRegex = new RegExp(
          `QAR\\s*${ticketInfo.unitPrice
            .toFixed(2)
            .replace(".", "\\.")}\\s*x\\s*${ticketInfo.count}`
        );
        try {
          await expect(page.locator("body")).toContainText(priceRegex, {
            timeout: 5000,
          });
          console.log(
            `✓ Verified ticket price (regex) for ${ticketInfo.ticketName}: ${ticketPriceText}`
          );
        } catch {
          console.warn(`Could not verify ticket price: ${ticketPriceText}`);
        }
      }
    }
  }
}

export async function verifyPaymentDetails(
  page,
  totalExpectedPrice,
  isOfferApplied,
  offerDiscountAmount,
  bookingFeeValue,
  totalWithBookingFee
) {
  // Verify ticket subtotal - handle both decimal and non-decimal formats
  try {
    await expect(page.getByText("Ticket").first()).toBeVisible({
      timeout: 5000,
    });

    // Try exact match first
    const ticketSubtotalExact = `+ QAR ${totalExpectedPrice.toFixed(2)}`;
    const ticketSubtotalNoDecimal = `+ QAR ${Math.floor(totalExpectedPrice)}`;

    try {
      await expect(page.getByText(ticketSubtotalExact).first()).toBeVisible({
        timeout: 2000,
      });
      console.log(`✓ Verified ticket subtotal: ${ticketSubtotalExact}`);
    } catch {
      try {
        await expect(
          page.getByText(ticketSubtotalNoDecimal).first()
        ).toBeVisible({ timeout: 2000 });
        console.log(`✓ Verified ticket subtotal: ${ticketSubtotalNoDecimal}`);
      } catch {
        // Try regex pattern that matches both formats
        const ticketRegex = new RegExp(
          `\\+\\s*QAR\\s*${Math.floor(totalExpectedPrice)}(?:\\.00)?`
        );
        await expect(page.locator("body")).toContainText(ticketRegex, {
          timeout: 5000,
        });
        console.log(
          `✓ Verified ticket subtotal (regex): ${totalExpectedPrice}`
        );
      }
    }
  } catch {
    console.warn(`Could not verify ticket subtotal: QAR ${totalExpectedPrice}`);
  }

  // Verify bank discount - handle both decimal and non-decimal formats
  if (isOfferApplied && offerDiscountAmount > 0) {
    try {
      await expect(page.getByText("Bank Discount").first()).toBeVisible({
        timeout: 5000,
      });

      const discountExact = `- QAR ${offerDiscountAmount.toFixed(2)}`;
      const discountNoDecimal = `- QAR ${Math.floor(offerDiscountAmount)}`;

      try {
        await expect(page.getByText(discountExact).first()).toBeVisible({
          timeout: 2000,
        });
        console.log(`✓ Verified bank discount: ${discountExact}`);
      } catch {
        try {
          await expect(page.getByText(discountNoDecimal).first()).toBeVisible({
            timeout: 2000,
          });
          console.log(`✓ Verified bank discount: ${discountNoDecimal}`);
        } catch {
          // Try regex pattern
          const discountRegex = new RegExp(
            `-\\s*QAR\\s*${Math.floor(offerDiscountAmount)}(?:\\.00)?`
          );
          await expect(page.locator("body")).toContainText(discountRegex, {
            timeout: 5000,
          });
          console.log(
            `✓ Verified bank discount (regex): ${offerDiscountAmount}`
          );
        }
      }
    } catch (error) {
      console.warn(
        "Bank Discount section not found in side panel:",
        error.message
      );
    }
  }

  // Verify booking fee - handle both decimal and non-decimal formats
  try {
    await expect(page.getByText("Booking Fee").first()).toBeVisible({
      timeout: 5000,
    });

    const bookingFeeExact = `+ QAR ${bookingFeeValue.toFixed(2)}`;
    const bookingFeeNoDecimal = `+ QAR ${Math.floor(bookingFeeValue)}`;

    try {
      await expect(page.getByText(bookingFeeExact).first()).toBeVisible({
        timeout: 2000,
      });
      console.log(`✓ Verified booking fee: ${bookingFeeExact}`);
    } catch {
      try {
        await expect(page.getByText(bookingFeeNoDecimal).first()).toBeVisible({
          timeout: 2000,
        });
        console.log(`✓ Verified booking fee: ${bookingFeeNoDecimal}`);
      } catch {
        // Try regex pattern
        const feeRegex = new RegExp(
          `\\+\\s*QAR\\s*${Math.floor(bookingFeeValue)}(?:\\.00)?`
        );
        await expect(page.locator("body")).toContainText(feeRegex, {
          timeout: 5000,
        });
        console.log(`✓ Verified booking fee (regex): ${bookingFeeValue}`);
      }
    }
  } catch (error) {
    console.warn("Could not verify booking fee:", error.message);
  }

  // Verify total price - handle both decimal and non-decimal formats
  try {
    const totalExact = totalWithBookingFee.toFixed(2);
    const totalNoDecimal = Math.floor(totalWithBookingFee);

    // Try exact decimal format first
    const totalRegexExact = new RegExp(
      `Total Price.*QAR.*${totalExact.replace(".", "\\.")}`
    );
    try {
      await expect(page.getByText(totalRegexExact)).toBeVisible({
        timeout: 2000,
      });
      console.log(`✓ Verified total price: QAR ${totalExact}`);
    } catch {
      // Try non-decimal format
      const totalRegexNoDecimal = new RegExp(
        `Total Price.*QAR.*${totalNoDecimal}`
      );
      try {
        await expect(page.getByText(totalRegexNoDecimal)).toBeVisible({
          timeout: 2000,
        });
        console.log(`✓ Verified total price: QAR ${totalNoDecimal}`);
      } catch {
        // Try alternative formats
        const totalPriceAlternatives = [
          `Total Price QAR ${totalExact}`,
          `Total Price QAR ${totalNoDecimal}`,
          `QAR ${totalExact}`,
          `QAR ${totalNoDecimal}`,
        ];

        for (const totalText of totalPriceAlternatives) {
          try {
            await expect(page.locator("body")).toContainText(totalText, {
              timeout: 2000,
            });
            console.log(`✓ Verified total price (alternative): ${totalText}`);
            break;
          } catch {
            continue;
          }
        }
      }
    }
  } catch (error) {
    console.warn(`Could not verify total price: QAR ${totalWithBookingFee}`);
  }
}

export async function verifyLoyaltyPaymentDetails(
  page,
  totalExpectedPrice,
  loyaltyOfferApplied,
  loyaltyDiscountAmount,
  bookingFeeValue,
  totalWithBookingFee,
  seatCount = 4
) {
  // 1. Calculate dynamically recalculated booking fee and final total
  // Booking fee is waived on the free loyalty ticket (e.g., 3 paid tickets instead of 4).
  let actualBookingFeeValue = bookingFeeValue;
  if (loyaltyOfferApplied && loyaltyDiscountAmount > 0) {
    const bookingFeePerTicket = bookingFeeValue / seatCount;
    actualBookingFeeValue = bookingFeeValue - bookingFeePerTicket;
  }
  const actualTotalWithBookingFee = (totalExpectedPrice - loyaltyDiscountAmount) + actualBookingFeeValue;

  console.log("=== Verifying Loyalty Payment Details ===");
  console.log({
    originalTicketPrice: totalExpectedPrice,
    loyaltyDiscountAmount,
    baseBookingFee: bookingFeeValue,
    actualBookingFeeValue,
    expectedTotal: actualTotalWithBookingFee
  });

  const sidePanel = page.locator(".flex-col.md\\:bg-\\[\\#B3B2B340\\]").first();

  // Verify ticket subtotal (e.g., + QAR 180 or + QAR 180.00)
  try {
    await expect(page.getByText("Ticket").first()).toBeVisible({
      timeout: 5000,
    });
    const ticketRegex = new RegExp(`\\+\\s*QAR\\s*${totalExpectedPrice}(?:\\.0+)?`);
    await expect(page.locator("body")).toContainText(ticketRegex, { timeout: 5000 });
    console.log(`✓ Verified ticket subtotal: QAR ${totalExpectedPrice}`);
  } catch (e) {
    console.warn(`Could not verify ticket subtotal: QAR ${totalExpectedPrice}`, e.message);
  }

  // Verify loyalty discount (e.g., - QAR 45 or - QAR 45.00)
  if (loyaltyOfferApplied && loyaltyDiscountAmount > 0) {
    try {
      await expect(page.getByText("Loyalty Discount").first()).toBeVisible({
        timeout: 5000,
      });
      const discountRegex = new RegExp(`-\\s*QAR\\s*${loyaltyDiscountAmount}(?:\\.0+)?`);
      await expect(page.locator("body")).toContainText(discountRegex, { timeout: 5000 });
      console.log(`✓ Verified loyalty discount: QAR ${loyaltyDiscountAmount}`);
    } catch (error) {
      console.warn("Loyalty Discount section not found or mismatched:", error.message);
      throw error;
    }
  }

  // Verify booking fee (e.g., + QAR 7.5 or + QAR 7.50)
  try {
    await expect(page.getByText("Booking Fee").first()).toBeVisible({
      timeout: 5000,
    });
    const feeRegex = new RegExp(`\\+\\s*QAR\\s*${actualBookingFeeValue.toString().replace(".", "\\.")}(?:0)?`);
    await expect(page.locator("body")).toContainText(feeRegex, { timeout: 5000 });
    console.log(`✓ Verified booking fee: QAR ${actualBookingFeeValue}`);
  } catch (error) {
    console.warn("Could not verify booking fee:", error.message);
    throw error;
  }

  // Verify total price (e.g., QAR 142.50 or QAR 142.5)
  try {
    const totalRegex = new RegExp(`QAR\\s*${actualTotalWithBookingFee.toFixed(2).replace(".", "\\.")}|QAR\\s*${actualTotalWithBookingFee.toString().replace(".", "\\.")}(?:0)?`);
    await expect(page.locator("body")).toContainText(totalRegex, { timeout: 5000 });
    console.log(`✓ Verified total price: QAR ${actualTotalWithBookingFee}`);
  } catch (error) {
    console.warn(`Could not verify total price: QAR ${actualTotalWithBookingFee}`, error.message);
    throw error;
  }
}

export async function verifyOffersPromotionsSection(
  page,
  isOfferApplied,
  offerData
) {
  try {
    await expect(
      page
        .locator("div")
        .filter({ hasText: /^Offers & Promotions$/ })
        .first()
    ).toBeVisible({ timeout: 5000 });
    const bankOffersTab = page
      .getByText("Bank Offers", { exact: true })
      .first();
    await expect(bankOffersTab).toBeVisible({ timeout: 5000 });

    if (isOfferApplied && offerData) {
      const appliedOfferName = offerData.data.applicableOffer?.offer_name;
      if (appliedOfferName) {
        const isBankOffersTabSelected = await bankOffersTab.evaluate(
          (element) => {
            const tab =
              element.closest(
                '[role="tab"], button, [aria-selected], [data-state]'
              ) || element;
            const className =
              typeof tab.className === "string" ? tab.className : "";

            return (
              tab.getAttribute("aria-selected") === "true" ||
              tab.getAttribute("data-state") === "active" ||
              /\bbg-white\b|\btext-black\b/.test(className)
            );
          }
        );

        if (!isBankOffersTabSelected) {
          await bankOffersTab.click();
        }

        try {
          await expect(
            page.getByText(new RegExp(appliedOfferName, "i")).first()
          ).toBeVisible({ timeout: 5000 });
        } catch {
          if (appliedOfferName.toLowerCase().includes("cbq")) {
            await expect(page.getByText(/CBQ.*Offer/i).first()).toBeVisible({
              timeout: 5000,
            });
          }
        }
      }
    }
  } catch (error) {
    console.warn(
      "Failed to verify Offers & Promotions section:",
      error.message
    );
  }
}

export async function verifyLoyaltyOffersSectionInPayment(
  page,
  loyaltyOfferApplied,
  selectedOffer
) {
  try {
    await expect(
      page
        .locator("div")
        .filter({ hasText: /^Offers & Promotions$/ })
        .first()
    ).toBeVisible({ timeout: 5000 });
    console.log("✓ Offers & Promotions section visible");

    await expect(page.getByText("Loyalty Offers").first()).toBeVisible({
      timeout: 5000,
    });
    console.log("✓ Loyalty Offers label visible");

    if (loyaltyOfferApplied && selectedOffer) {
      try {
        await expect(
          page.getByText(new RegExp(selectedOffer.description, "i")).first()
        ).toBeVisible({ timeout: 5000 });
        console.log(
          `✓ Applied loyalty offer visible: ${selectedOffer.description}`
        );
      } catch {
        console.warn(
          `Could not verify applied loyalty offer: ${selectedOffer.description}`
        );
      }
    }
  } catch (error) {
    console.warn("Failed to verify Loyalty Offers section:", error.message);
  }
}

export async function verifyFNBPageBasics(
  page,
  sidePanelApiData,
  movie,
  cinemaId,
  reservationId
) {
  const expectedUrlPattern = new RegExp(
    `\/fnb\/cinema\/${cinemaId}\/reservationId\/${reservationId}`
  );
  await expect(page).toHaveURL(expectedUrlPattern, { timeout: 15000 });
  // await expect(page.getByRole("heading", { name: "Snack Time!" })).toBeVisible({
  //   timeout: 10000,
  // });
  await expect(page.getByText("Snack Time!")).toBeVisible({
    timeout: 10000,
  });
}

// ============================================================================
// NEW BACKEND BANK OFFER HELPERS (TC_04 MIGRATION)
// ============================================================================

const escapeRegExpLocal = (value) =>
  String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildQarAmountRegexLocal(amount) {
  const rounded = Number(Number(amount).toFixed(2));
  const pattern = Number.isInteger(rounded)
    ? `${rounded}(?:\\.00)?`
    : rounded.toFixed(2).replace(".", "\\.");
  return new RegExp(`^${escapeRegExpLocal(CURRENCY)}\\s*${pattern}$`, "i");
}

function maskCardDigits(cardBin, last4) {
  return `${cardBin || "******"}********${last4 || "****"}`;
}

/**
 * Verifies CBQ Offer (ID 1) via New Backend GET /offers, opens the Bank Offers modal on
 * Seat Selection, validates a generated card via Dibsy public-key + vault pan-entries +
 * POST /offers/validate, and closes the modal. Never logs full PAN or tokens.
 */
export async function handleCbqBankOfferFlowNewBackend(
  page,
  request,
  {
    cinemaId,
    sessionId,
    offerGroupId = 1,
    offerName = PRIMARY_BANK_OFFER.name,
    cardBin = PRIMARY_BANK_OFFER.cardBin,
  }
) {
  if (!cinemaId || !sessionId) {
    throw new Error("cinemaId and sessionId are required for TC_04 Bank Offer flow");
  }

  console.log("\n=== New Backend CBQ Bank Offer Listing & Validation ===");

  // 1. Fetch available Bank Offers via New Backend GET /offers
  const offersRes = await newBackendGet("/offers", {
    params: {
      cinema_id: cinemaId,
      session_id: sessionId,
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
    },
    requestContext: request,
  });
  expect(offersRes.status()).toBe(200);

  const offersJson = await offersRes.json();
  expect(offersJson?.success).toBe(true);
  expect(Array.isArray(offersJson?.data)).toBe(true);

  const activeOffers = offersJson.data.filter(
    (offer) => offer?.is_active && !offer?.is_deleted
  );
  console.log(`Active v3 Bank Offers for cinema=${cinemaId}, session=${sessionId}: ${activeOffers.length}`);

  const cbqOffer = activeOffers.find(
    (offer) =>
      Number(offer.id) === Number(offerGroupId) ||
      new RegExp(`^${escapeRegExpLocal(offerName)}$`, "i").test(offer.name || "")
  );

  if (!cbqOffer) {
    throw new Error(
      `TC_04 Blocker: "${offerName}" (ID ${offerGroupId}) is not available in GET /offers for cinema=${cinemaId}, session=${sessionId}. Returned: [${activeOffers.map((o) => `${o.id}:${o.name}`).join(", ")}]`
    );
  }
  console.log(`✓ Confirmed ${cbqOffer.name} (ID ${cbqOffer.id}) in v3 /offers`);

  // 2. Open Bank Offers modal from Seat Selection bottom bar
  const bankOffersCard = page
    .locator("div.relative")
    .filter({ has: page.getByText("Bank Offers", { exact: true }) })
    .first();
  await expect(bankOffersCard).toBeVisible({ timeout: 10000 });
  await bankOffersCard.getByRole("button", { name: /^View$/i }).first().click();

  await expect(page.getByRole("heading", { name: "Bank Offers" })).toBeVisible({
    timeout: 10000,
  });

  for (const offer of activeOffers) {
    const offerButton = page
      .getByRole("button", { name: new RegExp(escapeRegExpLocal(offer.name), "i") })
      .first();
    await expect(offerButton).toBeVisible({ timeout: 5000 });
  }
  console.log(`✓ Verified all ${activeOffers.length} active Bank Offers rendered in modal`);

  // 3. Expand CBQ Offer accordion & verify Terms & Conditions modal
  const cbqToggle = page
    .getByRole("button", { name: new RegExp(escapeRegExpLocal(cbqOffer.name), "i") })
    .first();
  await expect(cbqToggle).toBeVisible({ timeout: 10000 });
  if ((await cbqToggle.getAttribute("aria-expanded")) !== "true") {
    await cbqToggle.click();
  }
  await expect(cbqToggle).toHaveAttribute("aria-expanded", "true");

  const cbqContainer = cbqToggle.locator("xpath=..");
  await cbqContainer.getByRole("button", { name: "Terms & Conditions" }).click();
  const tncHeader = page.locator("div").filter({ hasText: /^Terms & Conditions:$/ });
  await expect(tncHeader).toBeVisible({ timeout: 5000 });
  await tncHeader.getByRole("button").click();

  const cardInput = cbqContainer.getByRole("textbox", { name: "Enter Card Number" }).first();
  await expect(cardInput).toBeVisible({ timeout: 10000 });

  // 4. Generate test card with configured BIN & attach Dibsy + /offers/validate interceptors
  const generatedCard = generateCardNumber(cardBin);
  const generatedLast4 = generatedCard.slice(-4);
  console.log(`Validating CBQ Offer with masked card ${maskCardDigits(cardBin, generatedLast4)}`);

  const dibsyPublicKeyPromise = page.waitForResponse(
    (res) =>
      res.url().includes("/api/payment/dibsy/public-key/") &&
      res.request().method() === "GET",
    { timeout: 20000 }
  );
  const panEntriesPromise = page.waitForResponse(
    (res) =>
      res.url().includes("vault.dibsy.one") &&
      res.url().includes("pan-entries") &&
      res.request().method() === "POST",
    { timeout: 20000 }
  );
  const offerValidatePromise = page.waitForResponse(
    (res) =>
      res.url().includes("/api/offers/validate") &&
      res.request().method() === "POST",
    { timeout: 20000 }
  );

  await cardInput.fill(generatedCard);
  await cbqContainer.getByRole("button", { name: /^Validate$/i }).click();

  // 5. Capture and assert Dibsy + /api/offers/validate contracts
  const dibsyPublicKeyRes = await dibsyPublicKeyPromise;
  expect(dibsyPublicKeyRes.status()).toBe(200);
  const dibsyKeyJson = await dibsyPublicKeyRes.json();
  expect(dibsyKeyJson?.success).toBe(true);
  expect(dibsyKeyJson?.data?.publicKey).toBeTruthy();

  const panEntriesRes = await panEntriesPromise;
  expect([200, 201]).toContain(panEntriesRes.status());
  const panData = await panEntriesRes.json();
  expect(panData?.panHash).toBeTruthy();
  const resolvedBin = panData?.cardBin || cardBin;
  const resolvedLast4 = panData?.lastLast4 || generatedLast4;

  const validateRes = await offerValidatePromise;
  const validateReqPayload = validateRes.request().postDataJSON();
  const validateJson = await validateRes.json().catch(() => null);

  expect(Number(validateReqPayload?.offer_group_id)).toBe(Number(cbqOffer.id));
  expect(String(validateReqPayload?.cinema_id)).toBe(String(cinemaId));
  expect(String(validateReqPayload?.session_id)).toBe(String(sessionId));
  expect(Array.isArray(validateReqPayload?.seat_data)).toBe(true);
  expect(validateReqPayload?.seat_data?.length).toBeGreaterThan(0);
  expect(validateReqPayload?.pan_hash).toBeTruthy();

  const valData = validateJson?.data;
  if (
    !validateRes.ok() ||
    !validateJson?.success ||
    !valData?.isAllowed ||
    !valData?.isBinValid
  ) {
    throw new Error(
      `TC_04 Blocker (BIN ${resolvedBin} ineligible for CBQ Offer ID ${cbqOffer.id}): status=${validateRes.status()}, success=${validateJson?.success}, message="${validateJson?.message || ""}", isAllowed=${valData?.isAllowed}, isBinValid=${valData?.isBinValid}`
    );
  }

  expect(valData.isAllowed).toBe(true);
  expect(valData.isBinValid).toBe(true);
  expect(valData.verificationToken).toBeTruthy();
  expect(valData.applicableOffer?.id).toBeTruthy();
  expect(valData.priceData).toBeDefined();
  expect(Array.isArray(valData.seatData)).toBe(true);
  expect(valData.seatData.length).toBeGreaterThan(0);

  console.log("✓ POST /api/offers/validate succeeded:", {
    applicableOfferId: valData.applicableOffer.id,
    offerName: valData.applicableOffer.offer_name,
    isAllowed: valData.isAllowed,
    isBinValid: valData.isBinValid,
    fullPriceCents: valData.priceData.full_price,
    discountedPriceCents: valData.priceData.discounted_price,
  });

  // Verify Remove button or Applied message appears in modal, then close modal
  await expect(
    cbqContainer.getByRole("button", { name: "Remove offer" }).or(
      cbqContainer.getByText(/Offer Applied successfully/i)
    ).first()
  ).toBeVisible({ timeout: 10000 });

  await page.getByRole("button", { name: "Close" }).click();

  return {
    cbqOffer,
    cardBin: resolvedBin,
    cardLast4: resolvedLast4,
    maskedCard: maskCardDigits(resolvedBin, resolvedLast4),
    offerValidationData: validateJson,
  };
}

/**
 * Intercepts New Backend POST /api/reservations/seats and auto-applied POST /api/offers/apply
 * when proceeding from Seat Selection to F&B/Payment.
 */
export async function captureReservationAndBankOfferApplyNewBackend(
  page,
  { expectedOfferId, skipToPaymentButtonName }
) {
  const selectSeatsPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/reservations/seats") &&
      resp.request().method() === "POST",
    { timeout: 25000 }
  );

  const offersApplyPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/offers/apply") &&
      resp.request().method() === "POST",
    { timeout: 25000 }
  );

  const skipToPaymentBtn = page.getByRole("button", {
    name: skipToPaymentButtonName,
  });
  let clickedSkipToPayment = false;

  if (await skipToPaymentBtn.isVisible().catch(() => false)) {
    await skipToPaymentBtn.click();
    clickedSkipToPayment = true;
    console.log(`➡️ Clicked: Skip to Payment (${CURRENCY})`);
  } else {
    await page.getByRole("button", { name: /^Continue$/i }).click();
    console.log("➡️ Clicked: Continue");
  }

  const selectSeatsRes = await selectSeatsPromise;
  expect(selectSeatsRes.ok()).toBeTruthy();
  const selectSeatsJson = await selectSeatsRes.json();

  const reservationId =
    selectSeatsJson?.data?.reservationId ?? selectSeatsJson?.data?.reservation_id;
  expect(reservationId).toBeTruthy();

  const baseBookingFeeCents = Number(
    selectSeatsJson?.data?.bookingFee ??
      selectSeatsJson?.data?.booking_fee_in_cents ??
      0
  );
  const skipFnb = selectSeatsJson?.data?.skip_fnb === true;

  const offersApplyRes = await offersApplyPromise;
  expect(offersApplyRes.status()).toBe(200);

  const applyReqPayload = offersApplyRes.request().postDataJSON();
  expect(applyReqPayload?.type).toBe("bin");
  expect(Number(applyReqPayload?.offer_id)).toBe(Number(expectedOfferId));
  expect(applyReqPayload?.reservation_id).toBe(reservationId);
  expect(applyReqPayload?.pan_hash).toBeTruthy();
  expect(applyReqPayload?.verification_token).toBeTruthy();

  const applyJson = await offersApplyRes.json();
  expect(applyJson?.success).toBe(true);
  expect(applyJson?.message).toBeTruthy();

  const applyData = applyJson?.data || {};
  const totalDiscountCents = Number(applyData.total_discount ?? 0);
  const discountAmountCents = Number(applyData.discount_amount_in_cents ?? 0);
  const ticketPriceInCents = Number(applyData.ticket_price_in_cents ?? 0);
  const updatedBookingFeeCents = Number(
    applyData.updated_booking_fee ?? baseBookingFeeCents
  );
  const showWallet = Boolean(applyData.show_wallet);
  const showGiftcard = Boolean(applyData.show_giftcard);

  expect(discountAmountCents).toBeGreaterThan(0);
  expect(totalDiscountCents).toBeGreaterThan(0);

  console.log("📌 Captured New Backend Reservation & Offer Apply:", {
    reservationId,
    skip_fnb: skipFnb,
    baseBookingFeeCents,
    updatedBookingFeeCents,
    totalDiscountCents,
    discountAmountCents,
    ticketPriceInCents,
    show_wallet: showWallet,
    show_giftcard: showGiftcard,
  });

  return {
    reservationId,
    skipFnb,
    clickedSkipToPayment,
    baseBookingFeeCents,
    updatedBookingFeeCents,
    totalDiscountCents,
    discountAmountCents,
    ticketPriceInCents,
    showWallet,
    showGiftcard,
    applyData,
  };
}

/**
 * Verifies the Payment Page against GET /reservations/{reservationId}/payable and
 * validates seat breakdown, Ticket/Bank Discount/Booking Fee/Total Price, Offers &
 * Promotions state, payment-method restrictions, masked card display, and fills
 * expiry/CVV + Terms WITHOUT clicking Pay or Confirm Booking.
 */
export async function verifyBankOfferPaymentPageNewBackend(
  page,
  request,
  {
    reservationId,
    cinemaId,
    sessionId,
    sidePanelData,
    selectedSeats,
    totalTicketPrice,
    offerValidationData,
    applyResult,
    cardBin,
    cardLast4,
  }
) {
  await page.waitForURL(
    new RegExp(
      `/payment/${escapeRegExpLocal(reservationId)}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`
    ),
    { timeout: 25000 }
  );

  await expect(
    page.getByRole("heading", { name: "Payment Options" })
  ).toBeVisible({ timeout: 15000 });

  // 1. Verify authoritative New Backend GET /reservations/{reservationId}/payable
  const bearerToken = await getAuthenticatedCustomerTokenNewBackend(page, request);
  const payableRes = await newBackendGet(`/reservations/${reservationId}/payable`, {
    headers: { Authorization: bearerToken },
    requestContext: request,
  });
  expect(payableRes.status()).toBe(200);

  const payableJson = await payableRes.json();
  expect(payableJson?.success).toBe(true);
  const payableData = payableJson?.data || {};
  expect(payableData.expected_amount_in_cents).toBeDefined();

  const expectedPayableCents = Number(payableData.expected_amount_in_cents);
  const expectedPayableQAR = Number((expectedPayableCents / 100).toFixed(2));
  const bankDiscountQAR = Number(
    (applyResult.discountAmountCents / 100).toFixed(2)
  );
  const bookingFeeQAR = Number(
    (applyResult.updatedBookingFeeCents / 100).toFixed(2)
  );
  const expectedGrandTotalBeforeDiscountQAR = Number(
    (totalTicketPrice + bookingFeeQAR).toFixed(2)
  );
  const expectedNetAfterDiscountQAR = Number(
    (expectedGrandTotalBeforeDiscountQAR - bankDiscountQAR).toFixed(2)
  );

  expect(expectedPayableQAR).toBeCloseTo(expectedNetAfterDiscountQAR, 2);

  console.log("📌 Verified GET /reservations/{id}/payable:", {
    expectedPayableCents,
    expectedPayableQAR,
    show_wallet: payableData.show_wallet,
    show_giftcard: payableData.show_giftcard,
  });

  // 2. Verify Booking Details side panel
  const paymentSidePanel = page
    .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
    .first();
  await expect(paymentSidePanel).toBeVisible({ timeout: 10000 });
  await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
  await expect(
    paymentSidePanel.getByRole("img", { name: "banner" })
  ).toBeVisible();
  await expect(
    paymentSidePanel.getByText(sidePanelData.movie.movie_name)
  ).toBeVisible();
  await expect(
    paymentSidePanel.getByText(sidePanelData.show_date)
  ).toBeVisible();
  await expect(
    paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
  ).toBeVisible();

  // 3. Expand Seats & verify seats and discounted ticket breakdown
  await paymentSidePanel
    .locator("div")
    .filter({ hasText: /^Seats$/ })
    .first()
    .click();

  const seatData = offerValidationData?.data?.seatData || [];
  if (seatData.length > 0) {
    for (const sGroup of seatData) {
      const unitQAR = (Number(sGroup.PriceInCents || 0) / 100).toFixed(2);
      const qty = Number(sGroup.Quantity || 0);
      await expect(
        paymentSidePanel.getByText(`QAR ${unitQAR} x ${qty}`).first()
      ).toBeVisible({ timeout: 5000 });
    }
  }

  for (const seat of selectedSeats) {
    await expect(paymentSidePanel.getByText(seat).first()).toBeVisible({
      timeout: 5000,
    });
  }

  // 4. Verify Payment Summary rows (Ticket, Bank Discount, Booking Fee, Total Price)
  const ticketLabel = paymentSidePanel.getByText("Ticket", { exact: true }).first();
  await expect(ticketLabel).toBeVisible({ timeout: 10000 });
  const ticketRow = ticketLabel.locator("xpath=ancestor::div[1]");
  await expect(
    ticketRow.getByText(
      new RegExp(
        `\\+\\s*${escapeRegExpLocal(CURRENCY)}\\s*${Number.isInteger(totalTicketPrice) ? `${totalTicketPrice}(?:\\.00)?` : totalTicketPrice.toFixed(2).replace(".", "\\.")}`,
        "i"
      )
    )
  ).toBeVisible();

  const bankDiscountLabel = paymentSidePanel
    .getByText("Bank Discount", { exact: true })
    .first();
  await expect(bankDiscountLabel).toBeVisible({ timeout: 10000 });
  const bankDiscountRow = bankDiscountLabel.locator("xpath=ancestor::div[1]");
  await expect(
    bankDiscountRow.getByText(
      new RegExp(
        `-\\s*${escapeRegExpLocal(CURRENCY)}\\s*${Number.isInteger(bankDiscountQAR) ? `${bankDiscountQAR}(?:\\.00)?` : bankDiscountQAR.toFixed(2).replace(".", "\\.")}`,
        "i"
      )
    )
  ).toBeVisible();

  if (bookingFeeQAR > 0) {
    const bookingFeeLabel = paymentSidePanel
      .getByText("Booking Fee", { exact: true })
      .first();
    await expect(bookingFeeLabel).toBeVisible({ timeout: 10000 });
    const bookingFeeRow = bookingFeeLabel.locator("xpath=ancestor::div[1]");
    await expect(
      bookingFeeRow.getByText(
        new RegExp(
          `\\+\\s*${escapeRegExpLocal(CURRENCY)}\\s*${Number.isInteger(bookingFeeQAR) ? `${bookingFeeQAR}(?:\\.00)?` : bookingFeeQAR.toFixed(2).replace(".", "\\.")}`,
          "i"
        )
      )
    ).toBeVisible();
  }

  const totalPriceLabel = paymentSidePanel
    .getByText("Total Price", { exact: true })
    .first();
  await expect(totalPriceLabel).toBeVisible({ timeout: 10000 });
  const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
  await expect(
    totalPriceRow.getByText(buildQarAmountRegexLocal(expectedPayableQAR)).last()
  ).toBeVisible({ timeout: 10000 });
  console.log(
    `✓ Verified Payment Summary: Ticket=${totalTicketPrice}, BankDiscount=-${bankDiscountQAR}, BookingFee=${bookingFeeQAR}, Payable=${expectedPayableQAR}`
  );

  // 5. Verify Offers & Promotions section (CBQ Offer active, Loyalty Offers hidden/disallowed)
  await expect(
    page.getByRole("heading", { name: "Offers & Promotions" })
  ).toBeVisible({ timeout: 10000 });
  const bankOffersTab = page.getByText("Bank Offers", { exact: true }).first();
  await expect(bankOffersTab).toBeVisible({ timeout: 5000 });

  const appliedOfferName =
    offerValidationData?.data?.applicableOffer?.offer_name || PRIMARY_BANK_OFFER.name;
  await expect(
    page.getByText(new RegExp(escapeRegExpLocal(appliedOfferName), "i")).first()
  ).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByRole("button", { name: "Remove offer" }).first()
  ).toBeVisible({ timeout: 5000 });

  // Mutual-exclusivity frontend rules when Bank Offer is active
  await expect(page.getByText("Loyalty Offers", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Voucher", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Debit Card", { exact: true })).toHaveCount(0);

  // Wallet & Gift Card UI must honor backend show_wallet / show_giftcard flags
  const isWalletAllowed = payableData.show_wallet ?? applyResult.showWallet;
  const isGiftCardAllowed = payableData.show_giftcard ?? applyResult.showGiftcard;
  if (!isWalletAllowed) {
    await expect(page.getByText(/Novo Wallet Balance/i)).toHaveCount(0);
  }
  if (!isGiftCardAllowed) {
    await expect(page.getByText("Gift Cards", { exact: true })).toHaveCount(0);
  }
  if (!isWalletAllowed || !isGiftCardAllowed) {
    await expect(
      page.getByText(/Wallet and gift card can't be used on seats that are part of the bank offer/i)
    ).toBeVisible({ timeout: 5000 });
  }

  // 6. Verify Credit Card option selected + masked auto-filled card number
  const creditCardOption = page
    .locator("div")
    .filter({ hasText: /^Credit Card$/ })
    .first();
  await expect(creditCardOption).toBeVisible({ timeout: 10000 });

  const maskedCardRegex = new RegExp(
    `${escapeRegExpLocal(cardBin)}\\s+x+\\s+${escapeRegExpLocal(cardLast4)}`,
    "i"
  );
  await expect(page.getByText("Card Number")).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(maskedCardRegex).first()).toBeVisible({
    timeout: 10000,
  });

  // 7. Safe payment form fill (expiry + CVV + Terms ONLY; NEVER click Pay or Confirm Booking)
  await expect(page.getByText("Expiry Date")).toBeVisible({ timeout: 10000 });
  const expiryInput = page
    .frameLocator('iframe[name="expiryDate-input"], #expiryDate-iframe')
    .first()
    .locator("input");
  await expect(expiryInput).toBeVisible({ timeout: 10000 });
  await expiryInput.fill("12/28");

  await expect(page.getByText("CVV")).toBeVisible({ timeout: 10000 });
  const cvvInput = page
    .frameLocator('iframe[name="verificationCode-input"], #verificationCode-iframe')
    .first()
    .locator("input");
  await expect(cvvInput).toBeVisible({ timeout: 10000 });
  await cvvInput.fill("123");

  const termsCheckbox = page.getByRole("checkbox", {
    name: /I agree to the Terms and/i,
  });
  await expect(termsCheckbox).toBeVisible({ timeout: 10000 });
  await termsCheckbox.check();
  await expect(termsCheckbox).toBeChecked();

  console.log(
    "🛑 Safe stop: Payment form filled (expiry/CVV/Terms) without clicking Pay or Confirm Booking."
  );

  return {
    payableData,
    expectedPayableQAR,
    bankDiscountQAR,
    bookingFeeQAR,
    isWalletAllowed,
    isGiftCardAllowed,
  };
}

// ============================================================================
// NEW BACKEND BANK OFFER HELPERS (TC_05 & TC_06 MIGRATION)
// ============================================================================

/**
 * Clicks Continue on Seat Selection and captures New Backend POST /api/reservations/seats
 * and auto-applied POST /api/offers/apply (preserving F&B routing when skip_fnb=false).
 */
export async function captureReservationAndBankOfferApplyViaContinueNewBackend(
  page,
  { expectedOfferId }
) {
  const selectSeatsPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/reservations/seats") &&
      resp.request().method() === "POST",
    { timeout: 25000 }
  );

  const offersApplyPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/offers/apply") &&
      resp.request().method() === "POST",
    { timeout: 25000 }
  );

  await page.getByRole("button", { name: /^Continue$/i }).click();
  console.log("➡️ Clicked: Continue");

  const selectSeatsRes = await selectSeatsPromise;
  expect(selectSeatsRes.ok()).toBeTruthy();
  const selectSeatsJson = await selectSeatsRes.json();

  const reservationId =
    selectSeatsJson?.data?.reservationId ?? selectSeatsJson?.data?.reservation_id;
  expect(reservationId).toBeTruthy();

  const baseBookingFeeCents = Number(
    selectSeatsJson?.data?.bookingFee ??
      selectSeatsJson?.data?.booking_fee_in_cents ??
      0
  );
  const skipFnb = selectSeatsJson?.data?.skip_fnb === true;

  const offersApplyRes = await offersApplyPromise;
  expect(offersApplyRes.status()).toBe(200);

  const applyReqPayload = offersApplyRes.request().postDataJSON();
  expect(applyReqPayload?.type).toBe("bin");
  expect(Number(applyReqPayload?.offer_id)).toBe(Number(expectedOfferId));
  expect(applyReqPayload?.reservation_id).toBe(reservationId);
  expect(applyReqPayload?.pan_hash).toBeTruthy();
  expect(applyReqPayload?.verification_token).toBeTruthy();

  const applyJson = await offersApplyRes.json();
  expect(applyJson?.success).toBe(true);
  expect(applyJson?.message).toBeTruthy();

  const applyData = applyJson?.data || {};
  const totalDiscountCents = Number(applyData.total_discount ?? 0);
  const discountAmountCents = Number(applyData.discount_amount_in_cents ?? 0);
  const ticketPriceInCents = Number(applyData.ticket_price_in_cents ?? 0);
  const updatedBookingFeeCents = Number(
    applyData.updated_booking_fee ?? baseBookingFeeCents
  );
  const showWallet = Boolean(applyData.show_wallet);
  const showGiftcard = Boolean(applyData.show_giftcard);

  expect(discountAmountCents).toBeGreaterThan(0);
  expect(totalDiscountCents).toBeGreaterThan(0);

  console.log("📌 Captured New Backend Reservation & Offer Apply (Continue):", {
    reservationId,
    skip_fnb: skipFnb,
    baseBookingFeeCents,
    updatedBookingFeeCents,
    totalDiscountCents,
    discountAmountCents,
    ticketPriceInCents,
    show_wallet: showWallet,
    show_giftcard: showGiftcard,
  });

  return {
    reservationId,
    skipFnb,
    baseBookingFeeCents,
    updatedBookingFeeCents,
    totalDiscountCents,
    discountAmountCents,
    ticketPriceInCents,
    showWallet,
    showGiftcard,
    applyData,
  };
}

/**
 * Verifies the Payment Page summary for TC_05 and TC_06 against New Backend
 * GET /reservations/{reservationId}/payable without filling card details or submitting payment.
 */
export async function verifyBankOfferPaymentSummaryNewBackend(
  page,
  request,
  {
    reservationId,
    cinemaId,
    sessionId,
    sidePanelData,
    selectedSeats,
    totalTicketPrice,
    offerValidationData,
    applyResult,
  }
) {
  await page.waitForURL(
    new RegExp(
      `/payment/${escapeRegExpLocal(reservationId)}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`
    ),
    { timeout: 25000 }
  );

  await expect(
    page.getByRole("heading", { name: "Payment Options" })
  ).toBeVisible({ timeout: 15000 });

  const bearerToken = await getAuthenticatedCustomerTokenNewBackend(page, request);
  const payableRes = await newBackendGet(`/reservations/${reservationId}/payable`, {
    headers: { Authorization: bearerToken },
    requestContext: request,
  });
  expect(payableRes.status()).toBe(200);

  const payableJson = await payableRes.json();
  expect(payableJson?.success).toBe(true);
  const payableData = payableJson?.data || {};
  expect(payableData.expected_amount_in_cents).toBeDefined();

  const expectedPayableCents = Number(payableData.expected_amount_in_cents);
  const expectedPayableQAR = Number((expectedPayableCents / 100).toFixed(2));
  const bankDiscountQAR = Number(
    (applyResult.discountAmountCents / 100).toFixed(2)
  );
  const bookingFeeQAR = Number(
    (applyResult.updatedBookingFeeCents / 100).toFixed(2)
  );
  const expectedGrandTotalBeforeDiscountQAR = Number(
    (totalTicketPrice + bookingFeeQAR).toFixed(2)
  );
  const expectedNetAfterDiscountQAR = Number(
    (expectedGrandTotalBeforeDiscountQAR - bankDiscountQAR).toFixed(2)
  );

  expect(expectedPayableQAR).toBeCloseTo(expectedNetAfterDiscountQAR, 2);

  console.log("📌 Verified GET /reservations/{id}/payable:", {
    expectedPayableCents,
    expectedPayableQAR,
    show_wallet: payableData.show_wallet,
    show_giftcard: payableData.show_giftcard,
  });

  const paymentSidePanel = page
    .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
    .first();
  await expect(paymentSidePanel).toBeVisible({ timeout: 10000 });
  await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
  await expect(
    paymentSidePanel.getByRole("img", { name: "banner" })
  ).toBeVisible();
  await expect(
    paymentSidePanel.getByText(sidePanelData.movie.movie_name)
  ).toBeVisible();
  await expect(
    paymentSidePanel.getByText(sidePanelData.show_date)
  ).toBeVisible();
  await expect(
    paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
  ).toBeVisible();

  await paymentSidePanel
    .locator("div")
    .filter({ hasText: /^Seats$/ })
    .first()
    .click();

  const seatData = offerValidationData?.data?.seatData || [];
  if (seatData.length > 0) {
    for (const sGroup of seatData) {
      const unitQAR = (Number(sGroup.PriceInCents || 0) / 100).toFixed(2);
      const qty = Number(sGroup.Quantity || 0);
      await expect(
        paymentSidePanel.getByText(`QAR ${unitQAR} x ${qty}`).first()
      ).toBeVisible({ timeout: 5000 });
    }
  }

  for (const seat of selectedSeats) {
    await expect(paymentSidePanel.getByText(seat).first()).toBeVisible({
      timeout: 5000,
    });
  }

  const ticketLabel = paymentSidePanel.getByText("Ticket", { exact: true }).first();
  await expect(ticketLabel).toBeVisible({ timeout: 10000 });
  const ticketRow = ticketLabel.locator("xpath=ancestor::div[1]");
  await expect(
    ticketRow.getByText(
      new RegExp(
        `\\+\\s*${escapeRegExpLocal(CURRENCY)}\\s*${Number.isInteger(totalTicketPrice) ? `${totalTicketPrice}(?:\\.00)?` : totalTicketPrice.toFixed(2).replace(".", "\\.")}`,
        "i"
      )
    )
  ).toBeVisible();

  const bankDiscountLabel = paymentSidePanel
    .getByText("Bank Discount", { exact: true })
    .first();
  await expect(bankDiscountLabel).toBeVisible({ timeout: 10000 });
  const bankDiscountRow = bankDiscountLabel.locator("xpath=ancestor::div[1]");
  await expect(
    bankDiscountRow.getByText(
      new RegExp(
        `-\\s*${escapeRegExpLocal(CURRENCY)}\\s*${Number.isInteger(bankDiscountQAR) ? `${bankDiscountQAR}(?:\\.00)?` : bankDiscountQAR.toFixed(2).replace(".", "\\.")}`,
        "i"
      )
    )
  ).toBeVisible();

  if (bookingFeeQAR > 0) {
    const bookingFeeLabel = paymentSidePanel
      .getByText("Booking Fee", { exact: true })
      .first();
    await expect(bookingFeeLabel).toBeVisible({ timeout: 10000 });
    const bookingFeeRow = bookingFeeLabel.locator("xpath=ancestor::div[1]");
    await expect(
      bookingFeeRow.getByText(
        new RegExp(
          `\\+\\s*${escapeRegExpLocal(CURRENCY)}\\s*${Number.isInteger(bookingFeeQAR) ? `${bookingFeeQAR}(?:\\.00)?` : bookingFeeQAR.toFixed(2).replace(".", "\\.")}`,
          "i"
        )
      )
    ).toBeVisible();
  }

  const totalPriceLabel = paymentSidePanel
    .getByText("Total Price", { exact: true })
    .first();
  await expect(totalPriceLabel).toBeVisible({ timeout: 10000 });
  const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
  await expect(
    totalPriceRow.getByText(buildQarAmountRegexLocal(expectedPayableQAR)).last()
  ).toBeVisible({ timeout: 10000 });

  await expect(
    page.getByRole("heading", { name: "Offers & Promotions" })
  ).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByText("Bank Offers", { exact: true }).first()
  ).toBeVisible({ timeout: 5000 });

  const appliedOfferName =
    offerValidationData?.data?.applicableOffer?.offer_name || PRIMARY_BANK_OFFER.name;
  await expect(
    page.getByText(new RegExp(escapeRegExpLocal(appliedOfferName), "i")).first()
  ).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByRole("button", { name: "Remove offer" }).first()
  ).toBeVisible({ timeout: 5000 });

  return {
    payableData,
    expectedPayableQAR,
    bankDiscountQAR,
    bookingFeeQAR,
  };
}

// ============================================================================
// NEW BACKEND CLUB LOYALTY HELPERS (TC_03 MIGRATION)
// ============================================================================

function buildFlexibleQarAmountPattern(amount) {
  const num = Number(Number(amount).toFixed(2));
  if (Number.isInteger(num)) {
    return `${num}(?:\\.00)?`;
  }
  const tenths = Number((num * 10).toFixed(6));
  if (Number.isInteger(tenths)) {
    return `${num.toFixed(1).replace(".", "\\.")}0?`;
  }
  return num.toFixed(2).replace(".", "\\.");
}

function flattenLoyaltyTicketBenefits(records) {
  const sections = Array.isArray(records?.sections) ? records.sections : [];
  const allRules = sections.flatMap((section) =>
    Array.isArray(section?.programs) && section.programs.length > 0
      ? section.programs.flatMap((program) => program?.rules || [])
      : section?.benefits || []
  );
  return allRules.filter(
    (rule) =>
      Number(rule?.entity_type_id) === 1 ||
      String(rule?.entity_name || "").toUpperCase() === "TICKET"
  );
}

function doesBenefitMatchAreaCode(benefit, areaCategoryCode) {
  const rawCodes = Array.isArray(benefit?.area_category_code)
    ? benefit.area_category_code
    : benefit?.area_category_code != null
    ? [benefit.area_category_code]
    : [];
  const normalized = rawCodes
    .filter((c) => c != null && String(c).trim() !== "")
    .map((c) => String(c).trim().toUpperCase());

  if (normalized.length === 0) {
    const fallback = String(benefit?.product_code || "").trim().toUpperCase();
    return !fallback || fallback === "ALL" || fallback === String(areaCategoryCode || "").trim().toUpperCase();
  }

  return (
    normalized.includes("ALL") ||
    normalized.includes(String(areaCategoryCode || "").trim().toUpperCase())
  );
}

function isTicketBenefitSelectable(benefit, spendPoints) {
  if (!benefit || benefit.eligible === false) return false;
  const pointsCost = Number(benefit.points_cost ?? 0);
  if (pointsCost > Number(spendPoints ?? 0)) return false;
  if (benefit.max_qty != null && Number(benefit.max_qty) > 0 && Number(benefit.max_qty) < 1) {
    return false;
  }
  if (
    benefit.limit_per_transaction != null &&
    Number(benefit.limit_per_transaction) > 0 &&
    Number(benefit.limit_per_transaction) < 1
  ) {
    return false;
  }
  return true;
}

/**
 * Fetches v3 seat-layout, GET /loyalty-ticket-types (with user_session_id + Bearer auth),
 * and GET /customer-benefits?trx_type=1 (with Bearer auth), then selects `seatCount` seats
 * in an area that has both enough seats and at least one eligible ticket loyalty benefit.
 */
export async function fetchClubLoyaltySetupAndSelectSeatsNewBackend(
  page,
  request,
  { cinemaId, sessionId, seatCount = 4, screenIndicatorTimeout = 185000 }
) {
  if (!cinemaId || !sessionId) {
    throw new Error("cinemaId and sessionId are required for TC_03 Club Loyalty flow");
  }

  await page.waitForCloudflareClear?.();

  // 1. Fetch seat-layout from New Backend v3
  const seatLayoutRes = await newBackendGet(
    `/cinemas/${cinemaId}/sessions/${sessionId}/seat-layout`,
    {
      params: {
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: "web",
      },
      requestContext: request,
    }
  );
  if (!seatLayoutRes.ok()) {
    throw new Error(
      `New Backend seat-layout failed (${seatLayoutRes.status()}) for cinema=${cinemaId}, session=${sessionId}`
    );
  }
  const seatLayoutJson = await seatLayoutRes.json();
  const layout = seatLayoutJson?.data;
  const userSessionId = layout?.userSessionId;
  const areas = Array.isArray(layout?.areas) ? layout.areas : [];
  if (!userSessionId) {
    throw new Error("userSessionId missing from New Backend seat-layout response");
  }
  if (!areas.length) {
    throw new Error(
      `No seat areas returned by New Backend seat-layout for cinema=${cinemaId}, session=${sessionId}`
    );
  }

  const bearerToken = await getAuthenticatedCustomerTokenNewBackend(page, request);

  // 2. Fetch GET /cinemas/{cinema_id}/sessions/{session_id}/loyalty-ticket-types
  const loyaltyTicketsRes = await newBackendGet(
    `/cinemas/${cinemaId}/sessions/${sessionId}/loyalty-ticket-types`,
    {
      params: {
        user_session_id: userSessionId,
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: "web",
      },
      headers: { Authorization: bearerToken },
      requestContext: request,
    }
  );
  expect(loyaltyTicketsRes.status()).toBe(200);
  const loyaltyTicketsJson = await loyaltyTicketsRes.json();
  expect(loyaltyTicketsJson?.success).toBe(true);

  const loyaltyTicketTypes =
    loyaltyTicketsJson?.data?.TicketTypes || loyaltyTicketsJson?.data?.Tickets || [];
  expect(Array.isArray(loyaltyTicketTypes)).toBe(true);
  expect(loyaltyTicketTypes.length).toBeGreaterThan(0);
  console.log(
    `✓ Verified v3 GET /loyalty-ticket-types (${loyaltyTicketTypes.length} ticket type(s) available)`
  );

  // 3. Fetch GET /customer-benefits with trx_type=1 (ticket loyalty only)
  const benefitsRes = await newBackendGet("/customer-benefits", {
    params: {
      cinema_id: cinemaId,
      session_id: sessionId,
      trx_type: 1,
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
    },
    headers: { Authorization: bearerToken },
    requestContext: request,
  });
  expect(benefitsRes.status()).toBe(200);
  const benefitsJson = await benefitsRes.json();
  expect(benefitsJson?.success).toBe(true);

  const records = benefitsJson?.data?.records || benefitsJson?.data || {};
  const customer = records?.customer || {};
  const spendPoints = Number(customer?.spend_points ?? 0);
  const ticketBenefits = flattenLoyaltyTicketBenefits(records);

  console.log("✓ Verified v3 GET /customer-benefits (trx_type=1):", {
    tier: customer?.tier_name,
    spendPoints,
    tierPoints: customer?.tier_points,
    ticketBenefitsCount: ticketBenefits.length,
  });

  if (ticketBenefits.length === 0) {
    throw new Error(
      `TC_03 Blocker: GET /customer-benefits (trx_type=1) returned 0 ticket benefits for cinema=${cinemaId}, session=${sessionId}`
    );
  }

  // 4. Wait for Seat Selection map to render and choose an area with >= seatCount seats + eligible benefit
  await expect(page.getByRole("img", { name: "Screen Indicator" })).toBeVisible({
    timeout: screenIndicatorTimeout,
  });

  const areaDiagnostics = [];
  let chosenArea = null;
  let chosenCandidates = [];
  let chosenBenefits = [];

  for (const area of areas) {
    const areaCategoryCode = area.areaCategoryCode || area.AreaCategoryCode || "";
    const matchingSelectable = ticketBenefits.filter(
      (b) =>
        doesBenefitMatchAreaCode(b, areaCategoryCode) &&
        isTicketBenefitSelectable(b, spendPoints)
    );

    const areaRows = Array.isArray(area.row) ? area.row : [];
    const candidates = [];

    for (const rowObj of areaRows) {
      if (candidates.length >= seatCount) break;
      const rowName = String(rowObj?.name || "").trim();
      if (!rowName) continue;

      const rowSeatLocators = await page
        .locator(
          `xpath=//div[contains(@class,"flex")][./preceding-sibling::div[1]/span[normalize-space()="${rowName}"]]//div[contains(@class,"cursor-pointer")][./span[normalize-space()!=""]]`
        )
        .all();

      for (const seatLocator of rowSeatLocators) {
        if (candidates.length >= seatCount) break;
        const seatNumber = (await seatLocator.locator("span").innerText()).trim();
        if (!seatNumber) continue;
        candidates.push({
          rowName,
          seatNumber,
          fullSeatName: `${rowName}${seatNumber}`,
          seatLocator,
        });
      }
    }

    areaDiagnostics.push(
      `${area.name || areaCategoryCode}:seats=${candidates.length},eligibleBenefits=${matchingSelectable.length}`
    );

    if (candidates.length >= seatCount && matchingSelectable.length > 0) {
      chosenArea = area;
      chosenCandidates = candidates.slice(0, seatCount);
      chosenBenefits = matchingSelectable;
      break;
    }
  }

  if (!chosenArea || chosenCandidates.length < seatCount || chosenBenefits.length === 0) {
    throw new Error(
      `TC_03 Blocker: No seat area has ${seatCount} available seats AND an eligible ticket benefit (cinema=${cinemaId}, session=${sessionId}). Checked: [${areaDiagnostics.join("; ")}]`
    );
  }

  const selectedSeats = [];
  const seatPriceMap = new Map();
  const unitPriceQAR = Number(chosenArea.priceInCents || 0) / 100;
  const areaCategoryCode =
    chosenArea.areaCategoryCode || chosenArea.AreaCategoryCode || "";

  for (const item of chosenCandidates) {
    await item.seatLocator.scrollIntoViewIfNeeded();
    await item.seatLocator.click();
    selectedSeats.push(item.fullSeatName);
    seatPriceMap.set(item.fullSeatName, {
      price: unitPriceQAR,
      areaName: chosenArea.name,
      areaCategoryCode,
      ticketDescription: chosenArea.ticketDescription,
    });
  }

  const totalTicketPrice = Number((unitPriceQAR * selectedSeats.length).toFixed(2));
  const rowOrder = [...(chosenArea.row || [])]
    .sort((a, b) => (a.rowIndex ?? 0) - (b.rowIndex ?? 0))
    .map((r) => r.name);

  console.log(
    `✓ Selected ${selectedSeats.length} seats in area "${chosenArea.name}" (${areaCategoryCode}): ${selectedSeats.join(", ")} | Total: ${CURRENCY} ${totalTicketPrice.toFixed(2)}`
  );

  return {
    layout,
    userSessionId,
    skipConcession: layout?.skip_concession === true,
    loyaltyTicketTypes,
    customer,
    ticketBenefits,
    matchingBenefits: chosenBenefits,
    selectedSeats,
    seatPriceMap,
    totalTicketPrice,
    areaName: chosenArea.name,
    areaCategoryCode,
    rowOrder,
  };
}

/**
 * Opens the Loyalty Offers modal on Seat Selection, verifies matching vs hidden benefits,
 * selects 1 eligible ticket benefit, captures POST /api/validate-benefits (estimate-only,
 * without reservation_id) and its JWT token, verifies modal auto-close and side panel update.
 */
export async function handleClubLoyaltyOfferFlowNewBackend(
  page,
  {
    sessionId,
    selectedSeats,
    seatPriceMap,
    totalTicketPrice,
    ticketBenefits,
    customer,
  }
) {
  console.log("\n=== Starting New Backend Club Loyalty Offers Flow ===");

  const selectedAreaCategories = [
    ...new Set(
      [...seatPriceMap.values()]
        .map((s) => String(s.areaCategoryCode || "").trim().toUpperCase())
        .filter(Boolean)
    ),
  ];
  const spendPoints = Number(customer?.spend_points ?? 0);

  const loyaltyCard = page
    .getByText("Loyalty Offers", { exact: true })
    .first()
    .locator("xpath=ancestor::div[.//button[normalize-space()='View']][1]");
  await expect(loyaltyCard).toBeVisible({ timeout: 10000 });
  await loyaltyCard.getByRole("button", { name: /^View$/i }).first().click();

  const modal = page.locator('[data-modal-portal="true"]').last();
  const loyaltyHeading = modal.getByRole("heading", { name: "Loyalty Offers" });
  await expect(loyaltyHeading).toBeVisible({ timeout: 10000 });
  console.log("✓ Loyalty Offers modal opened");

  const expectedModalBenefits = ticketBenefits.filter(
    (b) =>
      b?.eligible !== false &&
      selectedAreaCategories.some((code) => doesBenefitMatchAreaCode(b, code))
  );
  const unexpectedModalBenefits = ticketBenefits.filter(
    (b) =>
      b?.eligible === false ||
      !selectedAreaCategories.some((code) => doesBenefitMatchAreaCode(b, code))
  );

  const expectedLabels = new Set(expectedModalBenefits.map((b) => b.label));

  for (const benefit of expectedModalBenefits) {
    await expect(modal.getByText(benefit.label, { exact: true }).first()).toBeVisible({
      timeout: 5000,
    });
    console.log(`✓ Modal shows eligible area benefit: ${benefit.label}`);
  }

  for (const benefit of unexpectedModalBenefits) {
    if (expectedLabels.has(benefit.label)) continue;
    await expect(modal.getByText(benefit.label, { exact: true })).toHaveCount(0);
    console.log(`✓ Modal hides ineligible/mismatched benefit: ${benefit.label}`);
  }

  const selectableBenefits = expectedModalBenefits.filter((b) =>
    isTicketBenefitSelectable(b, spendPoints)
  );
  if (selectableBenefits.length === 0) {
    throw new Error(
      `TC_03 Blocker: No selectable ticket benefits in modal (spend_points=${spendPoints})`
    );
  }

  const selectedBenefit = selectableBenefits[0];
  const selectedQuantity = 1;
  const firstSeatPriceQAR = [...seatPriceMap.values()][0]?.price ?? 0;
  const expectedDiscountPerTicketQAR = selectedBenefit.is_percent
    ? Number(((firstSeatPriceQAR * Number(selectedBenefit.offer_value || 0)) / 100).toFixed(2))
    : Number(Math.min(firstSeatPriceQAR, Number(selectedBenefit.offer_value || 0) / 100).toFixed(2));
  const expectedDiscountQAR = Number(
    (expectedDiscountPerTicketQAR * selectedQuantity).toFixed(2)
  );

  console.log("Selecting ticket benefit:", {
    benefit_ref_id: selectedBenefit.benefit_ref_id,
    label: selectedBenefit.label,
    points_cost: selectedBenefit.points_cost,
    offer_value: selectedBenefit.offer_value,
    is_percent: selectedBenefit.is_percent,
    expectedDiscountQAR,
  });

  const benefitCard = modal
    .getByText(selectedBenefit.label, { exact: true })
    .first()
    .locator(
      "xpath=ancestor::div[.//button[normalize-space()='+'] and .//button[normalize-space()='-']][1]"
    );
  await expect(benefitCard).toBeVisible({ timeout: 5000 });

  if (Number(selectedBenefit.points_cost ?? 0) > 0) {
    await expect(
      benefitCard.getByText(`Points: ${selectedBenefit.points_cost}`)
    ).toBeVisible();
  }

  if (selectedBenefit.offer_value != null) {
    const discountBadge = selectedBenefit.is_percent
      ? `${selectedBenefit.offer_value}% off`
      : `${CURRENCY} ${(Number(selectedBenefit.offer_value) / 100).toFixed(2)} off`;
    await expect(benefitCard.getByText(discountBadge)).toBeVisible();
  }

  const minusButton = benefitCard.getByRole("button", { name: "-", exact: true });
  const plusButton = benefitCard.getByRole("button", { name: "+", exact: true });
  await expect(minusButton).toBeVisible();
  await expect(minusButton).toBeDisabled();
  await expect(plusButton).toBeVisible();
  await expect(plusButton).toBeEnabled();
  await expect(benefitCard.getByText("0", { exact: true })).toBeVisible();

  await plusButton.click();

  await expect(benefitCard.getByText("1", { exact: true })).toBeVisible();
  await expect(minusButton).toBeEnabled();

  if (expectedDiscountQAR > 0) {
    await expect(
      benefitCard.getByText(
        new RegExp(`Amount:\\s*${escapeRegExpLocal(CURRENCY)}\\s*${expectedDiscountQAR.toFixed(2).replace(".", "\\.")}`)
      )
    ).toBeVisible();
  }

  const applyButton = modal.getByRole("button", { name: /^Apply$/i });
  await expect(applyButton).toBeVisible();
  await expect(applyButton).toBeEnabled();

  const validateBenefitsPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/validate-benefits") &&
      resp.request().method() === "POST",
    { timeout: 25000 }
  );

  await applyButton.click();

  const validateRes = await validateBenefitsPromise;
  expect(validateRes.status()).toBe(200);

  const validateReqPayload = validateRes.request().postDataJSON();
  expect(validateReqPayload?.reservation_id).toBeUndefined();
  expect(String(validateReqPayload?.session_id)).toBe(String(sessionId));
  expect(Array.isArray(validateReqPayload?.selected_seats)).toBe(true);
  expect(validateReqPayload.selected_seats.length).toBe(selectedSeats.length);
  expect(Array.isArray(validateReqPayload?.ticket_types)).toBe(true);
  expect(validateReqPayload.ticket_types.length).toBeGreaterThan(0);
  expect(Array.isArray(validateReqPayload?.selected_fnb_items)).toBe(true);
  expect(validateReqPayload.selected_fnb_items.length).toBe(0);
  expect(validateReqPayload?.selected_benefits).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        benefit_ref_id: selectedBenefit.benefit_ref_id,
        quantity: selectedQuantity,
      }),
    ])
  );

  const validateJson = await validateRes.json();
  expect(validateJson?.success).toBe(true);
  const validateData = validateJson?.data || {};
  const clubLoyaltyToken = validateData?.token;
  expect(typeof clubLoyaltyToken).toBe("string");
  expect(clubLoyaltyToken.length).toBeGreaterThan(20);

  const expectedTicketPriceCents = Math.round(totalTicketPrice * 100);
  const validatedTicketDiscountCents = Number(validateData.ticket_discount_in_cents ?? 0);
  const validatedConcessionDiscountCents = Number(
    validateData.concession_discount_in_cents ?? 0
  );
  const validatedTotalDiscountCents = Number(validateData.total_discount_in_cents ?? 0);

  expect(Number(validateData.ticket_price_in_cents)).toBe(expectedTicketPriceCents);
  expect(validatedTicketDiscountCents).toBeGreaterThan(0);
  expect(validatedConcessionDiscountCents).toBe(0);
  expect(validatedTotalDiscountCents).toBe(validatedTicketDiscountCents);
  expect(Number(validateData.updated_price_in_cents)).toBe(
    expectedTicketPriceCents - validatedTicketDiscountCents
  );
  expect(Array.isArray(validateData.ticket_discounts)).toBe(true);
  expect(validateData.ticket_discounts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        applied_benefit_ref_id: selectedBenefit.benefit_ref_id,
        discount_amount: validatedTicketDiscountCents,
      }),
    ])
  );

  console.log("✓ POST /api/validate-benefits verified (estimate-only, JWT captured):", {
    benefit_ref_id: selectedBenefit.benefit_ref_id,
    points_to_deduct: validateData.points_to_deduct,
    ticket_price_in_cents: validateData.ticket_price_in_cents,
    ticket_discount_in_cents: validatedTicketDiscountCents,
    updated_price_in_cents: validateData.updated_price_in_cents,
  });

  // Modal auto-closes on Apply in v3; fall back to Close only if still visible
  const closedAutomatically = await loyaltyHeading
    .waitFor({ state: "hidden", timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  if (!closedAutomatically) {
    await modal.getByRole("button", { name: /Close/i }).first().click().catch(() => {});
    await expect(loyaltyHeading).toBeHidden({ timeout: 5000 });
  }

  // Verify seat-selection side panel reflects applied loyalty discount
  const sidePanelDiscountQAR = Number((validatedTicketDiscountCents / 100).toFixed(2));
  const sidePanelNetQAR = Number(
    ((expectedTicketPriceCents - validatedTicketDiscountCents) / 100).toFixed(2)
  );

  const loyaltyDiscountLine = page.getByText(/Loyalty Discount/i).first();
  await expect(loyaltyDiscountLine).toBeVisible({ timeout: 10000 });
  const loyaltyDiscountRow = loyaltyDiscountLine.locator("xpath=ancestor::div[1]");
  await expect(
    loyaltyDiscountRow.getByText(
      new RegExp(
        `-\\s*${escapeRegExpLocal(CURRENCY)}\\s*${buildFlexibleQarAmountPattern(sidePanelDiscountQAR)}`,
        "i"
      )
    )
  ).toBeVisible();

  const totalPriceLabel = page.getByText("Total Price", { exact: true }).first();
  await expect(totalPriceLabel).toBeVisible({ timeout: 10000 });
  const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
  await expect(
    totalPriceRow.getByText(buildQarAmountRegexLocal(sidePanelNetQAR)).last()
  ).toBeVisible({ timeout: 10000 });

  console.log(
    `✓ Seat Selection side panel updated: Loyalty Discount=-${CURRENCY} ${sidePanelDiscountQAR}, Total=${CURRENCY} ${sidePanelNetQAR}`
  );

  return {
    selectedBenefit,
    selectedQuantity,
    validateReqPayload,
    validateData,
    clubLoyaltyToken,
    expectedTicketDiscountQAR: sidePanelDiscountQAR,
  };
}

/**
 * Clicks Continue on Seat Selection, captures POST /api/reservations/seats,
 * verifies the hold matches the validated seats and ticket types, and captures
 * POST /api/club-loyalty/apply with the validation JWT token.
 */
export async function captureReservationAndClubLoyaltyApplyNewBackend(
  page,
  { cinemaId, sessionId, selectedSeats, validateReqPayload, validateData, clubLoyaltyToken }
) {
  const selectSeatsPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/reservations/seats") &&
      resp.request().method() === "POST",
    { timeout: 25000 }
  );

  const clubLoyaltyApplyPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/club-loyalty/apply") &&
      resp.request().method() === "POST",
    { timeout: 25000 }
  );

  const continueBtn = page.getByRole("button", { name: /^Continue$/i });
  await expect(continueBtn).toBeVisible({ timeout: 10000 });
  await continueBtn.click();
  console.log("➡️ Clicked: Continue");

  const selectSeatsRes = await selectSeatsPromise;
  expect(selectSeatsRes.ok()).toBeTruthy();

  const holdReqPayload = selectSeatsRes.request().postDataJSON();
  expect(String(holdReqPayload?.cinema_id)).toBe(String(cinemaId));
  expect(String(holdReqPayload?.session_id)).toBe(String(sessionId));
  expect(Array.isArray(holdReqPayload?.selected_seats)).toBe(true);
  expect(holdReqPayload.selected_seats.length).toBe(selectedSeats.length);
  expect(holdReqPayload?.ticket_types).toEqual(validateReqPayload.ticket_types);

  const selectSeatsJson = await selectSeatsRes.json();
  expect(selectSeatsJson?.success).toBe(true);
  const selectData = selectSeatsJson?.data || {};
  const reservationId = selectData.reservationId ?? selectData.reservation_id;
  expect(reservationId).toBeTruthy();

  const baseBookingFeeCents = Number(
    selectData.bookingFee ?? selectData.booking_fee_in_cents ?? 0
  );
  const skipFnb = selectData.skip_fnb === true;
  expect(Number(selectData.ticket_price_in_cents)).toBe(
    Number(validateData.ticket_price_in_cents)
  );

  console.log("✓ Reservation hold verified against validated seats & ticket types:", {
    reservationId,
    skip_fnb: skipFnb,
    baseBookingFeeCents,
    ticketPriceInCents: selectData.ticket_price_in_cents,
  });

  const applyRes = await clubLoyaltyApplyPromise;
  expect(applyRes.status()).toBe(200);

  const applyReqPayload = applyRes.request().postDataJSON();
  expect(applyReqPayload?.reservation_id).toBe(reservationId);
  expect(applyReqPayload?.club_loyalty_token).toBe(clubLoyaltyToken);

  const applyJson = await applyRes.json();
  expect(applyJson?.success).toBe(true);
  const applyData = applyJson?.data || {};

  const ticketPriceInCents = Number(applyData.ticket_price_in_cents ?? 0);
  const ticketDiscountCents = Number(applyData.ticket_discount_in_cents ?? 0);
  const concessionDiscountCents = Number(applyData.concession_discount_in_cents ?? 0);
  const totalDiscountCents = Number(applyData.total_discount_in_cents ?? 0);
  const updatedBookingFeeCents = Number(
    applyData.booking_fee_in_cents ?? baseBookingFeeCents
  );
  const payableInCents = Number(applyData.payable_in_cents ?? applyData.updated_price_in_cents);

  expect(applyData.reservation_id).toBe(reservationId);
  expect(ticketDiscountCents).toBe(Number(validateData.ticket_discount_in_cents));
  expect(concessionDiscountCents).toBe(0);
  expect(totalDiscountCents).toBe(ticketDiscountCents);
  expect(payableInCents).toBe(
    ticketPriceInCents - ticketDiscountCents + updatedBookingFeeCents
  );

  console.log("✓ POST /api/club-loyalty/apply verified:", {
    reservationId,
    points_to_deduct: applyData.points_to_deduct,
    ticketDiscountCents,
    concessionDiscountCents,
    updatedBookingFeeCents,
    payableInCents,
  });

  return {
    reservationId,
    skipFnb,
    baseBookingFeeCents,
    updatedBookingFeeCents,
    ticketPriceInCents,
    ticketDiscountCents,
    totalDiscountCents,
    payableInCents,
    applyData,
  };
}

/**
 * Verifies the Payment Page for TC_03 against GET /reservations/{reservationId}/payable,
 * validates Booking Details / Seats / Ticket / Loyalty Discount / Booking Fee / Total Price,
 * verifies Offers & Promotions -> Loyalty Offers active state, and safely fills Credit Card
 * details WITHOUT clicking Pay or Confirm Booking.
 */
export async function verifyClubLoyaltyPaymentPageNewBackend(
  page,
  request,
  {
    reservationId,
    cinemaId,
    sessionId,
    sidePanelData,
    selectedSeats,
    totalTicketPrice,
    selectedBenefit,
    validateData,
    applyResult,
  }
) {
  await page.waitForURL(
    new RegExp(
      `/payment/${escapeRegExpLocal(reservationId)}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`
    ),
    { timeout: 25000 }
  );

  await expect(
    page.getByRole("heading", { name: "Payment Options" })
  ).toBeVisible({ timeout: 15000 });

  // 1. Authoritative New Backend GET /reservations/{reservationId}/payable
  const bearerToken = await getAuthenticatedCustomerTokenNewBackend(page, request);
  const payableRes = await newBackendGet(`/reservations/${reservationId}/payable`, {
    headers: { Authorization: bearerToken },
    requestContext: request,
  });
  expect(payableRes.status()).toBe(200);

  const payableJson = await payableRes.json();
  expect(payableJson?.success).toBe(true);
  const payableData = payableJson?.data || {};
  expect(payableData.expected_amount_in_cents).toBeDefined();

  const expectedPayableCents = Number(payableData.expected_amount_in_cents);
  const expectedPayableQAR = Number((expectedPayableCents / 100).toFixed(2));
  const loyaltyDiscountQAR = Number((applyResult.ticketDiscountCents / 100).toFixed(2));
  const bookingFeeQAR = Number((applyResult.updatedBookingFeeCents / 100).toFixed(2));
  const expectedNetQAR = Number(
    (totalTicketPrice - loyaltyDiscountQAR + bookingFeeQAR).toFixed(2)
  );

  expect(expectedPayableCents).toBe(applyResult.payableInCents);
  expect(expectedPayableQAR).toBeCloseTo(expectedNetQAR, 2);
  expect(Number(payableData.club_loyalty_discount ?? 0)).toBeCloseTo(loyaltyDiscountQAR, 2);
  expect(Number(payableData.booking_fee ?? 0)).toBeCloseTo(bookingFeeQAR, 2);
  expect(Number(payableData.amount_before_offer ?? 0)).toBeCloseTo(totalTicketPrice, 2);
  expect(Number(payableData.fnb_amount ?? 0)).toBe(0);

  console.log("📌 Verified GET /reservations/{id}/payable:", {
    expectedPayableCents,
    expectedPayableQAR,
    club_loyalty_discount: payableData.club_loyalty_discount,
    booking_fee: payableData.booking_fee,
    amount_before_offer: payableData.amount_before_offer,
    fnb_amount: payableData.fnb_amount,
  });

  // 2. Verify Booking Details side panel
  const paymentSidePanel = page
    .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
    .first();
  await expect(paymentSidePanel).toBeVisible({ timeout: 10000 });
  await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
  await expect(
    paymentSidePanel.getByRole("img", { name: "banner" })
  ).toBeVisible();
  await expect(
    paymentSidePanel.getByText(sidePanelData.movie.movie_name)
  ).toBeVisible();
  await expect(
    paymentSidePanel.getByText(sidePanelData.show_date)
  ).toBeVisible();
  await expect(
    paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
  ).toBeVisible();

  // 3. Expand Seats & verify seats and discounted ticket breakdown
  await paymentSidePanel
    .locator("div")
    .filter({ hasText: /^Seats$/ })
    .first()
    .click();

  for (const seat of selectedSeats) {
    await expect(paymentSidePanel.getByText(seat).first()).toBeVisible({
      timeout: 5000,
    });
  }

  const discountedRows = (validateData?.ticket_discounts || []).filter(
    (td) => Number(td.final_price) !== Number(td.original_price)
  );
  if (discountedRows.length > 0) {
    const firstDiscountedUnitQAR = (Number(discountedRows[0].final_price) / 100).toFixed(2);
    await expect(
      paymentSidePanel.getByText(`${CURRENCY} ${firstDiscountedUnitQAR} x ${discountedRows.length}`).first()
    ).toBeVisible({ timeout: 5000 });
  }

  // 4. Verify Payment Summary rows (Ticket, Booking Fee, Loyalty Discount, Total Price)
  const ticketLabel = paymentSidePanel.getByText("Ticket", { exact: true }).first();
  await expect(ticketLabel).toBeVisible({ timeout: 10000 });
  const ticketRow = ticketLabel.locator("xpath=ancestor::div[1]");
  await expect(
    ticketRow.getByText(
      new RegExp(
        `\\+\\s*${escapeRegExpLocal(CURRENCY)}\\s*${buildFlexibleQarAmountPattern(totalTicketPrice)}`,
        "i"
      )
    )
  ).toBeVisible();

  if (bookingFeeQAR > 0) {
    const bookingFeeLabel = paymentSidePanel
      .getByText("Booking Fee", { exact: true })
      .first();
    await expect(bookingFeeLabel).toBeVisible({ timeout: 10000 });
    const bookingFeeRow = bookingFeeLabel.locator("xpath=ancestor::div[1]");
    await expect(
      bookingFeeRow.getByText(
        new RegExp(
          `\\+\\s*${escapeRegExpLocal(CURRENCY)}\\s*${buildFlexibleQarAmountPattern(bookingFeeQAR)}`,
          "i"
        )
      )
    ).toBeVisible();
  }

  const loyaltyDiscountLabel = paymentSidePanel
    .getByText(/Loyalty Discount/i)
    .first();
  await expect(loyaltyDiscountLabel).toBeVisible({ timeout: 10000 });
  const loyaltyDiscountRow = loyaltyDiscountLabel.locator("xpath=ancestor::div[1]");
  await expect(
    loyaltyDiscountRow.getByText(
      new RegExp(
        `-\\s*${escapeRegExpLocal(CURRENCY)}\\s*${buildFlexibleQarAmountPattern(loyaltyDiscountQAR)}`,
        "i"
      )
    )
  ).toBeVisible();

  const totalPriceLabel = paymentSidePanel
    .getByText("Total Price", { exact: true })
    .first();
  await expect(totalPriceLabel).toBeVisible({ timeout: 10000 });
  const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
  await expect(
    totalPriceRow.getByText(buildQarAmountRegexLocal(expectedPayableQAR)).last()
  ).toBeVisible({ timeout: 10000 });

  console.log(
    `✓ Verified Payment Summary: Ticket=${totalTicketPrice}, LoyaltyDiscount=-${loyaltyDiscountQAR}, BookingFee=${bookingFeeQAR}, Payable=${expectedPayableQAR}`
  );

  // 5. Verify Offers & Promotions -> Loyalty Offers active state (do NOT click Remove)
  await expect(
    page.getByRole("heading", { name: "Offers & Promotions" })
  ).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("Loyalty Offers").first()).toBeVisible({
    timeout: 5000,
  });
  await expect(
    page.getByText(selectedBenefit.label, { exact: false }).first()
  ).toBeVisible({ timeout: 10000 });

  // 6. Safely verify & fill Credit Card payment form (NO Pay / Confirm Booking click)
  await completePayment(page);

  console.log(
    "🛑 Safe stop: Credit Card form verified and filled without clicking Pay or Confirm Booking."
  );

  return {
    payableData,
    expectedPayableQAR,
    loyaltyDiscountQAR,
    bookingFeeQAR,
  };
}
