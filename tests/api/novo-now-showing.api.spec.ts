import { test, expect } from '@playwright/test';

/**
 * GET /movies (Now Showing) - STG only, read-only.
 *
 * Needs STG_API_BASE_URL, X_PARTNER_TOKEN and mx_token in .env.
 * Excluded from the default run; use: npm run test:api:stg
 *
 * Requests use Node's fetch, not Playwright's `request` fixture: Playwright records
 * request headers (including tokens) in reports and logs when a request fails.
 */

const STG_HOST = 'novocinemas-external-api.nuviotech.co';
const BASE_PATH = '/api/v3/external';

const BASE_URL = (process.env.STG_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
const PARTNER_TOKEN = process.env.X_PARTNER_TOKEN ?? '';
const MX_TOKEN = process.env.mx_token ?? '';

type Movie = { movie_id: number | string };

// Traces are not needed and must never hold request data.
test.use({ trace: 'off' });

test.beforeAll(() => {
  let url: URL;
  try {
    url = new URL(BASE_URL);
  } catch {
    throw new Error('STG_API_BASE_URL is missing or is not a valid URL');
  }
  if (url.protocol !== 'https:' || url.host !== STG_HOST || url.pathname !== BASE_PATH) {
    throw new Error(`STG_API_BASE_URL must be https://${STG_HOST}${BASE_PATH}`);
  }
  if (!PARTNER_TOKEN) throw new Error('X_PARTNER_TOKEN is not set');
  if (!MX_TOKEN) throw new Error('mx_token is not set');
});

function redact(text: string): string {
  return [PARTNER_TOKEN, MX_TOKEN].reduce((out, token) => out.split(token).join('[REDACTED]'), text);
}

async function getMovies(headers: Record<string, string> = {}, params?: Record<string, string>) {
  const url = new URL(`${BASE_URL}/movies`);
  url.search = new URLSearchParams(params).toString();

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', ...headers },
      // Redirects are not followed, so a token header never reaches another host.
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
    // Redacted in case the API echoes a token back.
    const text = redact(await res.text());
    return {
      status: res.status,
      ok: res.ok,
      contentType: res.headers.get('content-type') ?? '',
      json: () => JSON.parse(text),
    };
  } catch (error) {
    // Report only the error code: fetch messages can quote header values.
    const { name, cause } = error as Error & { cause?: { code?: string } };
    throw new Error(`GET /movies failed: ${cause?.code ?? name}`);
  }
}

const partnerAuth = { 'X-Partner-Token': PARTNER_TOKEN };

async function getAllMovies(): Promise<Movie[]> {
  const res = await getMovies(partnerAuth);
  expect(res.status, 'status of the unfiltered list').toBe(200);
  const body = res.json();
  expect(body.data.movies.length, 'unfiltered movie count').toBeGreaterThan(0);
  return body.data.movies;
}

test.describe('GET /movies', () => {
  test('1. returns a non-empty JSON list without duplicate movie_id', async () => {
    const res = await getMovies(partnerAuth);
    expect(res.status).toBe(200);
    expect(res.contentType).toContain('application/json');

    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.movies.length).toBeGreaterThan(0);

    const ids = (body.data.movies as Movie[]).map((movie) => movie.movie_id);
    expect(ids.filter((id) => id === undefined || id === null), 'movies without movie_id').toEqual([]);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index), 'duplicate movie_id values').toEqual([]);
  });

  test('2. rejects a request without a token', async () => {
    const res = await getMovies();
    expect(res.status).toBe(401);
    expect((res.json()).data).toBeNull();
  });

  test('3. error body without a token has no stack field', async () => {
    const res = await getMovies();
    expect(res.status).toBe(401);

    // BUG-002: the 401 error body exposes a stack trace. Remove when fixed.
    test.fail();

    const body = res.json();
    // Booleans keep the stack trace itself out of the test output.
    expect('stack' in body, 'top-level "stack" field present').toBe(false);
    expect('stack' in (body.error ?? {}), '"error.stack" field present').toBe(false);
  });

  test('4. accepts the token in the mx_token header', async () => {
    const res = await getMovies({ mx_token: MX_TOKEN });
    // BUG-004: the mx_token header is rejected with 401. Remove when fixed.
    test.fail();
    expect(res.status).toBe(200);
  });

  test('5. movie_id filter returns only that movie', async () => {
    const [{ movie_id: movieId }] = await getAllMovies();

    const res = await getMovies(partnerAuth, { movie_id: String(movieId) });
    expect(res.status).toBe(200);

    const body = res.json();
    expect((body.data.movies as Movie[]).map((movie) => movie.movie_id)).toEqual([movieId]);
  });

  for (const movieId of ['999999999', 'abc']) {
    test(`6. movie_id=${movieId} causes no server error and not the full list`, async () => {
      const all = await getAllMovies();
      expect(all.length, 'need 2+ movies to tell a filtered list from the full one').toBeGreaterThan(1);

      const res = await getMovies(partnerAuth, { movie_id: movieId });
      expect(res.status, 'server error').toBeLessThan(500);
      expect([401, 403], 'auth failure would hide the filter behaviour').not.toContain(res.status);

      if (res.ok) {
        const body = res.json();
        const returned: Movie[] = body.data?.movies ?? [];
        expect(returned.length, `movies returned (full list has ${all.length})`).toBeLessThan(all.length);
      }
    });
  }
});
