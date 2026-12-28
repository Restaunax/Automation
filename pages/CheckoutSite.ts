import { expect, type Locator, type Page } from "@playwright/test";
import type { CheckoutCustomer, CheckoutTenant } from "../utils/savedCards";
import type { ReleasePart } from "../utils/releaseGate";
import { createCustomerCheckoutPage } from "./customer/CustomerCheckoutPage";
import { pinWind, seedWindCartOnce, windUrl } from "./customer/WindAccount";
import { limaUrl, seedLimaSession } from "./lima/LimaAccount";
import { createLimaCheckoutPage } from "./lima/LimaCheckoutPage";
import { createLimaStorefrontPage } from "./lima/LimaStorefrontPage";

/**
 * Checkout on one restaurant website, as the few steps the saved-card and
 * one-charge cases need. template-wind and template-lima promise the same
 * thing here ("saved cards", "never charged twice") with different pages, so
 * the cases (utils/savedCardCases.ts, utils/oneChargeCases.ts) are written
 * once and each site brings its own page objects.
 */
export interface CheckoutSite {
  /** The release gate of this website (utils/releaseGate.ts). */
  gate: ReleasePart;
  /** One item in the cart, on checkout; signed in when a token is given. */
  open(page: Page, token?: string): Promise<void>;
  /** Fill the contact form (a guest), then on to the card form. */
  toPayment(page: Page, guest?: CheckoutCustomer): Promise<void>;
  /** The two halves of `toPayment`, for an order that is not a pickup. */
  fillGuest(page: Page, guest: CheckoutCustomer): Promise<void>;
  proceed(page: Page): Promise<void>;
  proceedButton(page: Page): Locator;
  /** Where a delivery order goes. */
  address: {
    /** Choose Delivery and show the address form (again). */
    open(page: Page): Promise<void>;
    box(page: Page): Locator;
    /** A suggestion (its street) or a saved address (its label), by its text. */
    choice(page: Page, text: string): Locator;
    /** Back to where the order is paid. */
    leave(page: Page): Promise<void>;
    /** What stands where Pay was, on an order without an address. */
    payBlocked(page: Page): Locator;
  };
  /** Press the button that pays. Does not wait for an outcome. */
  pay(page: Page): Promise<void>;
  /** "This card isn't charged the processing fee", with the new total. */
  feeRemovedNotice(page: Page): Locator;
  readTotal(page: Page): Promise<number>;
  expectProcessingFee(page: Page, shown: boolean): Promise<void>;
  expectConfirmed(page: Page, orderId: string): Promise<void>;
}

const fillWindGuest = (page: Page, guest: CheckoutCustomer) =>
  createCustomerCheckoutPage(page).fillCustomerInfo(
    guest.firstName,
    guest.lastName,
    guest.email,
    guest.phone
  );

const proceedOnWind = async (page: Page): Promise<void> => {
  const checkout = createCustomerCheckoutPage(page);
  await expect(checkout.proceedToPaymentButton()).toBeEnabled({
    timeout: 30_000,
  });
  await checkout.clickProceedToPayment();
  await checkout.assertPaymentSectionVisible();
};

/** template-wind, pinned to the tenant's restaurant. */
export const windSite = (tenant: () => CheckoutTenant): CheckoutSite => ({
  gate: "savedCardsWind",
  open: async (page, token) => {
    const { restaurantId, item } = tenant();
    await pinWind(page, { restaurantId }, { token });
    await seedWindCartOnce(page, restaurantId, item);
    await page.goto(windUrl("/checkout"), { waitUntil: "domcontentloaded" });
    // The customer form's pencil button: there exactly while someone is signed
    // in, whichever face the form opened with. "Logged In" shows only in the
    // read-only face, which a session restored after the form mounted never
    // gets; "Welcome back, …" is on the page twice (rewards section).
    if (token)
      await expect(
        page.getByTitle(/^(Edit information|Save changes)$/)
      ).toBeVisible({ timeout: 30_000 });
  },
  toPayment: async (page, guest) => {
    if (guest) await fillWindGuest(page, guest);
    await createCustomerCheckoutPage(page).selectPickup();
    await proceedOnWind(page);
  },
  fillGuest: fillWindGuest,
  proceed: proceedOnWind,
  proceedButton: (page) =>
    createCustomerCheckoutPage(page).proceedToPaymentButton(),
  // The form is part of the page, open while Delivery is chosen.
  address: {
    open: async (page) => {
      const checkout = createCustomerCheckoutPage(page);
      if (!(await checkout.deliveryAddressInput().isVisible()))
        await checkout.selectDelivery();
      await expect(checkout.deliveryAddressInput()).toBeVisible();
    },
    box: (page) => createCustomerCheckoutPage(page).deliveryAddressInput(),
    choice: (page, text) => page.getByText(text, { exact: true }),
    leave: async () => {},
    payBlocked: (page) =>
      page.getByRole("button", { name: "Enter Delivery Address", exact: true }),
  },
  pay: (page) => createCustomerCheckoutPage(page).completeOrder(),
  feeRemovedNotice: (page) => page.getByTestId("card-fee-notice"),
  readTotal: async (page) => {
    const checkout = createCustomerCheckoutPage(page);
    await expect
      .poll(() => checkout.readOrderTotal(), { timeout: 20_000 })
      .toBeGreaterThan(0);
    return checkout.readOrderTotal();
  },
  expectProcessingFee: (page, shown) => {
    const checkout = createCustomerCheckoutPage(page);
    return shown
      ? checkout.assertProcessingFeeVisible()
      : checkout.assertNoProcessingFee();
  },
  expectConfirmed: async (page, orderId) => {
    await expect(page).toHaveURL(
      new RegExp(`/order-confirmation/${orderId}$`),
      {
        timeout: 60_000,
      }
    );
    await expect(
      page.getByRole("heading", { name: "Order Confirmed!" })
    ).toBeVisible({ timeout: 20_000 });
  },
});

