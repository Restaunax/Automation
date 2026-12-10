/**
 * addon-trials-ui.spec.ts — the add-on trial screens (RestauNax branch
 * docs/addon-trials-design): the owner's trial card on Billing → Add-ons with
 * Keep it / Don't keep it and the reminder email's link that opens the confirm
 * dialog (TC-2347), and HQ → Add-ons → Trials with Extend (TC-2348). The rules
 * behind them are api-addon-trials.spec.ts (TC-2340..2346).
 *
 * One throwaway restaurant on a Stripe TEST-mode plan
 * (utils/addonTrialsApi.ts `liveSubscriptionTenant`) gets a 14-day END trial
 * of Reservations from HQ through the API; the owner signs in as that
 * restaurant's own owner.
 *
 * Deploy gates: `addonTrials` (backend) and `addonTrialsDashboard` (the
 * dashboard's locales carry `addonTrial`). Both off until the RestauNax PR is
 * merged and on QA; flip them once this file is green there. Serial.
 * `@addon-trials`.
 */
import * as allure from "allure-js-commons";
import type { Page } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { requireEnv } from "../../../utils/envGate";
import { generateRunId } from "../../../utils/testData";
import { apiLogin } from "../../../utils/apiHelper";
import { loginViaUi } from "../../../utils/auth";
import {
  RESERVATIONS,
  closeTenant,
  hqAttachRaw,
  hqReservationsRow,
  hqTrialOf,
  liveSubscriptionTenant,
  ownerAddonsPage,
  ownerRow,
  type LiveTenant,
} from "../../../utils/addonTrialsApi";
import {
  probeAddonTrials,
  probeAddonTrialsDashboard,
  requireRelease,
} from "../../../utils/releaseGate";

type Rec = Record<string, any>;

const DAY = 86_400_000;

/** MM/DD/YYYY in the runner's (= the browser's) zone, as the picker types it. */
const mmddyyyy = (d: Date) =>
  `${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}${d.getFullYear()}`;

test.describe.configure({ mode: "serial" });

test.describe("Add-on trials: the owner's trial card and HQ's Trials list (browser) @addon-trials", () => {
  requireEnv(
    ["ADMIN_EMAIL", "ADMIN_PASSWORD"],
    "the file mints its own restaurant and plan"
  );

  const runId = generateRunId();
  let adminToken = "";
  let backend = false;
  let dashboard = false;
  let tenant: LiveTenant | null = null;
  let restaurantName = "";
  let instanceId = "";

  const trialOf = async (): Promise<Rec> => {
    const row = ownerRow(
      await ownerAddonsPage(tenant!.ownerToken, tenant!.restaurantId),
      RESERVATIONS
    );
    expect(row?.trial, "Reservations is in its trial").toBeTruthy();
    return row!.trial as Rec;
  };

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    adminToken = (
      await apiLogin(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!)
    ).accessToken;
    backend = await probeAddonTrials(adminToken);
    dashboard = await probeAddonTrialsDashboard();
    if (!backend || !dashboard) return;
    tenant = await liveSubscriptionTenant(adminToken, `${runId}d`);
    restaurantName = `Automation Owner2 Store ${runId}d`;
    const addonId = String(
      (await hqReservationsRow(adminToken, tenant.restaurantId)).addon.id
    );
    const res = await hqAttachRaw(adminToken, tenant.restaurantId, addonId, {
      lengthDays: 14,
      endMode: "END",
    });
    if (res.status !== 201)
      throw new Error(
        `[addon-trials-ui] attach answered ${res.status}: ${JSON.stringify(res.data)}`
      );
    instanceId = String((res.data as Rec).id);
  });

  test.afterAll(async () => {
    test.setTimeout(120_000);
    if (tenant) await closeTenant(adminToken, tenant.restaurantId);
  });

  test.beforeEach(async () => {
    requireRelease("addonTrials", backend);
    requireRelease("addonTrialsDashboard", dashboard);
    await allure.label("feature", "Add-on trials");
    await allure.label("severity", "critical");
  });

  const card = (page: Page) => page.getByTestId(`trial-card-${RESERVATIONS}`);
  const headline = (page: Page) =>
    page.getByTestId(`trial-headline-${RESERVATIONS}`);
  const dialog = (page: Page) => page.getByTestId("trial-decision-dialog");

  test("TC-2347: the reminder email's Keep it link opens the confirm dialog; the owner keeps it, then changes their mind from the card", async ({
    browser,
  }) => {
    const session = await loginViaUi(browser, tenant!.email, tenant!.password);
    try {
      const page = session.page;
      await page.goto(
        `/restaurant/restaurantId/${tenant!.restaurantId}/restaurantManagement?tab=Billing&section=addons&trial=${instanceId}&choice=keep`,
        { waitUntil: "domcontentloaded" }
      );
      await expect(dialog(page)).toBeVisible({ timeout: 20_000 });
      await expect(dialog(page)).toContainText(/Keep .+\?/);
      await expect(dialog(page)).toContainText(/\$\d.* a month starts on/);
      // The link's params are consumed (replaced), so Back won't reopen it.
      await expect(page).not.toHaveURL(/choice=/);
      await dialog(page).getByTestId("trial-decision-confirm").click();
      await expect(dialog(page)).toBeHidden();
      await expect(headline(page)).toContainText("You're keeping it", {
        timeout: 15_000,
      });
      expect(await trialOf()).toMatchObject({ decision: "KEEP" });

      // Changed their mind: the card's link opens Don't keep it.
      await page.getByTestId(`trial-link-${RESERVATIONS}`).click();
      await expect(dialog(page)).toContainText(/Don't keep .+\?/);
      await expect(dialog(page)).toContainText("nothing is charged");
      await dialog(page).getByTestId("trial-decision-confirm").click();
      await expect(headline(page)).toContainText("It turns off on", {
        timeout: 15_000,
      });
      await expect(card(page)).toBeVisible();
      expect(await trialOf()).toMatchObject({ decision: "DONT_KEEP" });
    } finally {
      await session.context.close();
    }
  });

  test("TC-2348: HQ → Add-ons → Trials lists the running trial with the owner's answer, and Extend moves its end", async ({
    adminPage: page,
  }) => {
    const before = Date.parse(String((await trialOf()).endsAt));
    await page.goto("/admin?tab=addons&sub=trials", {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Free trials" })
    ).toBeVisible({ timeout: 20_000 });
    const row = page.getByRole("row").filter({ hasText: restaurantName });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row).toContainText("Don't keep");

    await row.getByRole("button", { name: "Extend" }).click();
    const extend = page.getByRole("dialog");
    await expect(extend).toContainText(/Extend the .+ trial for/);
    const target = new Date(before + 10 * DAY);
    await extend
      .locator(".MuiFormControl-root")
      .filter({ has: page.getByText("New end date") })
      .locator(".MuiPickersSectionList-root")
      .click();
    await page.keyboard.type(mmddyyyy(target), { delay: 60 });
    await extend.getByRole("button", { name: "Extend trial" }).click();
    await expect(page.getByText("Trial extended.")).toBeVisible({
      timeout: 15_000,
    });

    const after = Date.parse(String((await trialOf()).endsAt));
    expect(after).toBeGreaterThan(before + 9 * DAY);
    expect(
      await hqTrialOf(adminToken, "running", tenant!.restaurantId)
    ).toMatchObject({ decision: "DONT_KEEP" });
  });
});
