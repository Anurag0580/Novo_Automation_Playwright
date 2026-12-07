import { expect } from '@playwright/test';
import {
  BASE_URL,
  NEW_BACKEND_COUNTRY_ID,
  newBackendGet,
} from './envConfig.js';

// ==================== HELPER FUNCTIONS ====================

const getResponseStatus = (res) =>
  typeof res?.status === 'function' ? res.status() : res?.status;

const isResponseOk = (res) =>
  typeof res?.ok === 'function' ? res.ok() : Boolean(res?.ok);

/**
 * Fetch offers and pages data from the New Backend
 */
async function fetchOffersData(pageOrRequest = null) {
  const requestContext = pageOrRequest?.request || pageOrRequest || null;
  const reqOptions = requestContext && typeof requestContext.fetch === 'function'
    ? { requestContext }
    : {};

  const [pagesRes, offerGroupsRes] = await Promise.all([
    newBackendGet('/home/pages', {
      ...reqOptions,
      params: {
        key: '/offers',
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: 'web',
      },
    }),
    newBackendGet('/home/offer-groups', reqOptions),
  ]);

  expect(getResponseStatus(offerGroupsRes)).toBe(200);
  expect(isResponseOk(offerGroupsRes)).toBeTruthy();
  const offerGroups = await offerGroupsRes.json();
  expect(offerGroups?.success).toBe(true);
  expect(Array.isArray(offerGroups?.data)).toBe(true);

  let pages = { success: false, data: { data: [] } };
  if (isResponseOk(pagesRes)) {
    pages = await pagesRes.json();
  }

  return {
    pages,
    offerGroups,
  };
}

/**
 * Parse offers from backend data
 */
function parseOffers(backendData) {
  const rawData = backendData?.offerGroups?.data;
  const offersRaw = Array.isArray(rawData)
    ? rawData
    : rawData?.data || [];

  console.log(`📦 Found ${offersRaw.length} offers in API response`);

  return offersRaw.map((o) => ({
    title: o.name || o.title_en || o.title || 'Untitled',
    type: o.type || 'UNKNOWN',
    description: o.long_desc || o.short_desc || 'Unavailable',
    short_desc: o.short_desc || o.long_desc || 'No description available',
    id: o.id ?? o.offer_id ?? 'unknown-id',
    is_trending: Boolean(o.is_trending),
    is_top_ten: o.is_top_ten ?? null,
    group_order: o.group_order ?? null,
  }));
}

/**
 * Categorize offers by type and carousel flags
 */
function categorizeOffers(offers) {
  const normal = offers.filter(o => o.type === 'NORMAL');
  const bin = offers.filter(o => o.type === 'BIN');
  const collectible = offers.filter(o => o.type === 'COLLECTIBLE');
  const trending = offers.filter(o => o.is_trending);

  console.log(
    `✅ Categorized: ${offers.length} total, ${normal.length} NORMAL, ${bin.length} BIN, ${collectible.length} COLLECTIBLE, ${trending.length} TRENDING`
  );

  return {
    all: offers,
    normal,
    bin,
    collectible,
    trending,
  };
}

async function firstVisibleOfferTitle(page, title) {
  const matches = page.getByText(title, { exact: false });
  const count = await matches.count();

  for (let index = 0; index < count; index++) {
    const candidate = matches.nth(index);
    if (await candidate.isVisible().catch(() => false)) {
      return candidate;
    }
  }

  return null;
}

async function getOffersCarouselNextButton(page) {
  const selectors = [
    // Common slick/carousel next controls
    '.slick-next',
    'button[aria-label="Next"]',
    'button[aria-label="right"]',
    'button:has(svg[aria-hidden="true"]):has-text("Next")',

    // Some implementations render the button inside the active slide container
    '.slick-slide.slick-active button:nth-child(3)',
    '.slick-slide.slick-active > div > div > .w-full.flex > button:nth-child(3)',

    // Generic arrow button fallback (covers icon-only buttons)
    'button:has(svg):has-text("Next")',
    'button:has(svg):has([class*="arrow" i])'
  ];

  for (const selector of selectors) {
    const button = page.locator(selector).first();
    if (await button.isVisible().catch(() => false)) {
      return button;
    }
  }

  return null;
}



