import * as allure from "allure-js-commons";

import { test, expect } from "../../fixtures/base";
import {
  apiRequestRaw,
  CUSTOMER_TEST_OTP,
  type AppSignInBody,
} from "../../utils/apiHelper";
import { requireRelease } from "../../utils/releaseGate";
import {
  generateSeedPhone,
  generateUserEmail,
  readRestaurantId,
} from "../../utils/testData";

/**
 * SMS marketing consent: the app sign-up (RestauNax fix/sms-marketing-consent).
 *
 * Carriers require marketing texts to go only to people who ticked a box.
 * Before the fix, every app sign-up was opted in to SMS marketing with no box.
 * Now the app sends `smsMarketingOptIn` with the registration details, and the
 * backend opts in only when it is true; a missing value means no (older app
 * builds send none).
 *
 * The verify answer carries the customer's per-restaurant
 * `smsMarketingOptIn`, so no extra read is needed.
 */

type AppSignUpBody = AppSignInBody & {
  customer?: AppSignInBody["customer"] & {
    smsMarketingOptIn?: boolean;
    emailMarketingOptIn?: boolean;
  };
};

/** A brand-new phone signs up through the app, with or without the box. */
async function appSignUp(
  restaurantId: string,
  smsMarketingOptIn: boolean | undefined
): Promise<AppSignUpBody> {
  const phone = generateSeedPhone();
  const sent = await apiRequestRaw("POST", "/login/mobile/send-otp", {
    phone,
    restaurantId,
    firstName: "AUTO",
    lastName: "SmsConsent",
    email: generateUserEmail("sms-consent"),
    ...(smsMarketingOptIn !== undefined && { smsMarketingOptIn }),
  });
  expect(sent.ok, JSON.stringify(sent.data)).toBe(true);
  const verified = await apiRequestRaw<AppSignUpBody>(
    "POST",
    "/login/mobile/verify-otp",
    { phone, otp: CUSTOMER_TEST_OTP, restaurantId }
  );
  expect(verified.status, JSON.stringify(verified.data)).toBe(200);
  expect(verified.data.customer?.isNewCustomer).toBe(true);
  return verified.data;
}

test.describe("SMS marketing consent — app sign-up @sms-consent", () => {
  test.beforeEach(async () => {
    await allure.label("feature", "Customer Marketing Consent");
    await allure.label("severity", "critical");
  });

  test("TC-2439: an app sign-up without the box is not opted in to SMS marketing", async () => {
    await allure.description(
      "Older app builds send no smsMarketingOptIn. The new customer must come " +
        "back with smsMarketingOptIn false (it used to be true for everyone)."
    );
    const restaurantId = readRestaurantId();
    const body = await appSignUp(restaurantId, undefined);
    requireRelease(
      "smsConsentBackend",
      body.customer?.smsMarketingOptIn === false,
      `smsMarketingOptIn came back ${String(body.customer?.smsMarketingOptIn)}`
    );
    expect(body.customer?.smsMarketingOptIn).toBe(false);

    // Ticked "no" explicitly is the same answer.
    const unticked = await appSignUp(restaurantId, false);
    expect(unticked.customer?.smsMarketingOptIn).toBe(false);
  });

  test("TC-2440: an app sign-up with the box ticked is opted in to SMS marketing", async () => {
    // Gate on the unticked case: on an old backend everyone is opted in, so a
    // ticked sign-up passing proves nothing about the change.
    const restaurantId = readRestaurantId();
    const probe = await appSignUp(restaurantId, undefined);
    requireRelease(
      "smsConsentBackend",
      probe.customer?.smsMarketingOptIn === false,
      `an unticked sign-up came back ${String(probe.customer?.smsMarketingOptIn)}`
    );

    const body = await appSignUp(restaurantId, true);
    expect(body.customer?.smsMarketingOptIn).toBe(true);
  });
});
