import { test as base, chromium, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Per-machine profile folder (create it with `npm run setup`). Same default as setup-profile.js.
// Cookies (incl. Cloudflare's cf_clearance) and the Google sign-in persist between runs.
const PROFILE_DIR = process.env.CHROME_PROFILE ?? path.join(os.homedir(), 'chrome-test-profile');

// How long a human gets to complete a Cloudflare check (the test clock is paused while waiting).
const CF_MANUAL_VERIFY_TIMEOUT_MS = Number(process.env.CF_MANUAL_VERIFY_TIMEOUT_MS ?? 5 * 60_000);
const CF_STABLE_CLEAR_MS = 2_000; // challenge must stay gone this long before we trust it

// ---------------------------------------------------------------------------------------------
// Profile lock
// ---------------------------------------------------------------------------------------------

// Who currently has the profile open? macOS/Linux: SingletonLock symlink -> "<host>-<pid>".
// Windows: Chrome keeps <profile>\lockfile open exclusively while running (deleted on close).
function profileHolder(): string | null {
  try {
    const pid = Number(fs.readlinkSync(path.join(PROFILE_DIR, 'SingletonLock')).split('-').pop());
    try {
      process.kill(pid, 0); // throws if the process is gone (stale lock)
      return `Chrome (pid ${pid})`;
    } catch {
      /* stale lock */
    }
  } catch {
    /* no symlink lock */
  }
  if (process.platform === 'win32') {
    const lock = path.join(PROFILE_DIR, 'lockfile');
    if (fs.existsSync(lock)) {
      try {
        fs.closeSync(fs.openSync(lock, 'r+')); // opens fine -> leftover file, nobody holds it
      } catch {
        return 'a running Chrome instance';
      }
    }
  }
  return null;
}

// A previous Chrome (e.g. the one from the last test/run) can take a few seconds to release the profile.
async function waitForProfileFree(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let holder: string | null;
  while ((holder = profileHolder())) {
    if (Date.now() > deadline) {
      throw new Error(
        `${holder} is already using ${PROFILE_DIR}. Close it completely (also any other ` +
          `"npx playwright test" run or a VS Code Playwright run using this profile), then run the tests again.`,
      );
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

// ---------------------------------------------------------------------------------------------
// Cloudflare challenge handling (manual verification only - nothing is clicked or solved here)
// ---------------------------------------------------------------------------------------------

const CHALLENGE_TEXT = /performing security verification|verify you are human/i;

// true = challenge is showing (or the page is in a state we can't read yet, e.g. mid-navigation)
async function isChallengeActive(page: Page): Promise<boolean> {
  if (page.isClosed()) throw new Error('Page was closed while checking for a Cloudflare challenge.');
  try {
    if (/__cf_chl_/.test(page.url())) return true;
    if (/just a moment/i.test(await page.title())) return true;
    return await page.getByText(CHALLENGE_TEXT).first().isVisible();
  } catch {
    return true; // navigation in progress - not safe to call it "cleared"
  }
}

// After the challenge is gone, make sure real page content is rendered (not a blank/transition page).
async function pageContentReady(page: Page): Promise<boolean> {
  try {
    return await page.evaluate(
      () => document.readyState !== 'loading' && (document.body?.innerText ?? '').trim().length > 20,
    );
  } catch {
    return false;
  }
}

const waiting = new WeakMap<Page, Promise<void>>();
const rawReloads = new WeakMap<Page, () => Promise<unknown>>(); // un-gated reload (the public one waits on us)

// Fingerprint of Cloudflare's clearance cookie(s) (domain + expiry only, never the value). It changes when
// Cloudflare issues a new clearance, i.e. when the browser has actually passed its check.
async function clearanceStamp(page: Page): Promise<string> {
  try {
    return (await page.context().cookies())
      .filter((c) => c.name === 'cf_clearance')
      .map((c) => `${c.domain}@${c.expires}`)
      .sort()
      .join('|');
  } catch {
    return '';
  }
}

// Returns immediately when no challenge is showing. Otherwise asks the human to verify in the visible
// Chrome window and only returns once the challenge has stayed gone and page content is rendered.
// While waiting, the test timeout is extended by the time spent, so the test clock is effectively paused.
function waitUntilChallengeCleared(page: Page, testInfo: TestInfo): Promise<void> {
  const existing = waiting.get(page);
  if (existing) return existing; // handler + navigation gate share one prompt

  const run = (async () => {
    if (!(await isChallengeActive(page))) return;

    const announce = () => {
      process.stdout.write('\x07'); // terminal bell
      console.log(
        `\n>>> Cloudflare check at ${page.url()}\n>>> ACTION NEEDED: complete "Verify you are human" yourself in the ` +
          `Chrome window (waiting up to ${Math.round(CF_MANUAL_VERIFY_TIMEOUT_MS / 1000)}s, test clock paused)...\n`,
      );
      page.bringToFront().catch(() => {}); // make sure the window is visible
    };
    announce();
    const start = Date.now();
    let last = start;
    let lastReminder = start;
    let clearSince = 0;
    let stamp = await clearanceStamp(page);
    let newClearanceAt = 0;
    let reloads = 0;
    while (true) {
      const now = Date.now();
      // Cloudflare issued a fresh clearance but the interstitial is still showing (it sometimes fails to
      // continue on its own). Do what a person would do: reload the target page once for this clearance.
      const currentStamp = await clearanceStamp(page);
      if (currentStamp !== stamp) {
        stamp = currentStamp;
        newClearanceAt = now;
      }
      if (newClearanceAt && now - newClearanceAt >= 4_000 && reloads < 3) {
        newClearanceAt = 0;
        reloads++;
        console.log(`>>> Cloudflare issued a new clearance but the check page is still showing - reloading (${reloads}/3).`);
        await rawReloads.get(page)?.().catch(() => {});
      }
      if (now - lastReminder >= 30_000) {
        lastReminder = now;
        announce();
      }
      // The action that triggered us may already have timed out and the test ended: stop quietly.
      if (page.isClosed() || testInfo.status !== 'passed') return;
      if (now - start > CF_MANUAL_VERIFY_TIMEOUT_MS) {
        throw new Error(
          `Cloudflare check was not completed within ${Math.round(CF_MANUAL_VERIFY_TIMEOUT_MS / 1000)}s ` +
            `(still on ${page.url()}).`,
        );
      }
      testInfo.setTimeout(testInfo.timeout + (now - last)); // pause the test clock while a human acts
      last = now;

      if (await isChallengeActive(page)) {
        clearSince = 0;
      } else if (!clearSince) {
        clearSince = now;
      } else if (now - clearSince >= CF_STABLE_CLEAR_MS && (await pageContentReady(page))) {
        console.log(`>>> Cloudflare check cleared after ${Math.round((now - start) / 1000)}s - continuing.\n`);
        return;
      }
      await page.waitForTimeout(500).catch(() => {}); // closed page is handled at the top of the loop
    }
  })().finally(() => waiting.delete(page));

  waiting.set(page, run);
  return run;
}

// ---------------------------------------------------------------------------------------------
// Session diagnostics (names / hosts / expiry only - cookie values are never printed)
// ---------------------------------------------------------------------------------------------

function getFrontendHostname(): string | null {
  const raw = (process.env.FRONTEND_URL || process.env.PROD_FRONTEND_URL || '').trim();
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

async function logSessionState(context: BrowserContext, label: string) {
  try {
    const cookies = await context.cookies();
    const activeHost = getFrontendHostname();
    const pick = (name: string) =>
      cookies
        .filter((c) => {
          if (c.name !== name) return false;
          const domain = c.domain.replace(/^\./, '').toLowerCase();
          return (
            (activeHost && (domain === activeHost || activeHost.endsWith(`.${domain}`))) ||
            /(?:novocinemas\.com|nuviotech\.co)$/.test(domain)
          );
        })
        .map((c) => (c.expires > 0 ? new Date(c.expires * 1000).toISOString().slice(0, 16) : 'session'));
    const fmt = (name: string) => (pick(name).length ? `yes(exp ${pick(name).join(',')})` : 'NO');
    console.log(
      `[session ${label}] profile=${PROFILE_DIR} | cf_clearance=${fmt('cf_clearance')} ` +
        `user_token=${fmt('user_token')} language=${fmt('language')} | cookies=${cookies.length}`,
    );
  } catch {
    /* diagnostics must never fail a test */
  }
}

// ---------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------

type WorkerFixtures = { persistentContext: BrowserContext };

// Overrides the built-in `context` and `page` so every test runs in real Chrome with this profile.
// One Chrome instance is launched per worker (workers: 1 -> once per run) and reused by every test, so
// in-memory session state and cookies are never thrown away between tests and the profile is only
// opened (and locked) once.
export const test = base.extend<{ context: BrowserContext; page: Page }, WorkerFixtures>({
  persistentContext: [
    async ({}, use, workerInfo) => {
      const projectUse = workerInfo.project.use;
      await waitForProfileFree();
      const context = await chromium.launchPersistentContext(PROFILE_DIR, {
        channel: 'chrome',
        headless: false,
        // --use-mock-keychain: Playwright default; removing it lets Chrome read the real macOS Keychain,
        // so the Google sign-in / cookies saved by normal Chrome in this profile stay valid.
        // --disable-sync: also a Playwright default; it would keep the Google account signed out.
        ignoreDefaultArgs: ['--disable-extensions', '--enable-automation', '--use-mock-keychain', '--disable-sync'],
        args: ['--disable-blink-features=AutomationControlled'],
        chromiumSandbox: true, // removes the "--no-sandbox" warning bar
        permissions: ['notifications'], // no "wants to show notifications" popup
        viewport: projectUse.viewport,
        baseURL: projectUse.baseURL,
      });
      // Config-level timeouts, applied explicitly because this context outlives a single test.
      context.setDefaultTimeout(projectUse.actionTimeout ?? 0);
      context.setDefaultNavigationTimeout(projectUse.navigationTimeout ?? 0);
      await logSessionState(context, 'chrome launched');
      await use(context);
      await logSessionState(context, 'before close');
      await context.close(); // graceful close flushes cookies (incl. cf_clearance) to the profile
    },
    { scope: 'worker', timeout: 0 },
  ],

  context: async ({ persistentContext }, use, testInfo) => {
    const frontendHost = getFrontendHostname();
    if (frontendHost) {
      await persistentContext.addCookies([
        {
          name: 'language',
          value: 'en',
          domain: `.${frontendHost}`,
          path: '/',
          secure: true,
        },
      ]);
    }
    await logSessionState(persistentContext, `test start: ${testInfo.title.slice(0, 40)}`);
    await use(persistentContext);
    await logSessionState(persistentContext, 'test end');
    // Intentionally NOT closed here - see persistentContext.
  },

  page: async ({ context }, use, testInfo) => {
    // Fresh page per test (so per-test patches/listeners never stack up); the previous test's page is
    // closed only after the new one exists so Chrome always keeps at least one window.
    const page = await context.newPage();
    for (const other of context.pages()) {
      if (other !== page) await other.close().catch(() => {});
    }

    // Safety net: the challenge can show up on any page (e.g. seat selection). NOTE: Playwright runs this
    // handler inside the action/assertion that triggered it, so that step's own timeout still applies -
    // which is why the navigation gate below is the primary mechanism.
    await page.addLocatorHandler(
      page.getByText(CHALLENGE_TEXT).first(),
      async () => {
        await waitUntilChallengeCleared(page, testInfo);
      },
      { noWaitAfter: true },
    );

    // Primary mechanism: after every explicit navigation, wait (with no action timeout in the way) for a
    // human to complete any Cloudflare check before the test goes on to look for page content.
    const unpatchedReload = page.reload.bind(page); // bound BEFORE the gate wrappers below replace it
    rawReloads.set(page, () => unpatchedReload({ waitUntil: 'domcontentloaded', timeout: 30_000 }));
    for (const method of ['goto', 'reload', 'goBack', 'goForward'] as const) {
      const original = (page[method] as (...args: any[]) => Promise<any>).bind(page);
      (page as any)[method] = async (...args: any[]) => {
        const result = await original(...args);
        await waitUntilChallengeCleared(page, testInfo);
        return result;
      };
    }

    // Explicit gate for helpers: call right before waiting for content that a challenge would hide, so the
    // manual verification has its own time budget instead of sharing the assertion's timeout.
    (page as any).waitForCloudflareClear = () => waitUntilChallengeCleared(page, testInfo);

    await use(page);
  },
});

export { expect } from '@playwright/test';
