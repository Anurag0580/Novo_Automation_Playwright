import { test, expect } from "./fixtures/home-popup.fixture.js";
import {
  createFBTracker,
  categorizeFandBItems,
  addFandBItemNoModifiers,
} from "./helpers/direct-fnb-helpers.js";
import { completePayment } from "./helpers/booking-helpers.js";
import {
  captureLandingBannerFileName,
  verifyBannerMatchesLanding,
  continueToFnbAndGetConcessionsResponse,
  getBookingDetailsPanel,
  continueToCheckoutAndGetOnlyConcessionData,
  getOnlyConcessionAmounts,
  getCheckoutPanel,
  verifyTicketAndFnbInCheckout,
  verifyTotalInCheckout,
  verifyConcessionItemsInCheckout,
  verifyReservationPayable,
} from "./helpers/games-flow-helpers.js";
import {
  BASE_URL,
  COUNTRY_NAME,
  CURRENCY,
  FEATURES,
  newBackendGet,
  newBackendPost,
} from "./helpers/envConfig.js";

if (!FEATURES.games) {
  console.warn(`⚠️ Games flow is disabled for ${COUNTRY_NAME}. Skipping Games.spec.js tests.`);
}
test.skip(!FEATURES.games, "Games flow is not available for this country");

function getLowestPrice(game) {
  const allPrices = (game.event_cinema || [])
    .flatMap((cinema) => (cinema.ho_codes || []).map((hc) => (hc.price_in_cents || 0) / 100))
    .filter((p) => p > 0);
  return allPrices.length > 0 ? Math.min(...allPrices) : 0;
}

function getPriceForDuration(game, cinemaIndex, duration) {
  const cinema = (game.event_cinema || [])[cinemaIndex];
  const ho = cinema?.ho_codes?.find((h) => h.quantity === duration);
  return ho && ho.price_in_cents ? ho.price_in_cents / 100 : getLowestPrice(game);
}

