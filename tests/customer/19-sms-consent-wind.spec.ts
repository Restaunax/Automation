import * as allure from "allure-js-commons";

import type { Page, Request, Route } from "@playwright/test";

import { test, expect } from "../../fixtures/base";
import { createCustomerCheckoutPage } from "../../pages/customer/CustomerCheckoutPage";
import { requireRelease } from "../../utils/releaseGate";
import {
  generateSeedPhone,
  generateUserEmail,
  readRestaurantId,
  readSharedState,
} from "../../utils/testData";

const TEMPLATE_WIND_URL = process.env.TEMPLATE_WIND_URL ?? "";

const SMS_TERMS_URL = "https://restaunax.com/terms-of-service#sms";
const PRIVACY_URL = "https://restaunax.com/privacy-policy";

/**
 * SMS marketing consent on the Template-wind website
 * (Template-wind fix/sms-marketing-consent).
 *
 * Carriers approve a marketing number only when the consent box starts
 * unticked and says who texts, how often, that rates apply, HELP/STOP, and
 * links the SMS terms and privacy policy. These tests never place an order or
 * claim a card: the request the box feeds is captured and aborted.
 */

/**
 * Captures the next POST whose URL path contains `path` and aborts it, so the
 * order or claim never happens. The route is removed before returning.
 */
async function captureAndAbort(
  page: Page,
  path: string,
  trigger: () => Promise<unknown>
): Promise<Record<string, unknown>> {
  let captured: Request | null = null;
  const matches = (url: URL) => url.pathname.includes(path);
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
  expect(captured, `a POST to ${path}`).not.toBeNull();
  return (captured as unknown as Request).postDataJSON() as Record<
    string,
    unknown
  >;
}

async function assertConsentWording(page: Page): Promise<void> {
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
  await expect(page.locator(`a[href="${PRIVACY_URL}"]`).first()).toBeVisible();
}

test.describe("SMS marketing consent — Template-wind @sms-consent", () => {
  test.skip(!TEMPLATE_WIND_URL, "TEMPLATE_WIND_URL must be set in .env");

  test.beforeEach(async () => {
    await allure.label("feature", "Customer Marketing Consent");
    await allure.label("severity", "critical");
  });

  /** A seeded cart on /checkout with the contact form filled. */
  const reachCheckout = async (page: Page) => {
    const restaurantId = readRestaurantId();
    const { menuItemId, menuItemName, menuItemPrice } = readSharedState();
    const checkout = createCustomerCheckoutPage(page);
    await checkout.seedCart(
      restaurantId,
      menuItemId,
      menuItemName,
      menuItemPrice
    );
    await checkout.assertFormVisible();
    const box = page.getByTestId("sms-marketing-optin");
    requireRelease("smsConsentWind", (await box.count()) > 0);
    await checkout.fillCustomerInfo(
      "Auto",
      "SmsConsent",
      generateUserEmail("sms-wind"),
      generateSeedPhone()
    );
    return { checkout, box };
  };

  test("TC-2441: checkout's SMS marketing box starts unticked, with the full consent wording and both links", async ({
    page,
  }) => {
    const { box } = await reachCheckout(page);
    await expect(box).not.toBeChecked();
    await assertConsentWording(page);
    // The order-updates line the service campaign relies on is unchanged.
    await expect(
      page
        .getByText(/You may receive email or SMS notifications from us/)
        .first()
    ).toBeVisible();
  });

  test("TC-2442: the order request carries the box: false when left alone, true when ticked", async ({
    page,
  }) => {
    const { checkout } = await reachCheckout(page);
    await checkout.selectPickup();

    const untouched = await captureAndAbort(page, "/api/order/new/", () =>
      checkout.clickProceedToPayment()
    );
    expect(untouched.smsMarketingOptIn).toBe(false);

    await page.reload();
    const again = await reachCheckout(page);
    await again.box.check();
    await expect(again.box).toBeChecked();
    await again.checkout.selectPickup();
    const ticked = await captureAndAbort(page, "/api/order/new/", () =>
      again.checkout.clickProceedToPayment()
    );
    expect(ticked.smsMarketingOptIn).toBe(true);
  });

  test("TC-2443: the promo card claim form has its own unticked SMS box, and the code request carries it", async ({
    page,
  }) => {
    // No real card: the card check is answered here, and the code request is
    // captured and aborted, so nothing is claimed and no text is sent.
    await page.route(
      (url) => url.pathname.includes("/api/promo/validate/"),
      (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            valid: true,
            data: { amount: 10, requiresNewCustomer: false },
          }),
        })
    );
    await page.goto(`${TEMPLATE_WIND_URL}/promo?offer=AUTO-SMS-CONSENT`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      page.getByRole("heading", { name: "Claim your card" })
    ).toBeVisible({ timeout: 20_000 });

    const box = page.getByTestId("promo-sms-optin");
    requireRelease("smsConsentWind", (await box.count()) > 0);
    await expect(box).not.toBeChecked();
    await assertConsentWording(page);

    const fill = async () => {
      await page.getByPlaceholder("First Name").fill("Auto");
      await page.getByPlaceholder("Last Name").fill("SmsConsent");
      await page
        .getByPlaceholder("Email Address")
        .fill(generateUserEmail("sms-promo"));
      await page.locator('input[type="tel"]').first().fill(generateSeedPhone());
    };
    const send = () =>
      page.getByRole("button", { name: /Send Verification Code/ }).click();

    await fill();
    const untouched = await captureAndAbort(page, "/api/promo/otp/send", send);
    expect(untouched.smsMarketingOptIn).toBe(false);

    await box.check();
    const ticked = await captureAndAbort(page, "/api/promo/otp/send", send);
    expect(ticked.smsMarketingOptIn).toBe(true);
  });
});
