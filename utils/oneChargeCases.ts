/**
 * oneChargeCases.ts — "never charged twice", once for both websites
 * (customer/22-one-charge-wind, customer-lima/23-one-charge). A GUEST pays in
 * each, so nothing here needs a sign-in or HQ's saved-card switch.
 *
 * Money is asserted by assertOneCharge (utils/oneCharge.ts): exactly one
 * payment took money, every other payment the page made is canceled, and the
 * restaurant sees exactly one order.
 */
import * as allure from "allure-js-commons";
import { expect, type Page } from "@playwright/test";
import type { CheckoutSite } from "../pages/CheckoutSite";
import {
  assertOneCharge,
  assertOnePaymentRecord,
  breakConfirm,
  reportCharge,
  reportChargeSucceeded,
  reportDecline,
  trackPayments,
  type PagePayment,
  type PaymentTracker,
} from "./oneCharge";
import { roomForPayments } from "./paymentLimit";
import { requireRelease } from "./releaseGate";
import {
  newCustomer,
  NOT_CHARGED,
  type CheckoutCustomer,
  type CheckoutTenant,
} from "./savedCards";
import { paymentIntentStatus } from "./stripe3ds";
import { STRIPE_CARDS } from "./stripeCards";
import { fillStripePaymentElement } from "./stripeHelper";

interface Attempt {
  guest: CheckoutCustomer;
  payments: PaymentTracker;
  payment: PagePayment;
}

/** A new guest up to the card form. */
async function start(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant
): Promise<Attempt> {
  // A payment and its confirm, twice where the case pays again.
  await roomForPayments(4);
  const guest = newCustomer("one-charge");
  const payments = trackPayments(page, tenant.orders);
  await site.open(page);
  await site.toPayment(page, guest);
  const payment = await payments.latest();
  requireRelease(
    site.gate,
    (await page.getByTestId("card-kept-notice").count()) > 0
  );
  return { guest, payments, payment };
}

const oneCharge = (tenant: CheckoutTenant, a: Attempt) =>
  assertOneCharge({
    payments: a.payments,
    ownerToken: tenant.ownerToken,
    restaurantId: tenant.restaurantId,
    email: a.guest.email,
  });

/**
 * Checkout is open again and says nothing was charged, which it may only do
 * once the lost payment is canceled. Pay again: a new order, charged once.
 */
async function payAgain(
  page: Page,
  site: CheckoutSite,
  a: Attempt
): Promise<PagePayment> {
  await allure.step("Pay again on the reopened checkout", async () => {
    await roomForPayments(2);
    await site.toPayment(page, a.guest);
    a.payment = await a.payments.latest(2);
    await fillStripePaymentElement(page, STRIPE_CARDS.VISA_SUCCESS);
    await site.pay(page);
    await reportCharge(a.payment);
    await site.expectConfirmed(page, a.payment.orderId);
  });
  return a.payment;
}

async function expectReopened(page: Page, lost: PagePayment): Promise<void> {
  await expect(page.getByText(NOT_CHARGED).first()).toBeVisible({
    timeout: 60_000,
  });
  expect(new URL(page.url()).pathname).toMatch(/\/checkout$/);
  expect(await paymentIntentStatus(lost.clientSecret), "the lost payment").toBe(
    "canceled"
  );
}

/** Stripe charged, the answer was lost: the page finds out by itself. */
export async function answerLost(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant
): Promise<void> {
  const a = await start(page, site, tenant);
  await fillStripePaymentElement(page, STRIPE_CARDS.VISA_SUCCESS);
  const line = await breakConfirm(page, "answer-lost");
  await site.pay(page);
  await line.hit();
  await reportCharge(a.payment);
  await site.expectConfirmed(page, a.payment.orderId);
  expect((await oneCharge(tenant, a)).orderId).toBe(a.payment.orderId);
}

/** The connection dropped before Stripe heard of it. */
export async function neverSent(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant
): Promise<void> {
  const a = await start(page, site, tenant);
  const lost = a.payment;
  await fillStripePaymentElement(page, STRIPE_CARDS.VISA_SUCCESS);
  const line = await breakConfirm(page, "never-sent");
  await site.pay(page);
  await line.hit();
  await expectReopened(page, lost);
  await line.restore();
  const again = await payAgain(page, site, a);
  expect((await oneCharge(tenant, a)).orderId).toBe(again.orderId);
}

/** Reload while the charge is on its way; it reaches Stripe afterwards. */
export async function reloadWhileSending(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant
): Promise<void> {
  const a = await start(page, site, tenant);
  const lost = a.payment;
  await fillStripePaymentElement(page, STRIPE_CARDS.VISA_SUCCESS);
  const line = await breakConfirm(page, "held");
  await site.pay(page);
  await line.hit();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expectReopened(page, lost);
  await allure.step(
    "The old charge arrives now: Stripe refuses it",
    async () => {
      expect(await line.deliver()).toBe(
        "refused: payment_intent_unexpected_state"
      );
      expect(await paymentIntentStatus(lost.clientSecret)).toBe("canceled");
    }
  );
  await line.restore();
  const again = await payAgain(page, site, a);
  expect((await oneCharge(tenant, a)).orderId).toBe(again.orderId);
}

/** Reload while waiting for an answer Stripe already gave: charged. */
export async function reloadAfterCharge(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant
): Promise<void> {
  const a = await start(page, site, tenant);
  await fillStripePaymentElement(page, STRIPE_CARDS.VISA_SUCCESS);
  const line = await breakConfirm(page, "no-answer");
  await site.pay(page);
  await line.hit();
  await page.reload({ waitUntil: "domcontentloaded" });
  await reportCharge(a.payment);
  await site.expectConfirmed(page, a.payment.orderId);
  expect((await oneCharge(tenant, a)).orderId).toBe(a.payment.orderId);
}

/**
 * A declined card, then a good one, on the same form. Both tries are the same
 * payment, so this is also where our payment records could count it twice.
 */
export async function declinedThenGood(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant
): Promise<void> {
  const a = await start(page, site, tenant);
  await fillStripePaymentElement(page, STRIPE_CARDS.DECLINED);
  await site.pay(page);
  await expect(page.getByText(/declined/i).first()).toBeVisible({
    timeout: 30_000,
  });
  expect(page.url()).not.toContain("order-confirmation");
  await reportDecline(a.payment);
  await fillStripePaymentElement(page, STRIPE_CARDS.VISA_SUCCESS);
  await site.pay(page);
  await expect(page).toHaveURL(/\/order-confirmation\//, { timeout: 60_000 });
  await reportChargeSucceeded(a.payment);
  const paid = await oneCharge(tenant, a);
  await site.expectConfirmed(page, paid.orderId);
  await allure.step("One charge, one COMPLETED payment record", () =>
    assertOnePaymentRecord({
      payment: paid,
      ownerToken: tenant.ownerToken,
      restaurantId: tenant.restaurantId,
    })
  );
}