export async function loginAndCaptureTokenGames(page) {
  const EMAIL = process.env.LOGIN_EMAIL;
  const PASSWORD = process.env.LOGIN_PASSWORD;

  if (!EMAIL || !PASSWORD) {
    throw new Error("❌ LOGIN_EMAIL or LOGIN_PASSWORD is missing in .env");
  }

  if (page.url().includes("/games/fnb")) {
    return;
  }

  const emailInput = page.getByRole("textbox", { name: "Enter your email" });
  const isLoginNeeded = await emailInput
    .waitFor({ state: "visible", timeout: 10000 })
    .then(() => true)
    .catch(() => false);

  if (!isLoginNeeded) {
    console.log("Login dialog not visible; user may already be authenticated");
    return;
  }

  let authToken = null;

  const tokenListener = (req) => {
    const headers = req.headers();
    if (headers.authorization?.startsWith("Bearer")) {
      authToken = headers.authorization;
    }
  };

  page.on("request", tokenListener);

  await emailInput.fill(EMAIL);
  await page.getByRole("textbox", { name: "Enter your password" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();

  await page.waitForURL(/\/games\/fnb/, { timeout: 30000 });
  await page.waitForTimeout(2000);

  if (!authToken) {
    authToken = await page.evaluate(() => localStorage.getItem("authorization_token"));
  }

  page.off("request", tokenListener);

  if (authToken) {
    console.log("Games auth token captured and stored");
    await page.evaluate(
      ([token]) => {
        localStorage.setItem("auth_token", token.replace("Bearer ", ""));
        localStorage.setItem("access_token", token.replace("Bearer ", ""));
        localStorage.setItem("authorization_token", token);
      },
      [authToken],
    );
  }

  return authToken;
}

test.describe("Games Booking Flow – UI, Pricing and Checkout API Validation", () => {
  let gamesData;
  let gamesTemplateData;

  async function clickBookNow(page, gameName) {
    const card = page
      .locator(".grid.grid-cols-1.gap-8 > div")
      .filter({
        has: page.getByText(new RegExp(`^${gameName}$`, "i")),
      })
      .first();

    const bookNowBtn = card.getByRole("button", { name: /Book Now/i }).first();
    await expect(bookNowBtn).toBeVisible({ timeout: 10000 });
    await bookNowBtn.click();
    await page.waitForTimeout(1000);
  }

  test.beforeEach(async ({ page }) => {
    // 1. Fetch Games listing from New Backend
    const getGamesApi = await newBackendGet("/games");
    expect(getGamesApi.status).toBe(200);
    const gamesJson = await getGamesApi.json();
    gamesData = gamesJson.data;

    // 2. Fetch Games Page Template from New Backend
    const gamesTemplateApi = await newBackendGet("/games/templates", {
      params: { key: "/games" },
    });
    expect(gamesTemplateApi.status).toBe(200);
    const templateJson = await gamesTemplateApi.json();
    gamesTemplateData = templateJson.data;

    console.log(
      `Games preloaded from New Backend: ${gamesData?.length || 0}, template: ${gamesTemplateData?.page_name || "N/A"}`,
    );

    // 3. Navigate to landing page
    await page.goto(`${BASE_URL}/home`);
    await page.waitForLoadState("domcontentloaded");
    const bowlingAndBilliards = page
      .getByRole("navigation")
      .getByRole("link", { name: /Bowling & Billiard/i });
    if (await bowlingAndBilliards.isVisible({ timeout: 3000 }).catch(() => false)) {
      await bowlingAndBilliards.click();
      await page.waitForURL(/\/games\/pick/, { timeout: 10000 }).catch(() => {});
    }
    if (!page.url().includes("/games/pick")) {
      await page.goto(`${BASE_URL}/games/pick`);
    }
    await page.waitForLoadState("domcontentloaded");
  });

  test("TC_GAMES_01 – Validate Games Landing Page URL, Title and Description", async ({ page }) => {
    // ── URL check ──────────────────────────────────────────────────────────
    await expect(page).toHaveURL(/games\/pick/);

    // ── Page heading ───────────────────────────────────────────────────────
    await expect(page.locator("span").filter({ hasText: /Bowling & Billiard/i }).first()).toBeVisible();

    // ── Page description from template API ─────────────────────────────────
    if (gamesTemplateData?.page_desc) {
      await expect(page.getByText(gamesTemplateData.page_desc).first()).toBeAttached();
    }
  });

  test("TC_GAMES_02 – Validate Dynamic Game Card Rendering with Correct Banner and Title", async ({ page }) => {
    for (const game of gamesData) {
      // Game name visible on card
      await expect(page.getByText(new RegExp(`^${game.name}$`, "i")).first()).toBeVisible();

      // Banner image rendered with correct src
      const bannerImg = page.getByRole("img", { name: new RegExp(game.name, "i") }).first();
      await expect(bannerImg).toBeVisible();

      // Get the actual rendered src from UI
      const srcValue = await bannerImg.getAttribute("src");
      expect(srcValue).toBeTruthy();

      // Extract filename from API banner URL and UI CDN URL
      const apiFilename = decodeURIComponent(new URL(game.banner).pathname.split("/").pop());
      const uiFilename = decodeURIComponent(new URL(srcValue, BASE_URL).pathname.split("/").pop());

      // Compare filenames (handle placeholder category icon falling back to logo)
      if (apiFilename === "Category icon") {
        expect(uiFilename).toMatch(/logo\.svg|Category/);
      } else {
        expect(uiFilename).toBe(apiFilename);
      }

      console.log(`✅ Verified game card for: ${game.name} with banner filename: ${apiFilename}`);
    }
  });

  test("TC_GAMES_03 – Validate Bowling End-to-End Booking with API Data Verification", async ({ page }) => {
    const game = gamesData.find((g) => /bowling/i.test(g.name));
    expect(game).toBeTruthy();

    const selectedCinemaData =
      game.event_cinema.find((c) => c.cinema_name === "Mall of Qatar") || game.event_cinema[0];
    const expectedCinemaName = selectedCinemaData?.cinema_name;
    const cinemaId = selectedCinemaData?.cinema_id;
    const eventId = game.event_id;
    const basePrice = getLowestPrice(game);

    const landingBannerFileName = await captureLandingBannerFileName(page, game.name, BASE_URL);
    console.log(
      `TC_GAMES_03 context: game=${game.name}, eventId=${eventId}, cinema=${expectedCinemaName} (id=${cinemaId}), basePrice=${basePrice}`,
    );

    await clickBookNow(page, game.name);

    // 1️⃣ Choose Location visible
    await expect(page.getByText("Choose Location").first()).toBeVisible();

    // Verify all cinemas dynamically
    for (const cinema of game.event_cinema) {
      await expect(page.getByRole("button", { name: cinema.cinema_name })).toBeVisible();
    }

    // 2️⃣ Title from API
    if (game.json?.title) {
      await expect(page.getByText(game.json.title).first()).toBeVisible();
    }

    // 3️⃣ Base Price visible
    await expect(page.getByText(`${CURRENCY} ${basePrice}`).first()).toBeVisible();

    // 4️⃣ Note from API
    if (game.json?.note) {
      await expect(page.getByText(game.json.note.substring(0, 20)).first()).toBeVisible();
    }

    const bowlingCard = page
      .locator("div")
      .filter({
        has: page.locator("div").filter({ hasText: new RegExp(`^${game.name}$`, "i") }).locator("span"),
      })
      .first();

    const baseQtyContainer = bowlingCard
      .locator("div")
      .filter({
        hasText: new RegExp(`^1\\s*${CURRENCY}\\s*${basePrice}`),
      })
      .first();
    await expect(baseQtyContainer).toBeVisible();

    const plusBtn = baseQtyContainer.getByRole("button").nth(1);
    const qtyText = baseQtyContainer.getByText("1", { exact: true }).first();

    await expect(qtyText).toBeVisible();
    await expect(plusBtn).toBeVisible();
    await expect(plusBtn).toBeEnabled();

    const initialQty = Number((await qtyText.textContent()).trim());
    await plusBtn.click();
    const updatedQty = initialQty + 1;

    const qtySectionByTitle = bowlingCard
      .locator("div")
      .filter({
        has: page.getByText(game.json.title),
      })
      .first();
    await expect(qtySectionByTitle.getByText(String(updatedQty), { exact: true })).toBeVisible();
    const expectedPrice = basePrice * updatedQty;
    await expect(bowlingCard.getByText(`${CURRENCY} ${expectedPrice}`)).toBeVisible();

    // 5️⃣ Concession line resolution via POST /games/event-price
    const calcResponse = await newBackendPost("/games/event-price", {
      cinema_id: String(cinemaId),
      event_id: eventId,
      quantity: updatedQty,
      optional_items: [],
    });
    expect(calcResponse.status).toBe(200);
    const calcData = await calcResponse.json();
    expect(calcData.data).toBeTruthy();
    expect(calcData.data.length).toBeGreaterThan(0);
    console.log(
      `✅ Verified POST /games/event-price resolved ${calcData.data.length} concession line(s) for event ${eventId}`,
    );

    // 6️⃣ Optional items handling
    let optionalTotal = 0;
    let optionalCount = 0;
    let firstOptionalName = null;
    let firstOptionalPrice = 0;

    for (const item of game.optional_items || []) {
      const cinemaOpt = item.event_cinema?.find((c) => c.cinema_id === cinemaId);
      if (!cinemaOpt || !cinemaOpt.ho_codes?.some((h) => h.price_in_cents > 0)) {
        continue;
      }

      await expect(page.getByText(item.name)).toBeVisible();
      await expect(page.getByText("(Optional)")).toBeVisible();

      const optionalPrice = Math.min(
        ...cinemaOpt.ho_codes.map((h) => (h.price_in_cents || 0) / 100),
      );

      const optionalSection = bowlingCard
        .locator("div")
        .filter({
          has: page.getByText(item.name),
        })
        .first();
      const optionalContainer = optionalSection
        .locator("div")
        .filter({
          has: page.getByRole("button"),
          hasText: /^0/,
        })
        .first();
      await expect(optionalContainer.getByText("0", { exact: true })).toBeVisible();
      const optionalPlus = optionalContainer.getByRole("button").nth(1);
      await optionalPlus.click();
      optionalCount += 1;
      optionalTotal += optionalPrice;
      if (!firstOptionalName) {
        firstOptionalName = item.name;
        firstOptionalPrice = optionalPrice;
      }
      await expect(bowlingCard.getByText(`${CURRENCY} ${optionalPrice}`)).toBeVisible();
    }

    // 7️⃣ T&C Validation
    if (game.json?.tnc) {
      await expect(page.getByText(game.json.tnc.split("|")[0]).first()).toBeVisible();
    }

    // 8️⃣ Checkbox visible & click Continue
    await page.getByRole("checkbox", { name: /I agree to Novo/i }).first().check();

    const concessionsResponse = await continueToFnbAndGetConcessionsResponse(
      page,
      loginAndCaptureTokenGames,
      cinemaId,
    );
    const concessionsData = await concessionsResponse.json();

    const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
    const normalItem = itemsWithNoModifiers[0];
    expect(normalItem).toBeTruthy();

    const fbTracker = createFBTracker();
    await addFandBItemNoModifiers(page, normalItem, fbTracker);

    const addedItemName = normalItem.item.concession_item_name || normalItem.itemName;
    await expect(page.getByText(new RegExp(addedItemName, "i")).first()).toBeVisible();

    // 9️⃣ Sidepanel verification
    const bookingDetailsPanel = await getBookingDetailsPanel(page, game.name, expectedCinemaName);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);

    if (expectedCinemaName) {
      await expect(bookingDetailsPanel.getByText(new RegExp(`^${game.name}$`, "i")).first()).toBeVisible();
      await expect(bookingDetailsPanel.getByText(expectedCinemaName).first()).toBeVisible();
    }

    const gameDetailsHeader = bookingDetailsPanel.getByText(/^Game Details$/).first();
    await expect(gameDetailsHeader).toBeVisible();
    await gameDetailsHeader.click();

    await expect(bookingDetailsPanel.getByText(/No\. of Games/i).first()).toContainText(String(updatedQty));
    await expect(bookingDetailsPanel.getByText(`${CURRENCY} ${expectedPrice}`, { exact: true }).first()).toBeVisible();

    if (firstOptionalName) {
      await expect(bookingDetailsPanel.getByText(`${firstOptionalName}: ${optionalCount}`)).toBeVisible();
      await expect(bookingDetailsPanel.getByText(`${CURRENCY} ${firstOptionalPrice}`, { exact: true })).toBeVisible();
    }

    const expectedTicketAmount = Math.round(expectedPrice + optionalTotal);
    await expect(bookingDetailsPanel.getByText("Ticket").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`+ ${CURRENCY}`).first()).toHaveText(`+ ${CURRENCY} ${expectedTicketAmount}`);

    const fnbHeader = page.locator("div:visible").filter({ hasText: /^Food & Beverages$/ }).first();
    await expect(fnbHeader).toBeVisible();
    await fnbHeader.click();

    await expect(bookingDetailsPanel.getByText(addedItemName).first()).toBeVisible();
    await expect(
      bookingDetailsPanel.locator("div:visible").filter({
        hasText: new RegExp(`^${CURRENCY}\\s*${fbTracker.totalPrice.toFixed(2).replace(".", "\\.")}$`),
      }).first(),
    ).toBeVisible();

    const expectedFnbAmount = Math.round(fbTracker.totalPrice);
    await expect(bookingDetailsPanel.getByText("F&B").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`+ ${CURRENCY}`).nth(1)).toHaveText(`+ ${CURRENCY} ${expectedFnbAmount}`);

    const expectedTotalAmount = expectedTicketAmount + expectedFnbAmount;
    await expect(bookingDetailsPanel.getByText("Total Price").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`${CURRENCY} ${expectedTotalAmount}`).first()).toHaveText(
      `${CURRENCY} ${expectedTotalAmount}`,
    );

    // 🔟 Continue to checkout + map sidepanel with standalone-concessions API
    const onlyConcessionData = await continueToCheckoutAndGetOnlyConcessionData(
      page,
      bookingDetailsPanel,
    );

    const reservationId = onlyConcessionData?.data?.reservationId || onlyConcessionData?.data?.reservation_id;
    console.log(`✅ Captured reservationId from New Backend hold: ${reservationId}`);

    const { apiTicketAmount, apiFnbAmount, apiTotalAmount } = getOnlyConcessionAmounts(onlyConcessionData);
    const checkoutPanel = await getCheckoutPanel(page);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);
    await verifyTicketAndFnbInCheckout(checkoutPanel, apiTicketAmount, apiFnbAmount);

    await verifyConcessionItemsInCheckout(
      checkoutPanel,
      onlyConcessionData?.data?.concessionItemData,
      game.name,
      optionalCount > 0,
    );
    await verifyTotalInCheckout(checkoutPanel, apiTotalAmount);

    // Validate payable breakdown via GET /reservations/{reservation_id}/payable
    await verifyReservationPayable(page, reservationId, apiTotalAmount);

    console.log(
      `✅ Verified checkout panel amounts match reservation API: Ticket ${CURRENCY} ${Math.round(apiTicketAmount)}, F&B ${CURRENCY} ${Math.round(apiFnbAmount)}, Total ${CURRENCY} ${Math.round(apiTotalAmount)}`,
    );

    await completePayment(page);
  });

  test("TC_GAMES_04 – Validate Bowling Second Cinema Booking Without Optional Items and Without F&B", async ({ page }) => {
    const game = gamesData.find((g) => /bowling/i.test(g.name));
    expect(game).toBeTruthy();

    const selectedCinemaData = game.event_cinema[1] || game.event_cinema[0];
    const expectedCinemaName = selectedCinemaData?.cinema_name;
    const cinemaId = selectedCinemaData?.cinema_id;
    const eventId = game.event_id;
    const selectedBasePrice = Math.min(
      ...(selectedCinemaData.ho_codes || []).map((h) => (h.price_in_cents || 0) / 100).filter((p) => p > 0),
    );

    const landingBannerFileName = await captureLandingBannerFileName(page, game.name, BASE_URL);
    console.log(
      `TC_GAMES_04 context: game=${game.name}, eventId=${eventId}, cinema=${expectedCinemaName} (id=${cinemaId}), selectedBasePrice=${selectedBasePrice}`,
    );

    await clickBookNow(page, game.name);

    await expect(page.getByText("Choose Location").first()).toBeVisible();
    for (const cinema of game.event_cinema) {
      await expect(page.getByRole("button", { name: cinema.cinema_name })).toBeVisible();
    }

    if (expectedCinemaName) {
      await page.getByRole("button", { name: expectedCinemaName }).click();
      await page.waitForTimeout(500);
    }

    if (game.json?.title) {
      await expect(page.getByText(game.json.title).first()).toBeVisible();
    }

    await expect(page.getByText(`${CURRENCY} ${selectedBasePrice}`).first()).toBeVisible();

    const bowlingCard = page
      .locator("div:visible")
      .filter({
        has: page.locator("div").filter({ hasText: new RegExp(`^${game.name}$`, "i") }).locator("span"),
      })
      .first();

    let baseQtyContainer = bowlingCard
      .locator("div:visible")
      .filter({
        hasText: new RegExp(`^1\\s*${CURRENCY}\\s*${selectedBasePrice}`),
      })
      .first();

    if ((await baseQtyContainer.count()) === 0) {
      baseQtyContainer = bowlingCard
        .locator("div:visible")
        .filter({
          hasText: new RegExp(`^1\\s*${CURRENCY}\\s*`),
          has: bowlingCard.locator("button:visible"),
        })
        .first();
    }
    await expect(baseQtyContainer).toBeVisible();

    const updatedQty = 1;

    const qtySectionByTitle = bowlingCard
      .locator("div")
      .filter({
        has: page.getByText(game.json.title),
      })
      .first();
    await expect(qtySectionByTitle.getByText(String(updatedQty), { exact: true }).first()).toBeVisible();

    const expectedPrice = selectedBasePrice;
    await expect(bowlingCard.getByText(`${CURRENCY} ${expectedPrice}`)).toBeVisible();

    // Validate concession line resolution via POST /games/event-price
    const calcResponse = await newBackendPost("/games/event-price", {
      cinema_id: String(cinemaId),
      event_id: eventId,
      quantity: updatedQty,
      optional_items: [],
    });
    expect(calcResponse.status).toBe(200);

    if (game.json?.tnc) {
      await expect(bowlingCard.getByText(game.json.tnc.split("|")[0]).first()).toBeVisible();
    }

    await bowlingCard.getByRole("checkbox", { name: /I agree to Novo/i }).first().check();

    await continueToFnbAndGetConcessionsResponse(page, loginAndCaptureTokenGames, cinemaId);

    const bookingDetailsPanel = await getBookingDetailsPanel(page, game.name, expectedCinemaName);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);

    const gameDetailsHeader = bookingDetailsPanel.getByText(/^Game Details$/).first();
    await expect(gameDetailsHeader).toBeVisible();
    await gameDetailsHeader.click();

    await expect(bookingDetailsPanel.getByText(/No\. of Games/i).first()).toContainText(String(updatedQty));
    await expect(bookingDetailsPanel.getByText(`${CURRENCY} ${expectedPrice}`, { exact: true }).first()).toBeVisible();

    const expectedTicketAmount = Math.round(expectedPrice);
    await expect(bookingDetailsPanel.getByText("Ticket").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`+ ${CURRENCY}`).first()).toHaveText(`+ ${CURRENCY} ${expectedTicketAmount}`);

    const onlyConcessionData = await continueToCheckoutAndGetOnlyConcessionData(
      page,
      bookingDetailsPanel,
    );
    const reservationId = onlyConcessionData?.data?.reservationId || onlyConcessionData?.data?.reservation_id;
    const { apiTicketAmount, apiFnbAmount, apiTotalAmount } = getOnlyConcessionAmounts(onlyConcessionData);
    const checkoutPanel = await getCheckoutPanel(page);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);
    await verifyTicketAndFnbInCheckout(checkoutPanel, apiTicketAmount, apiFnbAmount);
    await verifyConcessionItemsInCheckout(
      checkoutPanel,
      onlyConcessionData?.data?.concessionItemData,
      game.name,
      false,
    );
    await verifyTotalInCheckout(checkoutPanel, apiTotalAmount);

    // Validate payable breakdown via GET /reservations/{reservation_id}/payable
    await verifyReservationPayable(page, reservationId, apiTotalAmount);

    await completePayment(page);
  });

  test("TC_GAMES_05 – Validate Billiard End-to-End Booking with Duration Update, F&B Addition and Checkout API Verification", async ({ page }) => {
    const game = gamesData.find((g) => /billiard/i.test(g.name));
    expect(game).toBeTruthy();

    const updatedQty = 2;
    const selectedCinemaData =
      game.event_cinema.find((c) => c.cinema_name === "Mall of Qatar") || game.event_cinema[0];
    const expectedCinemaName = selectedCinemaData?.cinema_name;
    const cinemaId = selectedCinemaData?.cinema_id;
    const eventId = game.event_id;
    const cinemaIndex = game.event_cinema.findIndex((c) => c.cinema_id === cinemaId);
    const basePrice = getLowestPrice(game);
    const priceAtUpdatedQty = getPriceForDuration(game, cinemaIndex >= 0 ? cinemaIndex : 0, updatedQty);

    const landingBannerFileName = await captureLandingBannerFileName(page, game.name, BASE_URL);
    console.log(
      `TC_GAMES_05 context: game=${game.name}, eventId=${eventId}, cinema=${expectedCinemaName} (id=${cinemaId}), qty=${updatedQty}, price=${priceAtUpdatedQty}`,
    );

    const billiardCard = page
      .locator(".grid.grid-cols-1.gap-8 > div")
      .filter({
        has: page.getByText(new RegExp(`^${game.name}$`, "i")),
      })
      .first();

    await clickBookNow(page, game.name);

    await expect(billiardCard.getByText("Choose Location").first()).toBeVisible();
    for (const cinema of game.event_cinema) {
      await expect(billiardCard.getByRole("button", { name: cinema.cinema_name })).toBeVisible();
    }

    if (expectedCinemaName) {
      await billiardCard.getByRole("button", { name: expectedCinemaName }).click();
      await page.waitForTimeout(500);
    }

    if (game.json?.title) {
      await expect(
        billiardCard.getByText(game.json.title).filter({ visible: true }).first(),
      ).toBeVisible();
    }

    await expect(billiardCard.getByText(`${CURRENCY} ${basePrice}`).first()).toBeVisible();

    let baseQtyContainer = billiardCard
      .locator("div:visible")
      .filter({
        hasText: new RegExp(`^1\\s*${CURRENCY}\\s*${basePrice}`),
      })
      .first();

    if ((await baseQtyContainer.count()) === 0) {
      baseQtyContainer = billiardCard
        .locator("div:visible")
        .filter({
          hasText: new RegExp(`^1\\s*${CURRENCY}\\s*`),
          has: billiardCard.locator("button:visible"),
        })
        .first();
    }
    await expect(baseQtyContainer).toBeVisible();

    const plusBtn = baseQtyContainer.getByRole("button").nth(1);
    const qtyText = baseQtyContainer.getByText("1", { exact: true }).first();
    await expect(qtyText).toBeVisible();
    await expect(plusBtn).toBeVisible();
    await expect(plusBtn).toBeEnabled();

    await plusBtn.click();
    await page.waitForTimeout(300);
    const qtySectionByTitle = billiardCard
      .locator("div:visible")
      .filter({
        has: page.getByText(game.json.title).filter({ visible: true }),
      })
      .first();
    await expect(qtySectionByTitle.getByText(String(updatedQty), { exact: true }).first()).toBeVisible();
    await expect(billiardCard.getByText(`${CURRENCY} ${priceAtUpdatedQty}`)).toBeVisible();

    const expectedPrice = priceAtUpdatedQty;

    // Validate concession line resolution via POST /games/event-price
    const calcResponse = await newBackendPost("/games/event-price", {
      cinema_id: String(cinemaId),
      event_id: eventId,
      quantity: updatedQty,
      optional_items: [],
    });
    expect(calcResponse.status).toBe(200);

    if (game.json?.tnc) {
      await expect(billiardCard.getByText(game.json.tnc.split("|")[0]).first()).toBeVisible();
    }

    await billiardCard.getByRole("checkbox", { name: /I agree to Novo/i }).first().check();

    const concessionsResponse = await continueToFnbAndGetConcessionsResponse(
      page,
      loginAndCaptureTokenGames,
      cinemaId,
    );
    const concessionsData = await concessionsResponse.json();

    const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
    const normalItem = itemsWithNoModifiers[0];
    expect(normalItem).toBeTruthy();

    const fbTracker = createFBTracker();
    await addFandBItemNoModifiers(page, normalItem, fbTracker);

    const addedItemName = normalItem.item.concession_item_name || normalItem.itemName;
    await expect(page.getByText(new RegExp(addedItemName, "i")).first()).toBeVisible();

    const bookingDetailsPanel = await getBookingDetailsPanel(page, game.name, expectedCinemaName);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);

    const gameDetailsHeader = bookingDetailsPanel.getByText(/^Game Details$/).first();
    await expect(gameDetailsHeader).toBeVisible();
    await gameDetailsHeader.click();

    const gameQtyPattern = new RegExp(
      `(?:Duration|No\\. of Games|${(game.json?.title || game.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:)`,
      "i",
    );
    await expect(bookingDetailsPanel.getByText(gameQtyPattern).first()).toContainText(String(updatedQty));
    await expect(page.getByText(`${CURRENCY} ${expectedPrice}`, { exact: true }).first()).toBeVisible();

    const expectedTicketAmount = Math.round(expectedPrice);
    await expect(bookingDetailsPanel.getByText("Ticket").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`+ ${CURRENCY}`).first()).toHaveText(`+ ${CURRENCY} ${expectedTicketAmount}`);

    const fnbHeader = page.locator("div:visible").filter({ hasText: /^Food & Beverages$/ }).first();
    await expect(fnbHeader).toBeVisible();
    await fnbHeader.click();

    await expect(bookingDetailsPanel.getByText(addedItemName).first()).toBeVisible();
    await expect(
      bookingDetailsPanel.locator("div:visible").filter({
        hasText: new RegExp(`^${CURRENCY}\\s*${fbTracker.totalPrice.toFixed(2).replace(".", "\\.")}$`),
      }).first(),
    ).toBeVisible();

    const expectedFnbAmount = Math.round(fbTracker.totalPrice);
    await expect(bookingDetailsPanel.getByText("F&B").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`+ ${CURRENCY}`).nth(1)).toHaveText(`+ ${CURRENCY} ${expectedFnbAmount}`);

    const expectedTotalAmount = expectedTicketAmount + expectedFnbAmount;
    await expect(bookingDetailsPanel.getByText("Total Price").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`${CURRENCY} ${expectedTotalAmount}`).first()).toHaveText(
      `${CURRENCY} ${expectedTotalAmount}`,
    );

    const onlyConcessionData = await continueToCheckoutAndGetOnlyConcessionData(
      page,
      bookingDetailsPanel,
    );

    const reservationId = onlyConcessionData?.data?.reservationId || onlyConcessionData?.data?.reservation_id;
    const { apiTicketAmount, apiFnbAmount, apiTotalAmount } = getOnlyConcessionAmounts(onlyConcessionData);
    const checkoutPanel = await getCheckoutPanel(page);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);
    await verifyTicketAndFnbInCheckout(checkoutPanel, apiTicketAmount, apiFnbAmount);
    await verifyConcessionItemsInCheckout(
      checkoutPanel,
      onlyConcessionData?.data?.concessionItemData,
      game.name,
      false,
    );
    await verifyTotalInCheckout(checkoutPanel, apiTotalAmount);

    // Validate payable breakdown via GET /reservations/{reservation_id}/payable
    await verifyReservationPayable(page, reservationId, apiTotalAmount);

    await completePayment(page);
  });

  test("TC_GAMES_06 – Validate Billiard Direct Checkout with Base Pricing (No F&B)", async ({ page }) => {
    const game = gamesData.find((g) => /billiard/i.test(g.name));
    const skipReason = "Billiard second cinema is not available";
    if (!game || !game.event_cinema || game.event_cinema.length < 2) {
      console.log(
        `⏭️ TC_GAMES_06 skipped: ${skipReason} (available cinemas: ${game?.event_cinema?.length || 0})`,
      );
      test.skip(true, skipReason);
    }

    const selectedCinemaIndex = 1;
    const selectedCinemaData = game.event_cinema[selectedCinemaIndex];
    const expectedCinemaName = selectedCinemaData?.cinema_name;
    const cinemaId = selectedCinemaData?.cinema_id;
    const eventId = game.event_id;
    const updatedQty = 1;
    const selectedPrice = getPriceForDuration(game, selectedCinemaIndex, updatedQty);

    const landingBannerFileName = await captureLandingBannerFileName(page, game.name, BASE_URL);
    console.log(
      `TC_GAMES_06 context: game=${game.name}, eventId=${eventId}, cinema=${expectedCinemaName} (id=${cinemaId}), qty=${updatedQty}, selectedPrice=${selectedPrice}`,
    );

    const billiardCard = page
      .locator(".grid.grid-cols-1.gap-8 > div")
      .filter({
        has: page.getByText(new RegExp(`^${game.name}$`, "i")),
      })
      .first();

    await clickBookNow(page, game.name);

    await expect(billiardCard.getByText("Choose Location").first()).toBeVisible();
    for (const cinema of game.event_cinema) {
      await expect(billiardCard.getByRole("button", { name: cinema.cinema_name })).toBeVisible();
    }

    if (expectedCinemaName) {
      await billiardCard.getByRole("button", { name: expectedCinemaName }).click();
      await page.waitForTimeout(500);
    }

    if (game.json?.title) {
      await expect(
        billiardCard.getByText(game.json.title).filter({ visible: true }).first(),
      ).toBeVisible();
    }

    await expect(billiardCard.getByText(`${CURRENCY} ${selectedPrice}`).first()).toBeVisible();

    let baseQtyContainer = billiardCard
      .locator("div:visible")
      .filter({
        hasText: new RegExp(`^1\\s*${CURRENCY}\\s*${selectedPrice}`),
      })
      .first();

    if ((await baseQtyContainer.count()) === 0) {
      baseQtyContainer = billiardCard
        .locator("div:visible")
        .filter({
          hasText: new RegExp(`^1\\s*${CURRENCY}\\s*`),
          has: billiardCard.locator("button:visible"),
        })
        .first();
    }
    await expect(baseQtyContainer).toBeVisible();

    await expect(baseQtyContainer.getByText(String(updatedQty), { exact: true }).first()).toBeVisible();
    await expect(billiardCard.getByText(`${CURRENCY} ${selectedPrice}`)).toBeVisible();

    // Validate concession line resolution via POST /games/event-price
    const calcResponse = await newBackendPost("/games/event-price", {
      cinema_id: String(cinemaId),
      event_id: eventId,
      quantity: updatedQty,
      optional_items: [],
    });
    expect(calcResponse.status).toBe(200);

    if (game.json?.tnc) {
      await expect(billiardCard.getByText(game.json.tnc.split("|")[0]).first()).toBeVisible();
    }

    await billiardCard.getByRole("checkbox", { name: /I agree to Novo/i }).first().check();

    await continueToFnbAndGetConcessionsResponse(page, loginAndCaptureTokenGames, cinemaId);

    const bookingDetailsPanel = await getBookingDetailsPanel(page, game.name, expectedCinemaName);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);

    const gameDetailsHeader = bookingDetailsPanel.getByText(/^Game Details$/).first();
    await expect(gameDetailsHeader).toBeVisible();
    await gameDetailsHeader.click();

    const gameQtyPattern = new RegExp(
      `(?:Duration|No\\. of Games|${(game.json?.title || game.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:)`,
      "i",
    );
    await expect(bookingDetailsPanel.getByText(gameQtyPattern).first()).toContainText(String(updatedQty));
    await expect(bookingDetailsPanel.getByText(`${CURRENCY} ${selectedPrice}`, { exact: true }).first()).toBeVisible();

    const expectedTicketAmount = Math.round(selectedPrice);
    await expect(bookingDetailsPanel.getByText("Ticket").first()).toBeVisible();
    await expect(bookingDetailsPanel.getByText(`+ ${CURRENCY}`).first()).toHaveText(`+ ${CURRENCY} ${expectedTicketAmount}`);

    const onlyConcessionData = await continueToCheckoutAndGetOnlyConcessionData(
      page,
      bookingDetailsPanel,
    );
    const reservationId = onlyConcessionData?.data?.reservationId || onlyConcessionData?.data?.reservation_id;
    const { apiTicketAmount, apiFnbAmount, apiTotalAmount } = getOnlyConcessionAmounts(onlyConcessionData);
    const checkoutPanel = await getCheckoutPanel(page);
    await verifyBannerMatchesLanding(page, landingBannerFileName, BASE_URL);
    await verifyTicketAndFnbInCheckout(checkoutPanel, apiTicketAmount, apiFnbAmount);
    await verifyTotalInCheckout(checkoutPanel, apiTotalAmount);

    // Validate payable breakdown via GET /reservations/{reservation_id}/payable
    await verifyReservationPayable(page, reservationId, apiTotalAmount);

    await completePayment(page);
  });
});
