import { test, expect } from './fixtures/home-popup.fixture.js';
import {
  fetchOffersData,
  parseOffers,
  categorizeOffers,
  navigateToOffers,
  verifyOffersInTab,
  switchTab,
  verifyLearnMoreNavigation,
  verifyHoverDetails,
  getOffersCarouselNextButton,
} from './helpers/Offers&Promotions_helpers.js';

import { NEW_BACKEND_COUNTRY_ID } from './helpers/envConfig.js';

let backendData;
let parsedOffers;

function skipWhenNoCollectibleOffers() {
  test.skip(
    !parsedOffers?.collectible?.length,
    `No collectible offers returned by New Backend API for country_id=${NEW_BACKEND_COUNTRY_ID}; Collectables tab is not expected.`
  );
}

test.beforeAll(async ({ request }) => {
  backendData = await fetchOffersData(request);
  expect(backendData?.offerGroups?.success).toBe(true);
  expect(Array.isArray(backendData?.offerGroups?.data)).toBe(true);

  parsedOffers = categorizeOffers(parseOffers(backendData));
  for (const offer of parsedOffers.all) {
    expect(offer.id).toBeTruthy();
    expect(offer.title).toBeTruthy();
    expect(offer.type).toBeTruthy();
  }
});

// ==================== TEST SUITE ====================
test.describe('Offers & Promotions – UI, Backend Data, Tabs, Carousel, and Navigation Validation', () => {
  
  test('TC_01 – Verify Offers & Promotions Page Loads Successfully with Banner, Heading, Tabs, and Popular Bank Offers Section', async ({ page }) => {
    await navigateToOffers(page);
    
    // Verify banner
    await expect(page.locator('.relative > .absolute.inset-0').first()).toBeVisible();
    
    // Fetch and verify page heading
    const pageName = backendData?.pages?.data?.data?.[0]?.page_name || 
                     backendData?.pages?.data?.page_name || 
                     'Offers & Promotions';
    await expect(page.getByRole('heading', { name: pageName })).toBeVisible();
    
    // Verify tabs exist
    await expect(page.getByRole('button', { name: 'All' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo Offers & Promotions' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bank Offers & Promotions' })).toBeVisible();
    
    // Verify Popular Bank Offers section
    await expect(page.getByText('Popular Bank Offers')).toBeVisible();
    await expect(page.locator('.flex.gap-6')).toBeVisible();
    
    console.log('✅ TC01: Page structure verified');
  });

  test('TC_02 – Verify “All” Tab Displays All Available Offers as per Backend Data', async ({ page }) => {
    await navigateToOffers(page);
    const { all } = parsedOffers;
    
    const allTab = page.getByRole('button', { name: 'All' });
    await switchTab(page, allTab);
    await verifyOffersInTab(page, all);
    
    console.log('✅ TC02: All offers tab verified');
  });

  test('TC_03 – Verify “Novo Offers & Promotions” Tab Displays Only Novo Offers as per Backend Data', async ({ page }) => {
    await navigateToOffers(page);
    const { normal, bin,collectible } = parsedOffers;
    
    const novoTab = page.getByRole('button', { name: 'Novo Offers & Promotions' });
    await switchTab(page, novoTab);
    await verifyOffersInTab(page, normal, bin, collectible);

    console.log('✅ TC03: Novo offers tab verified');
  });

  test('TC_04 – Verify “Bank Offers & Promotions” Tab Displays Only Bank Offers as per Backend Data', async ({ page }) => {
    await navigateToOffers(page);
    const { normal, bin,collectible } = parsedOffers;
    
    const bankTab = page.getByRole('button', { name: 'Bank Offers & Promotions' });
    await switchTab(page, bankTab);
    await verifyOffersInTab(page, bin, normal, collectible);

    console.log('✅ TC04: Bank offers tab verified');
  });

  test('TC_05 – Verify “Collectible” Tab Displays Only Collectible Offers as per Backend Data', async ({ page }) => {
    const { normal, bin,collectible } = parsedOffers;
    skipWhenNoCollectibleOffers();

    await navigateToOffers(page);
    
    const collectibleTab = page.getByRole('button', { name: 'Collectables' });
    await switchTab(page, collectibleTab);
    await verifyOffersInTab(page, collectible, normal, bin);

    console.log('✅ TC05: Collectible offers tab verified');
  });

  test('TC_06 – Verify Offers Carousel Displays All Offers Through Slider Navigation', async ({ page }) => {
    await navigateToOffers(page);
    const { all, trending } = parsedOffers;
    const carouselOffers = trending?.length ? trending : all;
    
    await expect(page.locator('.bg-background.p-5.lg\\:p-10')).toBeVisible();
    
    const verifiedOffers = new Set();
    const maxSlides = carouselOffers.length * 2;
    let slideCount = 0;

    while (verifiedOffers.size < carouselOffers.length && slideCount < maxSlides) {
      slideCount++;

      const activeSlide = page.locator('.slick-slide.slick-active').first();
      const previousSlideText = await activeSlide.innerText().catch(() => '');

      for (const offer of carouselOffers) {
        if (verifiedOffers.has(offer.title)) continue;

        const titleVisible = await activeSlide
          .getByText(offer.title, { exact: false })
          .first()
          .isVisible()
          .catch(() => false);

        if (titleVisible) {
          verifiedOffers.add(offer.title);
          break;
        }
      }

      if (verifiedOffers.size < carouselOffers.length) {
        const rightButton = await getOffersCarouselNextButton(page);
        if (!rightButton) {
          throw new Error('Carousel next button not found while verifying all offers');
        }

        await rightButton.click();
        await expect
          .poll(
            async () => activeSlide.innerText().catch(() => ''),
            { timeout: 5000 }
          )
          .not.toBe(previousSlideText);
      }

    }

    expect(verifiedOffers.size).toBe(carouselOffers.length);
    
    // List any missing offers
    if (verifiedOffers.size < carouselOffers.length) {
      const missing = carouselOffers.filter(o => !verifiedOffers.has(o.title)).map(o => o.title);
      throw new Error(`Missing offers in slider: ${missing.join(', ')}`);
    }
    
    console.log('✅ TC06: All slider offers verified');
  });

  test('TC_07 – Verify Offer Hover Details Are Displayed Correctly in “All” Tab', async ({ page }) => {
    await navigateToOffers(page);
    const { all } = parsedOffers;
    
    const allTab = page.getByRole('button', { name: 'All' });
    await switchTab(page, allTab);
    
    await verifyHoverDetails(page, all);
    console.log('✅ TC07: Hover details on All tab verified');
  });

  test('TC_08 – Verify Offer Hover Details Are Displayed Correctly in “Novo Offers & Promotions” Tab', async ({ page }) => {
    await navigateToOffers(page);
    const { normal } = parsedOffers;
    
    const novoTab = page.getByRole('button', { name: 'Novo Offers & Promotions' });
    await switchTab(page, novoTab);
    
    await verifyHoverDetails(page, normal);
    console.log('✅ TC08: Hover details on Novo tab verified');
  });

  test('TC_09 – Verify Offer Hover Details Are Displayed Correctly in “Bank Offers & Promotions” Tab', async ({ page }) => {
    await navigateToOffers(page);
    const { bin } = parsedOffers;
    
    const bankTab = page.getByRole('button', { name: 'Bank Offers & Promotions' });
    await switchTab(page, bankTab);
    
    await verifyHoverDetails(page, bin);
    console.log('✅ TC09: Hover details on Bank tab verified');
  });

  test('TC_10 – Verify Offer Hover Details Are Displayed Correctly in “Collectibles” Tab', async ({ page }) => {
    const { collectible } = parsedOffers;
    skipWhenNoCollectibleOffers();

    await navigateToOffers(page);
    
    const collectibleTab = page.getByRole('button', { name: 'Collectables' });
    await switchTab(page, collectibleTab);
    
    await verifyHoverDetails(page, collectible);
    console.log('✅ TC10: Hover details on Collectible tab verified');
  });


  test('TC_11 – Verify “Learn More” Navigation from Offers in “All” Tab', async ({ page }) => {
    await navigateToOffers(page);
    const { all } = parsedOffers;
    
    const allTab = page.getByRole('button', { name: 'All' });
    await switchTab(page, allTab);
    
    await verifyLearnMoreNavigation(page, all.slice(0, 2));
    console.log('✅ TC11: Learn More navigation on All tab verified');
  });

  test('TC_12 – Verify “Learn More” Navigation from Offers in “Novo Offers & Promotions” Tab', async ({ page }) => {
    await navigateToOffers(page);
    const { normal } = parsedOffers;
    
    const novoTab = page.getByRole('button', { name: 'Novo Offers & Promotions' });
    await switchTab(page, novoTab);
    
    await verifyLearnMoreNavigation(page, normal.slice(0, 2));
    console.log('✅ TC12: Learn More navigation on Novo tab verified');
  });

  test('TC_13 – Verify “Learn More” Navigation from Offers in “Bank Offers & Promotions” Tab', async ({ page }) => {
    await navigateToOffers(page);
    const { bin } = parsedOffers;
    
    const bankTab = page.getByRole('button', { name: 'Bank Offers & Promotions' });
    await switchTab(page, bankTab);
    
    await verifyLearnMoreNavigation(page, bin.slice(0, 2));
    console.log('✅ TC13: Learn More navigation on Bank tab verified');
  });

  test('TC_14 – Verify “Learn More” Navigation from Offers in “Collectibles” Tab', async ({ page }) => {
    const { collectible } = parsedOffers;
    skipWhenNoCollectibleOffers();

    await navigateToOffers(page);
    
    const collectibleTab = page.getByRole('button', { name: 'Collectables' });
    await switchTab(page, collectibleTab);
    
    await verifyLearnMoreNavigation(page, collectible.slice(0, 2));
    console.log('✅ TC14: Learn More navigation on Collectables tab verified');
  });
});
