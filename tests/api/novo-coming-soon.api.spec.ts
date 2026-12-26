// STG-only tests for GET /movies/coming-soon. Security cases are off by default.
import { test, expect } from '@playwright/test';

test.use({ trace: 'off' });

const BASE_URL = (process.env.STG_API_BASE_URL ?? '').replace(/\/$/, '');
const TOKEN = process.env.X_PARTNER_TOKEN ?? '';
const PATH = '/movies/coming-soon';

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
async function call(path = PATH, { token = true, accept = 'application/json', method = 'GET' } = {}) {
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

async function comingSoon(): Promise<any[]> {
  const { status, body } = await call();
  expect(status).toBe(200);
  expect(body.data.movies.length).toBeGreaterThan(0);
  return body.data.movies;
}

// --- Cases suggested by Reconn ---
test('valid request returns JSON within 5 seconds (limit not agreed)', async () => {
  const start = Date.now();
  const { status, type, body } = await call();
  expect(Date.now() - start).toBeLessThan(5000);
  expect(status).toBe(200);
  expect(type).toContain('application/json');
  expect(body.success).toBe(true);
});

test('rejects a request without a token', async () => {
  const { status, body } = await call(PATH, { token: false });
  expect(status).toBe(401);
  expect(body.data).toBeNull();
});

// "page" and "limit" are guesses, not confirmed in Swagger
for (const query of ['page=-1&limit=-1', 'limit=999999']) {
  test(`handles ${query} without a server error`, async () => {
    const { status } = await call(`${PATH}?${query}`);
    expect([200, 400, 422]).toContain(status);
  });
}

test('unsupported Accept type is handled', async () => {
  const { status } = await call(PATH, { accept: 'application/xml' });
  expect([200, 406]).toContain(status);
});

// --- Data checks ---
test('every movie has a unique ID and the required fields', async () => {
  const movies = await comingSoon();
  expect(new Set(movies.map((m) => m.movie_id)).size).toBe(movies.length);
  for (const m of movies) {
    expect.soft(m.movie_id, 'movie_id').toEqual(expect.any(Number));
    expect.soft(m.movie_title?.trim(), `title of ${m.movie_id}`).toBeTruthy();
    expect.soft(m.movie_image_url, `image of ${m.movie_id}`).toMatch(/^https:\/\//);
    expect.soft(m.movie_duration, `duration of ${m.movie_id}`).toBeGreaterThan(0);
  }
});

test('release dates are in the future (rule to be confirmed)', async () => {
  const today = new Date().toISOString().slice(0, 10);
  for (const m of await comingSoon()) {
    const date = String(m.movie_release_date).slice(0, 10);
    expect.soft(date > today, `movie ${m.movie_id} releases ${date}`).toBe(true);
  }
});

test('no movie is also in Now Showing (rule to be confirmed)', async () => {
  const movies = await comingSoon();
  const now = await call('/movies');
  expect(now.status).toBe(200);
  const nowIds = new Set(now.body.data.movies.map((m: any) => m.movie_id));
  expect(movies.filter((m) => nowIds.has(m.movie_id)).map((m) => m.movie_id)).toEqual([]);
});

test('movie links point to the STG website', async () => {
  for (const m of await comingSoon()) {
    expect.soft(m.movie_slug_v2).toContain('https://qa-novocinemas-stg.nuviotech.co/');
  }
});

// --- Known bugs: expected to fail until fixed ---
test('BUG-007: movies are flagged as coming soon', async () => {
  const movies = await comingSoon();
  test.fail();
  expect(movies.filter((m) => m.movie_is_coming_soon !== true).map((m) => m.movie_id)).toEqual([]);
});

test('BUG-002: 401 response has no stack trace', async () => {
  const { status, body } = await call(PATH, { token: false });
  expect(status).toBe(401);
  test.fail();
  expect(Object.keys(body.error)).not.toContain('stack');
});

// --- Security ---
test.describe('security (needs lead approval)', () => {
  test.skip(process.env.ALLOW_SECURITY !== 'true', 'Set ALLOW_SECURITY=true only after approval');

  test('quote-based input causes no server error', async () => {
    const { status } = await call(`${PATH}?q=${encodeURIComponent("' OR 1=1--")}`);
    expect([200, 400, 403, 422]).toContain(status);
  });

  test('DELETE is refused', async () => {
    const { status } = await call(PATH, { method: 'DELETE' });
    expect([401, 403, 404, 405]).toContain(status);
  });
});
