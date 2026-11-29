/**
 * 44-how-to-links.spec.ts — "Watch how" links from the owner portal to the
 * public how-to guides (restaunax-web /help, RestauNax
 * fix/reservations-howto-pass, Neaj 2026-11-29).
 *
 * Every screen a guide covers carries a link to that guide, opening in a new
 * tab; the Reservations add-on preview links the whole Reservations guide
 * list, so an owner can watch before asking for the add-on. The links point
 * at the help PAGE (video + written steps), never straight at YouTube.
 *
 *   TC-2120 Each Tables & Floor, Reservations and Store Settings screen links
 *           its own guide, in a new tab.
 *   TC-2121 Without the add-on, the Reservations preview links every
 *           Reservations guide.
 *
 * Hrefs are compared by PATH: the host is the dashboard's VITE_MARKETING_URL
 * (the QA marketing site on QA). Own throwaway tenant (createSecondOwner),
 * logged in through the UI in its own context.
 */
import * as allure from "allure-js-commons";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { generateRunId } from "../../../utils/testData";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import {
  apiLogin,
  createSecondOwner,
  deleteTestRestaurant,
  setFeatureOverrideAdminRaw,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import { probeHowToLinks, requireRelease } from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** The /help path each visible "Watch how" link on the page points at. */
async function visibleGuideLinks(page: Page): Promise<Record<string, string>> {
  return page
    .locator("[data-testid^=how-to-link-]:visible")
    .evaluateAll((els) =>
      Object.fromEntries(
        els.map((e) => [
          e.getAttribute("data-testid") ?? "",
          `${new URL((e as HTMLAnchorElement).href).pathname}|${e.getAttribute("target")}`,
        ])
      )
    );
}

const link = (guide: string) => ({
  [`how-to-link-${guide.replace("/", "--")}`]: `/help/${guide}|_blank`,
});

test.describe("Owner — Watch how links to the how-to guides @how-to-links", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env"
  );

  const runId = generateRunId();
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let session: UiLoginSession | undefined;

  test.beforeAll(async ({ browser }) => {
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const owner = await createSecondOwner(adminToken, `${runId}howto`, {
      alwaysFresh: true,
    });
    if (!owner.restaurantId || !owner.password)
      throw new Error("[how-to-links] could not mint a throwaway restaurant");
    restaurantId = owner.restaurantId;
    ownerToken = owner.accessToken;
    // Table service on, so Tables & Floor is there without the add-on.
    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      tableServiceEnabled: true,
    });
    session = await loginViaUi(browser, owner.email, owner.password);
  });

  test.afterAll(async () => {
    if (session) await session.context.close().catch(() => {});
    if (restaurantId)
      await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
  });

  const open = (page: Page, query: string) =>
    page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?${query}`
    );

  // Runs first: the restaurant has no Reservations add-on yet.
  test("TC-2121 without the add-on, the Reservations preview links every Reservations guide", async () => {
    requireRelease("howToLinks", await probeHowToLinks());
    await allure.feature("How-to guides");
    await allure.story("Add-on preview links the guides");
    const page = session!.page;
    await open(page, "tab=reservations");
    const preview = page.getByTestId("how-to-link-reservations");
    // The preview shows only where RestauNax offers Reservations to this
    // restaurant; elsewhere the page is the locked view, with no link.
    const offered = await preview
      .waitFor({ state: "visible", timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    test.skip(
      !offered,
      "Reservations is not offered to this restaurant here, so there is no preview to check"
    );
    await expect(preview).toHaveText("See how it works: step-by-step videos");
    expect(await visibleGuideLinks(page)).toEqual(link("reservations"));
  });

  test("TC-2120 each Tables & Floor, Reservations and Store Settings screen links its own guide", async () => {
    requireRelease("howToLinks", await probeHowToLinks());
    await allure.feature("How-to guides");
    await allure.story("Watch how links on each screen");
    const grant = await setFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      "TABLE_RESERVATIONS",
      true
    );
    expect(grant.ok, "grant TABLE_RESERVATIONS").toBe(true);
    const page = session!.page;

    // Store Settings → Dine-in: the table service switch.
    await open(page, "tab=Store+Settings");
    await page.getByRole("tab", { name: "Dine-in" }).click();
    await expect(
      page.getByTestId("how-to-link-tables--turn-on-table-service")
    ).toBeVisible();
    expect(await visibleGuideLinks(page)).toEqual(
      link("tables/turn-on-table-service")
    );

    // Store Settings → Ordering & hours → Holiday & special hours.
    await page.getByRole("tab", { name: "Ordering & hours" }).click();
    await page.getByRole("tab", { name: /Holiday/ }).click();
    await expect(
      page.getByTestId("how-to-link-reservations--close-for-a-holiday")
    ).toBeVisible();
    expect(await visibleGuideLinks(page)).toEqual(
      link("reservations/close-for-a-holiday")
    );

    // Tables & Floor: the floor plan, then Sections & tables.
    await open(page, "tab=tables");
    await expect(
      page.getByTestId("how-to-link-tables--lay-out-your-floor-plan")
    ).toBeVisible();
    expect(await visibleGuideLinks(page)).toEqual(
      link("tables/lay-out-your-floor-plan")
    );
    await page.getByRole("button", { name: "Sections & tables" }).click();
    await expect(
      page.getByTestId("how-to-link-tables--create-sections")
    ).toBeVisible();
    expect(await visibleGuideLinks(page)).toEqual({
      ...link("tables/create-sections"),
      ...link("tables/add-tables"),
      ...link("tables/combine-tables-for-large-parties"),
    });

    // Reservations → Bookings, then Settings.
    await open(page, "tab=reservations");
    await expect(
      page.getByTestId(
        "how-to-link-reservations--manage-bookings-from-the-portal"
      )
    ).toBeVisible();
    expect(await visibleGuideLinks(page)).toEqual(
      link("reservations/manage-bookings-from-the-portal")
    );
    await page.getByRole("tab", { name: "Settings" }).click();
    await expect(
      page.getByTestId("how-to-link-reservations--turn-on-online-booking")
    ).toBeVisible();
    const settings = await visibleGuideLinks(page);
    for (const guide of [
      "reservations/turn-on-online-booking",
      "reservations/choose-your-booking-rules",
      "reservations/set-booking-hours-and-pacing",
      "reservations/set-how-long-tables-stay",
    ])
      expect(settings).toMatchObject(link(guide));
    // Shown only where this environment offers them (phase 4 settings).
    for (const [testId, guide] of [
      [
        "online-waitlist-card",
        "reservations/let-guests-join-the-waitlist-online",
      ],
      [
        "server-rotation-card",
        "reservations/suggest-which-server-gets-the-next-table",
      ],
      ["deposits-card", "reservations/take-a-deposit"],
    ] as const)
      if (await page.getByTestId(testId).isVisible())
        expect(settings).toMatchObject(link(guide));
  });
});
