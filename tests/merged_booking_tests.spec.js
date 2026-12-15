import { test, expect, request as playwrightRequest } from "./fixtures/merged-booking.fixture.js";
import {
  fetchMoviesFromAPI,
  selectMovieDynamically,
  getMovieDetails,
  verifyMovieDetailsPage,
  verifyMovieDetailsPageLoyalty,
  dynamicBooking,
  dynamicBookingLoyalty,
  dynamicBookingBankOffer,
  loginAndCaptureTokenBooking,
  loginAndCaptureTokenLoyalty,
  setupAuthTokenCapture,
  login,
  injectAuthToken,
  confirmAgeRating,
  sidePanelVerification,
  verifySidePanel,
  getSeatLayout,
  selectSeats,
  selectSeatsWithAreaCategory,
  selectSeatsBankOffer,
  sortSeats,
  groupSeatsByArea,
  verifySelectedSeatsInPanel,
  verifyPricesInPanel,
  completePayment,
  fillPaymentDetails,
  verifyPaymentPageBasics,
  verifyCreditCardOption,
  verifyAutoFilledCardNumber,
  setupTest,
  addFoodAndBeverages,
  verifyFandBInPaymentPage,
  completePaymentWithGiftCard,
  applyPartialGiftCardAndProceedToCreditPayment,
  applyNovoWalletOnly,
  selectMovieDynamicallyNewBackend,
  getMovieDetailsNewBackend,
  verifyMovieDetailsPageNewBackend,
  dynamicBookingNewBackend,
  authenticateAndConfirmAgeRatingNewBackend,
  getSidePanelDataNewBackend,
  selectSeatsNewBackend,
  getConcessionsAndTrendingNewBackend,
  verifyConcessionsReservationUpdateNewBackend,
  applyAndRemoveNovoWalletNewBackend,
  applyPartialGiftCardNewBackend,
  selectSeatsSameAreaNewBackend,
} from "./helpers/booking-helpers.js";

import {
  verifyLoyaltyOffersAPI,
  verifyBankOffers,
  setupValidationInterceptors,
  generateCardNumber,
  validateCard,
  storeOfferValidationData,
  logOfferValidationResults,
  verifyOfferAppliedUI,
  validateCardFlow,
  handleBankOffersFlow,
  setupPaymentInterceptors,
  captureBookingFeeAndDiscount,
  captureBookingFeeAndLoyaltyDiscount,
  getOfferDataFromStorage,
  calculateFinalPrices,
  verifySeatsInPaymentPage,
  verifyTicketPricesInPayment,
  verifyPaymentDetails,
  verifyLoyaltyPaymentDetails,
  verifyOffersPromotionsSection,
  verifyLoyaltyOffersSectionInPayment,
  verifyFNBPageBasics,
  handleCbqBankOfferFlowNewBackend,
  captureReservationAndBankOfferApplyNewBackend,
  captureReservationAndBankOfferApplyViaContinueNewBackend,
  verifyBankOfferPaymentPageNewBackend,
  verifyBankOfferPaymentSummaryNewBackend,
  fetchClubLoyaltySetupAndSelectSeatsNewBackend,
  handleClubLoyaltyOfferFlowNewBackend,
  captureReservationAndClubLoyaltyApplyNewBackend,
  verifyClubLoyaltyPaymentPageNewBackend,
} from "./helpers/offers-helpers.js";

import {
  createFBTracker,
  categorizeFandBItems,
  addFandBItemNoModifiers,
  addFandBItemWithModifiers,
  addFandBItemWithAlternates,
} from "./helpers/direct-fnb-helpers.js";
import { skip } from "node:test";
import {
  BASE_URL,
  BACKEND_URL,
  COUNTRY_ID,
  CURRENCY,
} from "./helpers/envConfig.js";

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FRONTEND_ORIGIN = new URL(BASE_URL).origin;
const HOME_URL_REGEX = new RegExp(
  `^${escapeRegExp(FRONTEND_ORIGIN)}(?:/home|/)?(?:[?#].*)?$`
);
const ESCAPED_CURRENCY = escapeRegExp(CURRENCY);

/**
 * Matches currency amounts rendered with or without trailing decimal zeros (e.g. QAR 84, QAR 84.5, QAR 84.00).
 */
function buildCurrencyAmountRegex(amount) {
  const rounded = Number(Number(amount).toFixed(2));
  let pattern;
  if (Number.isInteger(rounded)) {
    pattern = `${rounded}(?:\\.00)?`;
  } else if (Number.isInteger(Number((rounded * 10).toFixed(6)))) {
    pattern = `${rounded.toFixed(1).replace(".", "\\.")}0?`;
  } else {
    pattern = rounded.toFixed(2).replace(".", "\\.");
  }
  return new RegExp(`^${ESCAPED_CURRENCY}\\s*${pattern}$`, "i");
}

const skipToPaymentButtonName = new RegExp(
  `^Skip to Payment(?:\\s+${ESCAPED_CURRENCY}(?:\\s+\\d+(?:\\.\\d{1,2})?)?)?$`,
  "i"
);

