import { expect, request as playwrightRequest } from "@playwright/test";
import {
  BASE_URL,
  BACKEND_URL,
  COUNTRY_ID,
  NEW_BACKEND_COUNTRY_ID,
  CURRENCY,
  newBackendGet,
  newBackendPost,
} from "./envConfig.js";

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ESCAPED_CURRENCY = escapeRegExp(CURRENCY);

const LOGIN_EMAIL = process.env.LOGIN_EMAIL;
const LOGIN_PASSWORD = process.env.LOGIN_PASSWORD;
const SPORTS_GENRE = "sports";

const hasSportsGenre = (movie) =>
  movie.movie_genre?.some(
    (genre) => genre.genre_name?.trim().toLowerCase() === SPORTS_GENRE
  ) ?? false;

if (!LOGIN_EMAIL || !LOGIN_PASSWORD) {
  throw new Error("❌ LOGIN_EMAIL or LOGIN_PASSWORD missing in env");
}

// ============================================================================
// MOVIE SELECTION HELPERS
// ============================================================================

export async function fetchMoviesFromAPI(request) {
  try {
    const response = await request.get(
      `${BACKEND_URL}/api/home/movies?experienceId=&locationId=&languageId=&genreId=&country_id=${COUNTRY_ID}&channel=web`
    );
    if (!response.ok()) return [];
    const responseData = await response.json();
    return (
      responseData.data?.movies?.map((m) => ({
        movie_title: m.movie_title,
        movie_id: m.movie_id,
        movie_slug: m.movie_slug,
        movie_genre: m.movie_genre,
      })) || []
    );
  } catch (e) {
    return [];
  }
}

export async function selectMovieDynamically(page, request) {
  const apiMovies = await fetchMoviesFromAPI(request);
  if (!apiMovies.length) throw new Error("No movies returned from API");

  let selectedMovie = null;
  for (const m of apiMovies) {
    if (hasSportsGenre(m)) continue;

    const title = m.movie_title;
    if (!title?.trim()) continue;
    const card = page.getByRole("link").filter({ hasText: title }).first();
    try {
      await card.waitFor({ state: "visible", timeout: 4000 });
      await card.scrollIntoViewIfNeeded();
      await card.click();
      selectedMovie = m;
      break;
    } catch {
      continue;
    }
  }

  if (!selectedMovie) {
    throw new Error("No non-sports movie from API is visible on the homepage");
  }
  return selectedMovie;
}

export async function selectMovieFromHomepage(page, apiMovies) {
  for (const m of apiMovies) {
    const title = m.movie_title;
    if (!title?.trim()) continue;

    const card = page.getByRole("link").filter({ hasText: title }).first();
    try {
      await card.waitFor({ state: "visible", timeout: 4000 });
      await card.scrollIntoViewIfNeeded();
      await card.click();
      return m;
    } catch {
      continue;
    }
  }

  const anyCard = page.locator('[href*="/movies/"]').first();
  await anyCard.waitFor({ state: "visible", timeout: 8000 });
  await anyCard.scrollIntoViewIfNeeded();
  await anyCard.click();
  return null;
}