const proceedOnLima = async (page: Page): Promise<void> => {
  const checkout = createLimaCheckoutPage(page);
  await expect(checkout.proceedToPaymentButton()).toBeEnabled({
    timeout: 30_000,
  });
  await checkout.proceedToPayment();
};

/** template-lima on the ordering host, under the tenant's own slug. */
export const limaSite = (
  tenant: () => CheckoutTenant,
  slug: () => string
): CheckoutSite => ({
  gate: "savedCardsLima",
  open: async (page, token) => {
    const { restaurantId, item } = tenant();
    const lima = createLimaStorefrontPage(page);
    const checkout = createLimaCheckoutPage(page);
    if (token) await seedLimaSession(page, restaurantId, token);
    await lima.gotoMenu(slug());
    await lima.openItemModal(item.name);
    await lima.clickAddToCart();
    // The item is in the cart before the page is left: the goto below drops a
    // click the page has not handled yet, and the cart then opens empty.
    await expect(lima.cartButton()).toHaveAccessibleName(
      /^shopping cart with [1-9]\d* items?$/,
      { timeout: 10_000 }
    );
    await page.goto(limaUrl(slug(), "/cart"), {
      waitUntil: "domcontentloaded",
    });
    await expect(checkout.proceedToCheckoutButton()).toBeVisible({
      timeout: 20_000,
    });
    await checkout.goToCheckout();
    await checkout.assertPickupSelected();
  },
  toPayment: async (page, guest) => {
    if (guest) await createLimaCheckoutPage(page).fillCustomerInfo(guest);
    await proceedOnLima(page);
  },
  fillGuest: (page, guest) =>
    createLimaCheckoutPage(page).fillCustomerInfo(guest),
  proceed: proceedOnLima,
  proceedButton: (page) =>
    createLimaCheckoutPage(page).proceedToPaymentButton(),
  // The form is a dialog over the page.
  address: {
    open: async (page) => {
      const checkout = createLimaCheckoutPage(page);
      await checkout.deliveryCard().click();
      await expect(checkout.deliveryAddressInput()).toBeVisible();
    },
    box: (page) => createLimaCheckoutPage(page).deliveryAddressInput(),
    choice: (page, text) =>
      createLimaCheckoutPage(page)
        .serviceDialog()
        .getByText(text, { exact: true }),
    leave: async (page) => {
      await page.keyboard.press("Escape");
      await expect(createLimaCheckoutPage(page).serviceDialog()).toBeHidden();
    },
    payBlocked: (page) =>
      page.getByText("Complete Your Information", { exact: true }),
  },
  pay: (page) => createLimaCheckoutPage(page).placeOrderReachingStripe(),
  feeRemovedNotice: (page) => page.getByTestId("fee-removed-notice"),
  readTotal: async (page) =>
    (await createLimaCheckoutPage(page).readTotal()) ?? NaN,
  expectProcessingFee: async (page, shown) => {
    const line = page.getByText(/^Processing fee/i).first();
    if (shown) await expect(line).toBeVisible({ timeout: 20_000 });
    else await expect(line).toHaveCount(0);
  },
  expectConfirmed: async (page, orderId) => {
    await expect(page).toHaveURL(
      new RegExp(`/${slug()}/order-confirmation/${orderId}$`),
      { timeout: 60_000 }
    );
    await expect(
      page.getByRole("heading", { name: "Thank You for Your Order!" })
    ).toBeVisible({ timeout: 20_000 });
  },
});
