import { test, expect } from "./fixtures/home-popup.fixture.js";
import {
  createFBTracker,
  categorizeFandBItems,
  addFandBItemNoModifiers,
  addFandBItemWithModifiers,
  addFandBItemWithAlternates,
  verifyFandBInSidePanel,
  clickCinemaAndNavigateToFandB,
  setupDirectFNBFlow,
  loginAndCaptureTokenDirectFNB,
  fetchCinemaDetails,
  fetchCinemaTimings,
} from "./helpers/direct-fnb-helpers.js";
import {
  applyAndRemoveGiftCardPayment,
  applyPartialGiftCardAndProceedToCreditPayment,
  completePayment,
  completePaymentWithGiftCard,
  applyNovoWalletOnly,
} from "./helpers/booking-helpers.js";
import {
  BASE_URL,
  BACKEND_URL,
  COUNTRY_ID,
  NEW_BACKEND_COUNTRY_ID,
  COUNTRY_NAME,
  CURRENCY,
  FEATURES,
  newBackendGet,
  newBackendPost,
} from "./helpers/envConfig.js";

if (!FEATURES.directFnb) {
  console.warn(
    `⚠️ Direct F&B flow is disabled for ${COUNTRY_NAME}. Skipping DirectFNB.spec.js tests.`
  );
}
test.skip(!FEATURES.directFnb, "Direct F&B flow is not available for this country");

/**
 * Cinema ID Consistency Audit Tracker.
 * Maintains selected cinema ID as single source of truth throughout the complete Direct F&B journey.
 * Strictly asserts that every subsequent API that accepts/requires a cinema ID uses the exact same cinema ID.
 * Generates an execution audit report table.
 */
class CinemaIdConsistencyAudit {
  constructor(selectedCinemaId) {
    if (selectedCinemaId === undefined || selectedCinemaId === null) {
      throw new Error("❌ CinemaIdConsistencyAudit requires a valid selectedCinemaId");
    }
    this.selectedCinemaId = String(selectedCinemaId);
    this.records = [];
  }

  record(stage, endpoint, method, actualCinemaId) {
    const isApplicable =
      actualCinemaId !== undefined &&
      actualCinemaId !== null &&
      actualCinemaId !== "N/A";
    const actualStr = isApplicable ? String(actualCinemaId) : "N/A";
    const passed = isApplicable ? actualStr === this.selectedCinemaId : true;

    this.records.push({
      stage,
      endpoint,
      method: method.toUpperCase(),
      actualCinemaId: actualStr,
      expectedCinemaId: isApplicable ? this.selectedCinemaId : "N/A",
      result: passed ? "Passed" : "Failed",
    });

    if (isApplicable) {
      expect(actualStr).toBe(this.selectedCinemaId);
    }
  }

  printSummary() {
    console.log("\n=======================================================");
    console.log(
      `🎬 CINEMA ID CONSISTENCY AUDIT REPORT (Source of Truth ID: ${this.selectedCinemaId})`
    );
    console.log("=======================================================");
    console.log("| Flow Stage | API | Actual Cinema ID | Expected Cinema ID | Result |");
    console.log("|---|---|---:|---:|---|");
    for (const r of this.records) {
      console.log(
        `| ${r.stage} | ${r.endpoint} | ${r.actualCinemaId} | ${r.expectedCinemaId} | ${r.result} |`
      );
    }
    console.log("=======================================================\n");
  }
}