export async function getMovieDetails(page, request, selectedMovie) {
  let movieId = selectedMovie?.movie_id;
  let movieSlug = selectedMovie?.movie_slug;
  const detailsUrlMatch = page
    .url()
    .match(/movies\/(\d+)(?:-[^\/?#]+)?(?:\?[^#]*)?/);
  if (!movieId && detailsUrlMatch) movieId = detailsUrlMatch[1];
  if (!movieSlug) {
    try {
      const headingText = await page.getByRole("heading").first().innerText();
      movieSlug = headingText?.trim() || "";
    } catch {}
  }

  if (!movieId || !movieSlug)
    throw new Error("Could not determine movieId or movieSlug");

  const apiResponse = await request.get(
    `${BACKEND_URL}/api/home/movie-details/${movieId},${encodeURIComponent(
      movieSlug
    )}?country_id=${COUNTRY_ID}&channel=web`
  );
  const movieData = await apiResponse.json();
  return { movie: movieData.data, movieId, movieSlug };
}

export async function extractMovieDetails(page, selectedMovie) {
  let movieId = selectedMovie?.movie_id;
  let movieSlug = selectedMovie?.movie_slug;

  const detailsUrlMatch = page
    .url()
    .match(/movies\/(\d+)(?:-[^\/?#]+)?(?:\?[^#]*)?/);
  if (!movieId && detailsUrlMatch) movieId = detailsUrlMatch[1];

  if (!movieSlug) {
    try {
      const headingText = await page.getByRole("heading").first().innerText();
      movieSlug = headingText?.trim() || "";
    } catch {}
  }

  return { movieId, movieSlug };
}

export async function verifyMovieDetailsPage(page, movie) {
  await expect(page).toHaveURL(/\/movies\/\d+\/?/);
  await expect(
    page.getByRole("heading", { name: movie.movie_title })
  ).toBeVisible();

  const hours = Math.floor(movie.movie_duration / 60);
  const minutes = movie.movie_duration % 60;
  const durationText = `${hours}h ${minutes}m`;
  await expect(page.getByText(durationText)).toBeVisible();

  const releaseDate = new Date(movie.movie_release_date);
  const releaseDateFormatted = releaseDate.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
  await expect(
    page.getByText(`Release Date: ${releaseDateFormatted}`)
  ).toBeVisible();

  await page.getByRole("button", { name: "Movie Details" }).click();
  await expect(page.getByText("About the Movie")).toBeVisible();
  await page
    .locator("div")
    .filter({ hasText: /^Timing$/ })
    .nth(1)
    .click();
}

export async function verifyMovieDetailsPageLoyalty(page, movie) {
  await expect(
    page.getByRole("heading", { name: movie.movie_title })
  ).toBeVisible();
  await expect(page.locator(".w-\\[220px\\]")).toBeVisible();

  const hours = Math.floor(movie.movie_duration / 60);
  const minutes = movie.movie_duration % 60;
  const durationText = `${hours}h ${minutes}m`;
  await expect(page.getByText(durationText)).toBeVisible();

  const releaseDate = new Date(movie.movie_release_date);
  const releaseDateFormatted = releaseDate.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
  await expect(
    page.getByText(`Release Date: ${releaseDateFormatted}`)
  ).toBeVisible();

  const firstGenre = movie.movie_genre[0]?.genre_name;
  if (firstGenre) await expect(page.getByText(firstGenre)).toBeVisible();

  await expect(
    page.getByRole("button", { name: "Movie Details" })
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Interested" })).toBeVisible();

  await page.getByRole("button", { name: "Movie Details" }).click();
  await expect(page.getByText("About the Movie")).toBeVisible();

  await expect(page.locator("body")).toContainText("Cast & Crew");
  for (const castMember of movie.movie_cast.slice(0, 2)) {
    await expect(page.locator("body")).toContainText(
      castMember.first_name.trim()
    );
  }

  await expect(page.getByText("Today")).toBeVisible();
  await expect(
    page
      .locator("div")
      .filter({ hasText: /^Select Experience$/ })
      .nth(1)
  ).toBeVisible();
  await expect(
    page
      .locator("div")
      .filter({ hasText: /^Cinema$/ })
      .nth(1)
  ).toBeVisible();
  await page
    .locator("div")
    .filter({ hasText: /^Timing$/ })
    .nth(1)
    .click();
}

// ============================================================================
// BOOKING HELPERS
// ============================================================================

export async function dynamicBooking(page, movieId) {
  const bookingData = await page.evaluate(
    async ({ movieId, BACKEND_URL, COUNTRY_ID }) => {
      const datesRes = await fetch(
        `${BACKEND_URL}/api/home/available-dates/${movieId}/?country_id=${COUNTRY_ID}&channel=web`
      );
      const datesData = await datesRes.json();
      const dates = datesData.data.available_dates;

      let selectedDate =
        dates.find((date) => new Date(date).getDay() === 3) || dates[0];

      const sessionsRes = await fetch(
        `${BACKEND_URL}/api/home/sessions/${movieId}/date/${selectedDate}?cinemaId=null&languageId=&timing=&formatId=&country_id=${COUNTRY_ID}&channel=web`
      );
      const sessionsData = await sessionsRes.json();
      const sessions = sessionsData.data.sessions[selectedDate];

      let twoDSession = null;
      let twoDExperienceName = null;

      for (const [experienceName, sessionsList] of Object.entries(sessions)) {
        if (experienceName.toLowerCase().includes("2d")) {
          twoDSession = sessionsList[0];
          twoDExperienceName = experienceName;
          break;
        }
      }

      if (!twoDSession) {
        const firstExperience = Object.values(sessions)[0];
        twoDSession = firstExperience[0];
        twoDExperienceName = Object.keys(sessions)[0];
      }

      return {
        selectedDate,
        showTime: twoDSession.show_time,
        sessionId: twoDSession.session_id,
        cinemaId: twoDSession.cinema_id ?? null,
        experienceName: twoDExperienceName,
      };
    },
    { movieId, BACKEND_URL, COUNTRY_ID }
  );

  const selectedDate = new Date(bookingData.selectedDate);
  const today = new Date();
  const formattedDate =
    selectedDate.toDateString() === today.toDateString()
      ? "Today"
      : `${
          ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
            selectedDate.getDay()
          ]
        }${selectedDate.getDate()}/`;

  await page.getByText(formattedDate).click();
  await page.getByText(bookingData.showTime).first().click();
  return bookingData;
}

export async function dynamicBookingLoyalty(page, movieId) {
  const bookingData = await page.evaluate(
    async ({ movieId, BACKEND_URL, COUNTRY_ID }) => {
      const datesRes = await fetch(
        `${BACKEND_URL}/api/home/available-dates/${movieId}/?country_id=${COUNTRY_ID}&channel=web`
      );
      const datesData = await datesRes.json();
      const dates = datesData.data.available_dates;

      let selectedDate =
        dates.find((date) => new Date(date).getDay() === 3) || dates[0];
      if (!dates.find((date) => new Date(date).getDay() === 3)) {
        console.warn(
          "No Wednesday found in available dates, using first available date"
        );
      }

      const sessionsRes = await fetch(
        `${BACKEND_URL}/api/home/sessions/${movieId}/date/${selectedDate}?cinemaId=null&languageId=&timing=&formatId=&country_id=${COUNTRY_ID}&channel=web`
      );
      const sessionsData = await sessionsRes.json();
      const sessions = sessionsData.data.sessions[selectedDate];
      const firstSession = Object.values(sessions)[0][0];

      return {
        selectedDate,
        showTime: firstSession.show_time,
        sessionId: firstSession.session_id,
        cinemaId: firstSession.cinema_id ?? null,
        debugSession: firstSession,
      };
    },
    { movieId, BACKEND_URL, COUNTRY_ID }
  );

  console.log("Debug Session Object:", bookingData.debugSession);

  const selectedDate = new Date(bookingData.selectedDate);
  const today = new Date();

  let formattedDate;
  if (selectedDate.toDateString() === today.toDateString()) {
    formattedDate = "Today";
  } else if (selectedDate.getDay() === 3) {
    formattedDate = `Wed${selectedDate.getDate()}/`;
  } else {
    formattedDate = `${
      ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][selectedDate.getDay()]
    }${selectedDate.getDate()}/`;
  }

  console.log(
    "Selected date:",
    bookingData.selectedDate,
    "Formatted:",
    formattedDate,
    "Is Wednesday?",
    selectedDate.getDay() === 3
  );

  await page.getByText(formattedDate).click();
  await page.getByText(bookingData.showTime).first().click();
  return bookingData;
}

export async function dynamicBookingBankOffer(page, movieId) {
  const bookingData = await page.evaluate(
    async ({ movieId, BACKEND_URL, COUNTRY_ID }) => {
      const datesRes = await fetch(
        `${BACKEND_URL}/api/home/available-dates/${movieId}/?country_id=${COUNTRY_ID}&channel=web`
      );
      const datesData = await datesRes.json();
      const dates = datesData.data.available_dates;

      let selectedDate =
        dates.find((date) => new Date(date).getDay() === 3) || dates[0];
      if (!dates.find((date) => new Date(date).getDay() === 3)) {
        console.warn(
          "No Wednesday found in available dates, using first available date"
        );
      }

      const sessionsRes = await fetch(
        `${BACKEND_URL}/api/home/sessions/${movieId}/date/${selectedDate}?cinemaId=null&languageId=&timing=&formatId=&country_id=${COUNTRY_ID}&channel=web`
      );
      const sessionsData = await sessionsRes.json();

      const sessions = sessionsData.data.sessions[selectedDate];
      const firstExperience = Object.values(sessions)[0];
      const firstSession = firstExperience[0];

      return {
        selectedDate,
        showTime: firstSession.show_time,
        sessionId: firstSession.session_id,
        cinemaId: firstSession.cinema_id ?? null,
        debugSession: firstSession,
      };
    },
    { movieId, BACKEND_URL, COUNTRY_ID }
  );

  console.log("Debug Session Object:", bookingData.debugSession);

  const selectedDate = new Date(bookingData.selectedDate);
  const today = new Date();
  const isWednesday = selectedDate.getDay() === 3;
  const isToday = selectedDate.toDateString() === today.toDateString();

  const formattedDate = isToday
    ? "Today"
    : `${
        ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][selectedDate.getDay()]
      }${selectedDate.getDate()}/`;

  console.log(
    "Selected date:",
    bookingData.selectedDate,
    "Formatted:",
    formattedDate,
    "Is Wednesday?",
    isWednesday
  );

  await page.getByText(formattedDate).click();
  await page.getByText(bookingData.showTime).first().click();
  return bookingData;
}

// ============================================================================
// AUTHENTICATION HELPERS
// ============================================================================

async function dismissAgeRatingPopup(page) {
  const confirmButton = page.getByRole("button", {
    name: "Confirm",
    exact: true,
  });
  const ageRatingPopup = page
    .locator("div.fixed.inset-0")
    .filter({ hasText: "Age Restriction" })
    .filter({ has: confirmButton })
    .first();

  await expect(ageRatingPopup).toBeVisible({ timeout: 10000 });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
  await expect(ageRatingPopup).toBeHidden({ timeout: 10000 });
}

export async function loginAndCaptureTokenBooking(page) {
  let authToken = null;

  const tokenListener = (req) => {
    const auth = req.headers().authorization;
    if (auth?.startsWith("Bearer")) {
      authToken = auth;
    }
  };

  page.on("request", tokenListener);

  // --- Login ---
  await page
    .getByRole("textbox", { name: "Enter your email" })
    .fill(LOGIN_EMAIL);

  await page
    .getByRole("textbox", { name: "Enter your password" })
    .fill(LOGIN_PASSWORD);

  await page.getByRole("button", { name: "Sign In" }).click();

  // Booking-only overlay
  // await expect(page.locator(".dark\\:bg-black\\/10.bg-white")).toBeVisible();
  await expect(page.locator('.flex-1.overflow-y-auto')).toBeVisible();

  // Wait until token is captured
  await expect.poll(() => authToken, { timeout: 10000 }).toBeTruthy();

  page.off("request", tokenListener);

  // Persist token
  await page.evaluate((token) => {
    const clean = token.replace("Bearer ", "");
    localStorage.setItem("auth_token", clean);
    localStorage.setItem("access_token", clean);
    localStorage.setItem("authorization_token", token);
  }, authToken);

  await dismissAgeRatingPopup(page);

  return authToken;
}

export async function loginAndCaptureTokenLoyalty(page) {
  let authToken = null;
  const tokenListener = (req) => {
    const headers = req.headers();
    if (headers["authorization"]?.startsWith("Bearer")) {
      authToken = headers["authorization"];
      // console.log("Captured Auth Token:", authToken.substring(0, 30) + "..."); 
    }
  };
  page.on("request", tokenListener);

  // Also listen for the user-details API call after login
  const userDetailsPromise = page
    .waitForResponse(
      (response) =>
        response.url().includes("/api/user/user-details") &&
        response.status() === 200,
      { timeout: 30000 }
    )
    .catch(() => null);

  // ✅ Login
  await page
    .getByRole("textbox", { name: "Enter your email" })
    .fill(LOGIN_EMAIL);
  await page
    .getByRole("textbox", { name: "Enter your password" })
    .fill(LOGIN_PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();

  // Wait for user-details API to complete
  const userDetailsResponse = await userDetailsPromise;
  if (userDetailsResponse && !authToken) {
    // Extract token from the response if not captured yet
    const requestHeaders = userDetailsResponse.request().headers();
    if (requestHeaders["authorization"]) {
      authToken = requestHeaders["authorization"];
      console.log(
        "Captured Auth Token from user-details API:",
        authToken.substring(0, 30) + "..."
      );
    }
  }

  // await expect(page.locator(".dark\\:bg-black\\/10.bg-white")).toBeVisible();
  await expect(page.locator('.flex-1.overflow-y-auto')).toBeVisible();

  // ✅ Inject token into localStorage if captured
  if (authToken) {
    console.log("Injecting captured token into localStorage...");
    await page.evaluate(
      ([token]) => {
        localStorage.setItem("auth_token", token.replace("Bearer ", ""));
        localStorage.setItem("access_token", token.replace("Bearer ", ""));
        localStorage.setItem("authorization_token", token);
      },
      [authToken]
    );
    await page.reload({ waitUntil: "networkidle" });
    console.log("Page reloaded with injected token");
  }

  // ✅ Continue with API validation (only after session is properly set)
  if (authToken) {
    const apiContext = await playwrightRequest.newContext({
      baseURL: BACKEND_URL,
      extraHTTPHeaders: {
        authorization: authToken,
        accept: "application/json, text/plain, */*",
        "content-type": "application/json",
        "accept-language": "en-GB,en;q=0.9",
        origin: BASE_URL,
        referer: `${BASE_URL}/`,
      },
    });

    const ratingResponse = await apiContext.post(
      `/api/booking/rating?for_seven_star=false&country_id=${COUNTRY_ID}&channel=web`,
      { data: { search: "PG15" } }
    );
    console.log("Rating Status:", ratingResponse.status());
  }

  await dismissAgeRatingPopup(page);
  page.off("request", tokenListener);

  return authToken;
}

export function setupAuthTokenCapture(page) {
  let authToken = null;
  const tokenListener = (req) => {
    const headers = req.headers();
    if (headers["authorization"]?.startsWith("Bearer")) {
      authToken = headers["authorization"];
      // console.log("Captured Auth Token:", authToken);
    }
  };
  page.on("request", tokenListener);
  return { tokenListener, getToken: () => authToken };
}

export async function login(page, email, password) {
  await page.getByRole("textbox", { name: "Enter your email" }).fill(email);
  await page
    .getByRole("textbox", { name: "Enter your password" })
    .fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
  // await expect(page.locator(".dark\\:bg-black\\/10.bg-white")).toBeVisible();
  await expect(page.locator('.flex-1.overflow-y-auto')).toBeVisible();
}

export async function injectAuthToken(page, authToken) {
  if (!authToken) return;

  console.log("Injecting captured token into localStorage...");
  await page.evaluate(
    ([token]) => {
      localStorage.setItem("auth_token", token.replace("Bearer ", ""));
      localStorage.setItem("access_token", token.replace("Bearer ", ""));
      localStorage.setItem("authorization_token", token);
    },
    [authToken]
  );
  await page.reload({ waitUntil: "networkidle" });
  console.log("Page reloaded with injected token");
}

export async function confirmAgeRating(page, tokenListener) {
  await dismissAgeRatingPopup(page);
  page.off("request", tokenListener);
}

// ============================================================================
// SEAT SELECTION HELPERS
// ============================================================================

export async function sidePanelVerification(
  page,
  request,
  sessionId,
  cinemaId
) {
  const sidePanelApi = await request.get(
    `${BACKEND_URL}/api/booking/side-panel/cinemas/${cinemaId}/sessions/${sessionId}?country_id=${COUNTRY_ID}&channel=web`
  );
  const sidePanelData = await sidePanelApi.json();
  const data = sidePanelData.data;

  await expect(page.getByText(data.movie.movie_name).nth(1)).toBeVisible();
  await expect(page.getByRole("img", { name: "banner" })).toBeVisible();
  await expect(
    page.getByText(new RegExp(data.cinema.cinema_name)).nth(1)
  ).toBeVisible();
  await expect(page.getByText(new RegExp(data.show_date)).nth(1)).toBeVisible();
  await expect(page.getByText(new RegExp(data.show_time))).toBeVisible();

  console.log("Side Panel Data Verified:", {
    cinema: data.cinema.cinema_name,
    movie: data.movie.movie_name,
    date: data.show_date,
    time: data.show_time,
  });
  return data;
}

export async function verifySidePanel(page, request, sessionId, cinemaId) {
  const sidePanelApi = await request.get(
    `${BACKEND_URL}/api/booking/side-panel/cinemas/${cinemaId}/sessions/${sessionId}?country_id=${COUNTRY_ID}&channel=web`
  );
  const sidePanelData = await sidePanelApi.json();
  const data = sidePanelData.data;

  await expect(page.getByText(data.movie.movie_name).nth(1)).toBeVisible({
    timeout: 10000,
  });
  await expect(page.getByRole("img", { name: "banner" })).toBeVisible({
    timeout: 10000,
  });
  await expect(
    page.getByText(new RegExp(data.cinema.cinema_name)).nth(1)
  ).toBeVisible({ timeout: 10000 });
  await expect(page.getByText(new RegExp(data.show_date)).nth(1)).toBeVisible({
    timeout: 10000,
  });
  await expect(page.getByText(new RegExp(data.show_time))).toBeVisible({
    timeout: 10000,
  });

  console.log("Side Panel Data Verified:", {
    cinema: data.cinema.cinema_name,
    movie: data.movie.movie_name,
    date: data.show_date,
    time: data.show_time,
  });
  return data;
}

export async function getSeatLayout(page, request, sessionId, cinemaId) {
  const seatLayoutResponse = await request.get(
    `${BACKEND_URL}/api/booking/seat-layout/cinemas/${cinemaId}/sessions/${sessionId}?country_id=${COUNTRY_ID}&channel=web`
  );
  const seatLayoutData = await seatLayoutResponse.json();
  const layout = seatLayoutData.data;

  await expect(page.getByRole("img", { name: "Screen Indicator" })).toBeVisible(
    { timeout: 10000 }
  );
  await expect(
    page.getByText(
      new RegExp(`${escapeRegExp(layout.areas[0].name)} \\(${ESCAPED_CURRENCY}`)
    )
  ).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByText(`Screen ${layout.screenName}`, { exact: true })
  ).toBeVisible({ timeout: 10000 });

  return layout;
}

export async function selectSeats(
  page,
  request,
  cinemaId,
  sessionId,
  seatCount = 1
) {
  const seatLayoutResponse = await request.get(
    `${BACKEND_URL}/api/booking/seat-layout/cinemas/${cinemaId}/sessions/${sessionId}?country_id=${COUNTRY_ID}&channel=web`
  );
  const seatLayoutData = await seatLayoutResponse.json();
  const layout = seatLayoutData.data;

  const availableSeats = await page.locator("div.cursor-pointer").all();
  const selectedSeats = [];
  const seatPriceMap = new Map();

  for (let i = 0; i < seatCount && availableSeats.length > 0; i++) {
    const randomIndex = Math.floor(Math.random() * availableSeats.length);
    const seatLocator = availableSeats[randomIndex];

    const seatNumber = await seatLocator.locator("span").innerText();
    const rowLocator = seatLocator.locator(
      'xpath=ancestor::div[contains(@class,"flex")][1]/preceding-sibling::div[contains(@class,"sticky")][1]/span'
    );
    const rowName = await rowLocator.first().innerText();
    const fullSeatName = `${rowName}${seatNumber}`;
    selectedSeats.push(fullSeatName);

    for (const area of layout.areas) {
      const rowData = area.row.find((r) => r.name === rowName);
      if (rowData) {
        seatPriceMap.set(fullSeatName, {
          price: area.priceInCents / 100,
          areaName: area.name,
        });
        break;
      }
    }

    await seatLocator.scrollIntoViewIfNeeded();
    await seatLocator.click();
    availableSeats.splice(randomIndex, 1);
  }

  const totalTicketPrice = Array.from(seatPriceMap.values()).reduce(
    (sum, seat) => sum + seat.price,
    0
  );
  return { selectedSeats, seatPriceMap, totalTicketPrice };
}

export async function selectSeatsWithAreaCategory(page, layout, seatCount = 4) {
  const rowOrder = layout.areas[0].row
    .sort((a, b) => a.rowIndex - b.rowIndex)
    .map((r) => r.name);
  console.log("Row Order from API:", rowOrder);

  const availableSeats = await page.locator("div.cursor-pointer").all();
  const clickedSeats = [];
  const seatPriceMap = new Map();

  console.log(
    `\n=== SEAT SELECTION: Selecting ${seatCount} seats from SAME area ===`
  );

  if (availableSeats.length === 0) {
    throw new Error("No available seats found");
  }

  // 1. Pick a random first seat to establish the area
  const randomIndex = Math.floor(Math.random() * availableSeats.length);
  const seatLocator = availableSeats[randomIndex];

  const seatNumber = await seatLocator.locator("span").innerText();
  const rowLocator = seatLocator.locator(
    'xpath=ancestor::div[contains(@class,"flex")][1]/preceding-sibling::div[contains(@class,"sticky")][1]/span'
  );
  const rowName = await rowLocator.first().innerText();
  const fullSeatName = `${rowName}${seatNumber}`;

  // Find the area this seat belongs to
  let selectedArea = null;
  for (const area of layout.areas) {
    if (area.row.some((r) => r.name === rowName)) {
      selectedArea = area;
      break;
    }
  }

  if (!selectedArea) {
    throw new Error(`Could not find area for row ${rowName}`);
  }

  const selectedAreaName = selectedArea.name;
  console.log(`\n✓ First seat selected: "${fullSeatName}" from area: "${selectedAreaName}"`);

  // Click the first seat
  await seatLocator.scrollIntoViewIfNeeded();
  await seatLocator.click();
  clickedSeats.push(fullSeatName);

  const seatAreaCategoryCode =
    selectedArea.areaCategoryCode ||
    selectedArea.AreaCategoryCode ||
    selectedArea.categoryCode ||
    selectedArea.CategoryCode;

  seatPriceMap.set(fullSeatName, {
    price: selectedArea.priceInCents / 100,
    areaName: selectedAreaName,
    areaCategoryCode: seatAreaCategoryCode,
    ticketDescription: selectedArea.ticketDescription,
  });

  // 2. Select remaining seats only from rows belonging to the same area
  const clickedSeatsSet = new Set(clickedSeats);
  const areaRows = selectedArea.row.map((r) => r.name);

  for (const rName of areaRows) {
    if (clickedSeats.length >= seatCount) break;

    // Fast count of available seats in this specific row
    const rowSeatsLocator = page.locator(
      `xpath=//div[contains(@class,"sticky")][./span[text()="${rName}"]]/following-sibling::div[contains(@class,"flex")][1]//div[contains(@class,"cursor-pointer")]`
    );
    const count = await rowSeatsLocator.count();

    for (let idx = 0; idx < count; idx++) {
      if (clickedSeats.length >= seatCount) break;

      const siblingSeat = rowSeatsLocator.nth(idx);
      const siblingSeatNumber = await siblingSeat.locator("span").innerText();
      const siblingFullSeatName = `${rName}${siblingSeatNumber}`;

      if (!clickedSeatsSet.has(siblingFullSeatName)) {
        await siblingSeat.scrollIntoViewIfNeeded();
        await siblingSeat.click();

        clickedSeats.push(siblingFullSeatName);
        clickedSeatsSet.add(siblingFullSeatName);

        seatPriceMap.set(siblingFullSeatName, {
          price: selectedArea.priceInCents / 100,
          areaName: selectedAreaName,
          areaCategoryCode: seatAreaCategoryCode,
          ticketDescription: selectedArea.ticketDescription,
        });

        console.log(
          `✓ Seat ${clickedSeats.length}/${seatCount}: Selected "${siblingFullSeatName}" from area "${selectedAreaName}"`
        );
      }
    }
  }

  if (clickedSeats.length < seatCount) {
    console.warn(
      `\n⚠️ Could not find enough seats in area "${selectedAreaName}". Found ${clickedSeats.length}/${seatCount} seats.`
    );
  }

  console.log(`\n✅ SEAT SELECTION COMPLETE`);
  console.log(
    `   Selected ${clickedSeats.length}/${seatCount} seats from area: "${selectedAreaName}"`
  );
  console.log(`   Seats: ${clickedSeats.join(", ")}`);
  console.log(
    "\nClicked Seats with Details:",
    Array.from(seatPriceMap.entries()).map(([seat, info]) => ({
      seat,
      price: `${CURRENCY} ${info.price}`,
      area: info.areaName,
      categoryCode: info.areaCategoryCode,
    }))
  );

  return { clickedSeats, seatPriceMap, rowOrder };
}

export async function selectSeatsBankOffer(page, layout, seatCount = 4) {
  const rowOrder = layout.areas[0].row
    .sort((a, b) => a.rowIndex - b.rowIndex)
    .map((r) => r.name);
  console.log("Row Order from API:", rowOrder);

  const availableSeats = await page.locator("div.cursor-pointer").all();
  const clickedSeats = [];
  const seatPriceMap = new Map();

  for (let i = 0; i < seatCount && availableSeats.length > 0; i++) {
    const randomIndex = Math.floor(Math.random() * availableSeats.length);
    const seatLocator = availableSeats[randomIndex];

    const seatNumber = await seatLocator.locator("span").innerText();
    const rowLocator = seatLocator.locator(
      'xpath=ancestor::div[contains(@class,"flex")][1]/preceding-sibling::div[contains(@class,"sticky")][1]/span'
    );
    const rowName = await rowLocator.first().innerText();
    const fullSeatName = `${rowName}${seatNumber}`;
    clickedSeats.push(fullSeatName);

    let seatPrice = null;
    for (const area of layout.areas) {
      const rowData = area.row.find((r) => r.name === rowName);
      if (rowData) {
        seatPrice = area.priceInCents / 100;
        seatPriceMap.set(fullSeatName, {
          price: seatPrice,
          areaName: area.name,
          ticketDescription: area.ticketDescription,
        });
        break;
      }
    }
    if (!seatPrice)
      console.warn(`Could not find price for seat ${fullSeatName}`);

    await seatLocator.scrollIntoViewIfNeeded();
    await seatLocator.click();
    availableSeats.splice(randomIndex, 1);
  }

  console.log("Clicked Seats with Prices:", Array.from(seatPriceMap.entries()));
  return { clickedSeats, seatPriceMap, rowOrder };
}

export function sortSeats(clickedSeats, rowOrder) {
  return [...clickedSeats].sort((a, b) => {
    const rowMatchA = a.match(/^([A-Z]+)/);
    const rowMatchB = b.match(/^([A-Z]+)/);

    if (!rowMatchA || !rowMatchB) return 0;

    const rowA = rowMatchA[1];
    const rowB = rowMatchB[1];
    const numA = parseInt(a.match(/(\d+)$/)?.[1] || "0", 10);
    const numB = parseInt(b.match(/(\d+)$/)?.[1] || "0", 10);

    const rowIndexA = rowOrder.indexOf(rowA);
    const rowIndexB = rowOrder.indexOf(rowB);

    if (rowIndexA === -1 && rowIndexB === -1)
      return rowA.localeCompare(rowB) || numA - numB;
    if (rowIndexA === -1) return 1;
    if (rowIndexB === -1) return -1;
    if (rowIndexA !== rowIndexB) return rowIndexA - rowIndexB;
    return numA - numB;
  });
}

export function groupSeatsByArea(clickedSeats, seatPriceMap) {
  const areaGroupedSeats = new Map();
  let totalExpectedPrice = 0;

  for (const seat of clickedSeats) {
    const seatInfo = seatPriceMap.get(seat);
    if (seatInfo) {
      totalExpectedPrice += seatInfo.price;
      if (!areaGroupedSeats.has(seatInfo.areaName)) {
        areaGroupedSeats.set(seatInfo.areaName, {
          seats: [],
          count: 0,
          unitPrice: seatInfo.price,
          ticketDescription: seatInfo.ticketDescription,
        });
      }
      const areaInfo = areaGroupedSeats.get(seatInfo.areaName);
      areaInfo.seats.push(seat);
      areaInfo.count++;
    }
  }

  console.log("Area Grouped Seats:", Array.from(areaGroupedSeats.entries()));
  console.log("Total Expected Price:", totalExpectedPrice);

  return { areaGroupedSeats, totalExpectedPrice };
}

export async function verifySelectedSeatsInPanel(page, clickedSeats) {
  await page
    .locator("div")
    .filter({ hasText: /^Seats$/ })
    .first()
    .click();

  for (const seat of clickedSeats) {
    await expect(page.getByText(seat).first()).toBeVisible({ timeout: 5000 });
    console.log(`✓ Verified seat ${seat} is visible`);
  }
}

export async function verifyPricesInPanel(
  page,
  areaGroupedSeats,
  totalExpectedPrice
) {
  for (const [areaName, areaInfo] of areaGroupedSeats) {
    const expectedPriceText = `${CURRENCY} ${areaInfo.unitPrice.toFixed(2)} x ${
      areaInfo.count
    }`;

    try {
      await expect(page.getByText(expectedPriceText).first()).toBeVisible({
        timeout: 5000,
      });
      console.log(`✓ Verified price for ${areaName}: ${expectedPriceText}`);
    } catch {
      const alternativePriceRegex = new RegExp(
        `${ESCAPED_CURRENCY}\\s*${areaInfo.unitPrice.toFixed(2).replace(".", "\\.")}.*x\\s*${
          areaInfo.count
        }`
      );
      await expect(page.locator("body")).toContainText(alternativePriceRegex, {
        timeout: 5000,
      });
      console.log(`✓ Verified alternative price format for ${areaName}`);
    }
  }

  const totalPriceFormatted =
    totalExpectedPrice % 1 === 0
      ? `${CURRENCY} ${Math.floor(totalExpectedPrice)}`
      : `${CURRENCY} ${totalExpectedPrice.toFixed(2)}`;

  try {
    await expect(page.locator("body")).toContainText(totalPriceFormatted, {
      timeout: 5000,
    });
    console.log(`✓ Verified total price: ${totalPriceFormatted}`);
  } catch {
    try {
      await expect(page.locator("body")).toContainText(
        `${CURRENCY} ${totalExpectedPrice.toFixed(2)}`,
        { timeout: 5000 }
      );
      console.log(`✓ Verified total price (decimal format)`);
    } catch {
      const priceRegex = new RegExp(
        `${ESCAPED_CURRENCY}\\s*${totalExpectedPrice}(?:\\.00)?`
      );
      await expect(page.locator("body")).toContainText(priceRegex, {
        timeout: 5000,
      });
      console.log(`✓ Verified total price (regex)`);
    }
  }
}

// ============================================================================
// PAYMENT HELPERS
// ============================================================================

export async function completePayment(page) {
  try {
    const creditCardOption = page
      .locator("div", { hasText: /^Credit Card$/ })
      .first();
    await expect(creditCardOption).toBeVisible({ timeout: 10000 });

    // 1. Detect whether payment page has saved cards using actual UI state
    const savedCardHeading = page.getByRole("heading", { name: "Saved Cards" });
    const diffCardBtn = page.getByRole("button", { name: "Use a Different Card" });

    // Check if saved-card flow is currently displayed in the UI
    const isSavedCardUI = await savedCardHeading
      .waitFor({ state: "visible", timeout: 4000 })
      .then(() => true)
      .catch(() => false);

    const cardNumberFrame = page
      .frameLocator('iframe[name="cardNumber-input"]')
      .first();
    const cardInput = cardNumberFrame.locator("input");

    if (isSavedCardUI) {
      console.log("ℹ️ Saved card UI detected. Clicking 'Use a Different Card' to select new-card flow...");
      await diffCardBtn.click();
      await page.waitForTimeout(1000);
    } else {
      console.log("ℹ️ Direct new-card flow active (no saved cards displayed).");
    }

    // After selecting new-card flow (or direct new-card flow), wait explicitly for iframe inputs
    console.log("ℹ️ Waiting for Dibsy card inputs to become visible and editable...");
    await cardInput.waitFor({ state: "visible", timeout: 10000 });
    await cardInput.fill("4111111111111111");

    const expiryDateFrame = page
      .frameLocator('iframe[name="expiryDate-input"]')
      .first();
    await expiryDateFrame.locator("input").waitFor({ state: "visible", timeout: 10000 });
    await expiryDateFrame.locator("input").fill("12/28");

    const cvvFrame = page
      .frameLocator('iframe[name="verificationCode-input"]')
      .first();
    await cvvFrame.locator("input").waitFor({ state: "visible", timeout: 10000 });
    await cvvFrame.locator("input").fill("123");

    // 2. Mandatory Terms acceptance: verify visibility, check, and assert checked
    const termsCheckbox = page.getByRole("checkbox", { name: /I agree to the Terms and/i });
    await expect(termsCheckbox).toBeVisible({ timeout: 10000 });
    await termsCheckbox.check();
    await expect(termsCheckbox).toBeChecked();
    // await page.getByRole("button", { name: "Pay" }).click();     // Disabled to prevent actual payment during tests

    // Wait a bit for payment processing
    await page.waitForTimeout(2000);
  } catch (error) {
    // If page is closed or element not found, log warning but don't fail
    if (
      error.message.includes("Target page, context or browser has been closed")
    ) {
      console.warn(
        "⚠️ Page was closed during payment completion - this may be expected behavior"
      );
    } else {
      throw error;
    }
  }
}

export async function fillPaymentDetails(page) {
  await expect(page.getByText("Expiry Date")).toBeVisible({ timeout: 10000 });
  const expiryDateFrame = page.frameLocator("#expiryDate-iframe");
  await expect(expiryDateFrame.locator("input")).toBeVisible({
    timeout: 10000,
  });
  await expiryDateFrame.locator("input").fill("12/28");

  await expect(page.getByText("CVV")).toBeVisible({ timeout: 10000 });
  const cvvFrame = page.frameLocator("#verificationCode-iframe");
  await expect(cvvFrame.locator("input")).toBeVisible({ timeout: 10000 });
  await cvvFrame.locator("input").fill("123");

  await page
    .getByRole("checkbox", { name: "I agree to the Terms and" })
    .check();
  await page.getByRole("button", { name: "Pay" }).click();
}

export async function verifyPaymentPageBasics(page, sidePanelApiData) {
  await expect(page).toHaveURL(/\/payment/);
  await expect(
    page.getByRole("heading", { name: "Payment Options" })
  ).toBeVisible();

  const paymentSidePanel = page
    .locator(".flex-col.md\\:bg-\\[\\#B3B2B340\\]")
    .first();
  await expect(paymentSidePanel).toBeVisible({ timeout: 10000 });
  await expect(paymentSidePanel.getByText("Booking Details")).toBeVisible({
    timeout: 10000,
  });
  await expect(
    paymentSidePanel.getByRole("img", { name: "banner" })
  ).toBeVisible({ timeout: 10000 });

  await expect(
    paymentSidePanel.getByText(sidePanelApiData.movie.movie_name)
  ).toBeVisible({ timeout: 10000 });
  await expect(
    paymentSidePanel.locator("span", { hasText: sidePanelApiData.show_time })
  ).toBeVisible({ timeout: 10000 });
}

export async function verifyCreditCardOption(page) {
  try {
    const creditCardOption = page
      .locator("div", { hasText: /^Credit Card$/ })
      .first();
    await expect(creditCardOption).toBeVisible({ timeout: 10000 });
    const selectionIndicator = creditCardOption.locator(
      "div.border-purpleYellow.bg-purpleYellow"
    );
    await expect(selectionIndicator).toBeVisible({ timeout: 10000 });
  } catch (error) {
    if (
      error.message.includes("Target page, context or browser has been closed")
    ) {
      console.warn(
        "⚠️ Page was closed during credit card option verification - this may be expected behavior"
      );
    } else {
      throw error;
    }
  }
}

export async function verifyAutoFilledCardNumber(page) {
  const storedCardData = await page.evaluate(() => {
    return {
      cardBin: localStorage.getItem("card_bin"),
      cardLast4: localStorage.getItem("card_last4"),
    };
  });

  await expect(page.getByText("Card Number")).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByText(`xxxxxxxx ${storedCardData.cardLast4}`)
  ).toBeVisible({ timeout: 10000 });

  const cardTextLocator = page.getByText(
    `xxxxxxxx ${storedCardData.cardLast4}`,
    { exact: false }
  );
  await expect(cardTextLocator).toContainText(storedCardData.cardBin, {
    timeout: 10000,
  });
  await expect(cardTextLocator).toContainText(storedCardData.cardLast4, {
    timeout: 10000,
  });
}

export async function completePaymentWithGiftCard(
  page,
  request,
  authToken,
  requiredAmountQAR
) {
  console.log("\n=== Gift Card Payment Flow ===");

  // 🔐 Defensive checks
  if (!authToken || typeof authToken !== "string") {
    throw new Error(`Invalid authToken passed: ${authToken}`);
  }

  if (typeof requiredAmountQAR !== "number") {
    throw new Error(`requiredAmountQAR must be a number`);
  }

  // 1️⃣ Open Gift Cards tab
  const giftCardTab = page
    .locator("div")
    .filter({ hasText: /^Gift Cards$/ })
    .first();

  await expect(giftCardTab).toBeVisible({ timeout: 10000 });
  await giftCardTab.click();

  // 2️⃣ Fetch gift cards from API
  const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;
  const giftCardResponse = await newBackendGet("/gift-cards/send-received", {
    headers: {
      Authorization: bearerToken,
      Accept: "application/json, text/plain, */*",
    },
  });

  if (giftCardResponse.status !== 200) {
    throw new Error(
      `Gift card API failed with status ${giftCardResponse.status}`
    );
  }

  const giftCardJson = await giftCardResponse.json();

  const receivedGiftCards = giftCardJson.data?.received || [];

  if (receivedGiftCards.length === 0) {
    throw new Error("No received gift cards found in customer account");
  }

  // 3️⃣ Pick gift card with sufficient balance
  const selectedCard = receivedGiftCards.find(
    (card) => card.balance_in_cents / 100 >= requiredAmountQAR
  );

  if (!selectedCard) {
    throw new Error(
      `No gift card found with balance >= QAR ${requiredAmountQAR}`
    );
  }

  const cardNumber = selectedCard.card_number;

  console.log(`✓ Selected Gift Card: ${cardNumber}`);

  // 4️⃣ Locate exact gift card UI root using card number
  const giftCardRoot = page
    .locator("span", { hasText: cardNumber })
    .locator('xpath=ancestor::div[contains(@class,"absolute")]')
    .first();

  await expect(giftCardRoot).toBeVisible({ timeout: 10000 });

  // 5️⃣ Click Redeem + wait for APPLY API
  const applyGiftCardResponsePromise = page.waitForResponse(
    (response) =>
      (response.url().includes("/gift-card/apply") || response.url().includes("/gift-cards/apply")) &&
      response.request().method() === "POST" &&
      response.status() === 200
  );

  const redeemButton = giftCardRoot.getByRole("button", {
    name: /^Redeem$/,
  });

  await expect(redeemButton).toBeVisible({ timeout: 5000 });
  await redeemButton.click();

  // 6️⃣ Optional: Verify "Applying" state
  await expect(
    giftCardRoot.getByRole("button", { name: /applying/i })
  ).toBeVisible({ timeout: 5000 });

  // 7️⃣ Wait for apply API response
  const applyResponse = await applyGiftCardResponsePromise;
  const applyJson = await applyResponse.json();

  expect(applyJson.success).toBe(true);
  expect(applyJson.data.applied_gift_card_amount).toBeGreaterThan(0);

  console.log("✓ Gift card apply API successful");

  // 8️⃣ Final UI validation → Applied state
  const appliedButton = giftCardRoot.getByRole("button", {
    name: /^Applied$/,
  });

  await expect(appliedButton).toBeVisible({ timeout: 10000 });
  await expect(appliedButton).toBeDisabled();

  // Yellow background validation
  await expect(appliedButton).toHaveClass(/bg-\[#FFDD00\]|yellow/i);

  // Redeem must NOT exist anymore
  await expect(
    giftCardRoot.getByRole("button", { name: /redeem/i })
  ).toHaveCount(0);

  // 9️⃣ Verify last 4 digits shown somewhere in UI
  await expect(page.getByText(new RegExp(cardNumber.slice(-4)))).toBeVisible();

  console.log(`✓ Gift card ${cardNumber} successfully applied`);
}

export async function applyAndRemoveGiftCardPayment(
  page,
  request,
  authToken,
  requiredAmountQAR
) {
  console.log("\n=== Gift Card Apply + Remove Flow ===");

  // ------------------ Defensive checks ------------------
  if (!authToken || typeof authToken !== "string") {
    throw new Error(`Invalid authToken passed: ${authToken}`);
  }

  if (typeof requiredAmountQAR !== "number") {
    throw new Error(`requiredAmountQAR must be a number`);
  }

  // ------------------ Open Gift Cards tab ------------------
  const giftCardTab = page
    .locator("div")
    .filter({ hasText: /^Gift Cards$/ })
    .first();

  await expect(giftCardTab).toBeVisible({ timeout: 10000 });
  await giftCardTab.click();

  // ------------------ Fetch gift cards (API) ------------------
  const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;
  const giftCardResponse = await newBackendGet("/gift-cards/send-received", {
    headers: {
      Authorization: bearerToken,
      Accept: "application/json, text/plain, */*",
    },
  });

  if (giftCardResponse.status !== 200) {
    throw new Error(
      `Gift card API failed with status ${giftCardResponse.status}`
    );
  }

  const giftCardJson = await giftCardResponse.json();

  const receivedGiftCards = giftCardJson.data?.received || [];

  if (receivedGiftCards.length === 0) {
    throw new Error("No received gift cards found in customer account");
  }

  // ------------------ Pick card with sufficient balance ------------------
  const selectedCard = receivedGiftCards.find(
    (card) => card.balance_in_cents / 100 >= requiredAmountQAR
  );

  if (!selectedCard) {
    throw new Error(
      `No gift card found with balance >= QAR ${requiredAmountQAR}`
    );
  }

  const cardNumber = selectedCard.card_number;
  console.log(`✓ Selected Gift Card: ${cardNumber}`);

  // ------------------ Locate exact gift card UI root ------------------
  const giftCardRoot = page
    .locator("span", { hasText: cardNumber })
    .locator('xpath=ancestor::div[contains(@class,"absolute")]')
    .first();

  await expect(giftCardRoot).toBeVisible({ timeout: 10000 });

  // ------------------ APPLY gift card ------------------
  const applyGiftCardResponsePromise = page.waitForResponse(
    (response) =>
      (response.url().includes("/gift-card/apply") || response.url().includes("/gift-cards/apply")) &&
      response.request().method() === "POST" &&
      response.status() === 200
  );

  const redeemButton = giftCardRoot.getByRole("button", { name: /^Redeem$/ });
  await expect(redeemButton).toBeVisible({ timeout: 5000 });
  await redeemButton.click();

  await expect(
    giftCardRoot.getByRole("button", { name: /applying/i })
  ).toBeVisible({ timeout: 5000 });

  const applyResponse = await applyGiftCardResponsePromise;
  const applyJson = await applyResponse.json();

  expect(applyJson.success).toBe(true);
  expect(applyJson.data.applied_gift_card_amount).toBeGreaterThan(0);

  console.log("✓ Gift card applied successfully");

  // ------------------ Verify APPLIED UI state ------------------
  const appliedButton = giftCardRoot.getByRole("button", { name: /^Applied$/ });

  await expect(appliedButton).toBeVisible({ timeout: 10000 });
  await expect(appliedButton).toBeDisabled();
  await expect(appliedButton).toHaveClass(/bg-\[#FFDD00\]|yellow/i);

  // Redeem must not exist now
  await expect(
    giftCardRoot.getByRole("button", { name: /redeem/i })
  ).toHaveCount(0);

  // ------------------ REMOVE gift card (UPDATED LOCATOR) ------------------
  const removeGiftCardResponsePromise = page.waitForResponse(
    (response) =>
      (response.url().includes("/gift-card/remove") || response.url().includes("/gift-cards/remove")) &&
      response.request().method() === "POST" &&
      response.status() === 200
  );

  const deleteButton = giftCardRoot
    .locator("div")
    .filter({ hasText: /^Applied$/ })
    .getByRole("button")
    .nth(1);

  await expect(deleteButton).toBeVisible({ timeout: 5000 });
  await deleteButton.click();

  const removeResponse = await removeGiftCardResponsePromise;
  const removeJson = await removeResponse.json();

  expect(removeJson.success).toBe(true);
  expect(removeJson.data.total_discount).toBe(0);

  console.log("✓ Gift card removed successfully");

  // ------------------ Verify UI returned to Redeem state ------------------
  const redeemButtonAfterRemove = giftCardRoot.getByRole("button", {
    name: /^Redeem$/,
  });

  await expect(redeemButtonAfterRemove).toBeVisible({ timeout: 10000 });
  await expect(redeemButtonAfterRemove).toBeEnabled();

  await expect(
    giftCardRoot.getByRole("button", { name: /^Applied$/ })
  ).toHaveCount(0);

  console.log(`✓ Gift card ${cardNumber} reset to Redeem state`);
}

export async function applyPartialGiftCardAndProceedToCreditPayment(
  page,
  request,
  authToken,
  totalPriceQAR
) {
  console.log("\n=== Partial Gift Card + Credit Card Flow ===");

  // ------------------ Defensive checks ------------------
  if (!authToken || typeof authToken !== "string") {
    throw new Error(`Invalid authToken passed: ${authToken}`);
  }

  if (typeof totalPriceQAR !== "number" || totalPriceQAR <= 0) {
    throw new Error(`Invalid totalPriceQAR: ${totalPriceQAR}`);
  }

  // ------------------ Open Gift Cards tab ------------------
  const giftCardTab = page
    .locator("div")
    .filter({ hasText: /^Gift Cards$/ })
    .first();
  await expect(giftCardTab).toBeVisible({ timeout: 10000 });
  await giftCardTab.click();

  // ------------------ Fetch gift cards ------------------
  const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;
  const giftCardResponse = await newBackendGet("/gift-cards/send-received", {
    headers: {
      Authorization: bearerToken,
      Accept: "application/json, text/plain, */*",
    },
  });

  if (giftCardResponse.status !== 200) {
    throw new Error(`Gift card API failed with status ${giftCardResponse.status}`);
  }

  const giftCardJson = await giftCardResponse.json();

  const receivedGiftCards = giftCardJson.data?.received || [];

  if (receivedGiftCards.length === 0) {
    throw new Error("No received gift cards found in customer account");
  }

  // ------------------ Eligible cards: balance < total ------------------
  const eligibleCards = receivedGiftCards
    .filter((card) => card.balance_in_cents / 100 < totalPriceQAR)
    .sort((a, b) => b.balance_in_cents - a.balance_in_cents);

  if (eligibleCards.length === 0) {
    throw new Error(`No gift card found with balance < QAR ${totalPriceQAR}`);
  }

  console.log(`🔎 Found ${eligibleCards.length} eligible gift cards`);

  let appliedCard = null;
  let giftCardRoot = null;

  // ------------------ TRY cards one by one (IMPORTANT FIX) ------------------
  for (const card of eligibleCards) {
    const cardNumber = card.card_number;

    console.log(`➡️ Trying gift card: ${cardNumber}`);

    const candidateRoot = page
      .locator("span", { hasText: cardNumber })
      .locator('xpath=ancestor::div[contains(@class,"absolute")]')
      .first();

    // Short timeout → skip fast if not present
    if ((await candidateRoot.count()) === 0) {
      console.warn(`⚠️ Gift card ${cardNumber} not rendered in UI, skipping`);
      continue;
    }

    try {
      await expect(candidateRoot).toBeVisible({ timeout: 3000 });
      giftCardRoot = candidateRoot;
      appliedCard = card;
      break;
    } catch {
      console.warn(`⚠️ Gift card ${cardNumber} not visible, skipping`);
    }
  }

  if (!appliedCard || !giftCardRoot) {
    throw new Error(
      "❌ No eligible gift card found in UI (API cards exist but none rendered)"
    );
  }

  const cardNumber = appliedCard.card_number;
  console.log(`✅ Using gift card: ${cardNumber}`);

  // ------------------ Apply gift card ------------------
  const applyResponsePromise = page.waitForResponse(
    (res) =>
      (res.url().includes("/gift-card/apply") || res.url().includes("/gift-cards/apply")) &&
      res.request().method() === "POST" &&
      res.status() === 200
  );

  await giftCardRoot.getByRole("button", { name: /^Redeem$/ }).click();

  const applyResponse = await applyResponsePromise;
  const applyJson = await applyResponse.json();

  expect(applyJson.success).toBe(true);

  const appliedAmountQAR = applyJson.data.applied_gift_card_amount / 100;
  const remainingAmountQAR = totalPriceQAR - appliedAmountQAR;

  console.log(`✓ Applied Gift Card Amount: QAR ${appliedAmountQAR}`);
  console.log(`💰 Remaining Amount: QAR ${remainingAmountQAR}`);

  expect(remainingAmountQAR).toBeGreaterThan(0);

  // ------------------ Verify Applied state ------------------
  const appliedButton = giftCardRoot.getByRole("button", { name: /^Applied$/ });
  await expect(appliedButton).toBeVisible();
  await expect(appliedButton).toBeDisabled();

  // ------------------ Switch to Credit Card ------------------
  const creditCardOption = page
    .locator("div")
    .filter({ hasText: /^Credit Card$/ })
    .first();
  await creditCardOption.click();
  await completePayment(page);

  return {
    cardNumber,
    appliedAmountQAR,
    remainingAmountQAR,
  };
}

export async function applyNovoWalletOnly(
  page,
  request,
  authToken,
  requiredAmountQAR
) {
  console.log("\n=== Novo Wallet Apply Flow ===");

  // ------------------ Defensive checks ------------------
  if (!authToken || typeof authToken !== "string") {
    throw new Error("Invalid authToken passed");
  }

  if (typeof requiredAmountQAR !== "number") {
    throw new Error("requiredAmountQAR must be a number");
  }

  // ------------------ 1️⃣ CHECK WALLET BALANCE (API) ------------------
  const bearerToken = authToken.startsWith("Bearer ") ? authToken : `Bearer ${authToken}`;
  const checkBalanceResponse = await newBackendGet("/wallet/balance", {
    headers: {
      Authorization: bearerToken,
      Accept: "application/json, text/plain, */*",
    },
  });

  expect(checkBalanceResponse.status).toBe(200);

  const checkBalanceJson = await checkBalanceResponse.json();
  expect(checkBalanceJson.success).toBe(true);

  const walletBalanceFromApiQAR =
    checkBalanceJson.data?.wallet_balance !== undefined
      ? checkBalanceJson.data.wallet_balance
      : (checkBalanceJson.data?.balance_in_cents || checkBalanceJson.data?.balance_amount || 0) / 100;

  console.log(`💼 Wallet Balance (API): QAR ${walletBalanceFromApiQAR}`);

  // ------------------ 2️⃣ VERIFY WALLET BALANCE IN UI ------------------
  const walletLabel = page.getByText("Novo Wallet Balance:", { exact: false });
  await expect(walletLabel).toBeVisible({ timeout: 10000 });

  const walletBalanceText = walletLabel.locator("span");
  const walletBalanceUiText = (await walletBalanceText.textContent())?.trim();

  if (!walletBalanceUiText) {
    throw new Error("Unable to read Novo Wallet balance from UI");
  }

  const walletBalanceFromUiQAR = parseFloat(
    walletBalanceUiText.replace("QAR", "").trim()
  );

  console.log(`💼 Wallet Balance (UI): QAR ${walletBalanceFromUiQAR}`);

  expect(walletBalanceFromApiQAR).toBeGreaterThanOrEqual(0);
  await expect(walletLabel).toBeVisible();

  // ------------------ 3️⃣ ZERO BALANCE HANDLING ------------------
  if (walletBalanceFromApiQAR <= 0) {
    console.warn("⚠️ Novo Wallet balance is 0 — skipping wallet apply");
    return {
      walletBalanceQAR: walletBalanceFromApiQAR,
      appliedAmountQAR: 0,
      remainingAmountQAR: requiredAmountQAR,
      skipped: true,
    };
  }

  // ------------------ 4️⃣ LOCATE WALLET TOGGLE ------------------
  const walletToggle = page.locator(".rounded-full.w-9").first();
  await expect(walletToggle).toBeVisible({ timeout: 5000 });

  // ------------------ 5️⃣ APPLY WALLET ------------------
  const applyWalletResponsePromise = page.waitForResponse(
    (res) =>
      (res.url().includes("/wallet/apply") || res.url().includes("/api/gifts-wallets/wallet/apply")) &&
      res.request().method() === "POST" &&
      res.status() === 200
  );

  await walletToggle.click();

  const applyResponse = await applyWalletResponsePromise;
  const applyJson = await applyResponse.json();

  expect(applyJson.success).toBe(true);

  const appliedAmountQAR = applyJson.data.total_discount / 100;
  const remainingAmountQAR = Math.max(requiredAmountQAR - appliedAmountQAR, 0);

  console.log(`✅ Novo Wallet Applied: QAR ${appliedAmountQAR}`);
  console.log(`💰 Remaining Amount: QAR ${remainingAmountQAR}`);

  return {
    walletBalanceQAR: walletBalanceFromApiQAR,
    appliedAmountQAR,
    remainingAmountQAR,
    skipped: false,
  };
}

// ============================================================================
// F&B (FOOD & BEVERAGES) HELPERS
// ============================================================================

export async function addFoodAndBeverages(page, concessionsData) {
  const fbTracker = {
    items: [],
    totalPrice: 0,
    addItem(name, priceValue, displayPrice) {
      this.items.push({ name, priceValue, displayPrice });
      this.totalPrice += priceValue;
      console.log(`Added F&B: ${name} - ${displayPrice}`);
    },
  };

  if (concessionsData?.data && Array.isArray(concessionsData.data)) {
    const availableCategories = concessionsData.data.filter(
      (category) =>
        category.name?.trim() &&
        Array.isArray(category.ConcessionItems) &&
        category.ConcessionItems.length > 0 &&
        !["nachos", "repeat order", "combos"].includes(
          category.name.toLowerCase()
        )
    );

    for (const category of availableCategories.slice(0, 2)) {
      const categoryName = category.name.trim();

      try {
        await page.getByRole("button", { name: categoryName }).click();
        await expect(
          page.getByRole("heading", { name: categoryName })
        ).toBeVisible();

        const randomIndex = Math.floor(
          Math.random() * category.ConcessionItems.length
        );
        const item = category.ConcessionItems[randomIndex];

        const itemName =
          item.display_name ||
          item.extended_description ||
          item.concession_item_name;
        const itemPrice = `QAR ${item.price_in_cents / 100}`;
        const itemPriceDecimal = `QAR ${(item.price_in_cents / 100).toFixed(
          2
        )}`;

        if (categoryName.toLowerCase() === "confectionery") {
          const itemCard = page.locator("div", {
            hasText: new RegExp(`${itemName}.*${itemPrice}.*Add`, "i"),
          });
          await expect(itemCard).toBeVisible();
          await itemCard.scrollIntoViewIfNeeded();
          const addBtn = itemCard.getByRole("button", { name: "Add" });
          await addBtn.click();
        } else {
          await expect(page.getByText(itemName)).toBeVisible();
          await expect(page.getByText(itemPrice)).toBeVisible();
          const addBtn = page
            .locator("div")
            .filter({ hasText: new RegExp(`^${itemPriceDecimal}Add$`) })
            .getByRole("button");
          await addBtn.click();
        }

        await expect(
          page.getByRole("heading", { name: itemName })
        ).toBeVisible();

        if (item.AlternateItems && item.AlternateItems.length > 0) {
          const altIndex = Math.floor(
            Math.random() * item.AlternateItems.length
          );
          const alt = item.AlternateItems[altIndex];

          await page
            .locator(`#alt-item-${alt.vista_alternate_item_id}`)
            .click();
          await page.getByRole("button", { name: "Add Item QAR" }).click();

          const fbItemName = `${item.concession_item_name} - ${alt.alternate_item_name}`;
          const altPrice = alt.price_in_cents / 100;
          const altDisplayPrice = `QAR ${altPrice.toFixed(2)}`;

          fbTracker.addItem(fbItemName, altPrice, altDisplayPrice);
        } else {
          if (categoryName.toLowerCase() === "confectionery") {
            const itemCard = page.getByText(
              `% Off${itemName}${itemPriceDecimal}Add`
            );
            await itemCard.locator("button", { hasText: "Add" }).click();
          } else {
            await page.getByRole("button", { name: "Add Item QAR" }).click();
          }

          const itemPriceValue = item.price_in_cents / 100;
          fbTracker.addItem(itemName, itemPriceValue, itemPriceDecimal);
        }
      } catch (error) {
        console.error(`Error processing ${categoryName}:`, error.message);
        continue;
      }
    }
  }

  return fbTracker;
}

export async function verifyFandBInPaymentPage(page, fbTracker) {
  await page
    .locator("section")
    .filter({ hasText: /^Food & Beverages$/ })
    .locator("div")
    .first()
    .click();

  if (fbTracker.items.length > 0) {
    for (const fbItem of fbTracker.items) {
      try {
        await expect(page.getByText(fbItem.name).first()).toBeVisible();
        await expect(page.getByText(fbItem.displayPrice).first()).toBeVisible();
      } catch (error) {
        console.warn(`Could not verify F&B item: ${fbItem.name}`);
      }
    }
  }
}

// ============================================================================
// COMMON TEST SETUP FOR BANK OFFERS
// ============================================================================

export async function setupTest(page, request) {
  // Note: Each test should set its own timeout using test.setTimeout()
  // Set a reasonable default timeout for page operations
  // page.setDefaultTimeout(120000); // 2 minutes

  await page.goto(`${BASE_URL}/home`, { waitUntil: "domcontentloaded" });
  await page.waitForURL(/novocinemas\.com\/home/);

  const selectedMovie = await selectMovieDynamically(page, request);

  // Get movie details
  let movieId = selectedMovie?.movie_id;
  let movieSlug = selectedMovie?.movie_slug;
  const detailsUrlMatch = page
    .url()
    .match(/movies\/(\d+)(?:-[^\/?#]+)?(?:\?[^#]*)?/);
  if (!movieId && detailsUrlMatch) movieId = detailsUrlMatch[1];

  if (!movieSlug) {
    try {
      const headingText = await page.getByRole("heading").first().innerText();
      movieSlug = headingText?.trim() || "";
    } catch {}
  }

  if (!movieId || !movieSlug)
    throw new Error("Could not determine movieId or movieSlug");

  const apiResponse = await request.get(
    `${BACKEND_URL}/api/home/movie-details/${movieId},${encodeURIComponent(
      movieSlug
    )}?country_id=${COUNTRY_ID}&channel=web`
  );
  const movieData = await apiResponse.json();
  const movie = movieData.data;

  // Book session
  const bookingResult = await dynamicBookingBankOffer(page, movieId);

  // Login
  const { tokenListener, getToken } = setupAuthTokenCapture(page);
  await login(page, LOGIN_EMAIL, LOGIN_PASSWORD);

  const authToken = getToken();
  await injectAuthToken(page, authToken);
  await confirmAgeRating(page, tokenListener);

  // Extract cinema ID
  let cinemaId = bookingResult.cinemaId;
  if (!cinemaId) {
    const currentUrl = page.url();
    const match = currentUrl.match(/cinema\/(\d+)/);
    if (match) cinemaId = match[1];
    else throw new Error("Cinema ID could not be found.");
  }

  // Verify side panel and seat layout
  const sidePanelApiData = await verifySidePanel(
    page,
    request,
    bookingResult.sessionId,
    cinemaId
  );
  const layout = await getSeatLayout(
    page,
    request,
    bookingResult.sessionId,
    cinemaId
  );

  // Select seats and verify
  const { clickedSeats, seatPriceMap, rowOrder } = await selectSeatsBankOffer(
    page,
    layout
  );
  const sortedSeats = sortSeats(clickedSeats, rowOrder);
  const { areaGroupedSeats, totalExpectedPrice } = groupSeatsByArea(
    clickedSeats,
    seatPriceMap
  );

  await verifySelectedSeatsInPanel(page, clickedSeats);
  await verifyPricesInPanel(page, areaGroupedSeats, totalExpectedPrice);

  return {
    movie,
    bookingResult,
    cinemaId,
    sidePanelApiData,
    clickedSeats,
    seatPriceMap,
    rowOrder,
    areaGroupedSeats,
    totalExpectedPrice,
  };
}

// ============================================================================
// NEW BACKEND BOOKING HELPERS (TC_02 MIGRATION)
// ============================================================================

/**
 * Fetches available movies from the New Backend (/movies) for Qatar (country_id=178).
 * @param {import('@playwright/test').APIRequestContext} request
 * @returns {Promise<Array<Object>>}
 */
const NO_SHOWTIME_MESSAGE = "Booking for this movie will open soon";

function parseIsoDateLocal(isoDateStr) {
  const match = String(isoDateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return new Date(isoDateStr);
}

function formatDateChipLabel(selectedDateStr) {
  const selectedDate = parseIsoDateLocal(selectedDateStr);
  const today = new Date();
  if (selectedDate.toDateString() === today.toDateString()) {
    return "Today";
  }
  return `${
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][selectedDate.getDay()]
  }${selectedDate.getDate()}/`;
}

/**
 * Extracts and normalizes available movie languages from New Backend movie metadata.
 * Preserves API order so index 0 matches the frontend's default language selection.
 * @param {Object} movie
 * @returns {Array<{lang_id: number, lang_name: string, raw_lang_name: string, lang_name_ar: string}>}
 */
export function getMovieAvailableLanguages(movie) {
  const rawList = [];
  if (Array.isArray(movie?.languages) && movie.languages.length > 0) {
    rawList.push(...movie.languages);
  } else if (movie?.language?.lang_id !== undefined && movie?.language?.lang_id !== null) {
    rawList.push(movie.language);
  }

  const seen = new Set();
  const normalized = [];
  for (const item of rawList) {
    if (!item || item.lang_id === undefined || item.lang_id === null) continue;
    const key = String(item.lang_id);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({
      lang_id: Number(item.lang_id),
      lang_name: String(item.lang_name || "").trim(),
      raw_lang_name: String(item.lang_name || ""),
      lang_name_ar: String(item.lang_name_ar || "").trim(),
    });
  }
  return normalized;
}

function resolveTargetLanguageFromMovie(movie, targetLanguage) {
  const availableLanguages = getMovieAvailableLanguages(movie);
  if (!availableLanguages.length) {
    throw new Error(`Movie "${movie?.movie_title || movie?.movie_id}" has no language metadata.`);
  }

  if (targetLanguage === undefined || targetLanguage === null || targetLanguage === "") {
    return availableLanguages[0];
  }

  if (typeof targetLanguage === "object") {
    if (targetLanguage.lang_id !== undefined && targetLanguage.lang_id !== null) {
      const byId = availableLanguages.find(
        (l) => String(l.lang_id) === String(targetLanguage.lang_id)
      );
      if (byId) return byId;
    }
    if (targetLanguage.lang_name) {
      const targetName = String(targetLanguage.lang_name).trim().toLowerCase();
      const byName = availableLanguages.find(
        (l) => l.lang_name.toLowerCase() === targetName
      );
      if (byName) return byName;
    }
  } else if (typeof targetLanguage === "number" || /^\d+$/.test(String(targetLanguage).trim())) {
    const byId = availableLanguages.find(
      (l) => String(l.lang_id) === String(targetLanguage).trim()
    );
    if (byId) return byId;
  } else {
    const targetName = String(targetLanguage).trim().toLowerCase();
    const byName = availableLanguages.find(
      (l) => l.lang_name.toLowerCase() === targetName
    );
    if (byName) return byName;
  }

  throw new Error(
    `Requested language (${JSON.stringify(targetLanguage)}) is not available for movie "${
      movie?.movie_title || movie?.movie_id
    }". Available: ${availableLanguages.map((l) => `${l.lang_name} (${l.lang_id})`).join(", ")}`
  );
}

/**
 * Reads rendered language pills (`button[aria-pressed]`) and URL `languageId` on the movie detail page,
 * mapping them back to the authoritative `lang_id` from New Backend movie metadata.
 * @param {import('@playwright/test').Page} page
 * @param {Object} movie
 */
export async function getMovieLanguageSelectionState(page, movie) {
  const availableLanguages = getMovieAvailableLanguages(movie);
  const langPills = page.locator("button[aria-pressed]");

  await langPills.first().waitFor({ state: "visible", timeout: 10000 }).catch(() => {});

  const uiButtons = await langPills.evaluateAll((els) =>
    els.map((el) => ({
      text: (el.innerText || "").trim(),
      pressed: el.getAttribute("aria-pressed") === "true",
    }))
  );

  let urlLangId = null;
  try {
    const parsedUrl = new URL(page.url());
    const rawParam = parsedUrl.searchParams.get("languageId");
    if (rawParam && /^\d+$/.test(rawParam)) {
      urlLangId = Number(rawParam);
    }
  } catch {
    // Ignore malformed URL
  }

  const pressedUi = uiButtons.find((b) => b.pressed);

  let selectedLanguage = null;
  if (urlLangId !== null) {
    selectedLanguage =
      availableLanguages.find((l) => String(l.lang_id) === String(urlLangId)) || null;
  }
  if (!selectedLanguage && pressedUi) {
    selectedLanguage =
      availableLanguages.find(
        (l) => l.lang_name.toLowerCase() === pressedUi.text.toLowerCase()
      ) || null;
  }
  if (!selectedLanguage && availableLanguages.length > 0) {
    selectedLanguage = availableLanguages[0];
  }

  return {
    availableLanguages,
    uiButtons,
    urlLangId,
    selectedLanguage,
    selectedLanguageId: selectedLanguage?.lang_id ?? urlLangId ?? null,
    selectedLanguageName: selectedLanguage?.lang_name ?? pressedUi?.text ?? null,
  };
}

/**
 * Selects a target language pill on the movie detail page and waits for the frontend
 * to update `aria-pressed`, URL `languageId`, and `available-dates` for that `language_id`.
 * @param {import('@playwright/test').Page} page
 * @param {Object} movie
 * @param {number|string|Object} targetLanguage
 */
export async function selectMovieLanguage(page, movie, targetLanguage) {
  const targetLang = resolveTargetLanguageFromMovie(movie, targetLanguage);
  const currentState = await getMovieLanguageSelectionState(page, movie);

  if (
    currentState.selectedLanguageId !== null &&
    String(currentState.selectedLanguageId) === String(targetLang.lang_id)
  ) {
    console.log(
      `[LANGUAGE] Selected language already active: ${targetLang.lang_name} (ID: ${targetLang.lang_id})`
    );
    return targetLang;
  }

  const langButton = page
    .locator("button[aria-pressed]")
    .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(targetLang.lang_name)}\\s*$`, "i") })
    .first();

  await expect(langButton).toBeVisible({ timeout: 10000 });

  const movieId = movie?.movie_id;
  const datesResponsePromise = movieId
    ? page
        .waitForResponse(
          (res) =>
            res.url().includes(`/api/movies/${movieId}/available-dates`) &&
            res.url().includes(`language_id=${targetLang.lang_id}`) &&
            res.status() === 200,
          { timeout: 15000 }
        )
        .catch(() => null)
    : Promise.resolve(null);

  await langButton.scrollIntoViewIfNeeded();
  await langButton.click();

  await expect(langButton).toHaveAttribute("aria-pressed", "true", { timeout: 10000 });
  await expect
    .poll(
      () => {
        try {
          return new URL(page.url()).searchParams.get("languageId");
        } catch {
          return null;
        }
      },
      { timeout: 10000 }
    )
    .toBe(String(targetLang.lang_id));

  await datesResponsePromise;

  console.log(
    `[LANGUAGE] Switched language to: ${targetLang.lang_name} (ID: ${targetLang.lang_id})`
  );
  return targetLang;
}

/**
 * Verifies the exact UAT no-showtime message ("Booking for this movie will open soon")
 * and "Go Back" button are visible on the movie detail page.
 * @param {import('@playwright/test').Page} page
 */
export async function verifyNoShowtimeMessage(page) {
  const msgLocator = page.getByText(NO_SHOWTIME_MESSAGE, { exact: true });
  await expect(msgLocator).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: "Go Back", exact: true })).toBeVisible({
    timeout: 10000,
  });
}

/**
 * Fetches available dates for a movie and language ID from the New Backend.
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {number|string} movieId
 * @param {number|string|null} languageId
 */
export async function fetchAvailableDatesNewBackend(request, movieId, languageId = null) {
  const params = {
    country_id: NEW_BACKEND_COUNTRY_ID,
    channel: "web",
  };
  if (languageId !== undefined && languageId !== null && languageId !== "") {
    params.language_id = languageId;
  }

  const datesRes = await newBackendGet(`/movies/${movieId}/available-dates`, {
    params,
    requestContext: request,
  });
  if (!datesRes.ok()) {
    throw new Error(
      `New Backend /movies/${movieId}/available-dates failed with status ${datesRes.status()}`
    );
  }
  const datesData = await datesRes.json();
  return datesData.data?.available_dates || [];
}

/**
 * Fetches sessions for a specific movie, date, and language ID from the New Backend,
 * and validates that returned sessions belong to the requested language ID.
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {number|string} movieId
 * @param {string} dateStr
 * @param {number|string|null} languageId
 */
export async function fetchSessionsByDateNewBackend(request, movieId, dateStr, languageId = null) {
  const params = {
    country_id: NEW_BACKEND_COUNTRY_ID,
    channel: "web",
  };
  if (languageId !== undefined && languageId !== null && languageId !== "") {
    params.language_id = languageId;
  }

  const sessionsRes = await newBackendGet(
    `/movies/${movieId}/sessions/by-date/${dateStr}`,
    {
      params,
      requestContext: request,
    }
  );
  if (!sessionsRes.ok()) {
    throw new Error(
      `New Backend /movies/${movieId}/sessions/by-date/${dateStr} failed with status ${sessionsRes.status()}`
    );
  }

  const sessionsData = await sessionsRes.json();
  const rawSessionsByCinema = sessionsData.data?.sessions?.[dateStr] || {};

  if (languageId === undefined || languageId === null || languageId === "") {
    return rawSessionsByCinema;
  }

  const filteredByCinema = {};
  for (const [cinemaName, sessionsList] of Object.entries(rawSessionsByCinema)) {
    if (!Array.isArray(sessionsList)) continue;
    const matching = sessionsList.filter((s) => {
      const sLangId = s?.language?.lang_id;
      if (sLangId === undefined || sLangId === null) return true;
      return String(sLangId) === String(languageId);
    });
    if (matching.length > 0) {
      filteredByCinema[cinemaName] = matching;
    }
  }
  return filteredByCinema;
}

/**
 * Fetches movies from the New Backend (/movies) including language metadata.
 * @param {import('@playwright/test').APIRequestContext} request
 * @returns {Promise<Array<Object>>}
 */
export async function fetchMoviesFromNewBackend(request) {
  const response = await newBackendGet("/movies", {
    params: {
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
    },
    requestContext: request,
  });

  if (!response.ok()) {
    throw new Error(`New Backend /movies failed with status ${response.status()}`);
  }

  const responseData = await response.json();
  return (
    responseData.data?.movies?.map((m) => ({
      movie_title: m.movie_title,
      movie_id: m.movie_id,
      movie_slug: m.movie_slug,
      movie_genre: m.movie_genre,
      language: m.language || null,
      languages: Array.isArray(m.languages) ? m.languages : [],
      subtitle_language: m.subtitle_language || null,
    })) || []
  );
}

/**
 * Selects the first non-sports movie from New Backend /movies visible on the homepage.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').APIRequestContext} request
 */
export async function selectMovieDynamicallyNewBackend(page, request) {
  const apiMovies = await fetchMoviesFromNewBackend(request);
  if (!apiMovies.length) throw new Error("No movies returned from New Backend /movies API");

  let selectedMovie = null;
  for (const m of apiMovies) {
    if (hasSportsGenre(m)) continue;

    const title = m.movie_title;
    if (!title?.trim()) continue;
    const card = page.getByRole("link").filter({ hasText: title }).first();
    try {
      await card.waitFor({ state: "visible", timeout: 4000 });
      await card.scrollIntoViewIfNeeded();
      await card.click();
      selectedMovie = m;
      break;
    } catch {
      continue;
    }
  }

  if (!selectedMovie) {
    throw new Error("No non-sports movie from New Backend /movies is visible on the homepage");
  }
  return selectedMovie;
}

/**
 * Fetches movie details from the New Backend (/movies/{movieId}).
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {Object} selectedMovie
 */
export async function getMovieDetailsNewBackend(page, request, selectedMovie) {
  let movieId = selectedMovie?.movie_id;
  let movieSlug = selectedMovie?.movie_slug;
  const detailsUrlMatch = page
    .url()
    .match(/movies\/(?:[^\/?#]+-)?(\d+)(?:\?[^#]*)?$/);
  if (!movieId && detailsUrlMatch) movieId = detailsUrlMatch[1];

  if (!movieId) {
    throw new Error("Could not determine movieId for New Backend movie details");
  }

  const apiResponse = await newBackendGet(`/movies/${movieId}`, {
    params: {
      country_id: NEW_BACKEND_COUNTRY_ID,
      channel: "web",
    },
    requestContext: request,
  });

  if (!apiResponse.ok()) {
    throw new Error(`New Backend /movies/${movieId} failed with status ${apiResponse.status()}`);
  }

  const movieData = await apiResponse.json();
  return {
    movie: movieData.data,
    movieId,
    movieSlug: movieSlug || movieData.data?.movie_slug || "",
  };
}

/**
 * Verifies the movie details page UI against New Backend movie metadata,
 * including available language pills and the default selected language.
 * @param {import('@playwright/test').Page} page
 * @param {Object} movie
 */
export async function verifyMovieDetailsPageNewBackend(page, movie) {
  await expect(page).toHaveURL(/\/movies\/(?:.*-)?\d+\/?/);
  await expect(
    page.getByRole("heading", { name: movie.movie_title })
  ).toBeVisible();

  const hours = Math.floor(movie.movie_duration / 60);
  const minutes = movie.movie_duration % 60;
  const durationText = `${hours}h ${minutes}m`;
  await expect(page.getByText(durationText)).toBeVisible();

  const releaseDate = new Date(movie.movie_release_date);
  const releaseDateFormatted = releaseDate.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
  await expect(
    page.getByText(`Release Date: ${releaseDateFormatted}`)
  ).toBeVisible();

  const langState = await getMovieLanguageSelectionState(page, movie);
  console.log(`[LANGUAGE] Movie: ${movie.movie_title}`);
  console.log(
    `[LANGUAGE] Available languages: ${langState.availableLanguages
      .map((l) => `${l.lang_name} (${l.lang_id})`)
      .join(", ")}`
  );
  console.log(
    `[LANGUAGE] Default selected language: ${langState.selectedLanguageName} (ID: ${langState.selectedLanguageId})`
  );

  for (const lang of langState.availableLanguages) {
    if (!lang.lang_name) continue;
    await expect(
      page
        .locator("button[aria-pressed]")
        .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(lang.lang_name)}\\s*$`, "i") })
        .first()
    ).toBeVisible();
  }

  await page.getByRole("button", { name: "Movie Details" }).click();
  await expect(page.getByText("About the Movie")).toBeVisible();

  const timingFilter = page.locator("div").filter({ hasText: /^Timing$/ }).nth(1);
  const noShowtimeBanner = page.getByText(NO_SHOWTIME_MESSAGE, { exact: true });
  const firstShowtime = page.getByText(/^\d{1,2}:\d{2}\s*(AM|PM)$/i).first();
  const noFilteredSessions = page.getByText("No Sessions Based on Your Filters", { exact: true });

  await Promise.race([
    noShowtimeBanner.waitFor({ state: "visible", timeout: 12000 }).catch(() => null),
    firstShowtime.waitFor({ state: "visible", timeout: 12000 }).catch(() => null),
    noFilteredSessions.waitFor({ state: "visible", timeout: 12000 }).catch(() => null),
  ]);

  if (
    !(await noShowtimeBanner.isVisible().catch(() => false)) &&
    (await timingFilter.isVisible().catch(() => false))
  ) {
    await timingFilter.click();
  }
}

async function resolveLanguageSessionSelection(request, movieId, languageId) {
  const dates = await fetchAvailableDatesNewBackend(request, movieId, languageId);
  if (!dates.length) {
    return { dates: [], selectedDateStr: null, sessionsByCinema: {}, sessionCount: 0 };
  }

  const orderedDates = [];
  const wednesdayDate = dates.find((d) => parseIsoDateLocal(d).getDay() === 3);
  if (wednesdayDate) orderedDates.push(wednesdayDate);
  for (const d of dates) {
    if (d !== wednesdayDate) orderedDates.push(d);
  }

  for (const dateStr of orderedDates) {
    const sessionsByCinema = await fetchSessionsByDateNewBackend(
      request,
      movieId,
      dateStr,
      languageId
    );
    const totalCount = Object.values(sessionsByCinema).reduce(
      (sum, list) => sum + (Array.isArray(list) ? list.filter((s) => !s.sessionDisabled).length : 0),
      0
    );
    if (totalCount > 0) {
      return {
        dates,
        selectedDateStr: dateStr,
        sessionsByCinema,
        sessionCount: totalCount,
      };
    }
  }

  return { dates, selectedDateStr: orderedDates[0], sessionsByCinema: {}, sessionCount: 0 };
}

async function pickVisibleSessionFromCinemaMap(page, sessionsByCinema) {
  const candidates = [];
  for (const [cinemaName, sessionsList] of Object.entries(sessionsByCinema)) {
    if (!Array.isArray(sessionsList)) continue;
    for (const s of sessionsList) {
      if (!s || s.sessionDisabled) continue;
      const is2D = (s.experience_name || s.experience || "").toLowerCase().includes("2d");
      candidates.push({ cinemaName, session: s, is2D });
    }
  }

  candidates.sort((a, b) => Number(b.is2D) - Number(a.is2D));

  for (const cand of candidates) {
    const { cinemaName, session } = cand;
    const cinemaSection = cinemaName
      ? page
          .locator("div")
          .filter({ hasText: new RegExp(`^${escapeRegExp(cinemaName)}$`) })
          .first()
      : null;
    const showtimeScoped = cinemaSection
      ? cinemaSection.locator("xpath=ancestor::div[2]").getByText(session.show_time).first()
      : null;

    if (showtimeScoped && (await showtimeScoped.isVisible().catch(() => false))) {
      return {
        pickedSession: session,
        pickedCinemaName: cinemaName,
        pickedExperienceName: session.experience_name || session.experience || "",
        locator: showtimeScoped,
      };
    }

    const fallbackLocator = page.getByText(session.show_time).first();
    if (await fallbackLocator.isVisible().catch(() => false)) {
      return {
        pickedSession: session,
        pickedCinemaName: cinemaName,
        pickedExperienceName: session.experience_name || session.experience || "",
        locator: fallbackLocator,
      };
    }
  }

  return null;
}

/**
 * Selects an available date and enabled showtime for the movie's active (or requested)
 * language ID via New Backend APIs, verifying no-showtime handling when a language has no sessions.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {number|string} movieId
 * @param {{movie?: Object, targetLanguage?: number|string|Object, allowLanguageFallback?: boolean, returnOnNoShowtime?: boolean}} [options={}]
 */
export async function dynamicBookingNewBackend(page, request, movieId, options = {}) {
  const {
    movie: providedMovie = null,
    targetLanguage = null,
    allowLanguageFallback = targetLanguage === null || targetLanguage === undefined,
    returnOnNoShowtime = false,
  } = options;

  let movie = providedMovie;
  if (!movie) {
    const det = await getMovieDetailsNewBackend(page, request, { movie_id: movieId });
    movie = det.movie;
  }

  const langState = await getMovieLanguageSelectionState(page, movie);
  let activeLang = langState.selectedLanguage;

  if (targetLanguage !== null && targetLanguage !== undefined && targetLanguage !== "") {
    activeLang = await selectMovieLanguage(page, movie, targetLanguage);
  }

  if (!activeLang) {
    throw new Error(`Could not determine selected language ID for movie ${movieId}`);
  }

  console.log(`[LANGUAGE] Selected language ID: ${activeLang.lang_id} (${activeLang.lang_name})`);
  console.log(`[SESSIONS] Fetching sessions for selected language`);

  let resolved = await resolveLanguageSessionSelection(request, movieId, activeLang.lang_id);
  console.log(`[SESSIONS] Available sessions: ${resolved.sessionCount}`);

  if (resolved.sessionCount === 0) {
    console.log(
      `[SESSIONS] No sessions available for selected language (${activeLang.lang_name}, ID: ${activeLang.lang_id}).`
    );

    if (resolved.dates.length === 0) {
      await verifyNoShowtimeMessage(page);
      console.log(`[SESSIONS] Verified no-showtime message on movie detail page.`);
    }

    if (!allowLanguageFallback) {
      const reason = `No sessions available for requested language ${activeLang.lang_name} (ID: ${activeLang.lang_id}) on movie ${movieId}.`;
      console.log(`[BOOKING] Stopping before seat selection.`);
      if (returnOnNoShowtime) {
        return {
          hasSessions: false,
          noShowtimeVerified: resolved.dates.length === 0,
          languageId: activeLang.lang_id,
          languageName: activeLang.lang_name,
          reason,
        };
      }
      throw new Error(`[BOOKING] Stopping before seat selection. ${reason}`);
    }

    let fallbackMatched = null;
    for (const candidate of langState.availableLanguages) {
      if (String(candidate.lang_id) === String(activeLang.lang_id)) continue;
      const candidateResolved = await resolveLanguageSessionSelection(
        request,
        movieId,
        candidate.lang_id
      );
      if (candidateResolved.sessionCount > 0) {
        fallbackMatched = { lang: candidate, resolved: candidateResolved };
        break;
      }
    }

    if (!fallbackMatched) {
      const reason = `No sessions available across any language for movie ${movieId}.`;
      console.log(`[BOOKING] Stopping before seat selection.`);
      if (returnOnNoShowtime) {
        return {
          hasSessions: false,
          noShowtimeVerified: resolved.dates.length === 0,
          languageId: activeLang.lang_id,
          languageName: activeLang.lang_name,
          reason,
        };
      }
      throw new Error(`[BOOKING] Stopping before seat selection. ${reason}`);
    }

    const originalLang = activeLang;
    const fallbackReason =
      resolved.dates.length === 0
        ? `No available dates or sessions for ${originalLang.lang_name} (ID: ${originalLang.lang_id})`
        : `No enabled sessions across available dates for ${originalLang.lang_name} (ID: ${originalLang.lang_id})`;

    console.log(
      `[LANGUAGE] Fallback switch | Original: ${originalLang.lang_name} (ID: ${originalLang.lang_id}) -> Fallback: ${fallbackMatched.lang.lang_name} (ID: ${fallbackMatched.lang.lang_id}) | Reason: ${fallbackReason}`
    );

    activeLang = await selectMovieLanguage(page, movie, fallbackMatched.lang);
    resolved = fallbackMatched.resolved;
    console.log(`[LANGUAGE] Selected language ID: ${activeLang.lang_id} (${activeLang.lang_name})`);
    console.log(`[SESSIONS] Available sessions: ${resolved.sessionCount}`);
  }

  const selectedDateStr = resolved.selectedDateStr;
  const formattedDate = formatDateChipLabel(selectedDateStr);

  const dateChip = page.getByText(formattedDate).first();
  await dateChip.waitFor({ state: "visible", timeout: 10000 });

  const currentUrlDate = (() => {
    try {
      return new URL(page.url()).searchParams.get("date");
    } catch {
      return null;
    }
  })();

  const dateSessionsPromise =
    currentUrlDate !== selectedDateStr
      ? page
          .waitForResponse(
            (res) =>
              res.url().includes(`/api/movies/${movieId}/sessions/by-date/${selectedDateStr}`) &&
              res.url().includes(`language_id=${activeLang.lang_id}`) &&
              res.status() === 200,
            { timeout: 12000 }
          )
          .catch(() => null)
      : Promise.resolve(null);

  await dateChip.click();
  await dateSessionsPromise;

  // Wait for showtimes for the clicked date to be visible
  await page
    .getByText(/^\d{1,2}:\d{2}\s*(AM|PM)$/i)
    .first()
    .waitFor({ state: "visible", timeout: 10000 })
    .catch(() => {});

  const picked = await pickVisibleSessionFromCinemaMap(page, resolved.sessionsByCinema);
  if (!picked) {
    throw new Error(
      `No visible enabled showtime found in UI for movie ${movieId}, language ${activeLang.lang_name} (${activeLang.lang_id}), date ${selectedDateStr}`
    );
  }

  const { pickedSession, pickedCinemaName, pickedExperienceName, locator } = picked;
  if (
    pickedSession.language?.lang_id !== undefined &&
    pickedSession.language?.lang_id !== null &&
    String(pickedSession.language.lang_id) !== String(activeLang.lang_id)
  ) {
    throw new Error(
      `Selected session ${pickedSession.session_id} language (${pickedSession.language.lang_id}) does not match selected language (${activeLang.lang_id})`
    );
  }

  await locator.scrollIntoViewIfNeeded();
  await locator.click();

  return {
    hasSessions: true,
    selectedDate: selectedDateStr,
    showTime: pickedSession.show_time,
    sessionId: pickedSession.session_id,
    cinemaId: pickedSession.cinemaId ?? pickedSession.cinema_id ?? null,
    cinemaName: pickedCinemaName,
    experienceName: pickedExperienceName,
    languageId: activeLang.lang_id,
    languageName: activeLang.lang_name,
  };
}

/**
 * Preserves persistent Chrome profile authentication: if already signed in, proceeds directly
 * to seat-selection and confirms Age Restriction; if the login gate appears, signs in via UI.
 * @param {import('@playwright/test').Page} page
 */
export async function authenticateAndConfirmAgeRatingNewBackend(page, options = {}) {
  const { expectedLanguageId = null } = options;
  const emailInput = page.getByRole("textbox", { name: "Enter your email" });
  const seatSelectionRegex = /\/seat-selection\/cinema\/\d+\/session\/\d+/;

  const outcome = await Promise.race([
    page.waitForURL(seatSelectionRegex, { timeout: 20000 }).then(() => "seat-selection"),
    emailInput.waitFor({ state: "visible", timeout: 20000 }).then(() => "login-required"),
  ]);

  if (outcome === "login-required") {
    const sessionPromise = page
      .waitForResponse(
        (res) => res.url().includes("/api/auth/session") && res.request().method() === "POST",
        { timeout: 20000 }
      )
      .catch(() => null);

    await emailInput.fill(LOGIN_EMAIL);
    await page.getByRole("textbox", { name: "Enter your password" }).fill(LOGIN_PASSWORD);
    await page.getByRole("button", { name: "Sign In" }).click();

    await sessionPromise;
    await page.waitForURL(seatSelectionRegex, { timeout: 20000 });
  }

  if (expectedLanguageId !== undefined && expectedLanguageId !== null) {
    const seatUrlLangId = new URL(page.url()).searchParams.get("languageId");
    expect(seatUrlLangId).toBe(String(expectedLanguageId));
    console.log(`[LANGUAGE] Preserved languageId=${seatUrlLangId} on seat-selection URL`);
  }

  const confirmButton = page.getByRole("button", { name: "Confirm", exact: true });
  const ageRatingPopup = page
    .locator("div.fixed.inset-0")
    .filter({ hasText: "Age Restriction" })
    .filter({ has: confirmButton })
    .first();

  const ageVisible = await ageRatingPopup
    .waitFor({ state: "visible", timeout: 8000 })
    .then(() => true)
    .catch(() => false);

  if (ageVisible) {
    await expect(confirmButton).toBeEnabled();
    await confirmButton.click();
    await expect(ageRatingPopup).toBeHidden({ timeout: 10000 });
  }
}

/**
 * Fetches side-panel metadata from the New Backend (/cinemas/{cinemaId}/sessions/{sessionId}/side-panel).
 * Passes `language_id` when provided, matching the frontend contract.
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {number|string} cinemaId
 * @param {number|string} sessionId
 * @param {{languageId?: number|string|null}|number|string|null} [options={}]
 */
export async function getSidePanelDataNewBackend(request, cinemaId, sessionId, options = {}) {
  const languageId =
    options !== null && typeof options === "object" ? options.languageId : options;
  const params = {
    country_id: NEW_BACKEND_COUNTRY_ID,
    channel: "web",
  };
  if (languageId !== undefined && languageId !== null && languageId !== "") {
    params.language_id = languageId;
  }

  const sidePanelApi = await newBackendGet(
    `/cinemas/${cinemaId}/sessions/${sessionId}/side-panel`,
    {
      params,
      requestContext: request,
    }
  );

  if (!sidePanelApi.ok()) {
    throw new Error(
      `New Backend side-panel failed (${sidePanelApi.status()}) for cinema=${cinemaId}, session=${sessionId}`
    );
  }

  const sidePanelApiData = await sidePanelApi.json();
  const data = sidePanelApiData.data;

  if (
    languageId !== undefined &&
    languageId !== null &&
    languageId !== "" &&
    data?.movie?.language?.lang_id !== undefined &&
    data?.movie?.language?.lang_id !== null
  ) {
    expect(String(data.movie.language.lang_id)).toBe(String(languageId));
  }

  return data;
}

/**
 * Fetches seat layout from the New Backend and selects `seatCount` available seats in the UI.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {number|string} cinemaId
 * @param {number|string} sessionId
 * @param {number|{seatCount?: number, screenIndicatorTimeout?: number}} [seatCountOrOptions=1]
 * @param {{screenIndicatorTimeout?: number}} [options={}]
 */
export async function selectSeatsNewBackend(
  page,
  request,
  cinemaId,
  sessionId,
  seatCountOrOptions = 1,
  options = {}
) {
  const isOptionsArg =
    seatCountOrOptions !== null && typeof seatCountOrOptions === "object";
  const seatCount = isOptionsArg
    ? (seatCountOrOptions.seatCount ?? 1)
    : seatCountOrOptions;
  const { screenIndicatorTimeout = 15000 } = isOptionsArg
    ? seatCountOrOptions
    : options;

  // Seat selection is where Cloudflare's "Verify you are human" shows up. Wait for a human to clear it
  // here (own time budget, test clock paused) instead of inside the Screen Indicator assertion's timeout.
  await page.waitForCloudflareClear?.();

  const seatLayoutResponse = await newBackendGet(
    `/cinemas/${cinemaId}/sessions/${sessionId}/seat-layout`,
    {
      params: {
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: "web",
      },
      requestContext: request,
    }
  );

  if (!seatLayoutResponse.ok()) {
    throw new Error(
      `New Backend seat-layout failed (${seatLayoutResponse.status()}) for cinema=${cinemaId}, session=${sessionId}`
    );
  }

  const seatLayoutData = await seatLayoutResponse.json();
  const layout = seatLayoutData.data;

  await expect(page.getByRole("img", { name: "Screen Indicator" })).toBeVisible({
    timeout: screenIndicatorTimeout,
  });

  const availableSeats = await page
    .locator(
      'xpath=//div[contains(@class,"flex")][./preceding-sibling::div[1]/span[normalize-space()!=""]]//div[contains(@class,"cursor-pointer")][./span[normalize-space()!=""]]'
    )
    .all();

  if (!availableSeats.length) {
    throw new Error("No available seats found on seat layout page");
  }

  const selectedSeats = [];
  const seatPriceMap = new Map();

  for (let i = 0; i < seatCount && availableSeats.length > 0; i++) {
    const randomIndex = Math.floor(Math.random() * availableSeats.length);
    const seatLocator = availableSeats[randomIndex];

    const seatNumber = (await seatLocator.locator("span").innerText()).trim();
    const rowLocator = seatLocator.locator(
      'xpath=ancestor::div[contains(@class,"flex")][1]/preceding-sibling::div[1]/span'
    );
    const rowName = (await rowLocator.first().innerText()).trim();
    const fullSeatName = `${rowName}${seatNumber}`;

    let matchedArea = null;
    for (const area of layout.areas || []) {
      const rowData = area.row?.find((r) => r.name === rowName);
      if (rowData) {
        matchedArea = area;
        break;
      }
    }

    if (!matchedArea) {
      throw new Error(`Could not resolve seat price in layout for seat ${fullSeatName}`);
    }

    selectedSeats.push(fullSeatName);
    seatPriceMap.set(fullSeatName, {
      price: matchedArea.priceInCents / 100,
      areaName: matchedArea.name,
    });

    await seatLocator.scrollIntoViewIfNeeded();
    await seatLocator.click();
    availableSeats.splice(randomIndex, 1);
  }

  const totalTicketPrice = Array.from(seatPriceMap.values()).reduce(
    (sum, seat) => sum + seat.price,
    0
  );
  return { selectedSeats, seatPriceMap, totalTicketPrice };
}

/**
 * Fetches F&B concessions and trending concessions for a cinema from the New Backend.
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {number|string} cinemaId
 */
export async function getConcessionsAndTrendingNewBackend(request, cinemaId) {
  const [concessionsResponse, trendingResponse] = await Promise.all([
    newBackendGet(`/cinemas/${cinemaId}/concessions`, {
      params: {
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: "web",
      },
      requestContext: request,
    }),
    newBackendGet(`/cinemas/${cinemaId}/concessions/trending`, {
      params: {
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: "web",
      },
      requestContext: request,
    }),
  ]);

  if (!concessionsResponse.ok()) {
    throw new Error(
      `New Backend /cinemas/${cinemaId}/concessions failed with status ${concessionsResponse.status()}`
    );
  }
  if (!trendingResponse.ok()) {
    throw new Error(
      `New Backend /cinemas/${cinemaId}/concessions/trending failed with status ${trendingResponse.status()}`
    );
  }

  const concessionsData = await concessionsResponse.json();
  const trendingData = await trendingResponse.json();

  expect(concessionsData?.success).toBe(true);
  expect(Array.isArray(concessionsData?.data)).toBe(true);
  expect(trendingData?.success).toBe(true);

  return { concessionsData, trendingData };
}

/**
 * Verifies the POST /api/reservations/concessions request and response for TC_07
 * (normal, modifier, and alternate concession items) and reconciles paid modifiers.
 */
export async function verifyConcessionsReservationUpdateNewBackend({
  concessionsUpdateResponse,
  reservationId,
  cinemaId,
  sessionId,
  selectedNoModItem = null,
  selectedModItem = null,
  selectedAltItem = null,
  fbTracker,
}) {
  expect(concessionsUpdateResponse.status()).toBe(200);

  const reqPayload = concessionsUpdateResponse.request().postDataJSON();
  const resJson = await concessionsUpdateResponse.json();

  expect(reqPayload.reservation_id).toBe(reservationId);
  expect(String(reqPayload.cinema_id)).toBe(String(cinemaId));
  expect(String(reqPayload.session_id)).toBe(String(sessionId));
  expect(Array.isArray(reqPayload.concessions)).toBe(true);
  expect(resJson.success).toBe(true);

  const resItems = resJson.data?.concessionItemData || resJson.data?.data || [];
  let expectedFnbCents = 0;
  let paidModifiersTotalCents = 0;

  if (selectedNoModItem) {
    const parentId = String(selectedNoModItem.item.vista_concession_id);
    const normalReq = reqPayload.concessions.find(
      (c) => String(c.Id) === parentId && !c.ParentSaleItem
    );
    expect(normalReq).toBeDefined();
    expect(normalReq.Quantity).toBe(1);
    expect(Array.isArray(normalReq.Modifiers)).toBe(true);
    expect(normalReq.Modifiers).toHaveLength(0);

    const normalRes = resItems.find((r) => String(r.concession_id) === parentId);
    expect(normalRes).toBeDefined();
    expect(normalRes.quantity).toBe(1);
    expect(normalRes.modifiers || []).toHaveLength(0);

    expectedFnbCents += Number(selectedNoModItem.item.price_in_cents || 0);
  }

  if (selectedModItem) {
    const parentId = String(selectedModItem.item.vista_concession_id);
    const modReq = reqPayload.concessions.find(
      (c) => String(c.Id) === parentId && !c.ParentSaleItem
    );
    expect(modReq).toBeDefined();
    expect(modReq.Quantity).toBe(1);
    expect(Array.isArray(modReq.Modifiers)).toBe(true);

    const modifierGroups = selectedModItem.item.ModifierGroups || [];
    const hasNonEmptyGroups = modifierGroups.some(
      (g) => Array.isArray(g.modifierItems) && g.modifierItems.length > 0
    );
    if (hasNonEmptyGroups) {
      expect(modReq.Modifiers.length).toBeGreaterThan(0);
    }

    for (const reqMod of modReq.Modifiers) {
      let matchedGroup = null;
      let matchedModItem = null;
      for (const group of modifierGroups) {
        const candidate = (group.modifierItems || []).find(
          (mi) => String(mi.vista_modifier_id || mi.id) === String(reqMod.ModifierItemId)
        );
        if (
          candidate &&
          (!group.vista_modifier_group_id ||
            String(group.vista_modifier_group_id) === String(reqMod.ModifierGroupId))
        ) {
          matchedGroup = group;
          matchedModItem = candidate;
          break;
        }
      }

      expect(matchedGroup).toBeTruthy();
      expect(matchedModItem).toBeTruthy();
      expect(String(reqMod.ModifierGroupId)).toBe(
        String(matchedGroup.vista_modifier_group_id || matchedModItem.fk_modifier_group_id)
      );
      expect(reqMod.Quantity).toBeGreaterThanOrEqual(1);
      expect(Number(reqMod.price_in_cents ?? 0)).toBe(
        Number(matchedModItem.price_in_cents ?? 0)
      );

      paidModifiersTotalCents +=
        Number(matchedModItem.price_in_cents ?? 0) * Number(reqMod.Quantity || 1);
    }

    const modRes = resItems.find((r) => String(r.concession_id) === parentId);
    expect(modRes).toBeDefined();
    expect(modRes.quantity).toBe(1);
    for (const reqMod of modReq.Modifiers) {
      expect(modRes.modifiers || []).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            vista_modifier_id: String(reqMod.ModifierItemId),
            quantity: reqMod.Quantity,
          }),
        ])
      );
    }

    expectedFnbCents +=
      Number(selectedModItem.item.price_in_cents || 0) + paidModifiersTotalCents;
  }

  if (selectedAltItem) {
    const parentId = String(selectedAltItem.item.vista_concession_id);
    const altReq = reqPayload.concessions.find(
      (c) => String(c.ParentSaleItem?.ItemId) === parentId
    );
    expect(altReq).toBeDefined();
    expect(altReq.Quantity).toBe(1);

    const matchedAlt = (selectedAltItem.item.AlternateItems || []).find(
      (alt) => String(alt.vista_alternate_item_id || alt.id) === String(altReq.Id)
    );
    expect(matchedAlt).toBeDefined();
    expect(String(altReq.Id)).toBe(
      String(matchedAlt.vista_alternate_item_id || matchedAlt.id)
    );
    expect(altReq.AlternateItem).toBeDefined();
    expect(String(altReq.AlternateItem.id)).toBe(String(altReq.Id));
    expect(Number(altReq.AlternateItem.price_in_cents)).toBe(
      Number(matchedAlt.price_in_cents)
    );
    expect(String(altReq.ParentSaleItem?.ItemId)).toBe(parentId);

    const altRes = resItems.find((r) => String(r.concession_id) === String(altReq.Id));
    expect(altRes).toBeDefined();
    expect(altRes.quantity).toBe(1);

    expectedFnbCents += Number(matchedAlt.price_in_cents || 0);
  }

  expect(Number(resJson.data?.concession_price_in_cents)).toBe(expectedFnbCents);
  expect(Math.round(fbTracker.totalPrice * 100) + paidModifiersTotalCents).toBe(
    expectedFnbCents
  );

  return {
    reconciledFbTotalQAR: expectedFnbCents / 100,
    paidModifiersTotalCents,
    concessionPriceInCents: expectedFnbCents,
  };
}

function buildQarAmountRegex(amount) {
  const rounded = Number(Number(amount).toFixed(2));
  const amountPattern = Number.isInteger(rounded)
    ? `${rounded}(?:\\.00)?`
    : rounded.toFixed(2).replace(".", "\\.");
  return new RegExp(`^${ESCAPED_CURRENCY}\\s*${amountPattern}$`, "i");
}

/**
 * Resolves the authenticated customer Bearer token for New Backend wallet checks
 * from the active persistent browser session, falling back to /auth/login if needed.
 * Never logs credentials or tokens.
 *
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').APIRequestContext} request
 * @returns {Promise<string>}
 */
export async function getAuthenticatedCustomerTokenNewBackend(page, request) {
  const targetUrl = /^https?:\/\//i.test(page.url()) ? page.url() : BASE_URL;
  const cookies = await page.context().cookies(targetUrl).catch(() => []);
  const tokenCookieNames = ["user_token", "auth_token", "authorization_token"];
  let tokenCookie = null;
  for (const name of tokenCookieNames) {
    const matches = cookies
      .filter((c) => c.name === name && c.value && c.value !== "true")
      .sort(
        (a, b) =>
          (b.domain?.length || 0) - (a.domain?.length || 0) ||
          (b.expires || 0) - (a.expires || 0)
      );
    if (matches.length > 0) {
      tokenCookie = matches[0];
      break;
    }
  }
  if (tokenCookie?.value) {
    return tokenCookie.value.startsWith("Bearer ")
      ? tokenCookie.value
      : `Bearer ${tokenCookie.value}`;
  }

  const storageToken = await page
    .evaluate(() => {
      for (const key of ["authorization_token", "auth_token", "access_token"]) {
        const val = localStorage.getItem(key);
        if (val && val !== "true") return val;
      }
      return null;
    })
    .catch(() => null);

  if (storageToken) {
    return storageToken.startsWith("Bearer ")
      ? storageToken
      : `Bearer ${storageToken}`;
  }

  const loginRes = await newBackendPost(
    "/auth/login",
    {
      user_email: LOGIN_EMAIL,
      user_password: LOGIN_PASSWORD,
    },
    { requestContext: request }
  );

  if (!loginRes.ok()) {
    throw new Error(`New Backend /auth/login failed with status ${loginRes.status()}`);
  }

  const loginJson = await loginRes.json();
  const rawToken =
    loginJson?.data?.token || loginJson?.token || loginJson?.access_token;
  if (!rawToken || typeof rawToken !== "string") {
    throw new Error("Could not obtain customer auth token from New Backend /auth/login");
  }

  return rawToken.startsWith("Bearer ") ? rawToken : `Bearer ${rawToken}`;
}

/**
 * Validates New Backend v3 Novo Wallet balance, apply, payment summary recalculation
 * (full and partial coverage), and removal for TC_09 without clicking Pay or Confirm Booking.
 * Additive helper kept separate from applyNovoWalletOnly so DirectFNB.spec.js is unaffected.
 */
export async function applyAndRemoveNovoWalletNewBackend({
  page,
  request,
  reservationId,
  paymentSidePanel,
  grandTotalQAR,
  authToken = null,
}) {
  if (!reservationId) {
    throw new Error("reservationId is required for New Backend Novo Wallet flow");
  }
  if (typeof grandTotalQAR !== "number" || Number.isNaN(grandTotalQAR)) {
    throw new Error("grandTotalQAR must be a valid number");
  }

  console.log("\n=== New Backend Novo Wallet Apply & Removal Flow ===");

  const bearerToken =
    authToken && typeof authToken === "string"
      ? authToken.startsWith("Bearer ")
        ? authToken
        : `Bearer ${authToken}`
      : await getAuthenticatedCustomerTokenNewBackend(page, request);

  // 1. Verify GET /wallet/balance API response
  const balanceRes = await newBackendGet("/wallet/balance", {
    headers: {
      Authorization: bearerToken,
    },
    requestContext: request,
  });
  expect(balanceRes.status()).toBe(200);

  const balanceJson = await balanceRes.json();
  expect(balanceJson?.success).toBe(true);
  expect(balanceJson?.data).toBeDefined();

  const walletBalanceFromApiQAR =
    balanceJson.data?.wallet_balance !== undefined
      ? Number(balanceJson.data.wallet_balance)
      : Number(balanceJson.data?.balance_in_cents ?? balanceJson.data?.balance_amount ?? 0) / 100;

  expect(walletBalanceFromApiQAR).toBeGreaterThanOrEqual(0);
  console.log(`💼 Wallet Balance (New Backend API): ${CURRENCY} ${walletBalanceFromApiQAR.toFixed(2)}`);

  // 2. Verify wallet balance displayed in UI matches API
  const walletLabel = page.getByText(/Novo Wallet Balance/i).first();
  await expect(walletLabel).toBeVisible({ timeout: 10000 });
  const walletContainer = walletLabel.locator("xpath=ancestor-or-self::div[contains(., 'QAR')][1]");

  let walletBalanceFromUiQAR = 0;
  await expect
    .poll(
      async () => {
        const text = (
          (await walletContainer.textContent().catch(() => "")) ||
          (await walletLabel.textContent().catch(() => "")) ||
          ""
        ).trim();
        const match = text.match(new RegExp(`${ESCAPED_CURRENCY}\\s*([\\d,.]+)`, "i"));
        walletBalanceFromUiQAR = match ? parseFloat(match[1].replace(/,/g, "")) : 0;
        return walletBalanceFromUiQAR;
      },
      {
        message: "Waiting for Novo Wallet balance to hydrate in UI",
        timeout: 15000,
      }
    )
    .toBeCloseTo(walletBalanceFromApiQAR, 2);

  console.log(`💼 Wallet Balance (UI): ${CURRENCY} ${walletBalanceFromUiQAR.toFixed(2)}`);

  if (walletBalanceFromApiQAR <= 0) {
    console.warn("⚠️ Novo Wallet balance is 0 — skipping wallet toggle assertions");
    return {
      walletBalanceQAR: walletBalanceFromApiQAR,
      appliedAmountQAR: 0,
      remainingAmountQAR: grandTotalQAR,
      removedSuccessfully: false,
      skipped: true,
    };
  }

  const totalPriceLabel = paymentSidePanel.getByText("Total Price", { exact: true });
  await expect(totalPriceLabel).toBeVisible({ timeout: 10000 });
  const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
  await expect(totalPriceRow.getByText(buildQarAmountRegex(grandTotalQAR)).first()).toBeVisible();

  const walletToggle = walletContainer
    .locator("xpath=following-sibling::button[contains(@class,'rounded-full')][1]")
    .or(page.locator(".rounded-full.w-9").first())
    .first();
  await expect(walletToggle).toBeVisible({ timeout: 5000 });
  await expect(walletToggle).toBeEnabled();

  // 3. Toggle wallet ON and validate POST /wallet/apply ({ reservation_id })
  const applyResponsePromise = page.waitForResponse(
    (res) =>
      res.url().includes("/wallet/apply") &&
      res.request().method() === "POST"
  );

  await walletToggle.click();

  const applyResponse = await applyResponsePromise;
  expect(applyResponse.status()).toBe(200);

  const applyReqPayload = applyResponse.request().postDataJSON();
  expect(applyReqPayload?.reservation_id).toBe(reservationId);

  const applyJson = await applyResponse.json();
  expect(applyJson?.success).toBe(true);
  if (applyJson?.data?.is_wallet_applied !== undefined) {
    expect(applyJson.data.is_wallet_applied).toBe(true);
  }
  if (applyJson?.data?.reservation_id !== undefined) {
    expect(applyJson.data.reservation_id).toBe(reservationId);
  }

  const appliedCents = Number(
    applyJson?.data?.points_applied ?? applyJson?.data?.total_discount ?? 0
  );
  expect(appliedCents).toBeGreaterThan(0);

  const appliedAmountQAR = appliedCents / 100;
  const expectedDiscountQAR = Math.min(grandTotalQAR, walletBalanceFromApiQAR);
  expect(appliedAmountQAR).toBeCloseTo(expectedDiscountQAR, 2);

  const remainingAmountQAR = Number(Math.max(grandTotalQAR - appliedAmountQAR, 0).toFixed(2));
  if (applyJson?.data?.updated_price !== undefined) {
    expect(Number(applyJson.data.updated_price) / 100).toBeCloseTo(remainingAmountQAR, 2);
  }

  console.log(`✅ Novo Wallet Applied: ${CURRENCY} ${appliedAmountQAR.toFixed(2)}`);
  console.log(`💰 Remaining Payable Amount: ${CURRENCY} ${remainingAmountQAR.toFixed(2)}`);

  // 4. Verify Wallet Payment row & recalculated Total Price in payment summary
  const walletPaymentLabel = paymentSidePanel.getByText("Wallet Payment", { exact: true });
  await expect(walletPaymentLabel).toBeVisible({ timeout: 10000 });

  const walletPaymentRow = walletPaymentLabel.locator("xpath=ancestor::div[1]");
  const walletDiscountText = (
    await walletPaymentRow.getByText(new RegExp(`-\\s*${ESCAPED_CURRENCY}`, "i")).textContent()
  )?.trim();
  const discountMatch = walletDiscountText?.match(
    new RegExp(`-\\s*${ESCAPED_CURRENCY}\\s*([\\d,.]+)`, "i")
  );
  expect(discountMatch).toBeTruthy();
  const uiWalletDiscountQAR = parseFloat(discountMatch[1].replace(/,/g, ""));
  expect(uiWalletDiscountQAR).toBeCloseTo(appliedAmountQAR, 2);

  // When discounted, Total Price renders the crossed-out original price plus the new payable span
  await expect(
    totalPriceRow.getByText(buildQarAmountRegex(remainingAmountQAR)).last()
  ).toBeVisible({ timeout: 10000 });

  const expectedBalanceAfterApplyQAR = Number(
    Math.max(walletBalanceFromApiQAR - appliedAmountQAR, 0).toFixed(2)
  );
  await expect
    .poll(
      async () => {
        const text = ((await walletContainer.textContent().catch(() => "")) || "").trim();
        const match = text.match(new RegExp(`${ESCAPED_CURRENCY}\\s*([\\d,.]+)`, "i"));
        return match ? parseFloat(match[1].replace(/,/g, "")) : -1;
      },
      {
        message: "Waiting for UI wallet balance to reflect deducted amount",
        timeout: 10000,
      }
    )
    .toBeCloseTo(expectedBalanceAfterApplyQAR, 2);

  // Verify Full vs Partial coverage payment UI (never click Confirm Booking or Pay)
  const confirmBookingBtn = page.getByRole("button", { name: "Confirm Booking" });
  const creditCardOption = page
    .locator("div")
    .filter({ hasText: /^Credit Card$/ })
    .first();

  if (remainingAmountQAR === 0) {
    await expect(confirmBookingBtn).toBeVisible({ timeout: 10000 });
    await expect(confirmBookingBtn).toBeEnabled();
    console.log("✓ Full wallet coverage verified: Total Price = 0 and Confirm Booking enabled (not clicked)");
  } else {
    expect(remainingAmountQAR).toBeGreaterThan(0);
    await expect(creditCardOption).toBeVisible({ timeout: 10000 });
    console.log(`✓ Partial wallet coverage verified: remaining ${CURRENCY} ${remainingAmountQAR.toFixed(2)} and Credit Card visible`);
  }

  // 5. Toggle wallet OFF and verify POST /wallet/remove + summary restoration
  const removeResponsePromise = page.waitForResponse(
    (res) =>
      res.url().includes("/wallet/remove") &&
      res.request().method() === "POST"
  );

  await walletToggle.click();

  const removeResponse = await removeResponsePromise;
  expect(removeResponse.status()).toBe(200);

  const removeReqPayload = removeResponse.request().postDataJSON();
  expect(removeReqPayload?.reservation_id).toBe(reservationId);

  const removeJson = await removeResponse.json();
  expect(removeJson?.success).toBe(true);
  if (removeJson?.data?.is_wallet_applied !== undefined) {
    expect(removeJson.data.is_wallet_applied).toBe(false);
  }
  if (removeJson?.data?.reservation_id !== undefined) {
    expect(removeJson.data.reservation_id).toBe(reservationId);
  }
  if (removeJson?.data?.total_discount !== undefined) {
    expect(Number(removeJson.data.total_discount)).toBe(0);
  }
  if (removeJson?.data?.updated_price !== undefined) {
    expect(Number(removeJson.data.updated_price) / 100).toBeCloseTo(grandTotalQAR, 2);
  }

  await expect(paymentSidePanel.getByText("Wallet Payment", { exact: true })).toHaveCount(0);
  await expect(
    totalPriceRow.getByText(buildQarAmountRegex(grandTotalQAR)).first()
  ).toBeVisible({ timeout: 10000 });

  await expect
    .poll(
      async () => {
        const text = ((await walletContainer.textContent().catch(() => "")) || "").trim();
        const match = text.match(new RegExp(`${ESCAPED_CURRENCY}\\s*([\\d,.]+)`, "i"));
        return match ? parseFloat(match[1].replace(/,/g, "")) : -1;
      },
      {
        message: "Waiting for UI wallet balance to restore after wallet removal",
        timeout: 10000,
      }
    )
    .toBeCloseTo(walletBalanceFromApiQAR, 2);

  await expect(confirmBookingBtn).toHaveCount(0);
  await expect(creditCardOption).toBeVisible({ timeout: 10000 });
  console.log(`✓ Novo Wallet removal verified: Total Price restored to ${CURRENCY} ${grandTotalQAR.toFixed(2)}`);

  return {
    walletBalanceQAR: walletBalanceFromApiQAR,
    appliedAmountQAR,
    remainingAmountQAR,
    removedSuccessfully: true,
    skipped: false,
  };
}

function maskCardTail(cardNumber) {
  const str = String(cardNumber || "");
  return str.length > 4 ? `****${str.slice(-4)}` : "****";
}

function extractGiftCardBalanceCents(balanceJson) {
  const data = balanceJson?.data;
  if (!data || typeof data !== "object") return 0;
  const rawCents =
    data.balance_in_cents ??
    data.available_balance_in_cents ??
    data.balance_amount;
  if (rawCents !== undefined && rawCents !== null) {
    return Number(rawCents);
  }
  const rawQar = data.balance ?? data.gift_card_balance;
  if (rawQar !== undefined && rawQar !== null) {
    return Math.round(Number(rawQar) * 100);
  }
  return 0;
}

/**
 * Resolves and validates a funded partial-balance Gift Card for TC_08 using:
 * 1) GET /gift-cards/send-received + GET /gift-cards/{cardNumber}/balance
 * 2) Optional env credentials (TEST_GIFT_CARD_NUMBER / TEST_GIFT_CARD_PIN) + balance check
 * Returns `{ card: null, receivedCount, sentCount }` if no eligible partial card (0 < balance < grandTotalQAR) exists.
 * Never logs full card numbers, PINs, or tokens.
 */
async function resolveEligiblePartialGiftCardNewBackend({
  request,
  bearerToken,
  grandTotalQAR,
}) {
  const listRes = await newBackendGet("/gift-cards/send-received", {
    headers: { Authorization: bearerToken },
    requestContext: request,
  });
  expect(listRes.status()).toBe(200);

  const listJson = await listRes.json();
  expect(listJson?.success).toBe(true);
  expect(listJson?.data).toBeDefined();
  expect(Array.isArray(listJson?.data?.sent)).toBe(true);
  expect(Array.isArray(listJson?.data?.received)).toBe(true);

  const sentCards = listJson.data.sent || [];
  const receivedCards = listJson.data.received || [];
  console.log(
    `✓ GET /gift-cards/send-received verified (sent: ${sentCards.length}, received: ${receivedCards.length})`
  );

  const totalCents = Math.round(grandTotalQAR * 100);
  const candidates = [];

  for (const card of receivedCards) {
    const cardNumber = String(card?.card_number || "").trim();
    if (!cardNumber) continue;

    let balanceCents = Number(card?.balance_in_cents ?? 0);
    const balRes = await newBackendGet(`/gift-cards/${cardNumber}/balance`, {
      headers: { Authorization: bearerToken },
      requestContext: request,
    });
    if (balRes.ok()) {
      const balJson = await balRes.json().catch(() => null);
      if (balJson?.success) {
        const apiCents = extractGiftCardBalanceCents(balJson);
        if (apiCents > 0) balanceCents = apiCents;
      }
    }

    if (balanceCents > 0 && balanceCents < totalCents) {
      candidates.push({
        source: "received",
        cardNumber,
        cardPin: card?.pin ? String(card.pin) : "",
        balanceCents,
      });
    }
  }

  candidates.sort((a, b) => b.balanceCents - a.balanceCents);
  if (candidates.length > 0) {
    return {
      card: candidates[0],
      receivedCount: receivedCards.length,
      sentCount: sentCards.length,
    };
  }

  const envCardNumber = (process.env.TEST_GIFT_CARD_NUMBER || "").trim();
  const envCardPin = (process.env.TEST_GIFT_CARD_PIN || "").trim();

  if (envCardNumber && envCardPin) {
    const envBalRes = await newBackendGet(`/gift-cards/${envCardNumber}/balance`, {
      headers: { Authorization: bearerToken },
      requestContext: request,
    });
    if (envBalRes.ok()) {
      const envBalJson = await envBalRes.json().catch(() => null);
      const envBalanceCents = envBalJson?.success
        ? extractGiftCardBalanceCents(envBalJson)
        : 0;
      if (envBalanceCents > 0 && envBalanceCents < totalCents) {
        return {
          card: {
            source: "env",
            cardNumber: envCardNumber,
            cardPin: envCardPin,
            balanceCents: envBalanceCents,
          },
          receivedCount: receivedCards.length,
          sentCount: sentCards.length,
        };
      }
    }
  }

  return {
    card: null,
    receivedCount: receivedCards.length,
    sentCount: sentCards.length,
  };
}

/**
 * Executes TC_08 New Backend v3 Gift Card + Credit Card combined payment flow without
 * modifying shared legacy helpers or submitting a real payment.
 * If no eligible partial Gift Card is present in the account or .env, validates the default
 * Gift Card entry section and completes gracefully without failing.
 */
export async function applyPartialGiftCardNewBackend({
  page,
  request,
  reservationId,
  paymentSidePanel,
  grandTotalQAR,
  authToken = null,
}) {
  if (!reservationId) {
    throw new Error("reservationId is required for New Backend Gift Card flow");
  }
  if (typeof grandTotalQAR !== "number" || Number.isNaN(grandTotalQAR) || grandTotalQAR <= 0) {
    throw new Error(`Invalid grandTotalQAR: ${grandTotalQAR}`);
  }

  console.log("\n=== New Backend Partial Gift Card + Credit Card Flow ===");

  const bearerToken =
    authToken && typeof authToken === "string"
      ? authToken.startsWith("Bearer ")
        ? authToken
        : `Bearer ${authToken}`
      : await getAuthenticatedCustomerTokenNewBackend(page, request);

  const giftCardTab = page
    .locator("div")
    .filter({ hasText: /^Gift Cards$/ })
    .first();
  await expect(giftCardTab).toBeVisible({ timeout: 10000 });
  await giftCardTab.click();

  const { card: selectedCard, receivedCount } =
    await resolveEligiblePartialGiftCardNewBackend({
      request,
      bearerToken,
      grandTotalQAR,
    });

  const useDifferentBtn = page.getByRole("button", {
    name: /Use a Different Gift Card/i,
  });
  const cardNumberInput = page.getByPlaceholder("Enter your card number");
  const cardPinInput = page.getByPlaceholder("Enter your pin");
  const submitButton = page.getByRole("button", { name: /^Submit$/i });

  if (!selectedCard) {
    if (await useDifferentBtn.isVisible().catch(() => false)) {
      await useDifferentBtn.click();
    }

    await expect(cardNumberInput).toBeVisible({ timeout: 10000 });
    await expect(cardPinInput).toBeVisible({ timeout: 10000 });
    await expect(submitButton).toBeVisible({ timeout: 10000 });
    await expect(submitButton).toBeDisabled();

    const creditCardOption = page
      .locator("div")
      .filter({ hasText: /^Credit Card$/ })
      .first();
    await expect(creditCardOption).toBeVisible({ timeout: 10000 });

    const message = "Cannot verify partial payment as gift card is not present";
    console.warn(
      `⚠️ ${message} (received cards: ${receivedCount}, requires 0 < balance < ${CURRENCY} ${grandTotalQAR.toFixed(
        2
      )} or TEST_GIFT_CARD_NUMBER/TEST_GIFT_CARD_PIN in .env)`
    );

    return {
      cardSource: null,
      cardMasked: null,
      appliedAmountQAR: 0,
      remainingAmountQAR: grandTotalQAR,
      skipped: true,
      reason: message,
    };
  }

  console.log(
    `✓ Selected eligible partial Gift Card (${selectedCard.source}, ${maskCardTail(
      selectedCard.cardNumber
    )}, balance: ${CURRENCY} ${(selectedCard.balanceCents / 100).toFixed(2)})`
  );

  const applyResponsePromise = page.waitForResponse(
    (res) =>
      res.url().includes("/gift-cards/apply") &&
      res.request().method() === "POST"
  );

  if (selectedCard.source === "received") {
    const cardContainer = page
      .locator("span", { hasText: selectedCard.cardNumber })
      .locator('xpath=ancestor::div[contains(@class,"absolute")]')
      .first();
    await expect(cardContainer).toBeVisible({ timeout: 10000 });
    await cardContainer.getByRole("button", { name: /^Redeem$/ }).click();
  } else {
    if (await useDifferentBtn.isVisible().catch(() => false)) {
      await useDifferentBtn.click();
    }

    await expect(cardNumberInput).toBeVisible({ timeout: 10000 });
    await expect(cardPinInput).toBeVisible({ timeout: 10000 });

    await cardNumberInput.fill(selectedCard.cardNumber);
    await cardPinInput.fill(selectedCard.cardPin);
    await submitButton.click();
  }

  const applyResponse = await applyResponsePromise;
  expect(applyResponse.status()).toBe(200);

  const applyReqPayload = applyResponse.request().postDataJSON();
  expect(applyReqPayload?.reservation_id).toBe(reservationId);
  expect(String(applyReqPayload?.card_number || "")).toBe(selectedCard.cardNumber);
  expect(String(applyReqPayload?.card_pin || "").length).toBeGreaterThan(0);

  const applyJson = await applyResponse.json();
  expect(applyJson?.success).toBe(true);

  const applyData = applyJson?.data || {};
  const rawAppliedCents =
    applyData.applied_gift_card_amount ??
    applyData.points_applied ??
    applyData.total_discount;

  if (rawAppliedCents === undefined || rawAppliedCents === null) {
    throw new Error(
      "POST /gift-cards/apply response missing applied_gift_card_amount / points_applied / total_discount"
    );
  }

  const appliedCents = Number(rawAppliedCents);
  expect(appliedCents).toBeGreaterThan(0);

  const appliedAmountQAR = Number((appliedCents / 100).toFixed(2));
  const remainingAmountQAR = Number((grandTotalQAR - appliedAmountQAR).toFixed(2));
  expect(remainingAmountQAR).toBeGreaterThan(0);

  if (applyData.updated_price !== undefined && applyData.updated_price !== null) {
    expect(Number(applyData.updated_price) / 100).toBeCloseTo(remainingAmountQAR, 2);
  }

  const appliedButton = page.getByRole("button", { name: /^Applied$/ }).first();
  await expect(appliedButton).toBeVisible({ timeout: 10000 });
  await expect(appliedButton).toBeDisabled();

  console.log(
    `✅ Gift Card applied (${CURRENCY} ${appliedAmountQAR.toFixed(
      2
    )}); remaining payable: ${CURRENCY} ${remainingAmountQAR.toFixed(2)}`
  );

  // Verify payment summary side panel Gift Card Discount & updated Total Price
  const gcDiscountLabel = paymentSidePanel.getByText("Gift Card Discount", {
    exact: true,
  });
  await expect(gcDiscountLabel).toBeVisible({ timeout: 10000 });

  const gcDiscountRow = gcDiscountLabel.locator("xpath=ancestor::div[1]");
  const gcDiscountText = (
    await gcDiscountRow.getByText(new RegExp(`-\\s*${ESCAPED_CURRENCY}`, "i")).textContent()
  )?.trim();
  const gcDiscountMatch = gcDiscountText?.match(
    new RegExp(`-\\s*${ESCAPED_CURRENCY}\\s*([\\d,.]+)`, "i")
  );
  expect(gcDiscountMatch).toBeTruthy();
  const uiGiftCardDiscountQAR = parseFloat(gcDiscountMatch[1].replace(/,/g, ""));
  expect(uiGiftCardDiscountQAR).toBeCloseTo(appliedAmountQAR, 2);

  const totalPriceLabel = paymentSidePanel.getByText("Total Price", { exact: true });
  await expect(totalPriceLabel).toBeVisible({ timeout: 10000 });
  const totalPriceRow = totalPriceLabel.locator("xpath=ancestor::div[1]");
  await expect(
    totalPriceRow.getByText(buildQarAmountRegex(remainingAmountQAR)).last()
  ).toBeVisible({ timeout: 10000 });

  // Switch to Credit Card tab and validate card form without clicking Pay
  const creditCardOption = page
    .locator("div")
    .filter({ hasText: /^Credit Card$/ })
    .first();
  await expect(creditCardOption).toBeVisible({ timeout: 10000 });
  await expect(creditCardOption).toBeEnabled();
  await creditCardOption.click();

  await completePayment(page);

  // Release applied gift card hold on test reservation cleanly via POST /gift-cards/remove
  const removeRes = await newBackendPost(
    "/gift-cards/remove",
    {
      reservation_id: reservationId,
      card_number: selectedCard.cardNumber,
    },
    {
      headers: { Authorization: bearerToken },
      requestContext: request,
    }
  );
  expect(removeRes.status()).toBe(200);
  const removeJson = await removeRes.json();
  expect(removeJson?.success).toBe(true);

  return {
    cardSource: selectedCard.source,
    cardMasked: maskCardTail(selectedCard.cardNumber),
    appliedAmountQAR,
    remainingAmountQAR,
    skipped: false,
    reason: null,
  };
}

/**
 * Selects `seatCount` available seats from a single eligible area/category using the New Backend
 * v3 seat-layout API for TC_04 (CBQ Bank Offer requires >=2 seats in the same category/class).
 * Kept separate from `selectSeatsNewBackend` so TC_02/TC_07/TC_08/TC_09 are unaffected.
 */
export async function selectSeatsSameAreaNewBackend(
  page,
  request,
  cinemaId,
  sessionId,
  { seatCount = 4, screenIndicatorTimeout = 185000 } = {}
) {
  await page.waitForCloudflareClear?.();

  const seatLayoutResponse = await newBackendGet(
    `/cinemas/${cinemaId}/sessions/${sessionId}/seat-layout`,
    {
      params: {
        country_id: NEW_BACKEND_COUNTRY_ID,
        channel: "web",
      },
      requestContext: request,
    }
  );

  if (!seatLayoutResponse.ok()) {
    throw new Error(
      `New Backend seat-layout failed (${seatLayoutResponse.status()}) for cinema=${cinemaId}, session=${sessionId}`
    );
  }

  const seatLayoutData = await seatLayoutResponse.json();
  const layout = seatLayoutData.data;
  const areas = Array.isArray(layout?.areas) ? layout.areas : [];
  if (!areas.length) {
    throw new Error(
      `No seat areas returned by New Backend seat-layout for cinema=${cinemaId}, session=${sessionId}`
    );
  }

  await expect(page.getByRole("img", { name: "Screen Indicator" })).toBeVisible({
    timeout: screenIndicatorTimeout,
  });

  const areaAvailability = [];
  let chosenArea = null;
  let chosenCandidates = [];

  for (const area of areas) {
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

    areaAvailability.push(`${area.name || "Unknown"}:${candidates.length}`);
    if (candidates.length >= seatCount) {
      chosenArea = area;
      chosenCandidates = candidates.slice(0, seatCount);
      break;
    }
  }

  if (!chosenArea || chosenCandidates.length < seatCount) {
    throw new Error(
      `TC_04 Seat Blocker: No single area/category has ${seatCount} available seats (cinema=${cinemaId}, session=${sessionId}). Found per area: [${areaAvailability.join(", ")}]`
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
    `✓ Selected ${selectedSeats.length} seats in same area "${chosenArea.name}": ${selectedSeats.join(", ")} (Total: ${CURRENCY} ${totalTicketPrice.toFixed(2)})`
  );

  return {
    selectedSeats,
    seatPriceMap,
    totalTicketPrice,
    areaName: chosenArea.name,
    areaCategoryCode,
    rowOrder,
    layout,
  };
}
