/**
 * website-google-status.spec.ts — HQ > Domains > On Google (RestauNax
 * feat/search-console, docs/features/FOUND_ON_GOOGLE.md).
 * TC-2562 → TC-2564. Tag `@search-console`.
 *
 *   TC-2562  saving a restaurant's primary domain registers it by itself:
 *            HQ shows how many pages Google has and why one is missing
 *   TC-2563  a domain that doesn't point at us yet reads "Waiting for the
 *            domain"; one kept out of search reads "Kept out of Google" and
 *            offers no check
 *   TC-2564  only HQ may read or check: an owner gets 403, no token 401
 *
 * QA never talks to the real Google: the backend there has
 * SEARCH_CONSOLE_PROVIDER=fake, and the domain picks the answer ("nodns" in it
 * = our website doesn't answer there). Domains are run-unique names under
 * restaunax.com, so nothing is registered at Cloudflare; they are removed at
 * the end.
 *
 * Gated: RELEASED_ON_QA.searchConsole.
 */
import * as allure from "allure-js-commons";
import { test, expect, type Browser, type Page } from "@playwright/test";

import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  deleteTestRestaurant,
  setRestaurantPublishedApi,
} from "../../../utils/apiHelper";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { probeSearchConsole, requireRelease } from "../../../utils/releaseGate";
import { generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const DOMAINS_URL = "/admin?tab=restaurant&section=domains";

test.describe("HQ — a website on Google @search-console", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set"
  );

  const slug = generateRunId()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const good = `e2e-google-${slug}.restaunax.com`;
  const noDns = `e2e-nodns-${slug}.restaunax.com`;
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let session: UiLoginSession | null = null;

  const saveDomain = async (host: string | null, indexable = true) => {
    const res = await apiRequestRaw(
      "PUT",
      `/api/admin/restaurants/${restaurantId}/domains`,
      { domains: host ? [{ host, isPrimary: true, indexable }] : [] },
      adminToken
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  };

  const loginAsHq = async (browser: Browser) => {
    session = await loginViaUi(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    return session.page;
  };

  const openDomain = async (page: Page, host: string) => {
    await page.goto(DOMAINS_URL, { waitUntil: "domcontentloaded" });
    const search = page.getByRole("combobox", { name: /Search by restaurant/ });
    await search.click({ timeout: 20_000 });
    await search.fill(host);
    await page.getByRole("option").first().click({ timeout: 20_000 });
    const card = page.getByTestId("google-status-card");
    await expect(card).toBeVisible({ timeout: 20_000 });
    return card;
  };

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const tenant = await createSecondOwner(adminToken, slug, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId) throw new Error("[search-console] no tenant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
  });

  test.afterAll(async () => {
    // Best-effort cleanup: it must not mask the test result.
    if (!adminToken || !restaurantId) return;
    await saveDomain(null).catch(() => {});
    await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
  });

  test.beforeEach(async () => {
    requireRelease("searchConsole", await probeSearchConsole(adminToken));
    await allure.label("feature", "HQ — website on Google");
    await allure.label("severity", "normal");
  });

  test.afterEach(async () => {
    await session?.context.close();
    session = null;
  });

  test("TC-2562: a saved domain registers by itself and shows its pages", async ({
    browser,
  }) => {
    await saveDomain(good);
    // Before anybody presses anything: the website already has Google's tag.
    await expect
      .poll(
        async () => {
          const res = await apiRequestRaw<{
            data?: { googleVerification?: string | null };
          }>("GET", `/api/public/site?host=${good}`);
          return res.data?.data?.googleVerification ?? null;
        },
        { timeout: 20_000 }
      )
      .not.toBeNull();
    const page = await loginAsHq(browser);
    const card = await openDomain(page, good);
    await card.getByRole("button", { name: "Check now" }).click();
    await expect(card.getByTestId("google-status-title")).toHaveText(
      /^Google has \d+ of \d+ pages$/,
      { timeout: 20_000 }
    );
    await expect(card).toContainText("Google last visited the home page on");
    await expect(card.getByRole("row", { name: /\/deals/ })).toContainText(
      "Google knows this page but hasn't visited it yet."
    );
  });

  test("TC-2563: a domain not pointed at us waits; one out of search is left alone", async ({
    browser,
  }) => {
    await saveDomain(noDns);
    const page = await loginAsHq(browser);
    const waiting = await openDomain(page, noDns);
    await waiting.getByRole("button", { name: "Check now" }).click();
    await expect(waiting.getByTestId("google-status-title")).toHaveText(
      "Waiting for the domain",
      { timeout: 20_000 }
    );
    await expect(waiting).toContainText(noDns);

    await saveDomain(good, false);
    const out = await openDomain(page, good);
    await expect(out.getByTestId("google-status-title")).toHaveText(
      "Kept out of Google"
    );
    await expect(out.getByRole("button", { name: "Check now" })).toHaveCount(0);
  });

  test("TC-2564: an owner can neither read nor check", async () => {
    const path = "/api/admin/site-search";
    for (const [token, status] of [
      [ownerToken, 403],
      [undefined, 401],
    ] as const) {
      const read = await apiRequestRaw(
        "GET",
        `${path}?host=${good}`,
        undefined,
        token
      );
      expect(read.status).toBe(status);
      const check = await apiRequestRaw(
        "POST",
        `${path}/check`,
        { host: good },
        token
      );
      expect(check.status).toBe(status);
    }
  });
});
