/**
 * google-screen.spec.ts — HQ > Marketing > Google, which replaced SEO rankings
 * (RestauNax feat/google-hq-screen, docs/features/FOUND_ON_GOOGLE.md).
 * TC-2565 → TC-2569. Tag `@google-screen`.
 *
 *   TC-2565  HQ picks a restaurant's listing and sees what differs, Google's
 *            value beside ours; "This is fine" needs a note, and can be undone
 *   TC-2566  a listing Google no longer has is Urgent: first to fix in the
 *            list, and it can't be set aside; Back keeps the search
 *   TC-2567  Check now, and the team's own Google Grader report
 *   TC-2568  only HQ: an owner gets 403 everywhere, no token 401; old links to
 *            SEO rankings open this screen
 *   TC-2569  search results: nothing until the website is registered with
 *            Google, then the numbers, searches and pages; no answer from
 *            Google is said, never shown as zero
 *
 * QA runs the real Google, but this file never asks it: a search that starts
 * with "Fake" finds the pretend listings, their "fake-..." ids are answered by
 * the backend itself, and the id picks the answer ("gone" = Google doesn't
 * know it any more). Search Console is a pretend one on QA, and the domain
 * picks the answer ("noresults" in it = no numbers). Everything runs on a throwaway restaurant.
 *
 * Gated: RELEASED_ON_QA.googleScreen.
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
import { probeGoogleScreen, requireRelease } from "../../../utils/releaseGate";
import { generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const API = "/api/admin/google-screen";
const SCREEN = "/admin?tab=marketing&section=google";
/** The phone number on the pretend "hours" listing. */
const GOOGLE_PHONE = "(215) 555-0142";