async function revealOfferInCarousel(page, title, maxMoves = 12) {
  await page.getByText('Popular Bank Offers').scrollIntoViewIfNeeded().catch(() => {});

  for (let move = 0; move <= maxMoves; move++) {
    const visibleTitle = await firstVisibleOfferTitle(page, title);
    if (visibleTitle) {
      return visibleTitle;
    }

    const nextButton = await getOffersCarouselNextButton(page);
    if (!nextButton || move === maxMoves) {
      break;
    }

    await nextButton.click();
    await page.waitForTimeout(300);
  }

  return page.getByText(title, { exact: false }).first();
}

/**
 * Navigate to Offers & Promotions page
 */
async function navigateToOffers(page) {
  await page.goto(`${BASE_URL}/home`, { waitUntil: 'domcontentloaded' });

  const backendData = await fetchOffersData(page);

  const pageName =
    backendData?.pages?.data?.data?.[0]?.page_name ||
    backendData?.pages?.data?.page_name ||
    'Offers & Promotions';

  // Next.js App Router loads /promotions via RSC / document navigation rather than client-side offer-groups XHR
  const [promotionsResponse] = await Promise.all([
    page
      .waitForResponse(
        resp =>
          resp.url().includes('/promotions') &&
          [200, 304].includes(resp.status()),
        { timeout: 15000 }
      )
      .catch(() => null),
    page.getByRole('link', { name: 'Offers & Promotions' }).click(),
  ]);

  await expect(page).toHaveURL(/\/promotions\/?$/);

  await expect(
    page.getByRole('heading', { name: pageName })
  ).toBeVisible({ timeout: 10000 });

  return promotionsResponse;
}


/**
 * Verify offers are visible in tab
 */
async function verifyOffersInTab(page, offers = [], ...excludeGroups) {
  const excludeOffers = excludeGroups
    .filter(group => Array.isArray(group))
    .flat()
    .filter(offer => offer?.title);
  console.log(`🔍 Verifying ${offers.length} offers are visible`);

  for (const offer of offers.filter(offer => offer?.title)) {
    console.log(`  Checking EXPECTED offer: ${offer.title}`);
    const cardTitle = page
      .locator('.group')
      .filter({ has: page.getByText(offer.title, { exact: false }) })
      .first();

    if (await cardTitle.count()) {
      await cardTitle.scrollIntoViewIfNeeded().catch(() => {});
      await expect(cardTitle).toBeVisible({ timeout: 10000 });
    } else {
      const titleLocator = await revealOfferInCarousel(page, offer.title, offers.length + 4);
      await expect(titleLocator).toBeVisible({ timeout: 10000 });
    }
  }

  for (const offer of excludeOffers) {
    const visibleInGrid = await page
      .locator('.group')
      .filter({ has: page.getByText(offer.title, { exact: false }) })
      .first()
      .isVisible()
      .catch(() => false);

    if (visibleInGrid) {
      console.warn(`⚠️ Excluded offer "${offer.title}" is incorrectly visible in this tab`);
    }
  }

  console.log(`  ✅ Tab verification completed`);
}

/**
 * Switch to a tab
 */
async function switchTab(page, tabButton) {
  await expect(tabButton).toBeVisible({ timeout: 10000 });
  await tabButton.click();
}

/**
 * Verify Learn More navigation for offers
 */
async function verifyLearnMoreNavigation(page, offers) {
  for (const offer of offers) {
    console.log(`🔗 Learn More → ${offer.title}`);

    const offersPageUrl = page.url();

    const card = page
      .locator('.group')
      .filter({ has: page.getByText(offer.title, { exact: false }) })
      .first();

    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible();

    await card.getByRole('link', { name: /learn more/i }).click();

    await expect(page).toHaveURL(/\/promotions\/(?:.*-)?\d+\/?$/);

    await verifyOfferDetailsPage(page, offer);

    await page.goto(offersPageUrl, { waitUntil: 'domcontentloaded' });
  }
}

