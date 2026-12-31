/**
 * 25-found-on-google.spec.ts — what a restaurant's website tells Google
 * (RestauNax and Template-wind feat/found-on-google, restaunax
 * docs/features/FOUND_ON_GOOGLE.md) (TC-2557..2561).
 *
 *   TC-2557 The page source (no JavaScript, as a search engine reads it):
 *           home, menu and deals each have their own title and address;
 *           checkout has no address of its own and says "do not list".
 *   TC-2558 A deal that isn't there answers 404, and the guest reads "This
 *           deal has ended" with a way to the menu.
 *   TC-2559 `?listing=1` carries a deal that runs on another day and never a
 *           deal that needs a code; without it the answer is as before.
 *   TC-2560 A guest opens a deal from the menu: a readable address, and an
 *           old link with the full id, or with its code, still opens.
 *   TC-2561 The old ranking check is off (410) and says so in words.
 *
 * TC-2557 and 2558 only read the website's own host. That host has search
 * indexing off in HQ, so what a LISTED site sends (index mark, sitemap lines)
 * is covered by Template-wind's own tests: never switch indexing on for a test
 * restaurant to check it here. The rest runs on a throwaway restaurant.
 * Gated: RELEASED_ON_QA.foundOnGoogle + foundOnGoogleWind.
 * Tag @found-on-google.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import {
  createCustomerDealPage,
  dealPathPattern,
} from "../../pages/customer/CustomerDealPage";
import { createCustomerMenuPage } from "../../pages/customer/CustomerMenuPage";
import {
  apiLogin,
  apiRequestRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  dealSeedRows,
  deleteTestRestaurant,
  setRestaurantPublishedApi,
  type ApiDeal,
} from "../../utils/apiHelper";
import { DAY_NAMES } from "../../utils/dealSchedule";
import { createPromotionDeal } from "../../utils/promotionFixtures";
import {
  probeFoundOnGoogle,
  probeFoundOnGoogleWind,
  requireRelease,
} from "../../utils/releaseGate";
import {
  generateCouponCode,
  generateRunId,
  TEMPLATE_WIND_URL,
} from "../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

const first = (html: string, pattern: RegExp): string | undefined =>
  pattern.exec(html)?.[1];
const titleOf = (html: string) => first(html, /<title>([^<]*)<\/title>/);
const canonicalOf = (html: string) =>
  first(html, /<link rel="canonical" href="([^"]+)"/);
const robotsOf = (html: string) =>
  first(html, /<meta name="robots" content="([^"]+)"/);

test.describe(
  "Restaurant website — what Google reads",
  { tag: "@found-on-google" },
  () => {
    test.beforeEach(async () => {
      requireRelease("foundOnGoogleWind", await probeFoundOnGoogleWind());
      await allure.label("feature", "Restaurant website — found on Google");
      await allure.label("severity", "critical");
    });

    test("TC-2557: each page has its own title and address; checkout is never listed", async ({
      request,
    }) => {
      const read = async (path: string) => {
        const res = await request.get(`${TEMPLATE_WIND_URL}${path}`);
        expect(res.status(), path).toBe(200);
        return res.text();
      };
      const [home, menu, deals, checkout] = await Promise.all(
        ["/", "/menu", "/deals", "/checkout"].map(read)
      );
      const titles = [home, menu, deals].map((html) => titleOf(html!));
      expect(titles.every(Boolean), JSON.stringify(titles)).toBe(true);
      expect(new Set(titles).size, JSON.stringify(titles)).toBe(3);
      expect(canonicalOf(menu!)).toMatch(/^https:\/\/[^/]+\/menu$/);
      expect(canonicalOf(deals!)).toMatch(/^https:\/\/[^/]+\/deals$/);
      expect(canonicalOf(checkout!)).toBeUndefined();
      expect(robotsOf(checkout!)).toContain("noindex");
    });

    test("TC-2558: a deal that isn't there answers 404 and says it has ended", async ({
      page,
    }) => {
      const res = await page.goto(
        `${TEMPLATE_WIND_URL}/deals/00000000-0000-4000-8000-000000000000`,
        { waitUntil: "domcontentloaded" }
      );
      expect(res?.status()).toBe(404);
      await expect(
        page.getByRole("heading", { name: "This deal has ended" })
      ).toBeVisible({ timeout: 20_000 });
      await page.getByRole("link", { name: "See the full menu" }).click();
      await expect(page).toHaveURL(/\/menu/);
    });
  }
);

test.describe(
  "Restaurant website — deals and Google",
  { tag: "@found-on-google" },
  () => {
    test.describe.configure({ mode: "serial" });
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
    );

    const runId = generateRunId();
    const code = generateCouponCode();
    let adminToken = "";
    let ownerToken = "";
    let restaurantId = "";
    let today: ApiDeal;
    let otherDay: ApiDeal;
    let withCode: ApiDeal;

    test.beforeAll(async () => {
      test.setTimeout(150_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      const tenant = await createSecondOwner(adminToken, runId, {
        alwaysFresh: true,
      });
      if (!tenant.restaurantId) throw new Error("[found-on-google] no tenant");
      restaurantId = tenant.restaurantId;
      ownerToken = tenant.accessToken;
      await setRestaurantPublishedApi(adminToken, restaurantId, true);
      const food = await createMenuGroupNamed(ownerToken, `Food ${runId}`, {
        restaurantId,
      });
      const burger = await createMenuItemFull(
        ownerToken,
        food.id,
        "Burger",
        12
      );
      const items = dealSeedRows([
        { id: burger.id, name: "Burger", price: 12, quantity: 2 },
      ]);
      // Four days ahead: not today in any time zone, and further away than
      // the "coming up soon" deals the plain answer includes.
      const later = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        timeZone: "UTC",
      })
        .format(new Date(Date.now() + 4 * 86_400_000))
        .toUpperCase();
      const day = DAY_NAMES.find((d) => d.toUpperCase() === later);
      if (!day) throw new Error(`[found-on-google] no day ${later}`);
      today = await createPromotionDeal(ownerToken, restaurantId, {
        name: `AUTO Two Burgers ${runId}`,
        dealPrice: 20,
        items,
      });
      otherDay = await createPromotionDeal(ownerToken, restaurantId, {
        name: `AUTO Other Day ${runId}`,
        dealPrice: 19,
        items,
        validDays: [day],
      });
      withCode = await createPromotionDeal(ownerToken, restaurantId, {
        name: `AUTO Secret ${runId}`,
        dealPrice: 18,
        items,
        applyMode: "CODE",
        code,
      });
    });

    test.afterAll(async () => {
      // Best-effort cleanup: it must not mask the test result.
      if (adminToken && restaurantId)
        await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
    });

    test("TC-2559: the listing has every public deal on any day, and never a code deal", async () => {
      requireRelease("foundOnGoogle", await probeFoundOnGoogle(restaurantId));
      type Answer = {
        listing?: boolean;
        deals: { id: string; soldOut?: boolean }[];
      };
      const read = async (query: string) => {
        const res = await apiRequestRaw<Answer>(
          "GET",
          `/api/deals/restaurant/${restaurantId}/active${query}`
        );
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        return res.data!;
      };
      const listing = await read("?listing=1");
      expect(listing.listing).toBe(true);
      expect(listing.deals.map((d) => d.id).sort()).toEqual(
        [today.id, otherDay.id].sort()
      );
      expect(listing.deals.map((d) => d.soldOut)).toEqual([false, false]);
      expect(JSON.stringify(listing)).not.toContain(withCode.id);

      const plain = await read("");
      expect(plain.deals.map((d) => d.id)).toEqual([today.id]);
      expect(plain).not.toHaveProperty("listing");
      expect(plain.deals[0]).not.toHaveProperty("soldOut");
    });

    test("TC-2560: a deal opens from the menu, by an old link and by its code", async ({
      page,
    }) => {
      requireRelease("foundOnGoogleWind", await probeFoundOnGoogleWind());
      const menu = createCustomerMenuPage(page);
      const deals = createCustomerDealPage(page);
      const heading = (deal: ApiDeal) =>
        expect(deals.builderHeading(deal.name)).toBeVisible({
          timeout: 20_000,
        });

      await allure.step("From the menu: a readable address", async () => {
        await menu.goto(restaurantId);
        await menu.assertPageLoaded();
        await deals.viewDeal(today.name);
        await expect(page).toHaveURL(dealPathPattern(today.id));
        await expect(page).toHaveURL(/\/deals\/auto-two-burgers-/);
        await expect(page).toHaveURL(
          new RegExp(`restaurantId=${restaurantId}`)
        );
        await heading(today);
      });
      await allure.step("An old link with the full id", async () => {
        await deals.gotoBuilder(restaurantId, today.id);
        await heading(today);
      });
      await allure.step("A code deal: only with its code", async () => {
        await deals.gotoBuilder(restaurantId, withCode.id);
        await expect(deals.dealNotFound()).toBeVisible({ timeout: 20_000 });
        await expect(page.locator("body")).not.toContainText(withCode.name);
        await page.goto(
          `${TEMPLATE_WIND_URL}/deals/${withCode.id}?code=${code}&restaurantId=${restaurantId}`,
          { waitUntil: "domcontentloaded" }
        );
        await heading(withCode);
      });
    });

    test("TC-2561: the old ranking check is off and says so", async () => {
      requireRelease("foundOnGoogle", await probeFoundOnGoogle(restaurantId));
      const res = await apiRequestRaw<{ success?: boolean; error?: string }>(
        "POST",
        `/api/seo/v2/${restaurantId}/rankings/check`,
        {},
        ownerToken
      );
      expect(res.status, JSON.stringify(res.data)).toBe(410);
      expect(res.data?.success).toBe(false);
      // Words, not a translation key.
      expect(res.data?.error).toMatch(/\s/);
    });
  }
);
