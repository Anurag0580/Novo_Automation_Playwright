// STG-only tests for GET /movies/{movie_id}. Security cases are off by default.
import { test, expect } from '@playwright/test';

test.use({ trace: 'off' });

const BASE_URL = (process.env.STG_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
const TOKEN = process.env.X_PARTNER_TOKEN ?? '';
const STG_HOST = 'novocinemas-external-api.nuviotech.co';
const BASE_PATH = '/api/v3/external';
const DUPLICATE_CAST_MOVIE_ID = 255; // movie where the duplicate was seen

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
  if (!TOKEN) throw new Error('X_PARTNER_TOKEN is not set');
});

// Node fetch is used so Playwright does not record the token in reports
async function get(path: string, withToken = true, accept = 'application/json', method = 'GET') {
  const headers: Record<string, string> = { Accept: accept };
  if (withToken) headers['X-Partner-Token'] = TOKEN;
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
    // Never pass on the original message: it may contain request headers
    throw new Error(`${method} ${path} failed: ${error?.cause?.code ?? error?.name}`);
  }
}

test('returns the requested movie (data.movie_id)', async () => {
  const list = await get('/movies');
  expect(list.status).toBe(200);
  expect(list.body.data.movies.length).toBeGreaterThan(0);
  const id: number = list.body.data.movies[0].movie_id;

  const { status, body } = await get(`/movies/${id}`);
  expect(status).toBe(200);
  expect(body.success).toBe(true);
  expect(body.data.movie_id).toBe(id);
  expect(body.data.movie_title).toBeTruthy();
});

test('rejects a request without a token', async () => {
  const { status, body } = await get(`/movies/${DUPLICATE_CAST_MOVIE_ID}`, false);
  expect(status).toBe(401);
  expect(body.data).toBeNull();
});

test('unknown movie ID returns 404', async () => {
  const { status, body } = await get('/movies/999999999');
  expect(status).toBe(404);
  expect(body.error.code).toBe('NOT_FOUND');
  expect(body.data).toBeNull();
});

for (const id of ['abc', '-1', '0']) {
  test(`invalid movie ID "${id}" returns 422`, async () => {
    const { status, body } = await get(`/movies/${id}`);
    expect(status).toBe(422);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details[0].field).toBe('movie_id');
    expect(body.data).toBeNull();
  });
}

for (const [id, expected] of [['999999999', 404], ['abc', 422]] as const) {
  test(`BUG-002: ${expected} response has no stack trace`, async () => {
    const { status, body } = await get(`/movies/${id}`);
    expect(status).toBe(expected);
    test.fail(); // Remove when BUG-002 is fixed
    expect(Object.keys(body.error)).not.toContain('stack');
  });
}

test('BUG-005: cast has no duplicate entries', async () => {
  const { status, body } = await get(`/movies/${DUPLICATE_CAST_MOVIE_ID}`);
  test.skip(status === 404, 'Movie 255 is no longer on STG');
  expect(status).toBe(200);
  const cast: string[] = body.data.movie_cast.map(
    (c: { first_name: string; last_name: string }) => `${c.first_name}|${c.last_name}`,
  );
  test.fail(); // BUG-005: duplicate seen on 26-Dec-2026. Remove when fixed.
  expect(new Set(cast).size).toBe(cast.length);
});

// --- Cases carried over from Reconn ---
const MOVIE = `/movies/${DUPLICATE_CAST_MOVIE_ID}`;

test('contract: JSON content type, envelope and field types', async () => {
  const { status, type, body } = await get(MOVIE);
  expect(status).toBe(200);
  expect(type).toContain('application/json');
  for (const key of ['statusCode', 'success', 'type', 'message', 'data', 'meta']) {
    expect(body).toHaveProperty(key);
  }
  expect(body.data).toMatchObject({
    movie_id: expect.any(Number),
    movie_title: expect.any(String),
    movie_duration: expect.any(Number),
    movie_cast: expect.any(Array),
    cinemas: expect.any(Array),
  });
});

test('responds within 5 seconds (limit not yet agreed)', async () => {
  const start = Date.now();
  expect((await get(MOVIE)).status).toBe(200);
  expect(Date.now() - start).toBeLessThan(5000);
});

test('unsupported Accept type is handled', async () => {
  const { status } = await get(MOVIE, true, 'application/xml');
  expect([200, 406]).toContain(status);
});

for (const [name, query] of [
  ['unknown query parameter', 'qa_unknown=1'],
  ['256-character query value', `qa_unknown=${'a'.repeat(256)}`],
]) {
  test(`${name} is handled`, async () => {
    const { status } = await get(`${MOVIE}?${query}`);
    expect([200, 400, 413, 414, 422]).toContain(status);
  });
}

test.describe('security (needs lead approval)', () => {
  test.skip(process.env.ALLOW_SECURITY !== 'true', 'Set ALLOW_SECURITY=true only after approval');

  test('quote-based input causes no server error', async () => {
    const { status } = await get(`${MOVIE}?q=${encodeURIComponent("' OR 1=1--")}`);
    expect([200, 400, 403, 422]).toContain(status);
  });

  test('PATCH is refused', async () => {
    const { status } = await get(MOVIE, true, 'application/json', 'PATCH');
    expect([401, 403, 404, 405]).toContain(status);
  });
});