/**
 * Strip HTML tags from text
 */
const stripHtmlTags = (html = '') =>
  html
    .replace(/<\/?(?:br|p|div|li|ul|ol|h[1-6]|tr|td|th)[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();

/**
 * Normalize URLs for flexible comparison
 */
const normalizeUrl = (url = '') => url.replace(/\/+$/, '').trim();

/**
 * Resolve expected CTA label and destination from offer details API
 */
function getExpectedOfferCta(apiData) {
  const hasCustomCta = Boolean(apiData?.cta_text?.trim());
  const fallbackLabels = ['Explore Movies'];

  return {
    labels: hasCustomCta ? [apiData.cta_text.trim()] : fallbackLabels,
    url: hasCustomCta && apiData?.cta_link?.trim()
      ? new URL(apiData.cta_link.trim(), BASE_URL).toString()
      : new URL('/moviePages', BASE_URL).toString()
  };
}

/**
 * Find the visible CTA control by accessible name
 */
async function getVisibleCtaLocator(page, labels) {
  for (const label of labels) {
    const linkLocator = page.getByRole('link', { name: label, exact: true }).first();
    if (await linkLocator.isVisible().catch(() => false)) {
      return { locator: linkLocator, label };
    }

    const buttonLocator = page.getByRole('button', { name: label, exact: true }).first();
    if (await buttonLocator.isVisible().catch(() => false)) {
      return { locator: buttonLocator, label };
    }

    const textLocator = page.getByText(label, { exact: true }).first();
    if (await textLocator.isVisible().catch(() => false)) {
      return { locator: textLocator, label };
    }
  }

  return {
    locator: page.getByText(labels[0], { exact: true }).first(),
    label: labels[0]
  };
}

/**
 * Verify CTA text and redirection from offer details page
 */
async function verifyOfferDetailsCta(page, apiData) {
  const offerDetailsUrl = page.url();
  const expectedCta = getExpectedOfferCta(apiData);
  const { locator: ctaLocator, label: matchedLabel } = await getVisibleCtaLocator(page, expectedCta.labels);

  await expect(ctaLocator).toBeVisible({ timeout: 10000 });

  console.log(`✔ CTA verified: ${matchedLabel}`);

  const href = await ctaLocator.evaluate((node) => {
    const element = node instanceof HTMLElement ? node : null;
    const anchor = element?.closest('a');
    return anchor?.href || null;
  }).catch(() => null);

  if (href) {
    expect(normalizeUrl(href)).toContain(normalizeUrl(expectedCta.url));
  }

  await ctaLocator.click();

  await page.waitForURL(
    url => normalizeUrl(url.toString()).startsWith(normalizeUrl(expectedCta.url)),
    { timeout: 10000 }
  );

  await page.goto(offerDetailsUrl, { waitUntil: 'domcontentloaded' });
}

/**
 * Validate image is loaded
 */
const validateImageLoaded = async (locator, label) => {
  await locator.scrollIntoViewIfNeeded();
  await expect(locator).toBeVisible({ timeout: 10000 });

  await expect.poll(
    async () =>
      locator.evaluate(img => img.complete && img.naturalWidth > 0),
    { timeout: 10000 }
  ).toBe(true);

  console.log(`✔ ${label} loaded`);
};

/**
 * Fetch offer details by ID from New Backend
 */
async function fetchOfferDetailsById(pageOrOfferId, maybeOfferId) {
  const hasPage = maybeOfferId !== undefined;
  const offerId = hasPage ? maybeOfferId : pageOrOfferId;
  const requestContext = hasPage ? pageOrOfferId?.request : null;
  const reqOptions = requestContext && typeof requestContext.fetch === 'function'
    ? { requestContext }
    : {};

  const response = await newBackendGet(`/home/offer-groups/${offerId}`, reqOptions);

  expect(getResponseStatus(response)).toBe(200);
  expect(isResponseOk(response)).toBeTruthy();
  const json = await response.json();
  expect(json?.success).toBe(true);
  expect(json?.data).toBeTruthy();
  expect(Number(json.data.id)).toBe(Number(offerId));
  expect(json.data.name).toBeTruthy();

  return json.data;
}

/**
 * Verify offer details page
 */
async function verifyOfferDetailsPage(page, offer) {
  console.log(`🔎 Verifying Offer Details for ID: ${offer.id}`);

  const apiData = await fetchOfferDetailsById(page, offer.id);

  await expect(page.getByText(apiData.name).first()).toBeVisible();

  for (const field of ['short_desc', 'extra_info']) {
    if (!apiData[field]) {
      continue;
    }

    const cleanText = stripHtmlTags(apiData[field]).replace(/\s+/g, ' ').trim().substring(0, 40);
    if (!cleanText) {
      continue;
    }

    const pattern = cleanText
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '\\s+');

    await expect(page.locator('body')).toContainText(
      new RegExp(pattern, 'i'),
      { useInnerText: true }
    );
  }

  if (apiData.valid_on) {
    await expect(page.getByText('Valid on', { exact: true })).toBeVisible();
    await expect(page.getByText(apiData.valid_on, { exact: true })).toBeVisible();
  }

  if (apiData.valid_till_date) {
    const yyyyMmDd = apiData.valid_till_date;
    const ddMmYyyy = yyyyMmDd.split('-').reverse().join('-');

    await expect(page.getByText(/Valid till/i)).toBeVisible();

    await expect(
      page.getByText(new RegExp(`${yyyyMmDd}|${ddMmYyyy}`))
    ).toBeVisible();

    console.log('✔ Valid till verified (flexible format)');
  }

  if (apiData.banner_image) {
    const bannerImg = page.getByRole('img', {
      name: /Promotion Offer Banner|Promotion Offer/i
    }).first();

    await validateImageLoaded(bannerImg, 'Banner image');

    const src = await bannerImg.getAttribute('src');
    expect(src).toMatch(/gumlet|novo/i);
  }

  if (apiData.potrait_image) {
    const fileName = apiData.potrait_image.split('/').pop();

    const portraitImg = page.locator(
      `img[alt="Promotion Offer"][src*="${fileName}"]`
    );

    await expect(portraitImg).toBeVisible({ timeout: 10000 });

    await portraitImg.evaluate(img => {
      img.loading = 'eager';
      img.scrollIntoView({ block: 'center' });
    });

    await expect.poll(
      () => portraitImg.evaluate(img => img.complete && img.naturalWidth > 0),
      { timeout: 15000 }
    ).toBe(true);
    console.log('✔ Portrait image loaded');
  }

  await verifyOfferDetailsCta(page, apiData);

  console.log(`✅ Offer details verified for: ${apiData.name}`);
}

/**
 * Verify hover details on offer cards
 */
async function verifyHoverDetails(page, offers) {
  const offersToTest = offers.slice(0, 2);

  for (const offer of offersToTest) {
    console.log(`🖱️ Hover test: ${offer.title}`);

    const card = page
      .locator('.group')
      .filter({ has: page.getByText(offer.title, { exact: false }) })
      .first();

    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible();

    await card.hover();

    const aboutOffer = card.getByText('About Offer');
    await expect(aboutOffer).toHaveCSS('opacity', '1', {
      timeout: 5000
    });

    const description = card.locator('p');
    await expect(description).toBeAttached();

    console.log(`  ✅ Hover verified for: ${offer.title}`);

    await page.mouse.move(0, 0);
  }
}

// ==================== EXPORTS ====================
export {
  BASE_URL,
  fetchOffersData,
  parseOffers,
  categorizeOffers,
  firstVisibleOfferTitle,
  getOffersCarouselNextButton,
  navigateToOffers,
  verifyOffersInTab,
  switchTab,
  verifyLearnMoreNavigation,
  stripHtmlTags,
  validateImageLoaded,
  fetchOfferDetailsById,
  verifyOfferDetailsPage,
  verifyHoverDetails
};