test.describe("Movie Ticket Booking – End-to-End Flows (F&B, Offers, Payments & Transaction Handling)", () => {
  // ============================================================================
  // TEST 1: Normal Ticket Booking WITH F&B
  // ============================================================================

  test("TC_01 – Verify Normal Movie Ticket Booking with F&B (No Modifiers) Using Credit Card Payment", async ({
    page,
    request,
  }) => {

    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, seatPriceMap, totalTicketPrice } =
      await selectSeatsNewBackend(page, request, cinemaId, sessionId, {
        screenIndicatorTimeout: 185000,
      });

    console.log(
      "Selected seats:",
      selectedSeats,
      "Total ticket price:",
      totalTicketPrice
    );

    // ================== SELECT SEATS API CAPTURE ==================
    const selectSeatsResponsePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes("/api/reservations/seats") &&
        resp.request().method() === "POST"
    );

    await page.getByRole("button", { name: "Continue" }).click();

    const selectSeatsResponse = await selectSeatsResponsePromise;
    expect(selectSeatsResponse.ok()).toBeTruthy();
    const selectSeatsApiData = await selectSeatsResponse.json();

    const bookingFeeCents =
      selectSeatsApiData?.data?.bookingFee ??
      selectSeatsApiData?.data?.booking_fee_in_cents ??
      0;
    const skipFnb = selectSeatsApiData?.data?.skip_fnb === true;
    const reservationId =
      selectSeatsApiData?.data?.reservationId ??
      selectSeatsApiData?.data?.reservation_id;
    expect(reservationId).toBeTruthy();

    console.log("📌 select-seats API:", {
      bookingFeeCents,
      skip_fnb: skipFnb,
      reservationId,
    });

    // ================== CONDITIONAL NAVIGATION ==================
    let fbTracker = null;
    let concessionsData = null;

    if (!skipFnb) {
      console.log("➡️ skip_fnb=false → Navigating to F&B page");

      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${reservationId}`),
        { timeout: 20000 }
      );

      const { concessionsData: loadedConcessions } =
        await getConcessionsAndTrendingNewBackend(request, cinemaId);
      concessionsData = loadedConcessions;

      await expect(page.getByText('Snack Time!')).toBeVisible();

      // ================== F&B SELECTION ==================
      console.log("\n=== Starting F&B Selection Flow (No Modifiers Only) ===");
      fbTracker = createFBTracker();

      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      console.log(`Items without modifiers: ${itemsWithNoModifiers.length}`);
      expect(itemsWithNoModifiers.length).toBeGreaterThan(0);

      const selectedItem = itemsWithNoModifiers[0];
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      console.log(`✓ Added F&B item: ${selectedItem.itemName}`);

      console.log(
        `✓ F&B Selection Complete - ${
          fbTracker.items.length
        } items, Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`
      );

      const concessionsUpdatePromise = page.waitForResponse(
        (resp) =>
          resp.url().includes("/api/reservations/concessions") &&
          resp.request().method() === "POST"
      );

      await page.getByRole("button", { name: "Continue" }).click();

      const concessionsUpdateResponse = await concessionsUpdatePromise;
      expect(concessionsUpdateResponse.status()).toBe(200);

      const concessionsReqPayload = concessionsUpdateResponse
        .request()
        .postDataJSON();
      expect(concessionsReqPayload.reservation_id).toBe(reservationId);
      expect(String(concessionsReqPayload.cinema_id)).toBe(String(cinemaId));
      expect(String(concessionsReqPayload.session_id)).toBe(String(sessionId));
      expect(concessionsReqPayload.concessions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            Id: String(selectedItem.item.vista_concession_id),
            Quantity: 1,
            Modifiers: [],
          }),
        ])
      );

      const concessionsUpdateJson = await concessionsUpdateResponse.json();
      expect(concessionsUpdateJson.success).toBe(true);
      expect(concessionsUpdateJson.data?.concession_price_in_cents).toBe(
        Math.round(fbTracker.totalPrice * 100)
      );
      expect(concessionsUpdateJson.data?.concessionItemData).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            concession_id: String(selectedItem.item.vista_concession_id),
            quantity: 1,
          }),
        ])
      );
      console.log("✓ Reservation updated with F&B item (no modifiers)");
    } else {
      console.log("➡️ skip_fnb=true → Skipping F&B, going directly to payment");
    }

    // ================== PAYMENT PAGE ==================
    await page.waitForURL(
      new RegExp(`/payment/${reservationId}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`),
      { timeout: 25000 }
    );

    const bookingFeeQAR = bookingFeeCents / 100;
    const fbTotal = fbTracker ? fbTracker.totalPrice : 0;
    const grandTotal = totalTicketPrice + fbTotal + bookingFeeQAR;

    console.log("\n=== Final Totals ===");
    console.log({
      tickets: totalTicketPrice,
      fb: fbTotal,
      bookingFee: bookingFeeQAR,
      grandTotal,
    });

    const paymentSidePanel = page
      .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
      .first();

    await expect(paymentSidePanel).toBeVisible();
    await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.movie.movie_name)
    ).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.show_date)
    ).toBeVisible();
    await expect(
      paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
    ).toBeVisible();

    // ================== SEAT VERIFICATION ==================
    await page
      .locator("div")
      .filter({ hasText: /^Seats$/ })
      .first()
      .click();

    const sortedSeats = [...selectedSeats].sort((a, b) => {
      const rowA = a.match(/[A-Za-z]+/)[0];
      const rowB = b.match(/[A-Za-z]+/)[0];
      if (rowA !== rowB) return rowA.localeCompare(rowB);
      return parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]);
    });

    await expect(
      paymentSidePanel.getByText(sortedSeats.join(", "))
    ).toBeVisible();

    // ================== F&B VERIFICATION (ONLY IF ADDED) ==================
    if (fbTracker && fbTracker.items.length > 0) {
      console.log("\n=== Verifying F&B Items in Payment Page ===");

      await page
        .locator("section")
        .filter({ hasText: /^Food & Beverages$/ })
        .locator("div")
        .first()
        .click();

      for (const fbItem of fbTracker.items) {
        const name = fbItem.concessionItemName || fbItem.name;
        await expect(
          page.getByText(new RegExp(escapeRegExp(name), "i")).first()
        ).toBeVisible();
      }
    }

    // ================== TOTAL PRICE ==================
    const totalPriceLabel = paymentSidePanel.getByText("Total Price", {
      exact: true,
    });
    await expect(totalPriceLabel).toBeVisible();

    const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
    await expect(
      totalPriceRow.getByText(buildCurrencyAmountRegex(grandTotal)).first()
    ).toBeVisible();

    // ================== COMPLETE PAYMENT ==================
    await completePayment(page);

    console.log({
      movie: sidePanelData.movie.movie_name,
      seats: selectedSeats.join(", "),
      skipFnb,
      total: grandTotal,
    });
  });

  // ============================================================================
  // TEST 2: Normal Ticket Booking WITHOUT F&B
  // ============================================================================

  test("TC_02 – Verify Normal Movie Ticket Booking Without F&B Using Credit Card Payment", async ({
    page,
    request,
  }) => {
    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, seatPriceMap, totalTicketPrice } =
      await selectSeatsNewBackend(page, request, cinemaId, sessionId, {
        screenIndicatorTimeout: 185000,
      });

    console.log(
      "Selected seats:",
      selectedSeats,
      "Total ticket price:",
      totalTicketPrice
    );

    // ================== VERIFY SEATS IN SIDE PANEL ==================
    await page
      .locator("div")
      .filter({ hasText: /^Seats$/ })
      .first()
      .click();
    for (const seat of selectedSeats) {
      await expect(page.getByText(seat).first()).toBeVisible();
    }

    // ================== SELECT SEATS API CAPTURE ==================
    const selectSeatsResponsePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes("/api/reservations/seats") &&
        resp.request().method() === "POST"
    );

    // ================== PROCEED TO PAYMENT (Skip F&B if available) ==================
    const skipToPaymentBtn = page.getByRole("button", {
      name: /Skip to Payment/i,
    });
    const continueBtn = page.getByRole("button", { name: /^Continue$/i });

    if (await skipToPaymentBtn.isVisible().catch(() => false)) {
      console.log('➡️ Clicking "Skip to Payment" button');
      await skipToPaymentBtn.click();
    } else if (await continueBtn.isVisible().catch(() => false)) {
      console.log(
        '➡️ "Skip to Payment" not visible, clicking "Continue" button'
      );
      await continueBtn.click();
    } else {
      throw new Error(
        'Neither "Skip to Payment" nor "Continue" button is visible'
      );
    }

    const selectSeatsResponse = await selectSeatsResponsePromise;
    expect(selectSeatsResponse.ok()).toBeTruthy();
    const selectSeatsApiData = await selectSeatsResponse.json();

    const bookingFeeCents =
      selectSeatsApiData?.data?.bookingFee ??
      selectSeatsApiData?.data?.booking_fee_in_cents ??
      0;
    const skipFnb = selectSeatsApiData?.data?.skip_fnb === true;

    console.log("📌 select-seats API:", {
      bookingFeeCents,
      skip_fnb: skipFnb,
      reservationId:
        selectSeatsApiData?.data?.reservationId ??
        selectSeatsApiData?.data?.reservation_id,
    });

    // ================== EXPECT DIRECT PAYMENT ==================
    await page.waitForURL((url) => url.pathname.includes("/payment"));

    await expect(
      page.getByRole("heading", { name: "Payment Options" })
    ).toBeVisible();

    // ================== PAYMENT SIDE PANEL ==================
    const paymentSidePanel = page
      .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
      .first();

    await expect(paymentSidePanel).toBeVisible();
    await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.movie.movie_name)
    ).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.show_date)
    ).toBeVisible();
    await expect(
      paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
    ).toBeVisible();

    for (const seat of selectedSeats) {
      await expect(page.getByText(seat).first()).toBeVisible();
    }

    // ================== TOTAL PRICE ==================
    const bookingFeeValue = bookingFeeCents / 100;
    const totalWithBookingFee = totalTicketPrice + bookingFeeValue;

    const totalPriceLabel = paymentSidePanel.getByText("Total Price", {
      exact: true,
    });
    await expect(totalPriceLabel).toBeVisible();

    const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
    await expect(
      totalPriceRow
        .getByText(buildCurrencyAmountRegex(totalWithBookingFee))
        .first()
    ).toBeVisible();
    console.log(
      `✓ Verified total price: ${CURRENCY} ${totalWithBookingFee.toFixed(2)}`
    );

    console.log("=== Payment Page Verification Summary ===");
    console.log({
      movieName: sidePanelData.movie.movie_name,
      selectedSeats,
      skipFnb,
      ticketPrice: totalTicketPrice.toFixed(2),
      bookingFee: bookingFeeValue.toFixed(2),
      totalPrice: totalWithBookingFee.toFixed(2),
    });

    // ================== COMPLETE PAYMENT ==================
    await completePayment(page);
  });

  // ============================================================================
  // TEST 3: Normal Ticket Booking WITHOUT F&B with LOYALTY OFFERS
  // ============================================================================

  test("TC_03 – Verify Normal Movie Ticket Booking Without F&B Using Loyalty Offer and Credit Card Payment", async ({
    page,
    request,
  }) => {
    console.log("🚀 TC_03 STARTED");

    await page.goto(`${BASE_URL}/home`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    // 1. Fetch loyalty-ticket-types + customer-benefits (trx_type=1) & select 4 seats in eligible area
    const loyaltySetup = await fetchClubLoyaltySetupAndSelectSeatsNewBackend(
      page,
      request,
      {
        cinemaId,
        sessionId,
        seatCount: 4,
        screenIndicatorTimeout: 185000,
      }
    );

    const { selectedSeats, seatPriceMap, totalTicketPrice } = loyaltySetup;
    const { areaGroupedSeats, totalExpectedPrice } = groupSeatsByArea(
      selectedSeats,
      seatPriceMap
    );
    await verifySelectedSeatsInPanel(page, selectedSeats);
    await verifyPricesInPanel(page, areaGroupedSeats, totalExpectedPrice);

    // 2. Select eligible ticket loyalty benefit & validate via POST /validate-benefits (estimate-only, JWT captured)
    const loyaltyValidation = await handleClubLoyaltyOfferFlowNewBackend(page, {
      sessionId,
      selectedSeats,
      seatPriceMap,
      totalTicketPrice,
      ticketBenefits: loyaltySetup.ticketBenefits,
      customer: loyaltySetup.customer,
    });

    // 3. Create reservation hold (POST /reservations/seats), verify match, & apply token (POST /club-loyalty/apply)
    const applyResult = await captureReservationAndClubLoyaltyApplyNewBackend(
      page,
      {
        cinemaId,
        sessionId,
        selectedSeats,
        validateReqPayload: loyaltyValidation.validateReqPayload,
        validateData: loyaltyValidation.validateData,
        clubLoyaltyToken: loyaltyValidation.clubLoyaltyToken,
      }
    );

    const { reservationId, skipFnb } = applyResult;

    // 4. Skip F&B without adding concessions or calling concession loyalty APIs
    if (!skipFnb) {
      console.log("skip_fnb=false -> Navigated to F&B (skipping without adding items)");
      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${reservationId}`),
        { timeout: 20000 }
      );

      await verifyFNBPageBasics(
        page,
        sidePanelData,
        movie,
        cinemaId,
        reservationId
      );

      const skipAndContinueBtn = page.getByRole("button", {
        name: "Skip and Continue",
      });
      if (await skipAndContinueBtn.isVisible().catch(() => false)) {
        await skipAndContinueBtn.click();
        console.log("Clicked: Skip and Continue");
      } else {
        await page.getByRole("button", { name: "Continue" }).click();
        console.log("Clicked: Continue from F&B");
      }
    } else {
      console.log("skip_fnb=true -> Proceeding directly to Payment");
    }

    // 5. Verify Payment page, GET /reservations/{id}/payable & safe Credit Card fill (NO Pay click)
    const paymentSummary = await verifyClubLoyaltyPaymentPageNewBackend(
      page,
      request,
      {
        reservationId,
        cinemaId,
        sessionId,
        sidePanelData,
        selectedSeats,
        totalTicketPrice,
        selectedBenefit: loyaltyValidation.selectedBenefit,
        validateData: loyaltyValidation.validateData,
        applyResult,
      }
    );

    console.log("=== Club Loyalty Application Summary ===");
    console.log({
      movie: sidePanelData.movie.movie_name,
      seats: selectedSeats.join(", "),
      reservationId,
      benefitRefId: loyaltyValidation.selectedBenefit.benefit_ref_id,
      benefitLabel: loyaltyValidation.selectedBenefit.label,
      quantity: loyaltyValidation.selectedQuantity,
      ticketTotalQAR: totalTicketPrice,
      loyaltyDiscountQAR: paymentSummary.loyaltyDiscountQAR,
      bookingFeeQAR: paymentSummary.bookingFeeQAR,
      payableQAR: paymentSummary.expectedPayableQAR,
      tier: loyaltySetup.customer?.tier_name,
    });
    console.log("✅ TC_03 COMPLETED (stopped safely before Pay/Confirm Booking)");
  });

  // ============================================================================
  // TEST 4: Movie Ticket Booking with Bank Offers
  // ============================================================================

  test("TC_04 – Verify Movie Ticket Booking with Applicable Bank Offers and Successful Payment Flow", async ({
    page,
    request,
  }) => {
    console.log("🚀 TC_04 STARTED");

    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, seatPriceMap, totalTicketPrice } =
      await selectSeatsSameAreaNewBackend(page, request, cinemaId, sessionId, {
        seatCount: 4,
        screenIndicatorTimeout: 185000,
      });

    const { areaGroupedSeats, totalExpectedPrice } = groupSeatsByArea(
      selectedSeats,
      seatPriceMap
    );
    await verifySelectedSeatsInPanel(page, selectedSeats);
    await verifyPricesInPanel(page, areaGroupedSeats, totalExpectedPrice);

    // CBQ Bank Offer (ID 1) listing, Dibsy tokenization & v3 /offers/validate
    const bankOfferValidation = await handleCbqBankOfferFlowNewBackend(
      page,
      request,
      {
        cinemaId,
        sessionId,
        offerGroupId: 1,
      }
    );

    // Reservation creation (POST /reservations/seats) & auto-applied Bank Offer (POST /offers/apply)
    const applyResult = await captureReservationAndBankOfferApplyNewBackend(
      page,
      {
        expectedOfferId:
          bankOfferValidation.offerValidationData.data.applicableOffer.id,
        skipToPaymentButtonName,
      }
    );

    if (!applyResult.clickedSkipToPayment && !applyResult.skipFnb) {
      console.log("skip_fnb=false -> Navigated to F&B");
      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${applyResult.reservationId}`),
        { timeout: 20000 }
      );

      await verifyFNBPageBasics(
        page,
        sidePanelData,
        movie,
        cinemaId,
        applyResult.reservationId
      );

      const skipAndContinueBtn = page.getByRole("button", {
        name: "Skip and Continue",
      });

      if (await skipAndContinueBtn.isVisible().catch(() => false)) {
        await skipAndContinueBtn.click();
        console.log("Clicked: Skip and Continue");
      } else {
        await page.getByRole("button", { name: "Continue" }).click();
        console.log("Clicked: Continue from F&B");
      }
    }

    // Payment page verification, GET /reservations/{id}/payable & safe payment form fill (NO Pay click)
    const paymentSummary = await verifyBankOfferPaymentPageNewBackend(
      page,
      request,
      {
        reservationId: applyResult.reservationId,
        cinemaId,
        sessionId,
        sidePanelData,
        selectedSeats,
        totalTicketPrice,
        offerValidationData: bankOfferValidation.offerValidationData,
        applyResult,
        cardBin: bankOfferValidation.cardBin,
        cardLast4: bankOfferValidation.cardLast4,
      }
    );

    console.log({
      movie: sidePanelData.movie.movie_name,
      seats: selectedSeats.join(", "),
      reservationId: applyResult.reservationId,
      maskedCard: bankOfferValidation.maskedCard,
      ticketTotalQAR: totalTicketPrice,
      bankDiscountQAR: paymentSummary.bankDiscountQAR,
      bookingFeeQAR: paymentSummary.bookingFeeQAR,
      payableQAR: paymentSummary.expectedPayableQAR,
      showWallet: paymentSummary.isWalletAllowed,
      showGiftcard: paymentSummary.isGiftCardAllowed,
    });
    console.log("✅ TC_04 COMPLETED (stopped safely before Pay/Confirm Booking)");
  });

  // ============================================================================
  // TEST 5: Verifying cancel transaction API gets called after coming back from checkout
  // ============================================================================

  test("TC_05 – Verify Cancel Transaction API Is Triggered When Navigating Back from Payment Page", async ({
    page,
    request,
  }) => {
    console.log("🚀 TC_05 STARTED");

    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, seatPriceMap, totalTicketPrice } =
      await selectSeatsSameAreaNewBackend(page, request, cinemaId, sessionId, {
        seatCount: 4,
        screenIndicatorTimeout: 185000,
      });

    const { areaGroupedSeats, totalExpectedPrice } = groupSeatsByArea(
      selectedSeats,
      seatPriceMap
    );
    await verifySelectedSeatsInPanel(page, selectedSeats);
    await verifyPricesInPanel(page, areaGroupedSeats, totalExpectedPrice);

    // CBQ Bank Offer (ID 1) listing, Dibsy tokenization & v3 /offers/validate
    const bankOfferValidation = await handleCbqBankOfferFlowNewBackend(
      page,
      request,
      {
        cinemaId,
        sessionId,
        offerGroupId: 1,
      }
    );

    // Skip to Payment (or Continue when skip_fnb=true) -> POST /reservations/seats & POST /offers/apply
    const applyResult = await captureReservationAndBankOfferApplyNewBackend(
      page,
      {
        expectedOfferId:
          bankOfferValidation.offerValidationData.data.applicableOffer.id,
        skipToPaymentButtonName,
      }
    );
    const reservationId = applyResult.reservationId;

    // Verify Payment Page summary against GET /reservations/{id}/payable (no payment fill/submit)
    await verifyBankOfferPaymentSummaryNewBackend(page, request, {
      reservationId,
      cinemaId,
      sessionId,
      sidePanelData,
      selectedSeats,
      totalTicketPrice,
      offerValidationData: bankOfferValidation.offerValidationData,
      applyResult,
    });

    // Setup cancel reservation interceptor BEFORE clicking back button
    const cancelTransactionPromise = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.url().includes(`/api/reservations/${reservationId}/cancel`),
      { timeout: 20000 }
    );

    // Click back arrow button
    await page.locator(".rounded-full.hover\\:cursor-pointer").click();

    // Wait for the cancel reservation response
    console.log("⏳ Waiting for cancel reservation API...");
    const cancelTransactionResponse = await cancelTransactionPromise;
    const cancelResponseData = await cancelTransactionResponse.json();

    console.log(
      "📝 Cancel Reservation API Response:",
      JSON.stringify(cancelResponseData, null, 2)
    );

    expect(cancelTransactionResponse.status()).toBe(200);
    expect(cancelResponseData?.success).toBe(true);
    expect(cancelTransactionResponse.url()).toContain(
      `/api/reservations/${reservationId}/cancel`
    );

    console.log(
      `✅ Verified cancel reservation for reservation: ${reservationId}`
    );

    // Verify we're back on seat selection page
    const seatSelectionUrlPattern = new RegExp(
      `/seat-selection/cinema/${cinemaId}/session/${sessionId}`
    );
    await expect(page).toHaveURL(seatSelectionUrlPattern, { timeout: 20000 });
    console.log("✅ Successfully navigated back to seat selection page");
    console.log("✅ TC_05 COMPLETED");
  });

  // ============================================================================
  // TEST 6: Verifying cancel transaction and remove API gets called after coming back from checkout
  // ============================================================================

  test("TC_06 – Verify Cancel Transaction and Offer Removal APIs Are Triggered When Navigating Back from Payment Page", async ({
    page,
    request,
  }) => {
    console.log("🚀 TC_06 STARTED");

    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, seatPriceMap, totalTicketPrice } =
      await selectSeatsSameAreaNewBackend(page, request, cinemaId, sessionId, {
        seatCount: 4,
        screenIndicatorTimeout: 185000,
      });

    const { areaGroupedSeats, totalExpectedPrice } = groupSeatsByArea(
      selectedSeats,
      seatPriceMap
    );
    await verifySelectedSeatsInPanel(page, selectedSeats);
    await verifyPricesInPanel(page, areaGroupedSeats, totalExpectedPrice);

    // ===============================
    // BANK OFFER FLOW (NEW BACKEND v3)
    // ===============================
    const bankOfferValidation = await handleCbqBankOfferFlowNewBackend(
      page,
      request,
      {
        cinemaId,
        sessionId,
        offerGroupId: 1,
      }
    );

    // ===============================
    // CLICK CONTINUE & CAPTURE RESERVATION + OFFER APPLY
    // ===============================
    const applyResult =
      await captureReservationAndBankOfferApplyViaContinueNewBackend(page, {
        expectedOfferId:
          bankOfferValidation.offerValidationData.data.applicableOffer.id,
      });

    const { reservationId, skipFnb } = applyResult;
    console.log("💾 Reservation ID:", reservationId);
    console.log("🍿 skip_fnb:", skipFnb);

    // ===============================
    // HANDLE F&B VS PAYMENT ROUTING
    // ===============================
    if (skipFnb) {
      console.log("🚀 skip_fnb=true → Direct Payment");
      await page.waitForURL(
        new RegExp(`/payment/${escapeRegExp(reservationId)}`),
        { timeout: 25000 }
      );
    } else {
      console.log("🍿 skip_fnb=false → Navigated to F&B");
      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${reservationId}`),
        { timeout: 20000 }
      );

      await verifyFNBPageBasics(
        page,
        sidePanelData,
        movie,
        cinemaId,
        reservationId
      );

      const skipAndContinueBtn = page.getByRole("button", {
        name: "Skip and Continue",
      });

      if (await skipAndContinueBtn.isVisible().catch(() => false)) {
        await skipAndContinueBtn.click();
        console.log("➡️ Clicked: Skip and Continue");
      } else {
        await page.getByRole("button", { name: "Continue" }).click();
        console.log("➡️ Clicked: Continue from F&B");
      }
    }

    // ===============================
    // PAYMENT PAGE VERIFICATION (NO PAYMENT SUBMISSION)
    // ===============================
    await verifyBankOfferPaymentSummaryNewBackend(page, request, {
      reservationId,
      cinemaId,
      sessionId,
      sidePanelData,
      selectedSeats,
      totalTicketPrice,
      offerValidationData: bankOfferValidation.offerValidationData,
      applyResult,
    });

    // ===============================
    // BACK NAVIGATION FROM PAYMENT
    // ===============================
    console.log("🔙 Navigating back from Payment page");

    const waitForClearAllOffers = () =>
      page.waitForResponse(
        (res) =>
          res.request().method() === "DELETE" &&
          res.url().includes(`/api/offers/discount/remove/all/${reservationId}`),
        { timeout: 20000 }
      );

    const waitForCancelReservation = () =>
      page.waitForResponse(
        (response) =>
          response.request().method() === "DELETE" &&
          response.url().includes(`/api/reservations/${reservationId}/cancel`),
        { timeout: 20000 }
      );

    // When skip_fnb=true, Payment -> Back returns directly to Seat Selection and triggers both APIs.
    // When skip_fnb=false with a Bank Offer, Payment -> Back returns to F&B (offer preserved),
    // and F&B -> Back returns to Seat Selection where ClearAllOffers + CancelSeatSelection run.
    let offerRemovePromise = skipFnb ? waitForClearAllOffers() : null;
    let cancelTransactionPromise = skipFnb ? waitForCancelReservation() : null;

    // Back button from Payment
    await page.locator(".rounded-full.hover\\:cursor-pointer").click();

    if (!skipFnb) {
      // Handle Offer Removed popup if shown
      const offerRemovedHeading = page.getByRole("heading", {
        name: "Offer Removed",
      });
      const isOfferRemovedPopupVisible = await offerRemovedHeading
        .waitFor({ state: "visible", timeout: 3000 })
        .then(() => true)
        .catch(() => false);

      if (isOfferRemovedPopupVisible) {
        console.log("⚠️ Closing Offer Removed popup");
        await page.getByRole("button", { name: "Got it" }).click();
        await expect(offerRemovedHeading).toBeHidden({ timeout: 5000 });
      }

      // After navigating back from Payment → user lands on F&B
      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${reservationId}`),
        { timeout: 15000 }
      );

      await verifyFNBPageBasics(
        page,
        sidePanelData,
        movie,
        cinemaId,
        reservationId
      );

      // Back again from F&B → Seat Selection (triggers ClearAllOffers + CancelReservation)
      console.log("🔙 Navigating back from F&B page");
      offerRemovePromise = waitForClearAllOffers();
      cancelTransactionPromise = waitForCancelReservation();
      await page.locator(".rounded-full.hover\\:cursor-pointer").click();
    } else {
      console.log("ℹ️ Skipped F&B (skip_fnb=true) → Returning directly to Seat Selection");
    }

    // ===============================
    // VERIFY OFFER REMOVAL & CANCEL RESERVATION APIS
    // ===============================
    console.log("⏳ Waiting for offer removal and cancel reservation APIs");

    const [offerRemoveResponse, cancelResponse] = await Promise.all([
      offerRemovePromise,
      cancelTransactionPromise,
    ]);

    expect(offerRemoveResponse.status()).toBe(200);
    expect(offerRemoveResponse.url()).toContain(
      `/api/offers/discount/remove/all/${reservationId}`
    );

    const offerRemovalData = await offerRemoveResponse.json();
    console.log(
      "📝 Offer Remove API Response:",
      JSON.stringify(offerRemovalData, null, 2)
    );

    expect(offerRemovalData?.success).toBe(true);
    if (offerRemovalData?.data?.total_discount !== undefined) {
      expect(Number(offerRemovalData.data.total_discount)).toBe(0);
    }
    if (offerRemovalData?.data?.discount_amount_in_cents !== undefined) {
      expect(Number(offerRemovalData.data.discount_amount_in_cents)).toBe(0);
    }

    console.log("✅ Offer removal API verified");

    const cancelResponseData = await cancelResponse.json();
    console.log(
      "📝 Cancel Reservation API Response:",
      JSON.stringify(cancelResponseData, null, 2)
    );

    expect(cancelResponse.status()).toBe(200);
    expect(cancelResponseData?.success).toBe(true);
    expect(cancelResponse.url()).toContain(
      `/api/reservations/${reservationId}/cancel`
    );

    console.log("✅ Cancel reservation API verified");

    // ===============================
    // VERIFY SEAT SELECTION PAGE
    // ===============================
    const seatSelectionUrl = new RegExp(
      `/seat-selection/cinema/${cinemaId}/session/${sessionId}`
    );

    await expect(page).toHaveURL(seatSelectionUrl, { timeout: 20000 });
    console.log("✅ Navigated back to seat selection page");
    console.log("✅ TC_06 COMPLETED");
  });

  // ============================================================================
  // TEST 7: Normal Ticket Booking with F&B (All Types) and using payment option as Credit Card
  // ============================================================================

  test("TC_07 – Verify Normal Movie Ticket Booking with F&B (No Modifiers, Modifiers & Alternates) Using Credit Card Payment", async ({
    page,
    request,
  }) => {

    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, seatPriceMap, totalTicketPrice } =
      await selectSeatsNewBackend(page, request, cinemaId, sessionId, {
        screenIndicatorTimeout: 185000,
      });

    console.log(
      "Selected seats:",
      selectedSeats,
      "Total ticket price:",
      totalTicketPrice
    );

    const selectSeatsResponsePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes("/api/reservations/seats") &&
        resp.request().method() === "POST"
    );

    await page.getByRole("button", { name: "Continue" }).click();

    const selectSeatsResponse = await selectSeatsResponsePromise;
    expect(selectSeatsResponse.ok()).toBeTruthy();
    const selectSeatsApiData = await selectSeatsResponse.json();
    const bookingFeeCents =
      selectSeatsApiData?.data?.bookingFee ??
      selectSeatsApiData?.data?.booking_fee_in_cents ??
      0;
    const skipFnb = selectSeatsApiData?.data?.skip_fnb === true;
    const reservationId =
      selectSeatsApiData?.data?.reservationId ??
      selectSeatsApiData?.data?.reservation_id;
    expect(reservationId).toBeTruthy();
    console.log("skip_fnb:", skipFnb, "reservationId:", reservationId);

    // ======================================================
    // F&B PAGE HANDLING (ONLY WHEN skip_fnb = false)
    // ======================================================
    let fbTracker = null;
    let reconciledFbTotalQAR = 0;

    if (!skipFnb) {
      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${reservationId}`),
        { timeout: 20000 }
      );

      const { concessionsData } = await getConcessionsAndTrendingNewBackend(
        request,
        cinemaId
      );

      await expect(page.getByText('Snack Time!')).toBeVisible();

      console.log("\n=== Starting Enhanced F&B Selection Flow ===");

      fbTracker = createFBTracker();
      const { itemsWithNoModifiers, itemsWithModifiers, itemsWithAlternates } =
        categorizeFandBItems(concessionsData);

      console.log("\nAvailable F&B Items:");
      console.log(
        `  - Items with no modifiers: ${itemsWithNoModifiers.length}`
      );
      console.log(`  - Items with modifiers: ${itemsWithModifiers.length}`);
      console.log(`  - Items with alternates: ${itemsWithAlternates.length}`);

      let selectedNoModItem = null;
      let selectedModItem = null;
      let selectedAltItem = null;

      if (itemsWithNoModifiers.length > 0) {
        selectedNoModItem = itemsWithNoModifiers[0];
        console.log(
          `🎯 Adding F&B Item (No Modifiers): ${selectedNoModItem.itemName}`
        );
        await addFandBItemNoModifiers(page, selectedNoModItem, fbTracker);
      }

      if (itemsWithModifiers.length > 0) {
        const mandatoryModifierItem = itemsWithModifiers.find(
          ({ item }) =>
            item.ModifierGroups?.length > 0 &&
            item.ModifierGroups.every(
              (group) => (group.minimum_quantity ?? 0) > 0
            )
        );
        if (!mandatoryModifierItem) {
          throw new Error(
            "No modifier concession item found where all ModifierGroups have minimum_quantity > 0"
          );
        }
        selectedModItem = mandatoryModifierItem;
        console.log(
          `🎯 Adding F&B Item (With Modifiers): ${selectedModItem.itemName}`,
          selectedModItem.item.ModifierGroups.map((g) => ({
            group: g.description || g.modifier_group_name,
            min: g.minimum_quantity,
            max: g.maximum_quantity,
          }))
        );
        await addFandBItemWithModifiers(page, selectedModItem, fbTracker);
      }

      if (itemsWithAlternates.length > 0) {
        selectedAltItem = itemsWithAlternates[0];
        console.log(
          `🎯 Adding F&B Item (With Alternates): ${selectedAltItem.itemName}`
        );
        await addFandBItemWithAlternates(page, selectedAltItem, fbTracker);
      }

      const concessionsUpdatePromise = page.waitForResponse(
        (resp) =>
          resp.url().includes("/api/reservations/concessions") &&
          resp.request().method() === "POST"
      );

      await page.getByRole("button", { name: "Continue" }).click();

      const concessionsUpdateResponse = await concessionsUpdatePromise;
      const reconciliation = await verifyConcessionsReservationUpdateNewBackend({
        concessionsUpdateResponse,
        reservationId,
        cinemaId,
        sessionId,
        selectedNoModItem,
        selectedModItem,
        selectedAltItem,
        fbTracker,
      });
      reconciledFbTotalQAR = reconciliation.reconciledFbTotalQAR;

      console.log(
        `\n✅ F&B Selection Complete - ${
          fbTracker.items.length
        } items added, Tracked Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(
          2
        )}, Reconciled Total: ${CURRENCY} ${reconciledFbTotalQAR.toFixed(2)}`
      );

      await page.waitForURL(
        new RegExp(
          `/payment/${reservationId}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`
        ),
        { timeout: 25000 }
      );
    } else {
      console.log(
        "🚀 skip_fnb=true → Skipping F&B and waiting for Payment page"
      );
      await page.waitForURL(
        new RegExp(
          `/payment/${reservationId}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`
        ),
        { timeout: 25000 }
      );
    }

    // ======================================================
    // PAYMENT PAGE VERIFICATION
    // ======================================================
    console.log("\n=== Verifying Payment Page ===");

    await expect(
      page.getByRole("heading", { name: "Payment Options" })
    ).toBeVisible();

    const paymentSidePanel = page
      .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
      .first();

    await expect(paymentSidePanel).toBeVisible();
    await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
    await expect(
      paymentSidePanel.getByRole("img", { name: "banner" })
    ).toBeVisible();

    await expect(
      paymentSidePanel.getByText(sidePanelData.movie.movie_name)
    ).toBeVisible();
    await expect(
      paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
    ).toBeVisible();

    console.log("✓ Payment page loaded successfully");

    // ======================================================
    // VERIFY SEATS
    // ======================================================
    await page
      .locator("div")
      .filter({ hasText: /^Seats$/ })
      .first()
      .click();

    for (const seat of selectedSeats) {
      await expect(page.getByText(seat).first()).toBeVisible();
    }

    // ======================================================
    // VERIFY F&B ITEMS IN PAYMENT PAGE (ONLY IF APPLICABLE)
    // ======================================================
    if (!skipFnb && fbTracker?.items?.length) {
      console.log("\n=== Verifying F&B Items in Payment Page ===");

      await page
        .locator("section")
        .filter({ hasText: /^Food & Beverages$/ })
        .locator("div")
        .first()
        .click();

      for (const fbItem of fbTracker.items) {
        const itemNameToVerify = fbItem.concessionItemName || fbItem.name;
        const escapedName = itemNameToVerify.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );
        await expect(
          page.getByText(new RegExp(escapedName, "i")).first()
        ).toBeVisible();
        console.log(`✓ Verified F&B item: ${itemNameToVerify}`);
      }
    }

    // ======================================================
    // TOTAL VERIFICATION
    // ======================================================
    const bookingFeeQAR = bookingFeeCents / 100;
    const fbTotal = skipFnb ? 0 : reconciledFbTotalQAR;
    const grandTotal = totalTicketPrice + fbTotal + bookingFeeQAR;

    const expectedTotal = grandTotal.toFixed(2);
    const expectedTotalWhole = Math.round(grandTotal).toString();
    await expect(page.getByText("Total Price").first()).toBeVisible();
    await expect(
      page.getByText(
        new RegExp(
          `${ESCAPED_CURRENCY}\\s*(?:${expectedTotal.replace(
            ".",
            "\\."
          )}|${expectedTotalWhole})`
        )
      ).first()
    ).toBeVisible();

    await completePayment(page);

    console.log("\n=== Test Completed Successfully ===");
    console.log(`Movie: ${sidePanelData.movie.movie_name}`);
    console.log(`Seats: ${selectedSeats.join(", ")}`);
    console.log(`skip_fnb: ${skipFnb}`);
    console.log(`Total: ${CURRENCY} ${expectedTotal}`);
  });

  // ============================================================================
  // TEST 8: Normal Ticket Booking with F&B with no modifiers and using payment option as Gift Card + Credit Card
  // ============================================================================

  test("TC_08 – Verify Normal Movie Ticket Booking with F&B (No Modifiers) Using Gift Card and Credit Card Combined Payment", async ({
    page,
    request,
  }) => {
    console.log("🚀 TC_08 STARTED");

    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, totalTicketPrice } = await selectSeatsNewBackend(
      page,
      request,
      cinemaId,
      sessionId,
      { screenIndicatorTimeout: 185000 }
    );

    console.log(
      "Selected seats:",
      selectedSeats,
      "Total ticket price:",
      totalTicketPrice
    );

    // ================== SELECT SEATS API CAPTURE ==================
    const selectSeatsResponsePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes("/api/reservations/seats") &&
        resp.request().method() === "POST"
    );

    await page.getByRole("button", { name: "Continue" }).click();

    const selectSeatsResponse = await selectSeatsResponsePromise;
    expect(selectSeatsResponse.ok()).toBeTruthy();
    const selectSeatsApiData = await selectSeatsResponse.json();

    const bookingFeeCents =
      selectSeatsApiData?.data?.bookingFee ??
      selectSeatsApiData?.data?.booking_fee_in_cents ??
      0;
    const skipFnb = selectSeatsApiData?.data?.skip_fnb === true;
    const reservationId =
      selectSeatsApiData?.data?.reservationId ??
      selectSeatsApiData?.data?.reservation_id;
    expect(reservationId).toBeTruthy();

    console.log("📌 select-seats API:", {
      bookingFeeCents,
      skip_fnb: skipFnb,
      reservationId,
    });

    // ======================================================
    // F&B PAGE HANDLING (ONLY WHEN skip_fnb = false)
    // ======================================================
    let fbTracker = null;

    if (!skipFnb) {
      console.log("➡️ skip_fnb=false → Navigating to F&B page");

      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${reservationId}`),
        { timeout: 20000 }
      );

      const { concessionsData } = await getConcessionsAndTrendingNewBackend(
        request,
        cinemaId
      );

      await expect(page.getByText("Snack Time!")).toBeVisible();

      console.log("\n=== Starting F&B Selection Flow (No Modifiers Only) ===");

      fbTracker = createFBTracker();
      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      console.log(`Items without modifiers: ${itemsWithNoModifiers.length}`);
      expect(itemsWithNoModifiers.length).toBeGreaterThan(0);

      const selectedItem = itemsWithNoModifiers[0];
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      console.log(`✓ Added F&B item: ${selectedItem.itemName}`);

      const concessionsUpdatePromise = page.waitForResponse(
        (resp) =>
          resp.url().includes("/api/reservations/concessions") &&
          resp.request().method() === "POST"
      );

      await page.getByRole("button", { name: "Continue" }).click();

      const concessionsUpdateResponse = await concessionsUpdatePromise;
      expect(concessionsUpdateResponse.status()).toBe(200);

      const concessionsReqPayload = concessionsUpdateResponse
        .request()
        .postDataJSON();
      expect(concessionsReqPayload.reservation_id).toBe(reservationId);
      expect(String(concessionsReqPayload.cinema_id)).toBe(String(cinemaId));
      expect(String(concessionsReqPayload.session_id)).toBe(String(sessionId));
      expect(concessionsReqPayload.concessions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            Id: String(selectedItem.item.vista_concession_id),
            Quantity: 1,
            Modifiers: [],
          }),
        ])
      );

      const concessionsUpdateJson = await concessionsUpdateResponse.json();
      expect(concessionsUpdateJson.success).toBe(true);
      expect(concessionsUpdateJson.data?.concession_price_in_cents).toBe(
        Math.round(fbTracker.totalPrice * 100)
      );
      expect(concessionsUpdateJson.data?.concessionItemData).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            concession_id: String(selectedItem.item.vista_concession_id),
            quantity: 1,
          }),
        ])
      );
      console.log("✓ Reservation updated with F&B item (no modifiers)");
    } else {
      console.log(
        "🚀 skip_fnb=true → Skipping F&B and navigating directly to Payment"
      );
    }

    // ======================================================
    // PAYMENT PAGE VERIFICATION
    // ======================================================
    await page.waitForURL(
      new RegExp(
        `/payment/${reservationId}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`
      ),
      { timeout: 25000 }
    );

    const paymentSidePanel = page
      .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
      .first();

    await expect(paymentSidePanel).toBeVisible();
    await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.movie.movie_name)
    ).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.show_date)
    ).toBeVisible();
    await expect(
      paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
    ).toBeVisible();

    // ======================================================
    // SEAT VERIFICATION
    // ======================================================
    await page
      .locator("div")
      .filter({ hasText: /^Seats$/ })
      .first()
      .click();

    const sortedSeats = [...selectedSeats].sort((a, b) => {
      const rowA = a.match(/[A-Za-z]+/)[0];
      const rowB = b.match(/[A-Za-z]+/)[0];
      if (rowA !== rowB) return rowA.localeCompare(rowB);
      return parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]);
    });

    await expect(
      paymentSidePanel.getByText(sortedSeats.join(", "))
    ).toBeVisible();

    // ================= TOTAL BEFORE GIFT CARD =================
    const bookingFeeQAR = bookingFeeCents / 100;
    const fbTotal = fbTracker ? fbTracker.totalPrice : 0;
    const grandTotal = Number((totalTicketPrice + fbTotal + bookingFeeQAR).toFixed(2));

    const roundedGrandTotal = Number(grandTotal.toFixed(2));
    const beforeTotalPattern = Number.isInteger(roundedGrandTotal)
      ? `${roundedGrandTotal}(?:\\.00)?`
      : roundedGrandTotal.toFixed(2).replace(".", "\\.");
    const beforeTotalRegex = new RegExp(
      `^${ESCAPED_CURRENCY}\\s*${beforeTotalPattern}$`,
      "i"
    );

    const totalPriceLabel = paymentSidePanel.getByText("Total Price", {
      exact: true,
    });
    await expect(totalPriceLabel).toBeVisible();
    const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
    await expect(totalPriceRow.getByText(beforeTotalRegex).first()).toBeVisible();

    console.log(`✓ Verified total before gift card: ${CURRENCY} ${grandTotal}`);

    // ================= VERIFY F&B ITEMS IN PAYMENT PAGE =================
    if (!skipFnb && fbTracker?.items?.length) {
      console.log("\n=== Verifying F&B Items in Payment Page ===");

      await page
        .locator("section")
        .filter({ hasText: /^Food & Beverages$/ })
        .locator("div")
        .first()
        .click();

      for (const fbItem of fbTracker.items) {
        const itemNameToVerify = fbItem.concessionItemName || fbItem.name;
        const escapedName = escapeRegExp(itemNameToVerify);

        await expect(
          page.getByText(new RegExp(escapedName, "i")).first()
        ).toBeVisible();

        console.log(`✓ Verified F&B item: ${itemNameToVerify}`);
      }
    }

    // ================= APPLY GIFT CARD + VERIFY COMBINED CREDIT CARD PAYMENT =================
    const giftCardResult = await applyPartialGiftCardNewBackend({
      page,
      request,
      reservationId,
      paymentSidePanel,
      grandTotalQAR: grandTotal,
    });

    if (giftCardResult.skipped) {
      test.info().annotations.push({
        type: "note",
        description: giftCardResult.reason,
      });
      console.log(`⚠️ ${giftCardResult.reason}`);
    }

    console.log({
      movie: sidePanelData.movie.movie_name,
      seats: selectedSeats.join(", "),
      skip_fnb: skipFnb,
      totalBeforeGiftCard: grandTotal,
      appliedGiftCardAmount: giftCardResult.appliedAmountQAR,
      remainingPayableAmount: giftCardResult.remainingAmountQAR,
      cardMasked: giftCardResult.cardMasked,
      partialPaymentVerified: !giftCardResult.skipped,
      message: giftCardResult.reason || "Partial Gift Card + Credit Card verified",
    });
    console.log(
      giftCardResult.skipped
        ? `✅ TC_08 COMPLETED (${giftCardResult.reason})`
        : "✅ TC_08 COMPLETED"
    );
  });

  // ============================================================================
  // TEST 9: Normal Ticket Booking with F&B with no modifiers and using payment option as Novo wallet
  // ============================================================================

  test("TC_09 – Verify Normal Movie Ticket Booking with F&B (No Modifiers) Using Novo Wallet Payment", async ({
    page,
    request,
  }) => {
    console.log("🚀 TC_09 STARTED");

    await page.goto(`${BASE_URL}/home`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForURL(HOME_URL_REGEX);

    const selectedMovie = await selectMovieDynamicallyNewBackend(page, request);
    const { movie, movieId } = await getMovieDetailsNewBackend(
      page,
      request,
      selectedMovie
    );
    console.log("Movie data fetched:", movie.movie_title);

    await verifyMovieDetailsPageNewBackend(page, movie);
    const bookingResult = await dynamicBookingNewBackend(page, request, movieId, { movie });
    await authenticateAndConfirmAgeRatingNewBackend(page, {
      expectedLanguageId: bookingResult.languageId,
    });

    const urlMatch = page.url().match(/\/cinema\/(\d+)\/session\/(\d+)/);
    const cinemaId = urlMatch ? urlMatch[1] : bookingResult.cinemaId;
    const sessionId = urlMatch ? urlMatch[2] : bookingResult.sessionId;
    if (!cinemaId || !sessionId) {
      throw new Error("Cinema ID or Session ID could not be determined.");
    }

    const sidePanelData = await getSidePanelDataNewBackend(
      request,
      cinemaId,
      sessionId,
      { languageId: bookingResult.languageId }
    );

    const { selectedSeats, totalTicketPrice } = await selectSeatsNewBackend(
      page,
      request,
      cinemaId,
      sessionId,
      { screenIndicatorTimeout: 185000 }
    );

    console.log(
      "Selected seats:",
      selectedSeats,
      "Total ticket price:",
      totalTicketPrice
    );

    // ================== SELECT SEATS API CAPTURE ==================
    const selectSeatsResponsePromise = page.waitForResponse(
      (resp) =>
        resp.url().includes("/api/reservations/seats") &&
        resp.request().method() === "POST"
    );

    await page.getByRole("button", { name: "Continue" }).click();

    const selectSeatsResponse = await selectSeatsResponsePromise;
    expect(selectSeatsResponse.ok()).toBeTruthy();
    const selectSeatsApiData = await selectSeatsResponse.json();

    const bookingFeeCents =
      selectSeatsApiData?.data?.bookingFee ??
      selectSeatsApiData?.data?.booking_fee_in_cents ??
      0;
    const skipFnb = selectSeatsApiData?.data?.skip_fnb === true;
    const reservationId =
      selectSeatsApiData?.data?.reservationId ??
      selectSeatsApiData?.data?.reservation_id;
    expect(reservationId).toBeTruthy();

    console.log("📌 select-seats API:", {
      bookingFeeCents,
      skip_fnb: skipFnb,
      reservationId,
    });

    // ======================================================
    // F&B PAGE HANDLING (ONLY WHEN skip_fnb = false)
    // ======================================================
    let fbTracker = null;

    if (!skipFnb) {
      console.log("➡️ skip_fnb=false → Navigating to F&B page");

      await page.waitForURL(
        new RegExp(`/fnb/cinema/${cinemaId}/reservationId/${reservationId}`),
        { timeout: 20000 }
      );

      const { concessionsData } = await getConcessionsAndTrendingNewBackend(
        request,
        cinemaId
      );

      await expect(page.getByText("Snack Time!")).toBeVisible();

      console.log("\n=== Starting F&B Selection Flow (No Modifiers Only) ===");

      fbTracker = createFBTracker();
      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      console.log(`Items without modifiers: ${itemsWithNoModifiers.length}`);
      expect(itemsWithNoModifiers.length).toBeGreaterThan(0);

      const selectedItem = itemsWithNoModifiers[0];
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      console.log(`✅ Successfully added: ${selectedItem.itemName}`);

      const concessionsUpdatePromise = page.waitForResponse(
        (resp) =>
          resp.url().includes("/api/reservations/concessions") &&
          resp.request().method() === "POST"
      );

      await page.getByRole("button", { name: "Continue" }).click();

      const concessionsUpdateResponse = await concessionsUpdatePromise;
      expect(concessionsUpdateResponse.status()).toBe(200);

      const concessionsReqPayload = concessionsUpdateResponse
        .request()
        .postDataJSON();
      expect(concessionsReqPayload.reservation_id).toBe(reservationId);
      expect(String(concessionsReqPayload.cinema_id)).toBe(String(cinemaId));
      expect(String(concessionsReqPayload.session_id)).toBe(String(sessionId));
      expect(concessionsReqPayload.concessions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            Id: String(selectedItem.item.vista_concession_id),
            Quantity: 1,
            Modifiers: [],
          }),
        ])
      );

      const concessionsUpdateJson = await concessionsUpdateResponse.json();
      expect(concessionsUpdateJson.success).toBe(true);
      expect(concessionsUpdateJson.data?.concession_price_in_cents).toBe(
        Math.round(fbTracker.totalPrice * 100)
      );
      expect(concessionsUpdateJson.data?.concessionItemData).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            concession_id: String(selectedItem.item.vista_concession_id),
            quantity: 1,
          }),
        ])
      );
      console.log("✓ Reservation updated with F&B item (no modifiers)");
    } else {
      console.log(
        "🚀 skip_fnb=true → Skipping F&B and navigating directly to Payment"
      );
    }

    // ======================================================
    // PAYMENT PAGE VERIFICATION
    // ======================================================
    await page.waitForURL(
      new RegExp(
        `/payment/${reservationId}\\?.*cinemaId=${cinemaId}.*sessionId=${sessionId}`
      ),
      { timeout: 25000 }
    );

    const bookingFeeQAR = bookingFeeCents / 100;
    const fbTotal = fbTracker ? fbTracker.totalPrice : 0;
    const grandTotal = Number((totalTicketPrice + fbTotal + bookingFeeQAR).toFixed(2));

    console.log("\n=== Final Totals Calculation ===");
    console.log({
      tickets: totalTicketPrice,
      fb: fbTotal,
      bookingFee: bookingFeeQAR,
      grandTotal,
    });

    const paymentSidePanel = page
      .locator(".flex-col.bg-\\[\\#B3B2B340\\]")
      .first();

    await expect(paymentSidePanel).toBeVisible();
    await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.movie.movie_name)
    ).toBeVisible();
    await expect(
      paymentSidePanel.getByText(sidePanelData.show_date)
    ).toBeVisible();
    await expect(
      paymentSidePanel.locator("span", { hasText: sidePanelData.show_time })
    ).toBeVisible();

    // ======================================================
    // SEAT VERIFICATION
    // ======================================================
    await page
      .locator("div")
      .filter({ hasText: /^Seats$/ })
      .first()
      .click();

    const sortedSeats = [...selectedSeats].sort((a, b) => {
      const rowA = a.match(/[A-Za-z]+/)[0];
      const rowB = b.match(/[A-Za-z]+/)[0];
      if (rowA !== rowB) return rowA.localeCompare(rowB);
      return parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]);
    });

    await expect(
      paymentSidePanel.getByText(sortedSeats.join(", "))
    ).toBeVisible();

    // ======================================================
    // VERIFY F&B ITEMS IN PAYMENT PAGE (ONLY IF APPLICABLE)
    // ======================================================
    if (!skipFnb && fbTracker?.items?.length) {
      console.log("\n=== Verifying F&B Items in Payment Page ===");

      await page
        .locator("section")
        .filter({ hasText: /^Food & Beverages$/ })
        .locator("div")
        .first()
        .click();

      for (const fbItem of fbTracker.items) {
        const itemNameToVerify = fbItem.concessionItemName || fbItem.name;
        const escapedName = escapeRegExp(itemNameToVerify);

        await expect(
          page.getByText(new RegExp(escapedName, "i")).first()
        ).toBeVisible();

        console.log(`✓ Verified F&B item: ${itemNameToVerify}`);
      }
    }

    // ======================================================
    // VERIFY PAYMENT OPTION VISIBILITY
    // ======================================================
    const creditCardOption = page
      .locator("div")
      .filter({ hasText: /^Credit Card$/ })
      .first();

    await expect(creditCardOption).toBeVisible();

    // ================= NOVO WALLET APPLY, SUMMARY & REMOVAL =================
    const walletResult = await applyAndRemoveNovoWalletNewBackend({
      page,
      request,
      reservationId,
      paymentSidePanel,
      grandTotalQAR: grandTotal,
    });

    console.log({
      movie: sidePanelData.movie.movie_name,
      seats: selectedSeats.join(", "),
      skip_fnb: skipFnb,
      total: grandTotal,
      walletBalanceQAR: walletResult.walletBalanceQAR,
      appliedAmountQAR: walletResult.appliedAmountQAR,
      remainingAmountQAR: walletResult.remainingAmountQAR,
      removedSuccessfully: walletResult.removedSuccessfully,
    });
    console.log("✅ TC_09 COMPLETED");
  });
});