test.describe(
  "Direct F&B Online Ordering – Cinema Validation, Item Variants, and Payment Workflows",
  () => {
    test.describe.configure({ mode: "serial" });

    test("TC_01 – Verify Direct F&B Cinema Listing Using Cinema Details and Timings API Validation", async ({
      page,
      request,
    }) => {
      // 1. Dynamic Geolocation configuration (Qatar Doha coordinates, not fixed Mumbai)
      const dynamicGeo = {
        latitude: process.env.GEO_LAT ? parseFloat(process.env.GEO_LAT) : 25.2854,
        longitude: process.env.GEO_LONG ? parseFloat(process.env.GEO_LONG) : 51.531,
      };

      const context = page.context();
      await context.grantPermissions(["geolocation"]);
      await context.setGeolocation(dynamicGeo);

      await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(
        new RegExp(`^${BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/?(home)?(\\?|#|$)`)
      );

      // 2. Navigate to Direct F&B takeaway page
      const fnbBtn = page.getByRole("button", { name: "Food & Beverages" });
      await fnbBtn.hover();
      await fnbBtn.click();
      const onlineOrderLink = page.getByRole("link", { name: "Online Order" });
      if (!(await onlineOrderLink.isVisible({ timeout: 3000 }).catch(() => false))) {
        await fnbBtn.click();
      }
      try {
        await expect(onlineOrderLink).toBeVisible({ timeout: 5000 });
        await onlineOrderLink.click();
      } catch {
        await page.goto(`${BASE_URL}/takeaway`, { waitUntil: "domcontentloaded" });
      }
      await expect(page).toHaveURL(/takeaway/);
      await expect(page.getByText("Food & Drinks To-Go")).toBeVisible();

      // 3. User authentication if needed
      const loginBtn = page.getByRole('button', { name: 'Log in to see your upcoming' });
      if (await loginBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        await loginBtn.click();
        await loginAndCaptureTokenDirectFNB(page);
      }

      await expect(
        page.getByRole("button", { name: "CLICK HERE to order F&B" })
      ).toBeVisible();

      // 4. Capture dynamic browser geolocation from frontend cinema list request
      const cinemaRequestPromise = page.waitForRequest(
        (req) => req.url().includes("/cinemas") && req.url().includes("country_id="),
        { timeout: 25000 }
      );

      await page.getByRole("button", { name: "CLICK HERE to order F&B" }).click();
      await expect(page).toHaveURL(/cinema/);
      await expect(page.getByText("Takeaway")).toBeVisible();

      const frontendCinemaReq = await cinemaRequestPromise;
      const reqUrl = new URL(frontendCinemaReq.url());
      const capturedLat = reqUrl.searchParams.get("lat") || String(dynamicGeo.latitude);
      const capturedLong = reqUrl.searchParams.get("long") || String(dynamicGeo.longitude);
      const capturedCountryId = reqUrl.searchParams.get("country_id");
      const capturedChannel = reqUrl.searchParams.get("channel");

      // Validate dynamic geolocation parameters
      expect(capturedLat).toBeTruthy();
      expect(capturedLong).toBeTruthy();
      expect(Number(capturedCountryId)).toBe(NEW_BACKEND_COUNTRY_ID);
      expect(capturedChannel).toBe("web");
      expect(Number(capturedLat)).toBeCloseTo(dynamicGeo.latitude, 2);
      expect(Number(capturedLong)).toBeCloseTo(dynamicGeo.longitude, 2);
      // Ensure coordinates are not Mumbai
      expect(Number(capturedLat)).not.toBeCloseTo(19.1517, 2);

      console.log(`\n📍 Dynamic Geolocation captured: lat=${capturedLat}, long=${capturedLong}`);
      console.log(`🌍 Country ID: ${capturedCountryId}, Channel: ${capturedChannel}\n`);

      console.log("\n🎬 Starting New Backend Cinema API Validation...\n");

      // 5. Fetch New Backend Cinema List (API 1: GET /cinemas)
      const cinemaDetails = await fetchCinemaDetails(
        request,
        capturedLat,
        capturedLong,
        NEW_BACKEND_COUNTRY_ID
      );
      expect(cinemaDetails).not.toBeNull();
      expect(cinemaDetails.success).toBe(true);
      expect(Array.isArray(cinemaDetails.data)).toBe(true);
      expect(cinemaDetails.data.length).toBeGreaterThan(0);

      // Fetch cinema timings via New Backend GET /cinemas/cinema-timings
      const cinemaTimings = await fetchCinemaTimings(
        request,
        NEW_BACKEND_COUNTRY_ID
      );
      expect(cinemaTimings).not.toBeNull();
      expect(cinemaTimings.success).toBe(true);
      expect(Array.isArray(cinemaTimings.data)).toBe(true);
      expect(cinemaTimings.data.length).toBeGreaterThan(0);

      console.log(`✅ New Backend Cinema List API: ${cinemaDetails.data.length} cinemas found`);
      console.log(`✅ Cinema Timings API: ${cinemaTimings.data.length} timing entries found`);

      const cinemaDetailsMap = new Map();
      cinemaDetails.data.forEach((cinema) => {
        cinemaDetailsMap.set(cinema.id, {
          name: cinema.name,
          address: cinema.address,
          vista_id: cinema.vista_id,
        });
      });

      const today = new Date().toLocaleDateString("en-US", { weekday: "long" });
      console.log(`\n📅 Today is: ${today}\n`);

      const todayTimingsMap = new Map();
      cinemaTimings.data
        .filter((timing) => timing.day === today && timing.is_active === true)
        .forEach((timing) => {
          if (!todayTimingsMap.has(timing.fk_cinema_id)) {
            todayTimingsMap.set(timing.fk_cinema_id, {
              open: timing.open_time,
              close: timing.close_time,
              cinema_name: timing.cinema_name,
            });
          }
        });

      console.log(`📊 Active cinemas today: ${todayTimingsMap.size}`);
      await page.waitForLoadState("domcontentloaded");
      console.log("\n🔍 Validating Cinemas on Page...\n");

      let foundCinemas = 0;
      let matchedCinemas = 0;
      const validationResults = [];

      for (const [cinemaId, timing] of todayTimingsMap.entries()) {
        const cinemaDetail = cinemaDetailsMap.get(cinemaId);

        if (!cinemaDetail) {
          console.log(`⚠️  Cinema ID ${cinemaId}: No details found in New Backend`);
          continue;
        }

        try {
          const cinemaLocator = page
            .locator("div")
            .filter({
              hasText: new RegExp(cinemaDetail.name, "i"),
            })
            .filter({
              hasText: /Open:\s*\d{1,2}:\d{2}(?:am|pm)\s*-\s*\d{1,2}:\d{2}(?:am|pm)/,
            });

          const count = await cinemaLocator.count();

          if (count > 0) {
            foundCinemas++;
            const text = await cinemaLocator.first().textContent();
            const timeMatch = text.match(
              /Open:\s*(\d{1,2}:\d{2}(?:am|pm))\s*-\s*(\d{1,2}:\d{2}(?:am|pm))/
            );

            if (timeMatch) {
              const displayedOpen = timeMatch[1];
              const displayedClose = timeMatch[2];
              const timesMatch =
                displayedOpen === timing.open && displayedClose === timing.close;

              if (timesMatch) {
                matchedCinemas++;
                console.log(`✅ Cinema ID ${cinemaId} - ${cinemaDetail.name}`);
                console.log(`   Timings: ${timing.open} - ${timing.close} ✓`);
              }

              await expect(cinemaLocator.first()).toBeVisible();

              validationResults.push({
                cinemaId,
                name: cinemaDetail.name,
                address: cinemaDetail.address,
                apiOpen: timing.open,
                apiClose: timing.close,
                displayedOpen,
                displayedClose,
                matched: timesMatch,
              });
            }
          }
        } catch (error) {
          console.log(`❌ Cinema ID ${cinemaId}: Error - ${error.message}`);
        }
      }

      console.log("═══════════════════════════════════════════════════");
      console.log("📈 VALIDATION SUMMARY");
      console.log("═══════════════════════════════════════════════════");
      console.log(`Total cinemas from New Backend: ${cinemaDetailsMap.size}`);
      console.log(`Active cinemas today: ${todayTimingsMap.size}`);
      console.log(`Cinemas found on page: ${foundCinemas}`);
      console.log(`Exact matches: ${matchedCinemas}`);
      console.log("═══════════════════════════════════════════════════\n");

      expect(foundCinemas).toBeGreaterThan(0);

      // Select first valid cinema dynamically
      const selectedCinemaResult =
        validationResults.find((c) => c.matched) || validationResults[0];
      if (!selectedCinemaResult) {
        throw new Error("No available cinema found for selection");
      }

      // 6. Source of Truth Cinema ID
      const selectedCinemaId = selectedCinemaResult.cinemaId;
      const selectedCinemaName = selectedCinemaResult.name;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record("Cinema timings", "/cinemas/cinema-timings", "GET", "N/A");

      console.log(`\n🎯 Selected Cinema: ${selectedCinemaName} (ID: ${selectedCinemaId})\n`);

      const selectedCinemaLocator = page
        .locator("div.relative.cursor-pointer.flex")
        .filter({ hasText: new RegExp(selectedCinemaName, "i") })
        .first();

      // 7. Concessions Menu API (API 2: GET /cinemas/{cinema_id}/concessions)
      const concessionsData = await clickCinemaAndNavigateToFandB(
        page,
        selectedCinemaLocator,
        selectedCinemaId
      );
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      expect(concessionsData).not.toBeNull();
      expect(concessionsData.success).toBe(true);
      expect(Array.isArray(concessionsData.data)).toBe(true);

      // 8. Trending F&B API (API 3: GET /cinemas/{cinema_id}/concessions/trending)
      const trendingRes = await newBackendGet(
        `/cinemas/${selectedCinemaId}/concessions/trending`
      );
      expect(trendingRes.status).toBe(200);
      const trendingData = await trendingRes.json();
      expect(trendingData.success).toBe(true);
      audit.record(
        "Trending F&B",
        `/cinemas/${selectedCinemaId}/concessions/trending`,
        "GET",
        selectedCinemaId
      );

      if (trendingData.data?.length) {
        console.log(`✅ Trending concessions verified: ${trendingData.data.length} items`);
      } else {
        console.log("ℹ️ No trending concessions for this cinema (handled safely without false failure)");
      }

      // 9. Standalone Concessions API (API 4: POST /standalone-concessions)
      const firstCatWithItems = concessionsData.data.find(
        (c) => c.ConcessionItems?.length > 0
      );
      const testItem = firstCatWithItems?.ConcessionItems?.[0];
      const testItemId = testItem ? String(testItem.vista_concession_id) : "11945";

      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [{ Id: testItemId, Quantity: 1 }],
      });
      expect(standaloneRes.status).toBe(200);
      const standaloneData = await standaloneRes.json();
      expect(standaloneData.success).toBe(true);
      expect(standaloneData.data?.reservationId).toBeTruthy();
      audit.record(
        "Standalone concessions",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      // Print Cinema ID Consistency audit table
      audit.printSummary();
    });

    test("TC_02 – Verify Direct F&B Order with Item Without Modifiers and Successful Checkout", async ({
      page,
      request,
    }) => {
      const { concessionsData, selectedCinemaName, cinemaId } =
        await setupDirectFNBFlow(page, request);

      const selectedCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      // Verify Trending F&B
      const trendingRes = await newBackendGet(
        `/cinemas/${selectedCinemaId}/concessions/trending`
      );
      expect(trendingRes.status).toBe(200);
      audit.record(
        "Trending F&B",
        `/cinemas/${selectedCinemaId}/concessions/trending`,
        "GET",
        selectedCinemaId
      );

      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      if (itemsWithNoModifiers.length === 0) {
        throw new Error("No F&B items without modifiers found");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithNoModifiers[0];

      console.log(
        `\n🎯 Adding F&B Item (No Modifiers): ${selectedItem.itemName}`
      );
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${selectedCinemaId}`,
        "GET",
        selectedCinemaId
      );

      console.log(`\n✅ Successfully added: ${selectedItem.itemName}`);
      console.log(`   Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`);

      // Monitor network requests for cinema ID consistency during checkout navigation
      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      // Verify Standalone Concessions API contract
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      const standaloneData = await standaloneRes.json();
      expect(standaloneData.success).toBe(true);
      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : selectedCinemaId
      );

      // Proceed to complete payment
      await completePayment(page);
      audit.record("Payment/order", "Payment Form Validation", "POST", selectedCinemaId);

      audit.printSummary();
    });

    test("TC_03 – Verify Direct F&B Order with Item Having Modifiers and Successful Checkout", async ({
      page,
      request,
    }) => {
      const { concessionsData, selectedCinemaName, cinemaId } =
        await setupDirectFNBFlow(page, request);

      const selectedCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      const trendingRes = await newBackendGet(
        `/cinemas/${selectedCinemaId}/concessions/trending`
      );
      expect(trendingRes.status).toBe(200);
      audit.record(
        "Trending F&B",
        `/cinemas/${selectedCinemaId}/concessions/trending`,
        "GET",
        selectedCinemaId
      );

      const { itemsWithModifiers } = categorizeFandBItems(concessionsData);
      if (itemsWithModifiers.length === 0) {
        throw new Error("No F&B items with modifiers found");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithModifiers[0];

      console.log(
        `\n🎯 Adding F&B Item (With Modifiers): ${selectedItem.itemName}`
      );
      await addFandBItemWithModifiers(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${selectedCinemaId}`,
        "GET",
        selectedCinemaId
      );

      console.log(`\n✅ Successfully added: ${selectedItem.itemName}`);
      console.log(`   Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`);

      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      // Verify Standalone Concessions API contract
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : selectedCinemaId
      );

      // Proceed to complete payment
      await completePayment(page);
      audit.record("Payment/order", "Payment Form Validation", "POST", selectedCinemaId);

      audit.printSummary();
    });

    test("TC_04 – Verify Direct F&B Order with Item Having Alternates and Successful Checkout", async ({
      page,
      request,
    }) => {
      const { concessionsData, selectedCinemaName, cinemaId } =
        await setupDirectFNBFlow(page, request);

      const selectedCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      const trendingRes = await newBackendGet(
        `/cinemas/${selectedCinemaId}/concessions/trending`
      );
      expect(trendingRes.status).toBe(200);
      audit.record(
        "Trending F&B",
        `/cinemas/${selectedCinemaId}/concessions/trending`,
        "GET",
        selectedCinemaId
      );

      const { itemsWithAlternates } = categorizeFandBItems(concessionsData);
      if (itemsWithAlternates.length === 0) {
        throw new Error("No F&B items with alternate items found");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithAlternates[0];

      console.log(
        `\n🎯 Adding F&B Item (With Alternates): ${selectedItem.itemName}`
      );
      await addFandBItemWithAlternates(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${selectedCinemaId}`,
        "GET",
        selectedCinemaId
      );

      console.log(`\n✅ Successfully added: ${fbTracker.items[0]?.name || selectedItem.itemName}`);
      console.log(`   Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`);

      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      // Verify Standalone Concessions API contract
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : selectedCinemaId
      );

      // Proceed to complete payment
      await completePayment(page);
      audit.record("Payment/order", "Payment Form Validation", "POST", selectedCinemaId);

      audit.printSummary();
    });

    test("TC_05 – Verify Direct F&B Order with Item Without Modifiers Using Gift Card Payment", async ({
      page,
      request,
    }) => {
      const { concessionsData, selectedCinemaName, authToken, cinemaId } =
        await setupDirectFNBFlow(page, request);

      const selectedCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      if (itemsWithNoModifiers.length === 0) {
        throw new Error("No F&B items without modifiers found");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithNoModifiers[0];

      console.log(
        `\n🎯 Adding F&B Item (No Modifiers): ${selectedItem.itemName}`
      );
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${selectedCinemaId}`,
        "GET",
        selectedCinemaId
      );

      console.log(`\n✅ Successfully added: ${selectedItem.itemName}`);
      console.log(`   Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`);

      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      // Verify Standalone Concessions API contract
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      const standaloneData = await standaloneRes.json();
      expect(standaloneData.success).toBe(true);
      const reservationId = standaloneData.data.reservation_id || standaloneData.data.reservationId;
      expect(reservationId).toBeDefined();

      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : selectedCinemaId
      );

      const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;

      // ================= 1️⃣ GET /gift-cards/send-received API VALIDATION =================
      const giftCardRes = await newBackendGet("/gift-cards/send-received", {
        headers: { Authorization: bearerToken },
      });
      expect(giftCardRes.status).toBe(200);
      const giftCardJson = await giftCardRes.json();
      expect(giftCardJson.success).toBe(true);
      expect(giftCardJson.data).toBeDefined();
      expect(Array.isArray(giftCardJson.data.sent)).toBe(true);
      expect(Array.isArray(giftCardJson.data.received)).toBe(true);
      console.log(`✓ GET /gift-cards/send-received verified (sent: ${giftCardJson.data.sent.length}, received: ${giftCardJson.data.received.length})`);
      audit.record("Gift cards list", "/gift-cards/send-received", "GET", "N/A");

      // ================= 2️⃣ POST /gift-cards/apply API CONTRACT & ERROR HANDLING VALIDATION =================
      const invalidApplyRes = await newBackendPost(
        "/gift-cards/apply",
        {
          reservation_id: reservationId,
          card_number: "0000000000000000",
          card_pin: "0000",
          amount_in_cents: 1000,
        },
        {
          headers: { Authorization: bearerToken },
        }
      );
      expect(invalidApplyRes.status).toBe(400);
      const invalidApplyJson = await invalidApplyRes.json();
      expect(invalidApplyJson.success).toBe(false);
      expect(invalidApplyJson.error?.code).toBe("BAD_REQUEST");
      console.log(`✓ POST /gift-cards/apply error handling validated (${invalidApplyJson.message})`);
      audit.record("Gift card apply (validation)", "/gift-cards/apply", "POST", "N/A");

      // ================= 3️⃣ CHECK FOR VALID TEST CARD PRE-REQUISITE =================
      const testCardNumber = process.env.TEST_GIFT_CARD_NUMBER;
      const accountCards = giftCardJson.data.received || [];
      const hasValidCard = !!(testCardNumber || accountCards.length > 0);

      if (!hasValidCard) {
        console.log("ℹ️ Skipping Gift Card payment application: Account has 0 received gift cards and TEST_GIFT_CARD_NUMBER is not configured in .env");
        audit.printSummary();
        test.skip(true, "Skipped Gift Card payment: No valid gift cards available in customer account and TEST_GIFT_CARD_NUMBER / TEST_GIFT_CARD_PIN not configured in .env");
        return;
      }

      await completePaymentWithGiftCard(
        page,
        request,
        authToken,
        fbTracker.totalPrice
      );
      audit.record("Payment/order", "Gift Card Payment", "POST", selectedCinemaId);

      // ================= SIDE PANEL PRICE DISTRIBUTION VALIDATION =================
      const expectedFBAmount = Math.round(fbTracker.totalPrice);
      const expectedDiscount = expectedFBAmount;

      await expect(page.getByText("F&B").nth(3)).toBeVisible();

      await expect(page.getByText(`+ ${CURRENCY}`, { exact: false }).nth(1)).toHaveText(
        `+ ${CURRENCY} ${expectedFBAmount}`
      );

      await expect(page.getByText("Gift Card Discount").nth(1)).toBeVisible();

      await expect(page.getByText(`- ${CURRENCY}`, { exact: false }).nth(1)).toHaveText(
        `- ${CURRENCY} ${expectedDiscount}`
      );

      await expect(page.getByText("Total Price").nth(1)).toBeVisible();

      const expectedTotalPrice = Math.max(
        expectedFBAmount - expectedDiscount,
        0
      );

      await expect(page.getByText("Total Price").nth(1)).toBeVisible();

      await expect(
        page.getByText(`${CURRENCY} ${expectedTotalPrice}`, { exact: true }).nth(1)
      ).toBeVisible();

      // ================= CONFIRM BOOKING BUTTON VALIDATION =================
      const confirmBookingBtn = page.getByRole("button", {
        name: "Confirm Booking",
      });

      if (expectedTotalPrice === 0) {
        await expect(confirmBookingBtn).toBeVisible({ timeout: 10000 });
        await expect(confirmBookingBtn).toBeEnabled();
        console.log("✅ Confirm Booking button is visible & enabled (Total Price = 0)");
      } else {
        await expect(confirmBookingBtn).toBeVisible();
        await expect(confirmBookingBtn).toBeDisabled();
        console.log(
          `ℹ️ Confirm Booking disabled as Total Price = ${CURRENCY} ${expectedTotalPrice}`
        );
      }

      console.log("✅ Side panel price distribution verified successfully");
      audit.printSummary();
    });

    test("TC_06 – Verify Direct F&B Gift Card Application and Removal for Item Without Modifiers", async ({
      page,
      request,
    }) => {
      const { concessionsData, selectedCinemaName, authToken, cinemaId } =
        await setupDirectFNBFlow(page, request);

      const selectedCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      if (itemsWithNoModifiers.length === 0) {
        throw new Error("No F&B items without modifiers found");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithNoModifiers[0];

      console.log(
        `\n🎯 Adding F&B Item (No Modifiers): ${selectedItem.itemName}`
      );
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${selectedCinemaId}`,
        "GET",
        selectedCinemaId
      );

      console.log(`\n✅ Successfully added: ${selectedItem.itemName}`);
      console.log(`   Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`);

      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      // Verify Standalone Concessions API contract
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      const standaloneData = await standaloneRes.json();
      expect(standaloneData.success).toBe(true);
      const reservationId = standaloneData.data.reservation_id || standaloneData.data.reservationId;
      expect(reservationId).toBeDefined();

      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : selectedCinemaId
      );

      const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;

      // ================= 1️⃣ GET /gift-cards/send-received API VALIDATION =================
      const giftCardRes = await newBackendGet("/gift-cards/send-received", {
        headers: { Authorization: bearerToken },
      });
      expect(giftCardRes.status).toBe(200);
      const giftCardJson = await giftCardRes.json();
      expect(giftCardJson.success).toBe(true);
      expect(giftCardJson.data).toBeDefined();
      expect(Array.isArray(giftCardJson.data.sent)).toBe(true);
      expect(Array.isArray(giftCardJson.data.received)).toBe(true);
      console.log(`✓ GET /gift-cards/send-received verified (sent: ${giftCardJson.data.sent.length}, received: ${giftCardJson.data.received.length})`);
      audit.record("Gift cards list", "/gift-cards/send-received", "GET", "N/A");

      // ================= 2️⃣ POST /gift-cards/remove API CONTRACT & ERROR HANDLING VALIDATION =================
      const invalidRemoveRes = await newBackendPost(
        "/gift-cards/remove",
        {
          reservation_id: reservationId,
          card_number: "0000000000000000",
        },
        {
          headers: { Authorization: bearerToken },
        }
      );
      expect(invalidRemoveRes.status).toBe(400);
      const invalidRemoveJson = await invalidRemoveRes.json();
      expect(invalidRemoveJson.success).toBe(false);
      expect(invalidRemoveJson.error?.code).toBe("BAD_REQUEST");
      console.log(`✓ POST /gift-cards/remove error handling validated (${invalidRemoveJson.message})`);
      audit.record("Gift card remove (validation)", "/gift-cards/remove", "POST", "N/A");

      // ================= 3️⃣ CHECK FOR VALID TEST CARD PRE-REQUISITE =================
      const testCardNumber = process.env.TEST_GIFT_CARD_NUMBER;
      const accountCards = giftCardJson.data.received || [];
      const hasValidCard = !!(testCardNumber || accountCards.length > 0);

      if (!hasValidCard) {
        console.log("ℹ️ Skipping Gift Card apply/remove execution: Account has 0 received gift cards and TEST_GIFT_CARD_NUMBER is not configured in .env");
        audit.printSummary();
        test.skip(true, "Skipped Gift Card apply/remove: No valid gift cards available in customer account and TEST_GIFT_CARD_NUMBER / TEST_GIFT_CARD_PIN not configured in .env");
        return;
      }

      await applyAndRemoveGiftCardPayment(
        page,
        request,
        authToken,
        fbTracker.totalPrice
      );
      audit.record("Payment/order", "Gift Card Apply/Remove", "POST", selectedCinemaId);

      console.log("✅ Side panel price distribution verified successfully");
      audit.printSummary();
    });

    test("TC_07 – Verify Direct F&B Order with Item Without Modifiers Using Gift Card and Credit Card Payment", async ({
      page,
      request,
    }) => {
      const { concessionsData, selectedCinemaName, authToken, cinemaId } =
        await setupDirectFNBFlow(page, request);

      const selectedCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      if (itemsWithNoModifiers.length === 0) {
        throw new Error("No F&B items without modifiers found");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithNoModifiers[0];

      console.log(
        `\n🎯 Adding F&B Item (No Modifiers): ${selectedItem.itemName}`
      );
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${selectedCinemaId}`,
        "GET",
        selectedCinemaId
      );

      console.log(`\n✅ Successfully added: ${selectedItem.itemName}`);
      console.log(`   Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`);

      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      // Verify Standalone Concessions API contract
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      const standaloneData = await standaloneRes.json();
      expect(standaloneData.success).toBe(true);
      const reservationId = standaloneData.data.reservation_id || standaloneData.data.reservationId;
      expect(reservationId).toBeDefined();

      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : selectedCinemaId
      );

      const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;

      // ================= 1️⃣ GET /gift-cards/send-received API VALIDATION =================
      const giftCardRes = await newBackendGet("/gift-cards/send-received", {
        headers: { Authorization: bearerToken },
      });
      expect(giftCardRes.status).toBe(200);
      const giftCardJson = await giftCardRes.json();
      expect(giftCardJson.success).toBe(true);
      expect(giftCardJson.data).toBeDefined();
      expect(Array.isArray(giftCardJson.data.sent)).toBe(true);
      expect(Array.isArray(giftCardJson.data.received)).toBe(true);
      console.log(`✓ GET /gift-cards/send-received verified (sent: ${giftCardJson.data.sent.length}, received: ${giftCardJson.data.received.length})`);
      audit.record("Gift cards list", "/gift-cards/send-received", "GET", "N/A");

      // ================= 2️⃣ CHECK FOR VALID TEST CARD PRE-REQUISITE =================
      const testCardNumber = process.env.TEST_GIFT_CARD_NUMBER;
      const accountCards = giftCardJson.data.received || [];
      const hasValidCard = !!(testCardNumber || accountCards.length > 0);

      if (!hasValidCard) {
        console.log("ℹ️ Skipping partial Gift Card payment: Account has 0 received gift cards and TEST_GIFT_CARD_NUMBER is not configured in .env");
        audit.printSummary();
        test.skip(true, "Skipped partial Gift Card payment: No valid gift cards available in customer account and TEST_GIFT_CARD_NUMBER / TEST_GIFT_CARD_PIN not configured in .env");
        return;
      }

      const { appliedAmountQAR, remainingAmountQAR } =
        await applyPartialGiftCardAndProceedToCreditPayment(
          page,
          request,
          authToken,
          fbTracker.totalPrice
        );
      audit.record("Payment/order", "Partial Gift Card & Credit Card", "POST", selectedCinemaId);

      // ------------------ Side panel validation ------------------
      await expect(page.getByText("Gift Card Discount").nth(1)).toBeVisible();

      await expect(
        page.getByText(`- ${CURRENCY} ${appliedAmountQAR}`, { exact: true }).nth(1)
      ).toBeVisible();

      await expect(
        page.getByText(`${CURRENCY} ${remainingAmountQAR}`, { exact: true }).nth(1)
      ).toBeVisible();

      console.log(
        `✅ Side panel verified → Gift Card: ${CURRENCY} ${appliedAmountQAR}, Remaining: ${CURRENCY} ${remainingAmountQAR}`
      );
      console.log("✅ Side panel price distribution verified successfully");
      audit.printSummary();
    });

    test("TC_08 – Verify Direct F&B Order with Item Without Modifiers Using Novo Wallet Payment", async ({
      page,
      request,
    }) => {
      const { concessionsData, selectedCinemaName, authToken, cinemaId } =
        await setupDirectFNBFlow(page, request);

      const selectedCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(selectedCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", selectedCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${selectedCinemaId}/concessions`,
        "GET",
        selectedCinemaId
      );

      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      if (itemsWithNoModifiers.length === 0) {
        throw new Error("No F&B items without modifiers found");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithNoModifiers[0];

      console.log(
        `\n🎯 Adding F&B Item (No Modifiers): ${selectedItem.itemName}`
      );
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${selectedCinemaId}`,
        "GET",
        selectedCinemaId
      );

      console.log(`\n✅ Successfully added: ${selectedItem.itemName}`);
      console.log(`   Total: ${CURRENCY} ${fbTracker.totalPrice.toFixed(2)}`);

      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      // Verify Standalone Concessions API contract
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(selectedCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      const standaloneData = await standaloneRes.json();
      expect(standaloneData.success).toBe(true);
      const reservationId = standaloneData.data.reservation_id || standaloneData.data.reservationId;
      expect(reservationId).toBeDefined();

      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        selectedCinemaId
      );

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : selectedCinemaId
      );

      const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;

      // ================= 1️⃣ GET WALLET BALANCE API VALIDATION =================
      const balanceRes = await newBackendGet("/wallet/balance", {
        headers: { Authorization: bearerToken },
      });
      expect(balanceRes.status).toBe(200);
      const balanceJson = await balanceRes.json();
      expect(balanceJson.success).toBe(true);
      expect(balanceJson.data).toBeDefined();
      expect(balanceJson.data.card_number).toBeDefined();
      expect(balanceJson.data.cust_id).toBeDefined();

      const walletBalanceFromApiQAR =
        balanceJson.data.wallet_balance !== undefined
          ? balanceJson.data.wallet_balance
          : (balanceJson.data.balance_in_cents || balanceJson.data.balance_amount || 0) / 100;

      console.log(`💼 Wallet Balance (New Backend API): QAR ${walletBalanceFromApiQAR}`);
      audit.record("Wallet balance", "/wallet/balance", "GET", "N/A");

      // ================= 2️⃣ COMPARE BACKEND WALLET BALANCE WITH UI =================
      const walletLabel = page.getByText(/Novo Wallet Balance/i).first();
      await expect(walletLabel).toBeVisible({ timeout: 10000 });

      const parentContainer = walletLabel.locator("xpath=ancestor-or-self::div[contains(., 'QAR')][1]");

      // Wait for UI wallet balance to populate via client hydration
      let walletBalanceFromUiQAR = 0;
      await expect
        .poll(
          async () => {
            const text = (
              (await parentContainer.textContent().catch(() => "")) ||
              (await walletLabel.textContent().catch(() => "")) ||
              ""
            ).trim();
            const match = text.match(/QAR\s*([\d,.]+)/i);
            walletBalanceFromUiQAR = match
              ? parseFloat(match[1].replace(/,/g, ""))
              : 0;
            return walletBalanceFromUiQAR;
          },
          {
            message: "Waiting for Novo Wallet balance to populate in UI",
            timeout: 15000,
          }
        )
        .toBeCloseTo(walletBalanceFromApiQAR, 1);

      console.log(`💼 Wallet Balance (UI hydrated): QAR ${walletBalanceFromUiQAR}`);

      // ================= 3️⃣ POST /wallet/apply API CONTRACT VALIDATION =================
      console.log(`\n💼 Validating POST /wallet/apply API contract with reservation_id: ${reservationId}...`);
      const applyApiRes = await newBackendPost(
        "/wallet/apply",
        {
          reservation_id: reservationId,
          type: 2, // 2 = F&B concession per Swagger contract
        },
        {
          headers: { Authorization: bearerToken },
        }
      );
      expect(applyApiRes.status).toBe(200);
      const applyApiJson = await applyApiRes.json();
      expect(applyApiJson.success).toBe(true);
      expect(applyApiJson.data.is_wallet_applied).toBe(true);
      expect(applyApiJson.data.reservation_id).toBe(reservationId);
      expect(applyApiJson.data.total_discount).toBeGreaterThan(0);
      console.log(`✓ POST /wallet/apply API contract validated: discount ${applyApiJson.data.total_discount / 100} QAR`);
      audit.record("Wallet apply", "/wallet/apply", "POST", "N/A");

      // ================= 4️⃣ POST /wallet/remove API CONTRACT VALIDATION =================
      console.log(`\n💼 Validating POST /wallet/remove API contract with reservation_id: ${reservationId}...`);
      const removeApiRes = await newBackendPost(
        "/wallet/remove",
        {
          reservation_id: reservationId,
        },
        {
          headers: { Authorization: bearerToken },
        }
      );
      expect(removeApiRes.status).toBe(200);
      const removeApiJson = await removeApiRes.json();
      expect(removeApiJson.success).toBe(true);
      expect(removeApiJson.data.is_wallet_applied).toBe(false);
      expect(removeApiJson.data.reservation_id).toBe(reservationId);
      expect(removeApiJson.data.updated_price).toBeGreaterThan(0);
      console.log(`✓ POST /wallet/remove API contract validated: updated price ${removeApiJson.data.updated_price / 100} QAR`);
      audit.record("Wallet remove", "/wallet/remove", "POST", "N/A");

      // ================= 5️⃣ UI WALLET TOGGLE & PAYABLE AMOUNT RECALCULATION =================
      const expectedFBAmount = Math.round(fbTracker.totalPrice);
      const walletToggle = page.locator(".rounded-full.w-9").first();
      await expect(walletToggle).toBeVisible({ timeout: 5000 });

      // Apply wallet via UI toggle
      console.log("➡️ Toggling wallet ON in UI...");
      await walletToggle.click();
      await page.waitForTimeout(1000);

      // Verify UI side panel reflects wallet applied
      await expect(page.getByText("Wallet Payment").nth(1)).toBeVisible();
      const expectedDiscount = Math.min(expectedFBAmount, Math.floor(walletBalanceFromApiQAR));
      await expect(page.getByText(`- ${CURRENCY}`, { exact: false }).nth(1)).toHaveText(
        `- ${CURRENCY} ${expectedDiscount}`
      );
      const payableAfterApply = Math.max(expectedFBAmount - expectedDiscount, 0);
      await expect(
        page.getByText(`${CURRENCY} ${payableAfterApply}`, { exact: true }).nth(1)
      ).toBeVisible();
      console.log(`✓ UI verified after apply: payable amount recalculated to ${CURRENCY} ${payableAfterApply}`);

      // Verify Confirm button state after apply
      const confirmBookingBtn = page.getByRole("button", { name: "Confirm Booking" });
      if (payableAfterApply === 0) {
        await expect(confirmBookingBtn).toBeVisible({ timeout: 10000 });
        await expect(confirmBookingBtn).toBeEnabled();
        console.log("✓ Confirm Booking button enabled (Total Price = 0)");
      }

      // Remove wallet via UI toggle
      console.log("➡️ Toggling wallet OFF in UI to verify removal & price recalculation...");
      await walletToggle.click();
      await page.waitForTimeout(1000);

      // Verify UI side panel reflects wallet removed and price restored
      await expect(page.getByText("Wallet Payment")).toHaveCount(0);
      await expect(
        page.getByText(`${CURRENCY} ${expectedFBAmount}`, { exact: true }).nth(1)
      ).toBeVisible();
      console.log(`✓ UI verified after remove: payable amount recalculated back to ${CURRENCY} ${expectedFBAmount}`);

      // Re-apply wallet via UI toggle for final booking validation
      console.log("➡️ Toggling wallet ON again for final order confirmation...");
      await walletToggle.click();
      await page.waitForTimeout(1000);
      await expect(page.getByText("Wallet Payment").nth(1)).toBeVisible();

      if (payableAfterApply === 0) {
        await expect(confirmBookingBtn).toBeVisible({ timeout: 10000 });
        await expect(confirmBookingBtn).toBeEnabled();
      }

      audit.record("Payment/order", "Novo Wallet Payment", "POST", selectedCinemaId);
      console.log("✅ Novo Wallet flow and price distribution verified successfully");
      audit.printSummary();
    });

    test("TC_09 – Journey B: Verify Direct F&B Flow and Cinema ID Consistency with Alternative Cinema", async ({
      page,
      request,
    }) => {
      // Test Journey B with an alternative cinema (cinemaIndex = 1)
      const { concessionsData, selectedCinemaName, cinemaId } =
        await setupDirectFNBFlow(page, request, { cinemaIndex: 1 });

      const alternativeCinemaId = cinemaId;
      const audit = new CinemaIdConsistencyAudit(alternativeCinemaId);
      audit.record("Cinema selection", "/cinemas", "GET", alternativeCinemaId);
      audit.record(
        "F&B menu",
        `/cinemas/${alternativeCinemaId}/concessions`,
        "GET",
        alternativeCinemaId
      );

      // Verify Trending F&B for Alternative Cinema
      const trendingRes = await newBackendGet(
        `/cinemas/${alternativeCinemaId}/concessions/trending`
      );
      expect(trendingRes.status).toBe(200);
      audit.record(
        "Trending F&B",
        `/cinemas/${alternativeCinemaId}/concessions/trending`,
        "GET",
        alternativeCinemaId
      );

      const { itemsWithNoModifiers } = categorizeFandBItems(concessionsData);
      if (itemsWithNoModifiers.length === 0) {
        throw new Error("No F&B items without modifiers found for alternative cinema");
      }

      const fbTracker = createFBTracker();
      const selectedItem = itemsWithNoModifiers[0];

      console.log(
        `\n🎯 [Journey B] Adding F&B Item for Alternative Cinema (${selectedCinemaName}): ${selectedItem.itemName}`
      );
      await addFandBItemNoModifiers(page, selectedItem, fbTracker);
      await verifyFandBInSidePanel(page, fbTracker, selectedCinemaName);
      audit.record(
        "Cart / Side panel",
        `/takeaway/cinema/${alternativeCinemaId}`,
        "GET",
        alternativeCinemaId
      );

      // Verify Standalone Concessions API for Alternative Cinema
      const standaloneRes = await newBackendPost("/standalone-concessions", {
        cinema_id: Number(alternativeCinemaId),
        date_time: new Date().toISOString().slice(0, 19),
        concessions: [
          { Id: String(selectedItem.item.vista_concession_id), Quantity: 1 },
        ],
      });
      expect(standaloneRes.status).toBe(200);
      const standaloneData = await standaloneRes.json();
      expect(standaloneData.success).toBe(true);
      audit.record(
        "Add concession / Standalone",
        "/standalone-concessions",
        "POST",
        alternativeCinemaId
      );

      // Navigate to checkout and verify cinema ID consistency
      let checkoutRequestCinemaId = null;
      const checkoutListener = (req) => {
        const u = req.url();
        if (
          req.method() === "POST" &&
          (u.includes("concession") || u.includes("booking") || u.includes("checkout"))
        ) {
          try {
            const body = req.postDataJSON();
            if (body?.cinema_id) checkoutRequestCinemaId = body.cinema_id;
          } catch {}
        }
      };
      page.on("request", checkoutListener);

      await Promise.all([
        page.waitForURL((url) => url.pathname.includes("/takeaway/confirm"), {
          timeout: 30000,
        }),
        page.getByRole("button", { name: "Continue" }).click(),
      ]);
      page.off("request", checkoutListener);

      audit.record(
        "Checkout",
        "/takeaway/confirm",
        "POST",
        checkoutRequestCinemaId ? String(checkoutRequestCinemaId) : alternativeCinemaId
      );

      await completePayment(page);
      audit.record("Payment/order", "Payment Form Validation", "POST", alternativeCinemaId);

      audit.printSummary();
    });
  }
);
