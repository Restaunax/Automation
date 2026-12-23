import * as allure from "allure-js-commons";

import type { Page, Request, Route } from "@playwright/test";

import { test, expect } from "../../fixtures/base";
import { createLimaCheckoutPage } from "../../pages/lima/LimaCheckoutPage";
import { createLimaStorefrontPage } from "../../pages/lima/LimaStorefrontPage";
import { requireRelease } from "../../utils/releaseGate";
import {
  generateSeedPhone,
  generateUserEmail,
  readRestaurantSlug,
  readSharedState,
} from "../../utils/testData";

const SMS_TERMS_URL = "https://restaunax.com/terms-of-service#sms";
const PRIVACY_URL = "https://restaunax.com/privacy-policy";

/**
 * SMS marketing consent on Lima checkout (Template-lima
 * fix/sms-marketing-consent): the box starts unticked with the wording and
 * links carriers require, and the order request carries what the customer
 * chose. No order is placed: the order request is captured and aborted.
 */
test.describe("Lima — SMS marketing consent @sms-consent", () => {
  const restaurantSlug = readRestaurantSlug();

  test.skip(!restaurantSlug, "Ordering slug not seeded");

  test.beforeEach(async () => {
    await allure.label("feature", "Customer Marketing Consent");
    await allure.label("severity", "critical");
  });

  /** Menu → item → cart → checkout, Pickup, contact form filled. */
  const reachCheckout = async (page: Page) => {
    const state = readSharedState();
    const lima = createLimaStorefrontPage(page);
    const checkout = createLimaCheckoutPage(page);

    await lima.gotoMenu(restaurantSlug);
    await lima.assertOnMenu();
    await lima.openItemModal(state.menuItemName);
    await lima.clickAddToCart();
    await page.goto(`${lima.tenantRoot(restaurantSlug)}/cart`, {
      waitUntil: "domcontentloaded",
    });
    await expect(checkout.proceedToCheckoutButton()).toBeVisible({
      timeout: 20_000,
    });
    await checkout.goToCheckout();
    await checkout.assertPickupSelected();
    await checkout.fillCustomerInfo({
      firstName: "Auto",
      lastName: "SmsConsent",
      email: generateUserEmail("sms-lima"),
      phone: generateSeedPhone(),
    });

    const box = page.getByTestId("sms-marketing-optin");
    requireRelease("smsConsentLima", (await box.count()) > 0);
    return { checkout, box };
  };

  /** The order request's body, captured and aborted. */
  const captureOrderRequest = async (
    page: Page,
    trigger: () => Promise<unknown>
  ): Promise<Record<string, unknown>> => {
    let captured: Request | null = null;
    const matches = (url: URL) => url.pathname.includes("/api/order/new/");
    const handler = async (route: Route) => {
      if (route.request().method() !== "POST") return route.continue();
      captured = route.request();
      await route.abort();
    };
    await page.route(matches, handler);
    try {
      await Promise.all([
        page.waitForRequest(
          (r) => r.method() === "POST" && matches(new URL(r.url())),
          { timeout: 30_000 }
        ),
        trigger(),
      ]);
    } finally {
      await page.unroute(matches, handler);
    }
    expect(captured, "a POST to /api/order/new/").not.toBeNull();
    return (captured as unknown as Request).postDataJSON() as Record<
      string,
      unknown
    >;
  };

  test("TC-L91: the SMS marketing box starts unticked, with the full consent wording and both links", async ({
    page,
  }) => {
    const { box } = await reachCheckout(page);
    await expect(box).not.toBeChecked();
    await expect(page.getByText(/^Text me offers from /).first()).toBeVisible();
    await expect(
      page.getByText(/Consent is not a condition of purchase/).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Msg & data rates may apply/).first()
    ).toBeVisible();
    await expect(
      page.getByText(/Reply HELP for help, STOP to cancel/).first()
    ).toBeVisible();
    await expect(
      page.locator(`a[href="${SMS_TERMS_URL}"]`).first()
    ).toBeVisible();
    await expect(
      page.locator(`a[href="${PRIVACY_URL}"]`).first()
    ).toBeVisible();
    // The order-updates line the service campaign relies on is unchanged.
    await expect(
      page
        .getByText(/You may receive email or SMS notifications from us/)
        .first()
    ).toBeVisible();
  });

  test("TC-L92: the order request carries the box: false when left alone, true when ticked", async ({
    page,
  }) => {
    const first = await reachCheckout(page);
    const untouched = await captureOrderRequest(page, () =>
      first.checkout.proceedToPaymentButton().click()
    );
    expect(untouched.smsMarketingOptIn).toBe(false);

    await page.reload();
    const second = await reachCheckout(page);
    await second.box.check();
    await expect(second.box).toBeChecked();
    const ticked = await captureOrderRequest(page, () =>
      second.checkout.proceedToPaymentButton().click()
    );
    expect(ticked.smsMarketingOptIn).toBe(true);
  });
});
