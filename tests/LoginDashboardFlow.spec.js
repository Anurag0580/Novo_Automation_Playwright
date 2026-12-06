import { test, expect } from "./fixtures/home-popup.fixture.js";
import {
  BASE_URL,
  newBackendPost,
  newBackendGet,
} from "./helpers/envConfig.js";

// Test-scoped in-memory authentication and user data (never logged or exposed)
let authToken = null;
let capturedUserDetails = null;

// ==================== HELPER FUNCTIONS ====================

/**
 * Normalize text by trimming and converting to lowercase for robust matching.
 */
function normalizeText(value) {
  if (!value) return "";
  return value.toString().trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Navigate to a section via the dashboard/profile sidebar.
 */
async function navigateSidebar(page, name) {
  console.log(`Navigating to ${name} via sidebar button...`);
  const button = page
    .getByRole("button", { name: new RegExp(`^${name}$`, "i") })
    .first();
  if (await button.isVisible()) {
    await button.click();
  } else {
    const fallback = page
      .locator(`button:has-text("${name}"), a:has-text("${name}")`)
      .first();
    await fallback.click();
  }
}

// ==================== TEST SUITE ====================

test.describe("Dashboard & Profile API vs UI Validation", () => {
  // Use default desktop viewport
  test.use({
    viewport: { width: 1920, height: 1080 },
  });

  test.beforeEach(async ({ page }) => {
    const email = (process.env.LOGIN_EMAIL || "").trim();
    const password = (process.env.LOGIN_PASSWORD || "").trim();

    // 1. Authenticate with New Backend to obtain session Bearer token in memory
    if (!authToken) {
      console.log("Authenticating with New Backend (/auth/login)...");
      const authRes = await newBackendPost("/auth/login", {
        user_email: email,
        user_password: password,
      });

      if (authRes.status !== 200) {
        throw new Error(
          `New Backend authentication failed with HTTP status ${authRes.status}`,
        );
      }

      const authJson = await authRes.json();
      if (!authJson.success || !authJson.data?.token) {
        throw new Error(
          "New Backend authentication response did not contain a valid token",
        );
      }

      authToken = authJson.data.token;
      console.log("New Backend authentication token obtained in memory");
    }

    // 2. Fetch User Details via New Backend GET /users/details
    console.log("Fetching user details via New Backend (/users/details)...");
    const userDetailsRes = await newBackendGet("/users/details", {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });

    if (userDetailsRes.status !== 200) {
      throw new Error(
        `New Backend /users/details failed with HTTP status ${userDetailsRes.status}`,
      );
    }

    const userDetailsJson = await userDetailsRes.json();
    if (!userDetailsJson.success || !userDetailsJson.data) {
      throw new Error("New Backend /users/details response was not successful");
    }

    capturedUserDetails = userDetailsJson.data;
    console.log("User details captured successfully from New Backend");

    // 3. Perform Frontend Login Flow
    console.log("Navigating to home page");
    await page.goto(`${BASE_URL}/home`);
    await page.waitForLoadState("domcontentloaded");
    console.log("Homepage loaded");

    // Open login popup
    console.log("Opening login popup");
    const navButton = page
      .getByRole("navigation")
      .getByRole("button")
      .filter({ hasText: /^$/ })
      .nth(1);

    await expect(navButton).toBeVisible();
    await navButton.click();
    try {
      await expect(
        page.getByRole("textbox", { name: "Enter your email" }),
      ).toBeVisible({ timeout: 4000 });
    } catch (e) {
      console.log(
        "Login textbox not visible after click, retrying navButton click...",
      );
      await navButton.click();
      await expect(
        page.getByRole("textbox", { name: "Enter your email" }),
      ).toBeVisible();
    }
    console.log("Login popup opened");

    // Fill credentials
    await page.getByRole("textbox", { name: "Enter your email" }).fill(email);
    await page
      .getByRole("textbox", { name: "Enter your password" })
      .fill(password);
    await page.waitForLoadState("domcontentloaded");

    // Monitor frontend session creation response
    const sessionPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/auth/session") &&
        res.request().method() === "POST" &&
        res.status() === 200,
    );

    console.log("Submitting login credentials");
    await page.getByRole("button", { name: "Sign In" }).click({ force: true });

    console.log("Waiting for frontend session response...");
    await sessionPromise;
    console.log("Frontend session established");

    await page.waitForLoadState("domcontentloaded");

    // Open Dashboard
    console.log("Opening Dashboard via profile header menu");
    const profileIcon = page.getByRole("img", { name: "profile", exact: true });
    const heyButton = page.getByRole("button", { name: /Hey,/i });

    if (await profileIcon.isVisible()) {
      await profileIcon.click();
    } else {
      await heyButton.click();
    }

    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(page.locator("body")).toContainText("Spend Points");
    console.log("Dashboard opened");
  });

  test("TC_01 – User Details: Verify Dashboard Loyalty and Profile Info Against New Backend API", async ({
    page,
  }) => {
    console.log(
      "TC_01: Validating User Details (/users/details) against Dashboard and Profile UI...",
    );

    // 1. Direct validation of New Backend /users/details response
    expect(capturedUserDetails).toBeDefined();
    expect(typeof capturedUserDetails.user_id).toBe("string");
    expect(capturedUserDetails.user_id.length).toBeGreaterThan(0);
    expect(typeof capturedUserDetails.user_email).toBe("string");
    expect(typeof capturedUserDetails.user_first_name).toBe("string");
    expect(typeof capturedUserDetails.user_last_name).toBe("string");

    // 2. Validate Dashboard Loyalty Information
    const bodyText = await page.locator("body").innerText();

    // Extract Member ID from UI
    const apiMemberId =
      capturedUserDetails.loylty_info?.LoyaltyMember?.MemberId || "";
    expect(apiMemberId.length).toBeGreaterThan(0);
    expect(bodyText).toContain(apiMemberId);
    console.log("Member ID validated successfully against Dashboard UI");

    // Extract Spend Points & Tier Points from New Backend BalanceList
    const balanceList =
      capturedUserDetails.loylty_info?.LoyaltyMember?.BalanceList || [];

    const apiSpendPointsObj =
      balanceList.find(
        (b) =>
          b.BalanceTypeID === "8" ||
          (b.Name && b.Name.toLowerCase() === "spend points"),
      ) || null;
    const apiSpendPoints = apiSpendPointsObj
      ? apiSpendPointsObj.PointsRemaining
      : 0;

    const apiTierPointsObj =
      balanceList.find(
        (b) =>
          b.BalanceTypeID === "1" ||
          (b.Name && b.Name.toLowerCase() === "tier points"),
      ) || null;
    const apiTierPoints = apiTierPointsObj
      ? apiTierPointsObj.PointsRemaining
      : 0;

    const spendPointsMatch = bodyText.match(/Spend Points\s*:\s*(\d+)/i);
    const uiSpendPoints = spendPointsMatch
      ? parseInt(spendPointsMatch[1], 10)
      : 0;

    const tierPointsMatch = bodyText.match(/Tier Points\s*:\s*(\d+)/i);
    const uiTierPoints = tierPointsMatch
      ? parseInt(tierPointsMatch[1], 10)
      : 0;

    console.log(
      "API Tier Points:",
      apiTierPoints,
      "| UI Tier Points:",
      uiTierPoints,
    );
    console.log(
      "API Spend Points:",
      apiSpendPoints,
      "| UI Spend Points:",
      uiSpendPoints,
    );

    expect(uiTierPoints).toBe(apiTierPoints);
    expect(uiSpendPoints).toBe(apiSpendPoints);
    console.log("Loyalty balance points validated successfully");

    // 3. Validate Profile Personal Details (/profile UI against New Backend)
    console.log("Navigating to Profile tab via sidebar...");
    await navigateSidebar(page, "Profile");
    await expect(page.locator("body")).toContainText("Personal Details");
    console.log("Profile page loaded. Extracting UI profile information...");

    const firstName = await page
      .locator('input[placeholder*="first name"]')
      .inputValue()
      .catch(() => "");

    const lastName = await page
      .locator('input[placeholder*="last name"]')
      .inputValue()
      .catch(() => "");

    const email = await page.evaluate(() => {
      const inputs = Array.from(document.querySelectorAll("input"));
      for (const input of inputs) {
        if (/\S+@\S+\.\S+/.test(input.value)) {
          return input.value.trim();
        }
      }
      const elements = Array.from(document.querySelectorAll("span, div, p"));
      for (const el of elements) {
        if (
          el.childNodes.length === 1 &&
          el.textContent &&
          /\S+@\S+\.\S+/.test(el.textContent)
        ) {
          return el.textContent.trim();
        }
      }
      return "";
    });

    const countryCode = await page
      .locator('span:text("+974")')
      .textContent()
      .catch(() => "");

    const contact = await page
      .locator(
        'input[type="tel"], input[placeholder*="phone"], input[placeholder*="Phone"]',
      )
      .first()
      .inputValue()
      .catch(() => "");

    const dob = await page.evaluate(() => {
      const year = document.querySelector('input[name="year"]')?.value || "";
      const month = document.querySelector('input[name="month"]')?.value || "";
      const day = document.querySelector('input[name="day"]')?.value || "";

      const monthInput = document.querySelector('input[name="month"]');
      const monthContainer = monthInput?.closest("div");
      const visibleMonth =
        monthContainer
          ?.querySelector(".css-gfxedy-singleValue")
          ?.textContent?.trim() || "";

      return { year, month, day, visibleMonth };
    });

    const nationality = await page.evaluate(() => {
      const natLabel = Array.from(
        document.querySelectorAll("div, label"),
      ).find((el) => el.textContent && el.textContent.trim() === "Nationality");
      if (!natLabel) return "";
      const parent = natLabel.parentElement;
      if (!parent) return "";
      return (
        parent.innerText
          .split("\n")
          .find((line) => line.trim() !== "Nationality" && line.trim() !== "") ||
        ""
      );
    });

    const gender = await page.evaluate(() => {
      const maleRadio = document.querySelector(
        'input[value="Male"], input[value="M"]',
      );
      const femaleRadio = document.querySelector(
        'input[value="Female"], input[value="F"]',
      );
      if (maleRadio?.checked) return "Male";
      if (femaleRadio?.checked) return "Female";

      const labels = Array.from(document.querySelectorAll("label"));
      for (const label of labels) {
        if (
          label.innerText.includes("Male") &&
          (label.className.includes("active") ||
            label.className.includes("checked") ||
            label.outerHTML.includes("checked"))
        ) {
          return "Male";
        }
        if (
          label.innerText.includes("Female") &&
          (label.className.includes("active") ||
            label.className.includes("checked") ||
            label.outerHTML.includes("checked"))
        ) {
          return "Female";
        }
      }
      return "";
    });

    // Validate Profile Information
    expect(normalizeText(firstName)).toBe(
      normalizeText(capturedUserDetails.user_first_name),
    );
    expect(normalizeText(lastName)).toBe(
      normalizeText(capturedUserDetails.user_last_name),
    );
    expect(normalizeText(email)).toBe(
      normalizeText(capturedUserDetails.user_email),
    );
    expect(countryCode.trim()).toBe("+974");

    const apiPhoneDigits = (capturedUserDetails.user_contact || "").replace(
      /[^0-9]/g,
      "",
    );
    const uiPhoneDigits = contact.replace(/[^0-9]/g, "");
    expect(apiPhoneDigits).toContain(uiPhoneDigits);

    if (capturedUserDetails.user_dob) {
      const apiDob = new Date(capturedUserDetails.user_dob);
      expect(dob.year).toBe(String(apiDob.getUTCFullYear()));
      expect(Number(dob.day)).toBe(apiDob.getUTCDate());
      expect(Number(dob.month)).toBe(apiDob.getUTCMonth() + 1);

      const monthName = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
      ][apiDob.getUTCMonth()];
      expect(normalizeText(dob.visibleMonth)).toBe(normalizeText(monthName));
    }

    if (capturedUserDetails.nationality) {
      expect(normalizeText(nationality)).toBe(
        normalizeText(capturedUserDetails.nationality),
      );
    }

    if (capturedUserDetails.gender) {
      expect(normalizeText(gender)).toBe(
        normalizeText(capturedUserDetails.gender),
      );
    }

    // Profile picture check
    if (capturedUserDetails.profile_picture) {
      const profileImageSrc = capturedUserDetails.profile_picture;
      const profileImages = page.locator("img");
      const count = await profileImages.count();
      let foundTargetImage = false;

      for (let i = 0; i < count; i++) {
        const src = await profileImages.nth(i).getAttribute("src");
        if (src && src.includes(profileImageSrc.split("/").pop())) {
          foundTargetImage = true;
          break;
        }
      }
      expect(foundTargetImage).toBe(true);
      console.log("Profile picture validated");
    }

    console.log("TC_01: User details and loyalty data validated successfully");
  });

  test("TC_02 – Loyalty Recognition Items: Verify Recognition Items Against New Backend API", async ({
    page,
  }) => {
    console.log(
      "TC_02: Fetching Loyalty Recognition Items (/users/loyalty-recognition-items)...",
    );

    const recRes = await newBackendGet("/users/loyalty-recognition-items", {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });

    expect(recRes.status).toBe(200);
    const recJson = await recRes.json();

    expect(recJson.success).toBe(true);
    expect(recJson.statusCode).toBe(200);
    expect(Array.isArray(recJson.data)).toBe(true);

    const apiItems = recJson.data || [];
    console.log(`Loyalty Recognition Items count from API: ${apiItems.length}`);

    // If empty list, check that UI reflects no recognition items or empty state
    if (apiItems.length === 0) {
      console.log("No loyalty recognition items returned by API");
      return;
    }

    // Verify Rewards section is present on Dashboard UI
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).toContain("Rewards");

    // Extract individual UI recognition/rewards items via Redeem button cards
    const uiRewards = await page.evaluate(() => {
      const cards = [];
      const buttons = Array.from(document.querySelectorAll("button")).filter(
        (b) => b.innerText?.trim() === "Redeem",
      );

      buttons.forEach((btn) => {
        let card = btn.closest("div");
        while (
          card &&
          card.parentElement &&
          card.parentElement.tagName !== "BODY" &&
          (card.innerText.match(/Qty:/g) || []).length !== 1
        ) {
          card = card.parentElement;
        }

        if (card) {
          const text = card.innerText || "";
          const qtyMatch = text.match(/Qty:\s*(\d+)/i);
          const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : 0;
          cards.push({ text, qty });
        }
      });

      return cards;
    });

    console.log(`UI Rewards count extracted: ${uiRewards.length}`);

    // Validate first 3-5 recognition items against UI
    const limit = Math.min(5, apiItems.length);
    for (let i = 0; i < limit; i++) {
      const apiItem = apiItems[i];
      const apiName = apiItem.Name || apiItem.Description || "";
      const apiQty =
        typeof apiItem.QtyAvailable === "number" ? apiItem.QtyAvailable : 0;

      console.log(
        `Validating Recognition Item [${i + 1}]: "${apiName}" (Qty: ${apiQty})`,
      );

      // Verify item name appears in Dashboard body text
      expect(normalizeText(bodyText)).toContain(normalizeText(apiName));

      // Match item in extracted UI cards
      const matchedCard = uiRewards.find((card) =>
        normalizeText(card.text).includes(normalizeText(apiName)),
      );

      if (matchedCard) {
        expect(matchedCard.qty).toBe(apiQty);
      }
    }

    console.log("TC_02: Loyalty recognition items validated successfully");
  });

  test("TC_03 – Dibsy Saved Cards: Verify Saved Cards Against New Backend API", async ({
    page,
  }) => {
    console.log(
      "TC_03: Fetching Saved Cards via New Backend (/payment/dibsy/saved-cards)...",
    );

    const savedCardsRes = await newBackendGet("/payment/dibsy/saved-cards", {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });

    expect(savedCardsRes.status).toBe(200);
    const savedCardsJson = await savedCardsRes.json();

    expect(savedCardsJson.success).toBe(true);
    expect(savedCardsJson.statusCode).toBe(200);
    expect(Array.isArray(savedCardsJson.data)).toBe(true);

    const apiCards = savedCardsJson.data || [];
    console.log(`Saved cards count from API: ${apiCards.length}`);

    // Navigate to Saved Cards tab via sidebar
    console.log("Clicking Saved Cards via sidebar...");
    await navigateSidebar(page, "Saved Cards");
    await page.waitForLoadState("domcontentloaded");

    // If API returned saved cards, wait for card container or expiry text to appear
    if (apiCards.length > 0) {
      await page
        .getByText(/Expiry:/i)
        .first()
        .waitFor({ state: "attached", timeout: 15000 });
    }

    // Extract UI cards robustly from elements matching card pattern
    console.log("Extracting UI saved cards...");
    const uiCards = await page.evaluate(() => {
      const cards = [];
      const cardNodes = Array.from(document.querySelectorAll("*")).filter(
        (el) =>
          el.children.length === 0 &&
          /(visa|mastercard|amex|jcb)\s*[•*·\s-]*\s*(\d{4})/i.test(
            el.textContent || "",
          ),
      );

      cardNodes.forEach((node) => {
        const cardMatch = (node.textContent || "").match(
          /(visa|mastercard|amex|jcb)\s*[•*·\s-]*\s*(\d{4})/i,
        );
        let container = node.parentElement;
        while (
          container &&
          container.parentElement &&
          container.parentElement.tagName !== "BODY" &&
          !/(\d{2}\/\d{2})/.test(container.textContent || "")
        ) {
          container = container.parentElement;
        }

        const containerText = container?.textContent || "";
        const expiryMatch = containerText.match(/(\d{2}\/\d{2})/);

        if (cardMatch && expiryMatch) {
          cards.push({
            scheme: cardMatch[1].toUpperCase(),
            last4: cardMatch[2],
            expiry: expiryMatch[1],
          });
        }
      });

      return cards;
    });

    console.log(`UI Saved cards count: ${uiCards.length}`);

    // Safe comparison: validate masked representation only (never expose full numbers or tokens)
    for (const apiCard of apiCards) {
      const apiScheme = (apiCard.cardScheme || "").toUpperCase();
      const apiLast4 = apiCard.cardLast4 || "";
      const apiExpiry = apiCard.expiry || "";

      console.log(
        `Validating API card: Scheme=${apiScheme}, Last4=****${apiLast4}, Expiry=${apiExpiry}`,
      );

      const matchedUi = uiCards.find(
        (ui) =>
          ui.scheme === apiScheme &&
          ui.last4 === apiLast4 &&
          ui.expiry === apiExpiry,
      );

      expect(
        matchedUi,
        `Expected API card (Scheme: ${apiScheme}, Last4: ${apiLast4}) to be displayed in UI`,
      ).toBeDefined();
    }

    console.log("TC_03: Saved cards validated successfully");
  });

  test("TC_04 – Past Bookings: Verify Past Bookings Against New Backend API", async ({
    page,
  }) => {
    console.log(
      "TC_04: Fetching Past Bookings via New Backend (/users/booking-history)...",
    );

    const pastRes = await newBackendGet("/users/booking-history", {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });

    expect(pastRes.status).toBe(200);
    const pastJson = await pastRes.json();

    expect(pastJson.success).toBe(true);
    expect(pastJson.statusCode).toBe(200);
    expect(Array.isArray(pastJson.data)).toBe(true);

    const apiPast = pastJson.data || [];
    console.log(`Past bookings count from API: ${apiPast.length}`);

    // Navigate to Booking History page via sidebar
    console.log("Navigating to Booking History via sidebar...");
    await navigateSidebar(page, "Booking History");
    await page.waitForLoadState("domcontentloaded");

    // Click Past Bookings tab
    console.log("Clicking Past Bookings tab...");
    const pastTab = page
      .locator("div:has-text('Past Bookings'), button:has-text('Past Bookings')")
      .first();
    await pastTab.click();

    if (apiPast.length === 0) {
      console.log("No past bookings found, verifying empty state in UI");
      await expect(page.locator("body")).toContainText(/No past bookings/i);
      return;
    }

    // Wait for booking cards to be attached in DOM after tab click
    await page
      .getByText(/Booking\s*ID/i)
      .first()
      .waitFor({ state: "attached", timeout: 15000 });

    // Extract UI bookings
    console.log("Extracting UI past bookings...");
    const uiPast = await page.evaluate(() => {
      const spans = Array.from(document.querySelectorAll("span, div, p")).filter(
        (el) =>
          /Booking\s*ID\s*::?\s*[A-Z0-9]+/i.test(el.textContent || "") &&
          el.children.length === 0,
      );

      return spans.map((span) => {
        const match = span.textContent.match(
          /Booking\s*ID\s*::?\s*([A-Z0-9]+)/i,
        );
        const bookingId = match ? match[1].trim() : "";
        let container = span.parentElement;
        while (
          container &&
          container.parentElement &&
          container.parentElement.tagName !== "BODY" &&
          !container.textContent.includes("Screen")
        ) {
          container = container.parentElement;
        }
        return {
          bookingId,
          text: container ? container.textContent : span.textContent,
        };
      });
    });

    console.log(`UI past bookings count: ${uiPast.length}`);

    // Validate first 2-3 bookings
    const limit = Math.min(3, apiPast.length);
    for (let i = 0; i < limit; i++) {
      const apiBooking = apiPast[i];
      const bookingId = apiBooking.vista_booking_id || "";
      const movieName = apiBooking.movie
        ? apiBooking.movie.movie_title
        : "YOUR MEAL";
      const cinemaName = apiBooking.cinema ? apiBooking.cinema.name : "";
      const showDate = apiBooking.show_date || "";

      console.log(
        `Validating past booking ID: ${bookingId} - Movie: ${movieName}`,
      );

      // Match in UI by booking ID (or prefix/match)
      const uiMatch = uiPast.find(
        (ui) =>
          ui.bookingId === bookingId ||
          bookingId.startsWith(ui.bookingId) ||
          ui.bookingId.startsWith(bookingId),
      );

      expect(
        uiMatch,
        `Past Booking ID ${bookingId} must be found in UI`,
      ).toBeDefined();

      expect(normalizeText(uiMatch.text)).toContain(normalizeText(movieName));
      if (cinemaName) {
        expect(normalizeText(uiMatch.text)).toContain(
          normalizeText(cinemaName),
        );
      }
      if (showDate) {
        expect(normalizeText(uiMatch.text)).toContain(normalizeText(showDate));
      }
    }

    console.log("TC_04: Past bookings validated successfully");
  });

  test("TC_05 – Upcoming Bookings: Verify Upcoming Bookings Against New Backend API", async ({
    page,
  }) => {
    console.log(
      "TC_05: Fetching Upcoming Bookings via New Backend (/users/upcoming-bookings)...",
    );

    const upcomingRes = await newBackendGet("/users/upcoming-bookings", {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });

    expect(upcomingRes.status).toBe(200);
    const upcomingJson = await upcomingRes.json();

    expect(upcomingJson.success).toBe(true);
    expect(upcomingJson.statusCode).toBe(200);
    expect(Array.isArray(upcomingJson.data)).toBe(true);

    const apiUpcoming = upcomingJson.data || [];
    console.log(`Upcoming bookings count from API: ${apiUpcoming.length}`);

    // Navigate to Booking History via sidebar (Upcoming Bookings is the default tab)
    console.log("Navigating to Booking History via sidebar...");
    await navigateSidebar(page, "Booking History");
    await page.waitForLoadState("domcontentloaded");

    // If empty, validate UI reflects empty state
    if (apiUpcoming.length === 0) {
      console.log("No upcoming bookings found, verifying empty state in UI");
      await expect(page.locator("body")).toContainText("No upcoming bookings");
      return;
    }

    // Extract UI bookings
    const uiUpcoming = await page.evaluate(() => {
      const cards = Array.from(
        document.querySelectorAll("div.hover\\:cursor-pointer"),
      );
      const results = [];
      cards.forEach((card) => {
        const text = card.textContent || "";
        const matches = [
          ...text.matchAll(/Booking\s*ID\s*::?\s*([A-Z0-9]+)/gi),
        ];
        if (matches.length > 0) {
          const lastMatch = matches[matches.length - 1];
          const bookingId = lastMatch[1].trim();
          results.push({ bookingId, text });
        }
      });
      return results;
    });

    console.log(`UI upcoming bookings count: ${uiUpcoming.length}`);

    // Validate first 2-3 bookings
    const limit = Math.min(3, apiUpcoming.length);
    for (let i = 0; i < limit; i++) {
      const apiBooking = apiUpcoming[i];
      const bookingId = apiBooking.vista_booking_id || "";
      const movieName = apiBooking.movie
        ? apiBooking.movie.movie_title
        : "YOUR MEAL";
      const cinemaName = apiBooking.cinema ? apiBooking.cinema.name : "";
      const showDate = apiBooking.show_date || "";

      console.log(
        `Validating upcoming booking ID: ${bookingId} - Movie: ${movieName}`,
      );

      const uiMatch = uiUpcoming.find(
        (ui) =>
          ui.bookingId === bookingId ||
          bookingId.startsWith(ui.bookingId) ||
          ui.bookingId.startsWith(bookingId),
      );

      expect(
        uiMatch,
        `Upcoming Booking ID ${bookingId} must be found in UI`,
      ).toBeDefined();

      expect(normalizeText(uiMatch.text)).toContain(normalizeText(movieName));
      if (cinemaName) {
        expect(normalizeText(uiMatch.text)).toContain(
          normalizeText(cinemaName),
        );
      }
      if (showDate) {
        expect(normalizeText(uiMatch.text)).toContain(
          normalizeText(showDate),
        );
      }
    }

    console.log("TC_05: Upcoming bookings validated successfully");
  });
});
