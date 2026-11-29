/**
 * 43-tables-nav-after-table-service.spec.ts — turning table service on in
 * Store Settings shows Tables & Floor under Store Operations AT ONCE, with no
 * page reload; turning it off hides it again (RestauNax
 * restaunax-frontend tableServiceSignal.ts, Neaj 2026-11-22).
 *
 * Before the fix the portal read the setting once per restaurant, so an owner
 * following the "Turn on table service" guide saw no Tables & Floor until they
 * reloaded. Needs a restaurant WITHOUT the Reservations add-on: with it, the
 * menu item shows anyway.
 *
 *   TC-2067 On → Tables & Floor appears without a reload; off → it goes.
 *
 * Gated on the RestauNax branch that ships it (reservation settings carry
 * `newBookingPush`, same branch as the staff alerts).
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { generateRunId } from "../../../utils/testData";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import {
  apiLogin,
  createSecondOwner,
  deleteTestRestaurant,
  getReservationSettingsOwnerRaw,
} from "../../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

test.describe("Owner — Tables & Floor appears when table service is turned on @tables-nav", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env"
  );

  const runId = generateRunId();
  let adminToken = "";
  let restaurantId = "";
  let session: UiLoginSession | undefined;
  let supported = false;

  test.beforeAll(async ({ browser }) => {
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const owner = await createSecondOwner(adminToken, `${runId}tblnav`, {
      alwaysFresh: true,
    });
    if (!owner.restaurantId || !owner.password)
      throw new Error("[tables-nav] could not mint a throwaway restaurant");
    restaurantId = owner.restaurantId;
    // Reservation settings answer every restaurant (the add-on is not needed
    // to read them); `newBookingPush` marks the branch that ships the fix.
    const s = await getReservationSettingsOwnerRaw(
      owner.accessToken,
      restaurantId
    );
    supported =
      typeof (s.data as { data?: { newBookingPush?: unknown } })?.data
        ?.newBookingPush === "string";
    session = await loginViaUi(browser, owner.email, owner.password);
  });

  test.afterAll(async () => {
    if (session) await session.context.close().catch(() => {});
    if (restaurantId)
      await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
  });

  test("TC-2067 table service on shows Tables & Floor without a reload; off hides it", async () => {
    test.skip(
      !supported,
      "RestauNax predates the live Tables & Floor menu item"
    );
    await allure.feature("Tables & Floor");
    await allure.story("Menu follows the table service switch");
    const page = session!.page;
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=Store+Settings`
    );
    await page.getByRole("tab", { name: "Dine-in" }).click();
    const toggle = page.getByLabel("Table service (open checks)");
    await expect(toggle).not.toBeChecked();

    const storeOps = page.getByRole("button", { name: "Store Operations" });
    const tablesItem = page.getByRole("button", { name: "Tables & Floor" });
    /** Open the flyout, read it, close it (the flyout covers the switch). */
    const menuShowsTables = async () => {
      await storeOps.click();
      await expect(
        page.getByRole("button", { name: "Store status" })
      ).toBeVisible();
      const shown = await tablesItem.isVisible();
      await page.keyboard.press("Escape");
      await page.mouse.move(1200, 850);
      await expect(
        page.getByRole("button", { name: "Store status" })
      ).toBeHidden();
      return shown;
    };

    expect(await menuShowsTables()).toBe(false);

    const saved = page.waitForResponse(
      (r) =>
        r.request().method() === "PUT" &&
        r.url().includes(`/restaurantId/${restaurantId}/settings`)
    );
    await toggle.click();
    expect((await saved).status()).toBe(200);
    await expect(toggle).toBeChecked();
    // No reload in between: the item is there straight away.
    await expect.poll(menuShowsTables).toBe(true);

    await toggle.click();
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(menuShowsTables).toBe(false);
  });
});
