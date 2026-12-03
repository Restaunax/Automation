import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import {
  createOwnerMarketingAutomationsPage,
  ownerProgramLabel,
} from "../../../pages/dashboard/owner/OwnerMarketingAutomationsPage";
import { readSharedState } from "../../../utils/testData";
import {
  apiLogin,
  getOwnerAutomationSettingsApi,
  setOwnerAutomationEnrollmentApi,
  setOwnerAutomationOptOutApi,
} from "../../../utils/apiHelper";

const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";

/**
 * Owner — "Offers that send on their own" portal tab
 * (?tab=marketing-automations; titled "Automated Marketing" until RestauNax
 * #1222). The owner sees win-back, welcome and VIP as "We miss you",
 * "Welcome" and "Thank you" (`ownerProgramLabel`); any other offer keeps the
 * API's name.
 *
 * The on-by-default contract: every offer starts on, and the owner can switch
 * all of them off (master switch) or a single one. Every toggle is
 * verified through the settings API and restored, so the seed restaurant's
 * marketing state is unchanged after the run.
 */
test.describe("Owner — Offers that send on their own", () => {
  test.skip(
    !OWNER_EMAIL || !OWNER_PASSWORD,
    "OWNER_EMAIL / OWNER_PASSWORD not set in .env"
  );

  test.beforeEach(async () => {
    await allure.label("feature", "Owner Marketing Automations");
    await allure.label("severity", "normal");
  });

  test("TC-206: the deep link renders the section with every program row", async ({
    ownerPage,
  }) => {
    await allure.description(
      "?tab=marketing-automations shows the Offers that send on their own section, the master switch, and one row per offer from the settings API: We miss you / Welcome / Thank you for win-back, welcome and VIP, the API name for any other."
    );
    const { restaurantId } = readSharedState();
    const { accessToken } = await apiLogin(OWNER_EMAIL, OWNER_PASSWORD);
    const settings = await getOwnerAutomationSettingsApi(
      accessToken,
      restaurantId
    );

    const portal = createOwnerMarketingAutomationsPage(ownerPage);
    await portal.goto(restaurantId);

    await expect(portal.masterSwitch()).toBeVisible();
    for (const automation of settings.automations) {
      await expect(
        portal.programName(ownerProgramLabel(automation))
      ).toBeVisible();
    }
  });

  test("TC-207: the master switch turns all the offers that send on their own off and back on", async ({
    ownerPage,
  }) => {
    await allure.description(
      "Flipping the master switch persists Restaurant.lifecycleMarketingOptOut (verified via API); the test restores the original state."
    );
    const { restaurantId } = readSharedState();
    const { accessToken } = await apiLogin(OWNER_EMAIL, OWNER_PASSWORD);
    const before = await getOwnerAutomationSettingsApi(
      accessToken,
      restaurantId
    );

    const portal = createOwnerMarketingAutomationsPage(ownerPage);
    try {
      await portal.goto(restaurantId);
      await portal.masterSwitch().click();

      await expect
        .poll(async () => {
          const s = await getOwnerAutomationSettingsApi(
            accessToken,
            restaurantId
          );
          return s.lifecycleMarketingOptOut;
        })
        .toBe(!before.lifecycleMarketingOptOut);
    } finally {
      await setOwnerAutomationOptOutApi(
        accessToken,
        restaurantId,
        before.lifecycleMarketingOptOut
      ).catch(() => {});
    }
  });

  test("TC-208: a single program can be paused without touching the others", async ({
    ownerPage,
  }) => {
    await allure.description(
      "Toggling one program row persists that enrollment only (verified via API — the other programs keep their state); restored afterwards."
    );
    const { restaurantId } = readSharedState();
    const { accessToken } = await apiLogin(OWNER_EMAIL, OWNER_PASSWORD);
    const before = await getOwnerAutomationSettingsApi(
      accessToken,
      restaurantId
    );
    const target = before.automations[0];
    test.skip(!target, "No automations seeded on QA");
    test.skip(
      before.lifecycleMarketingOptOut,
      "Master opt-out is on — per-program switches are disabled"
    );
    if (!target) return;

    const portal = createOwnerMarketingAutomationsPage(ownerPage);
    try {
      await portal.goto(restaurantId);
      await portal.programSwitch(ownerProgramLabel(target)).click();

      await expect
        .poll(async () => {
          const s = await getOwnerAutomationSettingsApi(
            accessToken,
            restaurantId
          );
          return s.automations.find((a) => a.id === target.id)?.isEnrolled;
        })
        .toBe(!target.isEnrolled);

      const after = await getOwnerAutomationSettingsApi(
        accessToken,
        restaurantId
      );
      for (const other of after.automations.filter((a) => a.id !== target.id)) {
        const original = before.automations.find((a) => a.id === other.id);
        expect(other.isEnrolled).toBe(original?.isEnrolled);
      }
    } finally {
      await setOwnerAutomationEnrollmentApi(
        accessToken,
        restaurantId,
        target.id,
        target.isEnrolled
      ).catch(() => {});
    }
  });
});
