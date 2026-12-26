// STG-only tests for GET /movies/trending. Security and POST cases are off by default.
import { test, expect } from '@playwright/test';

test.use({ trace: 'off' });

const BASE_URL = (process.env.STG_API_BASE_URL ?? '').replace(/\/$/, '');
const TOKEN = process.env.X_PARTNER_TOKEN ?? '';
const PATH = '/movies/trending';

test.beforeAll(() => {
  const url = new URL(BASE_URL);
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'novocinemas-external-api.nuviotech.co' ||
    url.port !== '' ||
    url.pathname !== '/api/v3/external'
  ) {
    throw new Error('STG_API_BASE_URL must be the STG /api/v3/external URL');
  }
  if (!TOKEN) throw new Error('X_PARTNER_TOKEN is not set');
});

// Node fetch is used so Playwright does not record the token in reports
async function get(path = PATH, { token = true, accept = 'application/json', method = 'GET' } = {}) {
  const headers: Record<string, string> = { Accept: accept };
  if (token) headers['X-Partner-Token'] = TOKEN;
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
    const text = (await res.text()).split(TOKEN).join('[REDACTED]');
    let body: any = null;
    try {
      body = JSON.parse(text);
    } catch {
      // Non-JSON response: body stays null
    }
    return { status: res.status, type: res.headers.get('content-type') ?? '', body };
  } catch (error: any) {
    throw new Error(`${method} ${path} failed: ${error?.cause?.code ?? error?.name}`);
  }
}

// Data checks are skipped, not passed, when STG has no trending movies
async function trendingOrSkip(): Promise<any[]> {
  const { status, body } = await get();
  expect(status).toBe(200);
  expect(Array.isArray(body.data)).toBe(true);
  test.skip(body.data.length === 0, 'No trending movies on STG');
  return body.data;
}

test('returns a JSON list within 5 seconds (limit not agreed)', async () => {
  const start = Date.now();
  const { status, type, body } = await get();
  expect(Date.now() - start).toBeLessThan(5000);
  expect(status).toBe(200);
  expect(type).toContain('application/json');
  expect(body.success).toBe(true);
  expect(Array.isArray(body.data)).toBe(true);
});

// An empty list passes this check, so it says little while STG has no data
test('data is an array of movie objects, not a movies/filters wrapper', async () => {
  const { status, body } = await get();
  expect(status).toBe(200);
  expect(Array.isArray(body.data)).toBe(true);
  for (const item of body.data) {
    expect(item).toEqual(expect.objectContaining({ movie_id: expect.any(Number) }));
  }
});

// "limit" is not confirmed in Swagger
test('oversized limit is handled safely', async () => {
  const start = Date.now();
  const { status } = await get(`${PATH}?limit=999999`);
  expect([200, 400, 422]).toContain(status);
  expect(Date.now() - start).toBeLessThan(5000);
});

test('rejects a request without a token', async () => {
  const { status, body } = await get(PATH, { token: false });
  expect(status).toBe(401);
  expect(body.data).toBeNull();
});

test('unsupported Accept type is handled', async () => {
  const { status } = await get(PATH, { accept: 'application/xml' });
  expect([200, 406]).toContain(status);
});

test('unknown query parameter is handled', async () => {
  const { status } = await get(`${PATH}?qa_unknown=1`);
  expect([200, 400, 422]).toContain(status);
});

test('movies have unique IDs and required fields', async () => {
  const movies = await trendingOrSkip();
  expect(new Set(movies.map((m) => m.movie_id)).size).toBe(movies.length);
  for (const m of movies) {
    expect.soft(m.movie_id, 'movie_id').toEqual(expect.any(Number));
    expect.soft(m.movie_title?.trim(), `title of ${m.movie_id}`).toBeTruthy();
    expect.soft(m.movie_image_url, `image of ${m.movie_id}`).toMatch(/^https:\/\//);
    expect.soft(m.movie_duration, `duration of ${m.movie_id}`).toBeGreaterThan(0);
  }
});

test('every trending movie opens in Movie detail', async () => {
  for (const m of await trendingOrSkip()) {
    const detail = await get(`/movies/${m.movie_id}`);
    expect.soft(detail.status, `detail of ${m.movie_id}`).toBe(200);
    expect.soft(detail.body?.data?.movie_id).toBe(m.movie_id);
  }
});

test('movie links point to the STG website', async () => {
  for (const m of await trendingOrSkip()) {
    expect.soft(m.movie_slug_v2).toContain('https://qa-novocinemas-stg.nuviotech.co/');
  }
});

test('BUG-002: 401 response has no stack trace', async () => {
  const { status, body } = await get(PATH, { token: false });
  expect(status).toBe(401);
  test.fail(); // Remove when BUG-002 is fixed
  expect(Object.keys(body.error)).not.toContain('stack');
});

test.describe('security and unsupported method (needs lead approval)', () => {
  test.skip(process.env.ALLOW_SECURITY !== 'true', 'Set ALLOW_SECURITY=true only after approval');

  test('quote-based input causes no server error', async () => {
    const { status } = await get(`${PATH}?q=${encodeURIComponent("' OR 1=1--")}`);
    expect([200, 400, 403, 422]).toContain(status);
  });

  test('POST is refused', async () => {
    const { status } = await get(PATH, { method: 'POST' });
    expect([401, 403, 404, 405]).toContain(status);
  });
});