test.describe("HQ — Google @google-screen", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set"
  );

  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let restaurantName = "";
  let session: UiLoginSession | null = null;

  const loginAsHq = async (browser: Browser) => {
    session = await loginViaUi(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    return session.page;
  };

  const chooseListingApi = async (placeId: string) => {
    const res = await apiRequestRaw(
      "PUT",
      `${API}/${restaurantId}/listing`,
      { placeId },
      adminToken
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  };

  /** Searches among all restaurants; returns ours. */
  const findRow = async (page: Page) => {
    await page.goto(`${SCREEN}&googleView=ALL`, {
      waitUntil: "domcontentloaded",
    });
    await page
      .getByLabel("Search by restaurant, city or domain")
      .fill(restaurantName, { timeout: 20_000 });
    const row = page.getByTestId("google-row");
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await expect(row).toContainText(restaurantName);
    return row;
  };

  const openRestaurant = async (page: Page) => {
    const row = await findRow(page);
    await row.getByRole("button", { name: `Open ${restaurantName}` }).click();
    await expect(
      page.getByRole("heading", { name: restaurantName })
    ).toBeVisible({ timeout: 20_000 });
  };

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const slug = generateRunId()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const tenant = await createSecondOwner(adminToken, slug, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId) throw new Error("[google-screen] no tenant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    const res = await apiRequestRaw<{ data?: { name?: string } }>(
      "GET",
      `${API}/${restaurantId}`,
      undefined,
      adminToken
    );
    restaurantName = res.data?.data?.name ?? "";
  });

  test.afterAll(async () => {
    // Best-effort cleanup: it must not mask the test result.
    if (!adminToken || !restaurantId) return;
    await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
  });

  test.beforeEach(async () => {
    requireRelease("googleScreen", await probeGoogleScreen(adminToken));
    await allure.label("feature", "HQ — Google");
    await allure.label("severity", "normal");
  });

  test.afterEach(async () => {
    await session?.context.close();
    session = null;
  });

  test("TC-2565: HQ picks the listing, sees what differs, and sets one aside", async ({
    browser,
  }) => {
    const page = await loginAsHq(browser);
    await openRestaurant(page);
    const phone = page.getByTestId("google-problem-WRONG_PHONE");

    await allure.step("Pick the listing", async () => {
      await expect(page.getByTestId("google-problem-NO_LISTING")).toContainText(
        "Urgent"
      );
      await page.getByRole("button", { name: "Choose listing" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Restaurant name").fill("Fake Burger House");
      await dialog.getByRole("button", { name: "Search Google" }).click();
      await dialog
        .getByRole("radio", { name: /\(hours\)/ })
        .check({ timeout: 20_000 });
      await dialog.getByRole("button", { name: "Use this listing" }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(
        page.getByRole("link", { name: "Open on Google Maps" })
      ).toHaveAttribute("href", /fake-hours/);
    });

    await allure.step("Google's value stands beside ours", async () => {
      await expect(phone).toContainText("Correct the phone number");
      // The owner looks after their own Google profile.
      await expect(phone).toContainText("Owner, since");
      await expect(
        phone.getByRole("columnheader", { name: "Google Maps" })
      ).toBeVisible();
      await expect(phone.getByRole("cell").first()).toHaveText(GOOGLE_PHONE);
    });

    await allure.step("This is fine, with a note", async () => {
      await phone.getByRole("button", { name: "This is fine" }).click();
      const dialog = page.getByRole("dialog");
      const save = dialog.getByRole("button", { name: "Save" });
      await expect(save).toBeDisabled();
      await dialog.getByLabel("Note").fill("The second line is the public one");
      await save.click();
      const fine = page.getByRole("region", { name: "Marked as fine" });
      await expect(fine).toContainText("The second line is the public one", {
        timeout: 20_000,
      });
      await expect(
        page.getByRole("region", { name: "To fix" })
      ).not.toContainText("Correct the phone number");

      await fine.getByRole("button", { name: "Undo" }).click();
      await expect(page.getByRole("region", { name: "To fix" })).toContainText(
        "Correct the phone number",
        { timeout: 20_000 }
      );
      await expect(fine).toHaveCount(0);
    });
  });

  test("TC-2566: a listing that is gone is Urgent and can't be set aside", async ({
    browser,
  }) => {
    await chooseListingApi("fake-gone");
    const page = await loginAsHq(browser);
    const row = await findRow(page);
    await expect(row).toContainText("Listing no longer exists");
    await expect(row).toContainText("Choose the listing again");
    await expect(row).toContainText("Our team");

    await row.getByRole("button", { name: `Open ${restaurantName}` }).click();
    const gone = page.getByTestId("google-problem-LISTING_GONE");
    await expect(gone).toContainText("Urgent", { timeout: 20_000 });
    await expect(gone.getByRole("button")).toHaveCount(0);

    await page.goBack();
    await expect(
      page.getByLabel("Search by restaurant, city or domain")
    ).toHaveValue(restaurantName, { timeout: 20_000 });
    await expect(row).toHaveCount(1, { timeout: 20_000 });
  });

  test("TC-2567: Check now, and the team's Google Grader", async ({
    browser,
  }) => {
    await chooseListingApi("fake-hours");
    const page = await loginAsHq(browser);
    await openRestaurant(page);
    await page.getByRole("button", { name: "Check now" }).click();
    await expect(page.getByRole("button", { name: "Check now" })).toBeEnabled({
      timeout: 60_000,
    });
    await expect(page.getByText(/^Checked .* ago$/)).toBeVisible();

    const grader = page.getByRole("region", { name: "Google Grader" });
    await grader.getByRole("button", { name: "Run the Google Grader" }).click();
    await expect(grader).toContainText("Google profile", { timeout: 120_000 });
    await expect(
      grader.getByRole("button", { name: "Run again" })
    ).toBeEnabled();
    // Kept: the next person sees it without running it again.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(grader).toContainText("Google profile", { timeout: 20_000 });
  });

  test("TC-2568: only HQ may open it, and old links still work", async ({
    browser,
  }) => {
    for (const [token, status] of [
      [ownerToken, 403],
      [undefined, 401],
    ] as const)
      for (const [method, path, body] of [
        ["GET", "", undefined],
        ["GET", `/${restaurantId}`, undefined],
        ["POST", `/${restaurantId}/check`, {}],
        ["PUT", `/${restaurantId}/listing`, { placeId: "fake-hours" }],
        ["GET", `/${restaurantId}/search-results`, undefined],
        ["GET", `/${restaurantId}/grade`, undefined],
        ["POST", `/${restaurantId}/grade`, {}],
        ["POST", `/${restaurantId}/findings/${restaurantId}/set-aside`, {}],
        [
          "DELETE",
          `/${restaurantId}/findings/${restaurantId}/set-aside`,
          undefined,
        ],
      ] as const) {
        const res = await apiRequestRaw(method, `${API}${path}`, body, token);
        expect(res.status, `${method} ${path}`).toBe(status);
      }

    const page = await loginAsHq(browser);
    for (const old of [
      "/admin?tab=seo-rankings",
      "/admin?tab=marketing&section=seo-rankings",
    ]) {
      await page.goto(old, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(/tab=marketing&section=google$/, {
        timeout: 20_000,
      });
      await expect(
        page.getByRole("heading", { name: "Google", exact: true })
      ).toBeVisible({ timeout: 20_000 });
    }
  });

  test("TC-2569: a registered website shows its search results", async ({
    browser,
  }) => {
    const slug = generateRunId()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    const saveDomain = async (host: string | null) => {
      const res = await apiRequestRaw(
        "PUT",
        `/api/admin/restaurants/${restaurantId}/domains`,
        { domains: host ? [{ host, isPrimary: true, indexable: true }] : [] },
        adminToken
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    const state = async () => {
      const res = await apiRequestRaw<{ data?: { state?: string } }>(
        "GET",
        `${API}/${restaurantId}/search-results`,
        undefined,
        adminToken
      );
      return res.data?.data?.state;
    };
    try {
      expect(await state()).toBe("NOT_SET_UP");
      // Saving the domain registers it by itself, a moment later.
      await saveDomain(`e2e-results-${slug}.restaunax.com`);
      await expect.poll(state, { timeout: 30_000 }).toBe("READY");

      const page = await loginAsHq(browser);
      await openRestaurant(page);
      const results = page.getByRole("region", { name: "Search results" });
      await expect(results).toContainText("Times shown", { timeout: 20_000 });
      await expect(results).toContainText("Clicks");
      await expect(
        results.getByRole("row", { name: /fake pizza near me/ })
      ).toBeVisible();
      await expect(
        results.getByRole("row", { name: /^\/menu / })
      ).toBeVisible();
      // Registered today: there is no month before to compare with.
      await expect(results).toContainText("may not be the full 28 days");
      await expect(results).not.toContainText("28 days before");

      await saveDomain(`e2e-noresults-${slug}.restaunax.com`);
      await expect.poll(state, { timeout: 30_000 }).toBe("NO_ANSWER");
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(results).toContainText("Google gave no numbers just now", {
        timeout: 20_000,
      });
    } finally {
      await saveDomain(null).catch(() => {});
    }
  });
});
