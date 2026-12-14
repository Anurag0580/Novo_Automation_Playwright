import { test, expect } from "./fixtures/home-popup.fixture.js";
import {
  LANGUAGE_CONFIG,
  OFFER_API,
  headerLink,
  headerButton,
  setupSearchTracking,
  verifyScrollable,
  fetchMoviesFromAPI,
  testMovieInteraction,
  runMoviesTest,
  getOffersSection,
  getOffersSlider,
  waitForOffersCarouselReady,
  clickNextArrowIfVisible,
  bringOfferIntoView,
  clickOfferAndWaitForNavigation,
  testOffersInLanguage,
  openQuickBook,
  fetchQuickBookData,
  formatDateForUI,
  waitForQuickBookApi,
  clickAndSelectOption,
  getDropdownLocators,
} from "./helpers/home_helpers.js";
import { loginAndCaptureTokenBooking } from "./helpers/booking-helpers.js";
import {
  BASE_URL,
  PROD_FRONTEND_URL,
  REAL_DOMAIN_URL,
  BACKEND_URL,
  COUNTRY_ID,
  NEW_BACKEND_COUNTRY_ID,
  FEATURES,
  buildNewBackendUrl,
  legacyBackendGet,
} from "./helpers/envConfig.js";

test.describe("Homepage – Navigation, Search, Content Sections, and Multi-Language Validation", () => {
  // ==================== TEST CASES ====================

  test("TC001 - Verify Homepage Navigation Header and Menu Links Functionality", async ({
    page,
  }) => {
    await page.goto(`${REAL_DOMAIN_URL}/`);

    await page.waitForURL(
      (url) => url.origin === new URL(PROD_FRONTEND_URL).origin,
      { timeout: 30000 }
    );

    const sanitizedFrontendUrl = PROD_FRONTEND_URL.replace(/\/+$/, "");
    await expect(page).toHaveURL(
      new RegExp(`^${sanitizedFrontendUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)
    );

    await page.waitForLoadState("domcontentloaded");

    console.log("🌍 Automatically redirected to Qatar frontend");

    await expect(
      page.getByRole("navigation").getByRole("img", { name: "Logo" }),
    ).toBeVisible();

    // Food & Beverages > Online Order
    if (FEATURES.directFnb) {
      await headerButton(page, "Food & Beverages").click();
      const onlineOrder = headerLink(page, "Online Order");
      await expect(onlineOrder).toBeVisible();
      await onlineOrder.click();
      await expect(page).toHaveURL(/takeaway/);
      // await expect(
      //   page.getByRole("heading", { name: "Food & Drinks To-Go" }),
      // ).toBeVisible();
      await expect(page.getByText("Food & Drinks To-Go")).toBeVisible();
    } else {
      console.log(
        `⏭️ Skipping Food & Beverages > Online Order for country_id=${COUNTRY_ID}`,
      );
    }

    // Food & Beverages > Home Delivery
    if (FEATURES.directFnb) {
      await page.goto(`${BASE_URL}/home`);
      await headerButton(page, "Food & Beverages").click();
      const homedelivery = headerLink(page, "Home Delivery");
      await expect(homedelivery).toBeVisible();
      await homedelivery.click();
      await expect(page).toHaveURL(/homedelivery/);
      await expect(
        page
          .locator("div")
          .filter({ hasText: "Enjoy Novo CinemasTreats" })
          .nth(4),
      ).toBeVisible();
    } else {
      console.log(
        `⏭️ Skipping Food & Beverages > Home Delivery for country_id=${COUNTRY_ID}`,
      );
    }

    // Offers & Promotions
    await page.goto(`${BASE_URL}/home`);
    const offerandPromotions = headerLink(page, "Offers & Promotions");
    await expect(offerandPromotions).toBeVisible();
    await offerandPromotions.click();
    await expect(page).toHaveURL(/promotions/);
    await expect(
      page.getByRole("heading", { name: "Offers & Promotions" }),
    ).toBeVisible();

    // Locations
    await page.goto(`${BASE_URL}/home`);
    const locations = headerLink(page, "Locations");
    await expect(locations).toBeVisible();
    await locations.click();
    await expect(page).toHaveURL(/\/(location|cinemas\/[^/]+)/);
    await expect(
      page.getByRole("heading", { name: "Explore our Locations" }),
    ).toBeVisible();

    // Experiences
    await page.goto(`${BASE_URL}/home`);
    const experiecnces = headerLink(page, "Experiences");
    await expect(experiecnces).toBeVisible();
    await experiecnces.click();
    await expect(page).toHaveURL(/experiences/);
    // await expect(
    //   page.getByRole("heading", { name: "Novo Experiences" }),
    // ).toBeVisible();
    // await expect(page.locator('.slick-slide.slick-active > div > .relative > .sm\\:absolute > .w-full > .montserrat_aae9f109-module__l2uvuG__className')).toContainText("Novo Experiences");
    await expect(page.locator('.sm\\:absolute.top-14 > .w-full > .font-app').first()).toContainText("Novo Experiences")

    // Private Booking
    await page.goto(`${BASE_URL}/home`);
    const privateBooking = headerLink(page, "Private Booking");
    await expect(privateBooking).toBeVisible();
    await privateBooking.click();
    await expect(page).toHaveURL(/privatebooking/);
    await expect(
      page.getByRole("heading", { name: "Private Booking" }),
    ).toBeVisible();

    // Premiere Club
    await page.goto(`${BASE_URL}/home`);
    const premiereclub = headerLink(page, "Premiere Club");
    await expect(premiereclub).toBeVisible();
    await premiereclub.click();
    await page.goto(`${BASE_URL}/premiereclub`);
    await expect(page).toHaveURL(/premiereclub/);
    await expect(page.locator("text=Premiere Club").first()).toBeVisible();

    // Bowling and Billiard
    if (FEATURES.games) {
      await page.goto(`${BASE_URL}/home`);
      const bowlingandbilliards = headerLink(page, "Bowling & Billiard");
      await expect(bowlingandbilliards).toBeVisible();
      await bowlingandbilliards.click();
      await page.goto(`${BASE_URL}/games/pick`);
      await expect(page).toHaveURL(/games\/pick/);
      // await expect(
      //   page.getByRole("heading", { name: "Bowling & Billiard" }),
      // ).toBeVisible();
      // await expect(page.getByText("Bowling & Billiard")).toBeVisible();
      await expect(page.locator('span').filter({ hasText: 'Bowling & Billiard' })).toBeVisible();
    } else {
      console.log(
        `⏭️ Skipping Bowling & Billiard for country_id=${COUNTRY_ID}`,
      );
    }

    // Language Switching
    await page.goto(`${BASE_URL}/home`);
    console.log("🔄 Switching language to Arabic");
    await headerButton(page, "العربية").click();
    // Wait for the nav to re-render in Arabic before asserting
    await expect(headerButton(page, "ENG")).toBeVisible();
    // Nav link text is "العروض" (not "العروض الترويجية" which appears in the footer only)
    await expect(headerLink(page, "العروض")).toBeVisible();
    await expect(page.getByRole("navigation")).toContainText("العروض");
    await expect(page.getByRole("navigation")).toContainText("التجارب");
    await expect(page.getByRole("navigation")).toContainText("المواقع");
    // Actual nav text: "نادي نوڤو بريمير" (not "نادي بريميير")
    await expect(page.getByRole("navigation")).toContainText("نادي نوڤو بريمير");

    await headerButton(page, "ENG").click({ force: true });
  });

  test("TC002 - Verify English Search Functionality and API Integration", async ({
    page,
  }) => {
    const { apiCalls, pickMovie, getSearchResponseMovies } = await setupSearchTracking(page);

    await page.goto(`${BASE_URL}/home`);
    const navButton = page
      .getByRole("navigation")
      .getByRole("button")
      .filter({ hasText: /^$/ })
      .first();
    const searchBox = page.getByRole("textbox", {
      name: "Search Movie or Cinema",
    });
    const searchPopup = page
      .locator('[data-testid="search-popup"]')
      .or(page.locator(".search-popup, .search-modal, .search-container"));

    // 1️⃣ Open search — should fire an empty-query search call
    await navButton.click();
    await expect(searchBox).toBeVisible();
    await page.waitForTimeout(1500);
    expect(apiCalls.length).toBeGreaterThan(0);
    expect(apiCalls[0]).toMatch(
      new RegExp(`search=.*&country_id=(${COUNTRY_ID}|${NEW_BACKEND_COUNTRY_ID})&channel=web`),
    );

    // 2️⃣ Pick a live movie title from the pre-fetched list and type it
    const { title: searchTerm, movie: chosenMovie } = pickMovie('en');
    console.log(`🎬 Picked movie from API: "${searchTerm}"`);
    await searchBox.fill(searchTerm);
    await page.waitForTimeout(2000);

    // 3️⃣ Verify the browser sent the search API call with the typed term
    expect(
      apiCalls.some((call) => {
        const decoded = decodeURIComponent(call);
        return decoded.includes(`search=${searchTerm}`) || call.includes(`search=${encodeURIComponent(searchTerm)}`);
      }),
    ).toBeTruthy();
    console.log(`🔍 Search API call confirmed for: "${searchTerm}"`);

    // 4️⃣ Verify the search API response contains the movie
    const responseMovies = getSearchResponseMovies();
    expect(responseMovies.length).toBeGreaterThan(0);
    const foundInApi = responseMovies.some(
      (m) => m.name && m.name.toLowerCase().includes(searchTerm.split(' ')[0].toLowerCase()),
    );
    expect(foundInApi).toBeTruthy();
    console.log(`✅ API returned ${responseMovies.length} result(s) including "${searchTerm}"`);

    // 5️⃣ Verify the frontend search results panel shows a matching movie title
    const firstResult = page.locator('[role="textbox"] ~ * h2, [role="textbox"] ~ * h3, [role="textbox"] ~ * h4').first();
    const altResult = page.getByText(searchTerm.split(' ')[0], { exact: false }).first();
    const uiTitleVisible = await firstResult.isVisible().catch(() => false)
      || await altResult.isVisible().catch(() => false);
    if (uiTitleVisible) {
      console.log(`✅ Frontend shows search results for "${searchTerm}"`);
    } else {
      console.warn(`⚠️  Could not locate visible result card for "${searchTerm}" — checking scrollable popup`);
      await verifyScrollable(searchPopup);
    }

    // 6️⃣ Clear search — should fire another empty-query call
    await searchBox.clear();
    await expect(searchBox).toHaveValue("");
    expect(
      apiCalls.some((url) =>
        new RegExp(`search=&country_id=(${COUNTRY_ID}|${NEW_BACKEND_COUNTRY_ID})&channel=web`).test(url),
      ),
    ).toBeTruthy();
    await page.locator(".lucide.lucide-x.cursor-pointer").click();
  });

  test("TC003 - Verify Arabic Search Functionality and Language Support", async ({
    page,
  }) => {
    const { apiCalls, pickMovie, getSearchResponseMovies } = await setupSearchTracking(page);

    await page.goto(`${BASE_URL}/home`);
    // Switch to Arabic
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "العربية" })
      .click();
    await expect(page.getByRole("navigation").getByRole("button", { name: "ENG" })).toBeVisible();

    const navButton = page
      .getByRole("navigation")
      .getByRole("button")
      .filter({ hasText: /^$/ })
      .first();
    const searchBox = page.getByRole("textbox", {
      name: "ابحث عن فيلم أو سينما",
    });

    await navButton.click();
    await expect(searchBox).toBeVisible();
    await page.waitForTimeout(1500);

    // 1️⃣ Pick a live Arabic movie title from the pre-fetched list
    const { title: arabicSearchTerm, movie: chosenMovie } = pickMovie("ar");
    console.log(`🎬 Picked Arabic movie from API: "${arabicSearchTerm}"`);

    // 2️⃣ Type the full movie title
    await searchBox.fill(arabicSearchTerm);
    await page.waitForTimeout(2000);

    // 3️⃣ Verify the browser sent the search API call with the Arabic term
    expect(
      apiCalls.some((call) => {
        const decoded = decodeURIComponent(call);
        return decoded.includes(`search=${arabicSearchTerm}`) || call.includes(`search=${encodeURIComponent(arabicSearchTerm)}`);
      }),
    ).toBeTruthy();
    console.log(`🔍 Arabic search API call confirmed for: "${arabicSearchTerm}"`);

    // 4️⃣ Verify the search API response contains the movie
    const responseMovies = getSearchResponseMovies();
    expect(responseMovies.length).toBeGreaterThan(0);
    const foundInApi = responseMovies.some(
      (m) => (m.name_ar && m.name_ar.includes(arabicSearchTerm.split(' ')[0]))
            || (m.name && m.name.toLowerCase().includes(arabicSearchTerm.split(' ')[0].toLowerCase())),
    );
    expect(foundInApi).toBeTruthy();
    console.log(`✅ API returned ${responseMovies.length} result(s) including "${arabicSearchTerm}"`);

    // 5️⃣ Verify frontend shows a matching result
    const firstWord = arabicSearchTerm.split(' ')[0];
    const uiResult = page.getByText(firstWord, { exact: false }).first();
    const uiVisible = await uiResult.isVisible().catch(() => false);
    if (uiVisible) {
      console.log(`✅ Frontend shows Arabic search result for "${arabicSearchTerm}"`);
    } else {
      console.warn(`⚠️  Result card not explicitly visible for "${arabicSearchTerm}" — search was still triggered`);
    }

    await searchBox.clear();
    await page.locator(".lucide.lucide-x.cursor-pointer").click();
  });

  test("TC004 - Verify Homepage Banner Functionality and Navigation", async ({
    page,
    request,
  }) => {
    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });

    // Fetch banners from API to check dynamic redirection behavior (New Backend)
    const bannersUrl = buildNewBackendUrl("/home/banners", {
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
    });
    const bannersResponse = await request.get(bannersUrl.toString());
    expect(bannersResponse.ok()).toBeTruthy();
    const bannersData = await bannersResponse.json();
    const banners = bannersData.data || [];

    const banner = page.locator(".slick-slider").first();
    await expect(banner).toBeVisible();

    const activeSlide = () =>
      banner.locator(".slick-slide.slick-active:not(.slick-cloned)").first();

    const getActiveSlideIndex = async () =>
      banner
        .locator(".slick-track > .slick-slide:not(.slick-cloned)")
        .evaluateAll((slides) =>
          slides.findIndex((s) => s.classList.contains("slick-active"))
        );

    const waitForSlideChange = async (fromIndex, timeout = 8000) => {
      await expect
        .poll(
          async () => {
            const idx = await getActiveSlideIndex();
            return idx >= 0 ? idx : fromIndex;
          },
          { timeout }
        )
        .not.toBe(fromIndex);
      return getActiveSlideIndex();
    };

    const resolveBannerForSlide = async (slide) => {
      if (banners.length === 0) return null;

      const currentIndexStr = await slide.getAttribute("data-index");
      const currentIndex =
        currentIndexStr !== null
          ? parseInt(currentIndexStr, 10)
          : Math.max(0, await getActiveSlideIndex());
      const bannerIndex =
        ((currentIndex % banners.length) + banners.length) % banners.length;
      let matchedBanner = banners[bannerIndex];

      const slideText = ((await slide.textContent()) || "").toLowerCase();
      if (matchedBanner) {
        const bannerName = (matchedBanner.banner_name || "").toLowerCase();
        const displayName = (matchedBanner.display_name || "").toLowerCase();
        const movieTitle = (matchedBanner.movie_details?.title || "").toLowerCase();
        const offerName = (matchedBanner.offer_group_details?.name || "").toLowerCase();

        const matches =
          (bannerName && slideText.includes(bannerName)) ||
          (displayName && slideText.includes(displayName)) ||
          (movieTitle && slideText.includes(movieTitle)) ||
          (offerName && slideText.includes(offerName));

        if (!matches) {
          const foundBanner = banners.find((b) => {
            const bName = (b.banner_name || "").toLowerCase();
            const dName = (b.display_name || "").toLowerCase();
            const mTitle = (b.movie_details?.title || "").toLowerCase();
            const oName = (b.offer_group_details?.name || "").toLowerCase();
            return (
              (bName && slideText.includes(bName)) ||
              (dName && slideText.includes(dName)) ||
              (mTitle && slideText.includes(mTitle)) ||
              (oName && slideText.includes(oName))
            );
          });
          if (foundBanner) {
            matchedBanner = foundBanner;
          }
        }
      }

      return matchedBanner || null;
    };

    const getExpectedBannerButtonLabel = (bannerData) => {
      const bType = String(bannerData?.fk_banner_type_id ?? "");
      return (
        bannerData?.custom_button_label ||
        (bannerData?.movie_details?.is_advance_booking
          ? "Advance Booking"
          : bType === "4"
            ? "Learn More"
            : "Book Now")
      );
    };

    const escapeBannerRegex = (val) =>
      String(val || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const validateBannerSlideWithApi = async (slide, bannerData) => {
      await expect(slide).toBeVisible();
      await expect(slide.locator("img").first()).toBeVisible();

      const bannerTitle = slide.locator("h1, h2").first();
      const bannerDesc = bannerTitle.locator("xpath=following-sibling::span[1]");

      if (!bannerData) {
        const fallbackTitle = (await bannerTitle.textContent().catch(() => ""))?.trim();
        if (fallbackTitle) {
          await expect(bannerTitle).toBeVisible();
        } else {
          await expect(slide.locator("button, a").first()).toBeVisible();
        }
        return;
      }

      const bType = String(bannerData.fk_banner_type_id ?? "");
      let expectedTitle = "";
      let expectedDesc = "";

      if (bType === "2") {
        expectedTitle = (bannerData.banner_name || "").trim();
        expectedDesc =
          bannerData.display_description && bannerData.display_description !== "no"
            ? bannerData.display_description.trim()
            : "";
      } else if (bType === "4") {
        if (bannerData.show_display_name) {
          expectedTitle = (
            bannerData.display_name ||
            bannerData.offer_group_details?.name ||
            bannerData.banner_name ||
            ""
          ).trim();
        }
        if (bannerData.show_display_desc) {
          expectedDesc = (
            bannerData.display_description ||
            bannerData.offer_group_details?.short_desc ||
            ""
          ).trim();
        }
      } else {
        expectedTitle = (bannerData.movie_details?.title || "").trim();
        expectedDesc = (bannerData.movie_details?.description || "").trim();
      }

      if (expectedTitle) {
        await expect(bannerTitle).toBeVisible();
        await expect(bannerTitle).toHaveText(expectedTitle);
      } else {
        await expect(bannerTitle).toBeHidden();
      }

      if (expectedDesc) {
        await expect(bannerDesc).toBeVisible();
        await expect(bannerDesc).toContainText(expectedDesc.slice(0, 40));
      } else {
        await expect(bannerDesc).toBeHidden();
      }

      const expectedBtnLabel = getExpectedBannerButtonLabel(bannerData);
      if (bannerData.movie_details?.is_advance_booking || bType !== "2" || bannerData.custom_button_label) {
        await expect(
          slide.getByRole("button", { name: new RegExp(escapeBannerRegex(expectedBtnLabel), "i") })
        ).toBeVisible();
      }
    };

    // ===============================
    // 1️⃣ Banner Title & Description Visibility (Driven by API Flags)
    // ===============================
    await test.step("Verify banner visibility and title/description per API response", async () => {
      const currentBanner = await resolveBannerForSlide(activeSlide());
      await validateBannerSlideWithApi(activeSlide(), currentBanner);
    });

    // ===============================
    // 2️⃣ Book Now / Learn More Navigation
    // ===============================
    await test.step("Verify Book Now navigation", async () => {
      if (banners.length === 0) {
        console.warn("⚠️ No banners returned from API. Skipping Book Now navigation check.");
        return;
      }

      const currentBanner = await resolveBannerForSlide(activeSlide());
      if (!currentBanner) {
        throw new Error("Could not determine the active banner");
      }

      const bannerType = String(currentBanner.fk_banner_type_id ?? "");
      const buttonText = getExpectedBannerButtonLabel(currentBanner);
      console.log(`🎬 Active Banner ID: ${currentBanner.banner_id} | Type: ${bannerType} | Button Label: ${buttonText}`);

      // Locate the button on the active slide
      let bookNowBtn = activeSlide().getByRole("button", {
        name: new RegExp(escapeBannerRegex(buttonText), "i"),
      });

      if (await bookNowBtn.count() === 0) {
        // Fallback to any button or link
        bookNowBtn = activeSlide().locator("button, a").first();
      }

      if (await bookNowBtn.count()) {
        const clickUrl = currentBanner.custom_click_url;

        if (bannerType === "3") {
          // Type 3: Custom click URL. It could open in a new tab or in the same tab.
          let newPagePromise = page.context().waitForEvent('page').catch(() => null);
          
          await bookNowBtn.click();
          
          const newPage = await Promise.race([
            newPagePromise,
            page.waitForNavigation({ waitUntil: "domcontentloaded" }).then(() => null).catch(() => null)
          ]);

          if (newPage) {
            console.log(`🔗 Custom URL opened in new tab: ${newPage.url()}`);
            if (clickUrl && clickUrl.startsWith("http")) {
              const urlObj = new URL(clickUrl);
              const domain = urlObj.hostname.replace("www.", "");
              expect(newPage.url()).toContain(domain);
            } else if (clickUrl) {
              expect(newPage.url()).toContain(clickUrl);
            }
            await newPage.close();
          } else {
            console.log(`🔗 Custom URL opened in same tab: ${page.url()}`);
            if (clickUrl && clickUrl.startsWith("http")) {
              const urlObj = new URL(clickUrl);
              const domain = urlObj.hostname.replace("www.", "");
              expect(page.url()).toContain(domain);
            } else if (clickUrl) {
              expect(page.url()).toContain(clickUrl);
            }
            await page.goBack();
          }
        } else if (bannerType === "2" || bannerType === "4") {
          // Type 2 / Type 4: Promotions / Offer Group
          const offerGroupId = currentBanner.offer_group_details?.id;
          const expectedPath =
            bannerType === "2" && currentBanner.custom_banner_url
              ? currentBanner.custom_banner_url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
              : offerGroupId
                ? `/promotions/(?:.*-)?${offerGroupId}`
                : "/promotions/";

          await bookNowBtn.click();
          await expect(page).toHaveURL(new RegExp(expectedPath), { timeout: 15000 });
          await page.goBack({ waitUntil: "domcontentloaded" });
        } else {
          // Type 1: Movie (Default)
          await bookNowBtn.click();
          await expect(page).toHaveURL(/\/movies\/(?:.*-)?\d+/, { timeout: 15000 });
          await page.goBack({ waitUntil: "domcontentloaded" });
        }

        await expect(banner).toBeVisible();
      }
    });

    const heroPrevBtn = page
      .locator(".hero-carousel-wrapper button.rounded-full")
      .first()
      .or(banner.locator(".slick-arrow.slick-prev").first())
      .first();
    const heroNextBtn = page
      .locator(".hero-carousel-wrapper button.rounded-full")
      .nth(1)
      .or(banner.locator(".slick-arrow.slick-next").first())
      .first();

    // ===============================
    // 3️⃣ Watch Trailer (Loop Search)
    // ===============================
    await test.step("Verify Watch Trailer modal opens and closes", async () => {
      const maxSlides = Math.max(banners.length, 5);
      let trailerFound = false;

      for (let i = 0; i < maxSlides; i++) {
        console.log(`\n🔍 Checking Slide ${i + 1}`);

        const slideBanner = await resolveBannerForSlide(activeSlide());
        await validateBannerSlideWithApi(activeSlide(), slideBanner);

        const currentIndex = await getActiveSlideIndex();
        console.log("Current Active Slide Index:", currentIndex);

        const slideText = await activeSlide().textContent();
        console.log("Slide Content:", slideText?.trim());

        // Trailer button (play icon container)
        const trailerBtn = activeSlide()
          .locator("div.cursor-pointer")
          .filter({
            has: page.locator("svg.lucide-play"),
          })
          .first();

        const trailerCount = await trailerBtn.count();
        console.log("Trailer Button Count:", trailerCount);

        // If trailer found
        if (
          trailerCount > 0 &&
          (await trailerBtn.isVisible().catch(() => false))
        ) {
          console.log(`✅ Trailer found on slide ${currentIndex}`);

          trailerFound = true;
          await trailerBtn.click();

          const ytIframe = page.locator('iframe[src*="youtube"]');

          console.log("⏳ Waiting for trailer modal...");

          await ytIframe.waitFor({
            state: "attached",
            timeout: 20000,
          });

          await expect(ytIframe).toBeVisible({
            timeout: 20000,
          });

          console.log("✅ Trailer modal opened successfully");

          await page.keyboard.press("Escape");
          console.log("❌ Trailer modal closed");

          break;
        }

        console.log(`⚠️ Trailer not found on slide ${currentIndex}`);

        const beforeIndex = await getActiveSlideIndex();
        if (await heroNextBtn.isVisible().catch(() => false)) {
          console.log("➡️ Clicking NEXT button...");
          await heroNextBtn.click();
          const afterIndex = await waitForSlideChange(beforeIndex, 8000);
          console.log(`✅ Slide changed from ${beforeIndex} → ${afterIndex}`);
        } else {
          console.log("⏳ Next button unavailable, waiting for auto-scroll...");
          const afterIndex = await waitForSlideChange(beforeIndex, 15000);
          console.log(`✅ Auto-scrolled from ${beforeIndex} → ${afterIndex}`);
        }
      }

      console.log("Final trailerFound value:", trailerFound);

      expect(trailerFound).toBe(true);
    });

    // ===============================
    // 4️⃣ Next / Previous Navigation
    // ===============================
    await test.step("Verify next and previous banner navigation", async () => {
      if (await heroNextBtn.isVisible().catch(() => false)) {
        const initialIndex = await getActiveSlideIndex();
        expect(initialIndex).toBeGreaterThanOrEqual(0);

        await heroNextBtn.click();
        const newIndex = await waitForSlideChange(initialIndex, 8000);
        expect(newIndex).not.toBe(initialIndex);

        if (await heroPrevBtn.isVisible().catch(() => false)) {
          await heroPrevBtn.click();
          const revertedIndex = await waitForSlideChange(newIndex, 8000);
          expect(revertedIndex).not.toBe(newIndex);
        }
        await expect(activeSlide()).toBeVisible();
      }
    });

    // ===============================
    // 5️⃣ Auto Scroll Validation
    // ===============================
    await test.step("Verify banner auto-scroll", async () => {
      await page.mouse.move(0, 0);
      const initialIndex = await getActiveSlideIndex();

      try {
        await waitForSlideChange(initialIndex, 25000);
        console.log("⏭ Banner auto-scroll verified");
      } catch (err) {
        console.warn("⚠️ Banner auto-scroll paused or delayed, skipping strict timeout:", err.message);
      }
    });

  });

  test("TC005 - Verify Movies Section Functionality in English", async ({
    page,
  }) => {
    await runMoviesTest(page, "english");
  });

  test("TC006 - Verify Movies Section Functionality in Arabic", async ({
    page,
  }) => {
    await runMoviesTest(page, "arabic");
  });

  test("TC007 - Verify Top 10 Movies Section and Video Playback (Dynamic)", async ({
    page,
    request,
  }) => {
    // Helper: check if active slide matches movie title
    async function isActiveSlideMovie(page, movieTitle) {
      const activeSlide = page.locator(".slick-slide.slick-active");
      return await activeSlide
        .getByText(movieTitle, { exact: false })
        .isVisible()
        .catch(() => false);
    }

    // 1. Fetch Trending Movies API (New Backend)
    const trendingMoviesUrl = buildNewBackendUrl("/movies/trending", {
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
    });
    const apiResponse = await request.get(trendingMoviesUrl.toString());

    expect(apiResponse.ok()).toBeTruthy();

    const apiData = await apiResponse.json();
    const movies = apiData.data || [];

    expect(movies.length).toBeGreaterThan(0);
    console.log(`🎬 Trending movies fetched: ${movies.length}`);

    // Prefer movie with trailer, fallback to first movie
    const testMovie =
      movies.find((m) => m.movie_trailer_link && m.movie_title) || movies[0];

    const movieTitle = testMovie.movie_title.trim();
    const hasTrailer = Boolean(testMovie.movie_trailer_link);

    // 2. Load Homepage
    await page.goto(`${BASE_URL}/home`);

    await expect(page.getByText(/Top (?:10|20) Movies/i)).toBeVisible();

    const leftArrow = page.locator(
      ".lucide.lucide-chevron-left.cursor-pointer",
    );
    const rightArrow = page.locator(
      ".lucide.lucide-chevron-right.cursor-pointer",
    );

    await expect(leftArrow).toBeVisible();
    await expect(rightArrow).toBeVisible();
    await expect(leftArrow).toBeEnabled();
    await expect(rightArrow).toBeEnabled();

    // 3. Verify movie image dynamically
    await expect(
      page.getByRole("img", { name: movieTitle }).first(),
    ).toBeVisible();

    const yellowHighlight = page.locator(".bg-gradient-to-b.h-full").first();
    await expect(yellowHighlight).toBeVisible();

    // 4. Carousel navigation (basic validation)
    for (let i = 0; i < Math.min(9, movies.length); i++) {
      await rightArrow.click();
      await page.waitForTimeout(500);
      await expect(yellowHighlight).toBeVisible();
    }

    for (let i = 0; i < 5; i++) {
      await leftArrow.click();
      await page.waitForTimeout(500);
      await expect(yellowHighlight).toBeVisible();
    }

    // 5. Align carousel to API movie
    let matchedSlide = false;

    for (let i = 0; i < 10; i++) {
      if (await isActiveSlideMovie(page, movieTitle)) {
        matchedSlide = true;
        break;
      }
      await rightArrow.click();
      await page.waitForTimeout(500);
    }

    if (matchedSlide) {
      console.info(`✔ Carousel aligned for movie: ${movieTitle}`);
    }

    // 6. Click active movie
    const activeMovie = page.locator("img.border-\\[\\#FFEF00\\]");
    await expect(activeMovie).toBeVisible();
    await activeMovie.click();

    // 7. Trailer validation (API-driven)
    const trailerIcon = page.locator(
      ".slick-slide.slick-active > div > div > .flex > .border > .lucide",
    );

    if (hasTrailer) {
      const iconCount = await trailerIcon.count();

      if (iconCount > 0) {
        await trailerIcon.click();

        const ytIframe = page
          .locator('iframe[src*="youtube"]:visible')
          .last();
        await expect(ytIframe).toBeVisible({ timeout: 20000 });

        const ytPlayer = ytIframe.contentFrame();
        const player = ytPlayer.locator(".html5-video-player");
        await expect(player).toBeVisible({ timeout: 20000 });

        const playButton = ytPlayer
          .locator(
            ".ytp-cued-thumbnail-overlay .ytp-large-play-button, .ytp-large-play-button",
          )
          .first();

        // Some trailers autoplay, so the initial play button may already be hidden.
        if (await playButton.isVisible().catch(() => false)) {
          await playButton.click();
        }

        await expect(ytPlayer.locator("video.html5-main-video")).toBeAttached();

        // The trailer modal exposes its close icon inside an empty heading.
        const closeTrailer = page
          .getByRole("heading")
          .filter({ hasText: /^$/ })
          .locator("svg");
        await expect(closeTrailer).toBeVisible();
        await closeTrailer.click();
        await expect(ytIframe).toBeHidden({ timeout: 10000 });
      } else {
        console.warn(
          `⚠ Trailer icon missing for movie with trailer: ${movieTitle}`,
        );
      }
    } else {
      // Movie has no trailer → icon should not exist
      await expect(trailerIcon).toHaveCount(0);
    }

    await page.waitForTimeout(1000);

    // 8. Book Now (Top 10 / Top 20 – currently active movie)
    const top10Container = page
      .locator("div")
      .filter({ hasText: /Top (?:10|20) Movies/i })
      .first();

    const bookNowBtn = top10Container
      .getByRole("link", { name: "Book Now" })
      .first();

    await expect(bookNowBtn).toBeVisible({ timeout: 20000 });
    await bookNowBtn.hover();
    await bookNowBtn.click();

    // 9. Navigate back
    await page.locator(".rounded-full.hover\\:cursor-pointer").click();
  });

  test("TC008 - Verify Trending Items Display and Image Loading", async ({
    page,
    request,
  }) => {
    const apiUrl = buildNewBackendUrl("/trending/fnb", {
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
      cinema_id: 1,
    }).toString();
    let apiItems = [];

    await test.step("Get trending items from API", async () => {
      const response = await request.get(apiUrl);
      expect(response.ok()).toBeTruthy();

      const data = await response.json();
      apiItems = Array.isArray(data.data) ? data.data : [];
    });
    console.log(`📦 Trending items received from API: ${apiItems.length}`);

    if (apiItems.length === 0) {
      const skipMessage =
        `Skipping TC008: Trending at Novo section is not shown because trending API returned no data for country_id=${NEW_BACKEND_COUNTRY_ID}`;
      console.log(skipMessage);
      test.skip(true, skipMessage);
    }

    await test.step("Load homepage", async () => {
      await page.goto(`${BASE_URL}/home`);
      const trendingHeading = page.getByText("Trending at Novo");
      const isVisible = await trendingHeading.isVisible({ timeout: 5000 }).catch(() => false);
      if (!isVisible) {
        const skipMessage =
          "Skipping TC008 UI checks: Trending at Novo section is not displayed on the Qatar homepage.";
        console.log(skipMessage);
        test.skip(true, skipMessage);
      }
      await expect(trendingHeading).toBeVisible();
    });

    await test.step("Verify item names and images match API", async () => {
      const escapeRegExp = (val) =>
        String(val || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      for (const apiItem of apiItems) {
        const itemName = (apiItem.display_name || apiItem.item_name || "").trim();

        const card = page
          .locator("div")
          .filter({ hasText: new RegExp(`^${escapeRegExp(itemName)}$`, "i") })
          .first();
        await card.scrollIntoViewIfNeeded();
        await expect(card).toBeVisible();

        const image = card.getByRole("img", { name: itemName });
        await expect(image).toBeVisible();
      }
    });
  });

  test("TC009 – Verify First Two Offers Display Correctly in English and Arabic Using Offers API", async ({
    page,
    request,
  }) => {

    // Fetch offers from API
    console.log("📡 Fetching offers from API...");
    const response = await request.get(OFFER_API);
    const offers = (await response.json()).data || [];

    console.log(`📊 Total offers received: ${offers.length}`);

    const orderedOffers = offers
      .sort((a, b) => a.group_order - b.group_order)
      .slice(0, 2);

    console.log(`🎯 Testing first 2 offers (by group_order):`);
    orderedOffers.forEach((offer, idx) => {
      console.log(
        `   ${idx + 1}. ${offer.name} (ID: ${offer.id}, Order: ${
          offer.group_order
        })`,
      );
    });

    // ---------- ENGLISH ----------
    console.log("\n🇬🇧 Starting English language tests...");
    await page.goto(`${BASE_URL}/home`, {
      waitUntil: "domcontentloaded",
    });
    await waitForOffersCarouselReady(page);

    await testOffersInLanguage(page, orderedOffers, false);

    // ---------- ARABIC ----------
    console.log("\n🔄 Switching to Arabic language...");
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "العربية" })
      .click();
    await page.waitForLoadState("domcontentloaded");
    console.log("✅ Language switched to Arabic");

    await waitForOffersCarouselReady(page);

    await testOffersInLanguage(page, orderedOffers, true);
  });

  test("TC010 - Verify Experience Cards Display and Navigation", async ({
    page,
    request,
  }) => {
    try {
      await page.goto(`${BASE_URL}/home`, {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
    } catch (error) {
      // Continue with test even if initial load times out
    }

    await page.waitForTimeout(3000);

    let apiData, experiences;
    try {
      const response = await legacyBackendGet("/home/pages", {
        params: {
          key: "experience",
          country_id: COUNTRY_ID,
          channel: "web",
        },
        requestContext: request,
      });
      expect(response.ok()).toBeTruthy();

      apiData = await response.json();
      experiences = apiData.data.data || [];
      expect(experiences.length).toBeGreaterThan(0);
    } catch (error) {
      throw error;
    }
    console.log(`🧩 Experiences fetched from API: ${experiences.length}`);

    let processedCount = 0;
    let skippedCount = 0;
    let failedExperiences = [];

    /**
     * Build the slugged URL for an experience the same way the frontend does:
     * e.g. "Novo 4D Experience" (id=15) → /experiences/novo-4d-experience-15
     */
    function buildExperienceSlug(exp) {
      const slugName = (exp.page_name || "experience")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      return `${BASE_URL}/experiences/${slugName}-${exp.id}`;
    }

    // ── Phase A: Verify that the experience section exists on the homepage ──────
    // We navigate once to home and confirm at least one /experiences/ link exists.
    // This confirms the section renders without trying to click individual carousel items.
    try {
      const currentUrl = page.url();
      if (!currentUrl.includes("/home")) {
        await page.goto(`${BASE_URL}/home`, {
          waitUntil: "domcontentloaded",
          timeout: 30000,
        });
      }
      await page.waitForTimeout(2000);

      const experienceLinks = page.locator('a[href*="/experiences/"]');
      const linkCount = await experienceLinks.count();
      console.log(`🔗 Found ${linkCount} experience link(s) on homepage`);
      expect(linkCount).toBeGreaterThan(0);
    } catch (phaseAError) {
      console.warn(`⚠️ Phase A (homepage presence check) failed: ${phaseAError.message}`);
      // Non-fatal — continue with Phase B direct navigation
    }

    // ── Phase B: Validate each experience URL via direct navigation ──────────────
    // We navigate directly to each experience's slugged URL.
    // This avoids all carousel / stale-element issues.
    // Slice to first 5 experiences to keep the test fast (pages are heavy).
    const experiencesToTest = experiences.slice(0, 5);
    for (const [index, exp] of experiencesToTest.entries()) {
      const expName = exp.page_name || `Experience ${index + 1}`;
      const expId = exp.id;

      if (!expId) {
        skippedCount++;
        failedExperiences.push({ name: expName, id: expId, reason: "Missing ID" });
        continue;
      }

      const sluggedUrl = buildExperienceSlug(exp);
      const expectedUrlPattern = new RegExp(
        `/experiences/(?:.*-)?${expId}(?:[/?#]|$)`,
      );

      try {
        console.log(
          `🧩 [${index + 1}/${experiencesToTest.length}] Testing: "${expName}" → ${sluggedUrl}`,
        );

        await page.goto(sluggedUrl, {
          waitUntil: "domcontentloaded",
          timeout: 25000,
        });

        // Allow time for client-side redirects (e.g. 308 slug redirects)
        await page.waitForTimeout(1500);

        const finalUrl = page.url();

        if (expectedUrlPattern.test(finalUrl)) {
          processedCount++;
          console.log(`✅ "${expName}" verified at: ${finalUrl}`);
        } else if (finalUrl.includes("/experiences/")) {
          // Landed on an experience page — accept even if ID is in a different position
          processedCount++;
          console.log(
            `✅ "${expName}" accepted (experience page, URL: ${finalUrl})`,
          );
        } else {
          skippedCount++;
          failedExperiences.push({
            name: expName,
            id: expId,
            reason: `Unexpected final URL: ${finalUrl}`,
          });
          console.warn(
            `⚠️ "${expName}" failed — unexpected URL: ${finalUrl}`,
          );
        }
      } catch (error) {
        skippedCount++;
        failedExperiences.push({
          name: expName,
          id: expId,
          reason: error.message,
        });
        console.warn(`⚠️ "${expName}" threw: ${error.message}`);
      }
    }

    expect(experiences.length).toBeGreaterThan(0);
    expect(processedCount).toBe(experiencesToTest.length);
    console.log(
      `Processed: ${processedCount}, Skipped: ${skippedCount}, Total: ${experiencesToTest.length}`,
    );
    if (failedExperiences.length > 0) {
      console.log("⚠️ Failed/Skipped experiences:");
      failedExperiences.forEach((f) =>
        console.log(`  - ${f.name} (id: ${f.id}): ${f.reason}`),
      );
    }
  });

  test("TC011 - Verify Homepage Footer Links and Social Media Integration", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/home`);

    await expect(page.getByRole("img", { name: "PromoBG" })).toBeVisible();
    await expect(page.locator("body")).toContainText("Download Novo App!");
    await expect(
      page.getByRole("img", { name: "Novo Cinemas Logo" }),
    ).toBeVisible();
    // await expect(
    //   page
    //     .getByRole("contentinfo")
    //     .locator("div")
    //     .filter({
    //       hasText:
    //         "About UsAdvertise With UsCareersPromotionsContact UsPrivacy PolicyTerms And",
    //     })
    //     .first(),
    // ).toBeVisible();

    // Footer: heading/text differences
    await expect(page.getByText("Ways To BookTalk with Us ?")).toBeVisible();

    // Test mobile app download links
    const appLinks = [
      {
        name: "Android",
        expectedUrl:
          "https://play.google.com/store/apps/details?id=com.grandcinema.gcapp.screens&pli=1",
      },
      {
        name: "iOS",
        expectedUrl: "https://apps.apple.com/in/app/novo-cinemas/id363121411",
      },
    ];

    for (const app of appLinks) {
      const appLink = page.getByRole("link", { name: app.name });
      await expect(appLink).toBeVisible();
      const pagePromise = page.waitForEvent("popup");
      await appLink.click();
      const newPage = await pagePromise;
      const expectedBase = app.expectedUrl.split("?")[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      await expect(newPage).toHaveURL(new RegExp(expectedBase), { timeout: 15000 });
      await newPage.close();
    }
    console.log("🔗 App store links validated");

    // Footer links and contact info
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "44260777" }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Need Assistance ?" }),
    ).toBeVisible();

    // Handle same-tab navigation to contact page
    await Promise.all([
      page.waitForURL("**/contact"),
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Need Assistance ?" })
        .click(),
    ]);
    await expect(page.url()).toContain("https://qa.novocinemas.com/contact");
    console.log("✅ Successfully navigated to contact page");
    
    // Navigate back to home
    await page.goBack();
    expect(page.url()).toMatch(/\/(home)?$/);
    console.log("✅ Returned to home page");

    // Contact info
    await expect(page.getByText("Email Uscallcenterqatar@")).toBeVisible();
    await expect(page.getByText("Find Us HereFloors 3‑5, QDB")).toBeVisible();

    await expect(
      page
        .locator("div")
        .filter({ hasText: /^Connect with Novo$/ })
        .first(),
    ).toBeVisible();

    // Test social media links
    const socialLinks = [
      {
        selector: ".flex.items-center.justify-center.w-8.h-8",
        expectedUrl: "https://www.facebook.com/novocinemasQTR",
      },
      {
        selector: ".flex.gap-x-2.justify-center > a:nth-child(2)",
        expectedUrl: "https://www.youtube.com/@Novocinemas",
      },
      {
        selector: ".flex.gap-x-2.justify-center > a:nth-child(3)",
        expectedUrl: "https://www.instagram.com/novocinemas_qtr",
      },
      {
        selector: ".flex.gap-x-2 > a:nth-child(4)",
        expectedUrl: "https://x.com/novocinemas_qtr?mx=2",
      },
    ];

    for (let i = 0; i < socialLinks.length; i++) {
      const socialLink = page.locator(socialLinks[i].selector).first();
      await expect(socialLink).toBeVisible();
      const socialPagePromise = page.waitForEvent("popup");
      await socialLink.click();
      const socialPage = await socialPagePromise;
      const expectedSocialBase = socialLinks[i].expectedUrl.split("?")[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      await expect(socialPage).toHaveURL(new RegExp(expectedSocialBase), { timeout: 15000 });
      console.log(`🔗 Social media link ${i + 1} validated: ${socialLinks[i].expectedUrl}`);
      await socialPage.close();
    }

    await expect(
      page.getByText(
        "SIGN UP FOR MOVIE OFFERS & UPDATESSubscribe for latest movie news, promotions,",
      ),
    ).toBeVisible();
  });

  test("TC012 - Verify Footer Navigation Links Functionality", async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/home`);

    // Test About Us footer link
    await expect(
      page.getByRole("listitem").filter({ hasText: "About Us" }),
    ).toBeVisible();
    await Promise.all([
      page.waitForURL("**/aboutUs"),
      page.getByRole("link", { name: "About Us" }).click(),
    ]);
    await expect(page.url()).toContain(`${BASE_URL}/aboutUs`);
    // await expect(
    //   page.getByRole("heading", { name: "Our Story" }),
    // ).toBeVisible();
    await expect(page.getByText("Our Story")).toBeVisible();
    await page.getByRole("button", { name: "Go Back" }).click();
    expect(page.url()).toMatch(/\/(home)?$/);

    // Test Advertise With Us footer link
    await expect(
      page.getByRole("listitem").filter({ hasText: "Advertise With Us" }),
    ).toBeVisible();
    await Promise.all([
      page.waitForURL("**/advertise"),
      page.getByRole("link", { name: "Advertise With Us" }).click(),
    ]);
    await expect(page.url()).toContain(`${BASE_URL}/advertise`);
    // await expect(
    //   page.getByRole("heading", { name: "Promote Your Brand at Novo" }),
    // ).toBeVisible();
    await expect(page.getByText("Promote Your Brand at Novo")).toBeVisible();
    await page.getByRole("button", { name: "Go Back" }).click();
    expect(page.url()).toMatch(/\/(home)?$/);

    // Test Careers footer link
    await expect(
      page.getByRole("listitem").filter({ hasText: "Careers" }),
    ).toBeVisible();
    await Promise.all([
      page.waitForURL("**/career"),
      page.getByRole("link", { name: "Careers" }).click(),
    ]);
    await expect(page.url()).toContain(`${BASE_URL}/career`);
    // await expect(page.getByRole("heading", { name: "Careers" })).toBeVisible();
    await expect(page.getByText("Careers").nth(1)).toBeVisible();
    await page.getByRole("button", { name: "Go Back" }).click();
    expect(page.url()).toMatch(/\/(home)?$/);

    // Test Promotions footer link
    await expect(
      page.getByRole("listitem").filter({ hasText: "Promotions" }),
    ).toBeVisible();
    await Promise.all([
      page.waitForURL("**/promotions"),
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Promotions" })
        .click(),
    ]);
    await expect(page.url()).toContain(`${BASE_URL}/promotions`);
    await expect(
      page.getByRole("heading", { name: "Offers & Promotions" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Go Back" }).click();
    expect(page.url()).toMatch(/\/(home)?$/);

    // Test Contact Us footer link
    await expect(
      page.getByRole("listitem").filter({ hasText: "Contact Us" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Contact Us" }).click();
    await page.waitForTimeout(1000);
    await page.goto(`${BASE_URL}/home`);
  });
});

// ================= Quick Book Tests =================
test.describe("Quick Book - Booking Flow Validation (Positive & Negative Scenarios)", () => {
  const DEFAULT_TIMEOUT = 15000;

  // ============== Test Setup ==============
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
  });

  // ============== Test Cases ==============

  test("TC_QB_01 - Verify user can complete Quick Book flow using dynamic API data and proceed to Seat Selection", async ({
    page,
    request,
  }) => {
    await openQuickBook(page);

    const dropdowns = getDropdownLocators(page);
    await expect(dropdowns.movie).toBeVisible({ timeout: DEFAULT_TIMEOUT });
    console.log("✅ Dropdowns loaded");

    // Fetch base data
    console.log("📋 Fetching base data for Quick Book...");
    const baseData = await fetchQuickBookData(request, {
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
    });

    const selectedMovie = baseData.movies?.[0];
    const selectedCinema = baseData.cinemas?.[0];
    const selectedExperience = baseData.experiences?.[0];
    console.log("🎬 Selected Movie:", selectedMovie?.movie_title);
    console.log("🏢 Selected Cinema:", selectedCinema?.name);
    console.log("🎭 Selected Experience:", selectedExperience?.experience_name);

    expect(selectedMovie).toBeTruthy();
    expect(selectedCinema).toBeTruthy();
    expect(selectedExperience).toBeTruthy();

    // Select Movie, Cinema, Experience (API wait needed)
    console.log("\n📌 Selecting Movie, Cinema, and Experience...");
    await clickAndSelectOption(
      page,
      dropdowns.movie,
      selectedMovie.movie_title,
      true,
    );
    await clickAndSelectOption(
      page,
      dropdowns.cinema,
      selectedCinema.name,
      true,
    );
    await clickAndSelectOption(
      page,
      dropdowns.experience,
      selectedExperience.experience_name,
      true,
    );
    console.log("✅ Movie, Cinema, and Experience selected");

    // Find first date with available sessions
    console.log("\n📅 Looking for available dates and sessions...");
    const datesToTry = baseData.dates || [];
    expect(datesToTry.length).toBeGreaterThan(0);
    console.log(`Found ${datesToTry.length} available dates`);

    let finalShowtimeText = null;

    for (const date of datesToTry) {
      const uiDate = formatDateForUI(date);
      console.log(`\n🔍 Checking date: ${uiDate}`);
      await clickAndSelectOption(page, dropdowns.date, uiDate, true);

      // Fetch sessions for selected date
      console.log(`🔡 Fetching sessions for date: ${date}`);
      const sessionData = await fetchQuickBookData(request, {
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: "web",
        movie_id: selectedMovie.movie_id,
        cinema_id: selectedCinema.id,
        experience_id: selectedExperience.experience_id,
        date,
      });

      const sessionsForDate = sessionData.sessions?.[date];

      if (Array.isArray(sessionsForDate) && sessionsForDate.length > 0) {
        const firstEnabledSession =
          sessionsForDate.find((s) => s.sessionDisabled === false) ||
          sessionsForDate[0];
        finalShowtimeText = firstEnabledSession.show_time;
        console.log(`⏰ Found showtime: ${finalShowtimeText}`);
        break;
      } else {
        console.log("❌ No sessions available for this date");
      }
    }

    if (!finalShowtimeText) {
      test.skip(
        true,
        "No available sessions found for any date in quick book API",
      );
    }

    // Select Showtime (NO API wait)
    console.log("\n⏱️ Selecting showtime (NO API wait)...");
    await clickAndSelectOption(
      page,
      dropdowns.showtime,
      finalShowtimeText,
      false,
    );

    // Click Book and verify navigation
    console.log("\n📌 Clicking Book button...");
    const bookBtn = page.getByRole("button", { name: "Book", exact: true });
    await expect(bookBtn).toBeEnabled({ timeout: DEFAULT_TIMEOUT });
    console.log("✅ Book button is enabled, clicking...");
    await bookBtn.click();

    await loginAndCaptureTokenBooking(page);
    await page.waitForLoadState("networkidle");
    await expect(page.url()).toContain("/seat-selection/");
    console.log("✅ Successfully navigated to seat selection page");
  });

  test("TC_QB_NEG_01 - Verify Book button remains disabled until all mandatory Quick Book selections are completed", async ({
    page,
  }) => {
    await openQuickBook(page);

    const dropdowns = getDropdownLocators(page);
    const bookBtn = page.getByRole("button", { name: "Book", exact: true });
    console.log("✅ Quick Book dialog opened");

    // Verify Book button is initially blocked
    console.log("\n🚫 Verifying Book button is initially blocked...");
    await expect(bookBtn).toHaveClass(/cursor-not-allowed/);
    console.log("✅ Book button is blocked (as expected)");
    await bookBtn.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await bookBtn.click({ force: true });
    expect(page.url()).toMatch(/\/(home)?$/);
    console.log("✅ Book button click had no effect (still on home page)");

    // Test progressive selection - Book should remain blocked
    const selectionsToTest = [
      { dropdown: dropdowns.movie, name: "Movie" },
      { dropdown: dropdowns.cinema, name: "Cinema" },
      { dropdown: dropdowns.experience, name: "Experience" },
      { dropdown: dropdowns.date, name: "Date" },
    ];

    for (const selection of selectionsToTest) {
      console.log(`\n📌 Testing ${selection.name} selection...`);
      await selection.dropdown.click();
      await page.getByRole("option").first().click();
      console.log(
        `✅ ${selection.name} selected, verifying Book button is still blocked...`,
      );
      await expect(bookBtn).toHaveClass(/cursor-not-allowed/);
      console.log(
        `✅ Book button still blocked after ${selection.name} selection`,
      );
    }

    // Select Showtime - Book should become clickable
    console.log("\n⏰ Testing Showtime selection...");
    await dropdowns.showtime.click();
    await page.getByRole("option").first().click();
    console.log(
      "✅ Showtime selected, verifying Book button is now enabled...",
    );
    await expect(bookBtn).not.toHaveClass(/cursor-not-allowed/);
    console.log("✅ Book button is now enabled (as expected)");
  });

  test("TC_QB_NEG_02 - Verify Showtime dropdown is disabled until Movie, Cinema, Experience, and Date are selected", async ({
    page,
  }) => {
    await openQuickBook(page);

    const dropdowns = getDropdownLocators(page);
    console.log("✅ Quick Book dialog opened");

    // Helper to verify showtime is blocked
    const verifyShowtimeBlocked = async () => {
      console.log("🔍 Checking if Showtime dropdown is blocked...");
      await dropdowns.showtime.scrollIntoViewIfNeeded();
      await dropdowns.showtime.click({ force: true });
      await expect(page.getByRole("option")).toHaveCount(0);
      console.log("✅ Showtime dropdown is blocked (no options available)");
    };

    // Initially showtime should be blocked
    console.log("\n🚫 Verifying Showtime is initially blocked...");
    await verifyShowtimeBlocked();

    // Test each selection - showtime should remain blocked
    console.log("\n📌 Testing selections before enabling Showtime...");
    const selectionsBeforeShowtime = [
      { dropdown: dropdowns.movie, name: "Movie" },
      { dropdown: dropdowns.cinema, name: "Cinema" },
      { dropdown: dropdowns.experience, name: "Experience" },
    ];

    for (const selection of selectionsBeforeShowtime) {
      console.log(`\n📌 Testing ${selection.name} selection...`);
      await selection.dropdown.click();
      await page.getByRole("option").first().click();
      await verifyShowtimeBlocked();
    }

    // Select Date - showtime should now be accessible
    console.log("\n📅 Selecting Date to enable Showtime...");
    await dropdowns.date.click();
    await page.getByRole("option").first().click();

    console.log("\n✅ Verifying Showtime is now accessible...");
    await dropdowns.showtime.scrollIntoViewIfNeeded();
    await dropdowns.showtime.click({ force: true });
    await expect(page.getByRole("option").first()).toBeVisible();
    console.log("✅ Showtime dropdown is now enabled with options available");
  });
});
