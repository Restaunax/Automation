/**
 * savedCardCases.ts — the saved-card cases, once for both websites. Each spec
 * file (customer/20-saved-cards, customer-lima/22-saved-cards) names its
 * tests and calls these with its own CheckoutSite.
 *
 * Every visit is a NEW browser (empty storage, the customer's saved session
 * put in): what shows up there came from Stripe, not from the page before it.
 */
import * as allure from "allure-js-commons";
import { expect, type Browser, type Page } from "@playwright/test";
import type { CheckoutSite } from "../pages/CheckoutSite";
import { getOrderByIdRaw, setPassProcessingFee } from "./apiHelper";
import { e2eSupportOn } from "./e2eSupport";
import {
  assertOneCharge,
  reportCharge,
  trackPayments,
  type PagePayment,
  type PaymentTracker,
} from "./oneCharge";
import { roomForPayments } from "./paymentLimit";
import { requireRelease } from "./releaseGate";
import {
  CARD_KEPT_NOTICE,
  newCustomer,
  type CheckoutCustomer,
  type CheckoutTenant,
  type SavedCardsSwitch,
} from "./savedCards";
import { answerStripe3ds } from "./stripe3ds";
import { STRIPE_CARDS } from "./stripeCards";
import { fillStripePaymentElement, savedCardForm } from "./stripeHelper";
import { retrieveIntent } from "./stripeTestMode";

export interface SavedCardContext {
  site: CheckoutSite;
  tenant: CheckoutTenant;
  adminToken: string;
  customer: CheckoutCustomer;
  /** The customer's website session. */
  token: string;
  /** Orders the customer has paid so far, oldest first. */
  paidOrders: string[];
  cardSwitch: SavedCardsSwitch;
}

const last4 = (card: string) => card.slice(-4);

interface Visit {
  page: Page;
  payments: PaymentTracker;
  payment: PagePayment;
}

/** A new browser up to the card form: the customer, or `guest`. */
async function visit(
  browser: Browser,
  ctx: SavedCardContext,
  run: (v: Visit) => Promise<void>,
  guest?: CheckoutCustomer
): Promise<void> {
  if (guest) await roomForPayments(1);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const payments = trackPayments(page, ctx.tenant.orders);
    await ctx.site.open(page, guest ? undefined : ctx.token);
    await ctx.site.toPayment(page, guest);
    const payment = await payments.latest();
    const notice = page.getByTestId("card-kept-notice");
    requireRelease(ctx.site.gate, (await notice.count()) > 0);
    // Shown to everyone, whatever the switch says.
    await expect(notice).toHaveText(CARD_KEPT_NOTICE);
    await run({ page, payments, payment });
  } finally {
    await context.close();
  }
}

/** The page confirmed THIS order, and it was charged once, its total. */
async function paidOnce(
  ctx: SavedCardContext,
  v: Visit,
  shownTotal?: number
): Promise<PagePayment> {
  await reportCharge(v.payment);
  await ctx.site.expectConfirmed(v.page, v.payment.orderId);
  const paid = await assertOneCharge({
    payments: v.payments,
    ownerToken: ctx.tenant.ownerToken,
    restaurantId: ctx.tenant.restaurantId,
    email: ctx.customer.email,
    earlierOrders: ctx.paidOrders,
    shownTotal,
  });
  expect(paid.orderId).toBe(v.payment.orderId);
  ctx.paidOrders.push(paid.orderId);
  return paid;
}

/** Pay with a new card, "save this card" ticked. */
async function payAndSave(
  browser: Browser,
  ctx: SavedCardContext,
  card: string,
  bankCheck = false
): Promise<PagePayment> {
  let paid!: PagePayment;
  await allure.step(`Pay with a new card (${last4(card)}), save it`, () =>
    visit(browser, ctx, async (v) => {
      expect(v.payment.hasSession, "a saved-card session").toBe(true);
      const form = savedCardForm(v.page);
      await form.ready();
      expect(await form.listed(), "not saved yet").not.toContain(last4(card));
      await fillStripePaymentElement(v.page, card);
      await expect(form.saveBox(), "never ticked for them").not.toBeChecked();
      // One way to save a card. Settled first: Link's sign-up opens late.
      await v.page.waitForTimeout(3_000);
      await expect(form.link(), "no Link beside our save box").toHaveCount(0);
      await form.tickSave();
      await ctx.site.pay(v.page);
      if (bankCheck) await answerStripe3ds(v.page, "COMPLETE");
      paid = await paidOnce(ctx, v);
    })
  );
  return paid;
}

/** The second payment used the very card the first one saved. */
async function sameCard(a: PagePayment, b: PagePayment): Promise<void> {
  if (!(await e2eSupportOn())) return;
  const [first, second] = await Promise.all([
    retrieveIntent(a.paymentIntentId),
    retrieveIntent(b.paymentIntentId),
  ]);
  expect(first.payment_method, "the first payment's card").toBeTruthy();
  expect(second.payment_method).toBe(first.payment_method);
  expect(second.customer).toBe(first.customer);
}

export async function saveAndReuse(
  browser: Browser,
  ctx: SavedCardContext
): Promise<void> {
  const card = STRIPE_CARDS.VISA_SUCCESS;
  const first = await payAndSave(browser, ctx, card);
  await allure.step("Next order: pick the saved card, pay", () =>
    visit(browser, ctx, async (v) => {
      const shown = await ctx.site.readTotal(v.page);
      await savedCardForm(v.page).pick(last4(card));
      await ctx.site.pay(v.page);
      await sameCard(first, await paidOnce(ctx, v, shown));
    })
  );
}

/** Needs a saved card on the customer (saveAndReuse ran). */
export async function hiddenWhenSignedOut(
  browser: Browser,
  ctx: SavedCardContext
): Promise<void> {
  // The same phone number: knowing it is not enough to see its cards.
  const guest = { ...newCustomer("cards-guest"), phone: ctx.customer.phone };
  await visit(
    browser,
    ctx,
    async ({ page, payment }) => {
      expect(payment.hasSession, "no saved-card session for a guest").toBe(
        false
      );
      const form = savedCardForm(page);
      await form.ready();
      expect(await form.listed()).toEqual([]);
      await expect(form.saveBox()).toHaveCount(0);
      await expect(form.link().first(), "a guest keeps Link").toBeVisible();
    },
    guest
  );
}

export async function saved3dsCard(
  browser: Browser,
  ctx: SavedCardContext
): Promise<void> {
  const card = STRIPE_CARDS.VISA_3DS_ALWAYS;
  const first = await payAndSave(browser, ctx, card, true);
  await allure.step("Next order: the saved card, bank check, paid", () =>
    visit(browser, ctx, async (v) => {
      await savedCardForm(v.page).pick(last4(card));
      await ctx.site.pay(v.page);
      await answerStripe3ds(v.page, "COMPLETE");
      await sameCard(first, await paidOnce(ctx, v));
    })
  );
}

export async function savedDebitDropsFee(
  browser: Browser,
  ctx: SavedCardContext
): Promise<void> {
  const card = STRIPE_CARDS.VISA_DEBIT;
  const { restaurantId, ownerToken } = ctx.tenant;
  await payAndSave(browser, ctx, card);
  try {
    await setPassProcessingFee(ctx.adminToken, restaurantId, true);
    await allure.step("With the card fee on: the saved debit card", () =>
      visit(browser, ctx, async (v) => {
        const { page } = v;
        await ctx.site.expectProcessingFee(page, true);
        const quoted = await ctx.site.readTotal(page);
        await savedCardForm(page).pick(last4(card));
        await ctx.site.pay(page);

        // Nothing is charged until the customer has seen the lower total.
        await expect(ctx.site.feeRemovedNotice(page)).toBeVisible({
          timeout: 30_000,
        });
        await ctx.site.expectProcessingFee(page, false);
        await expect
          .poll(() => ctx.site.readTotal(page), { timeout: 15_000 })
          .toBeLessThan(quoted);
        const lower = await ctx.site.readTotal(page);
        await expect(ctx.site.feeRemovedNotice(page)).toContainText(
          `$${lower.toFixed(2)}`
        );

        await ctx.site.pay(page);
        const paid = await paidOnce(ctx, v, lower);
        const order = await getOrderByIdRaw(ownerToken, paid.orderId);
        expect(order.data.processingFee, "no fee on the order").toBe(0);
        expect(order.data.total).toBeCloseTo(lower, 2);
      })
    );
  } finally {
    await setPassProcessingFee(ctx.adminToken, restaurantId, false);
  }
}

/** Needs 4242, the 3D Secure and the debit card saved (the cases above ran). */
export async function removeCard(
  browser: Browser,
  ctx: SavedCardContext
): Promise<void> {
  const gone = last4(STRIPE_CARDS.VISA_SUCCESS);
  const kept = [STRIPE_CARDS.VISA_3DS_ALWAYS, STRIPE_CARDS.VISA_DEBIT].map(
    last4
  );
  await allure.step("Remove the card in the payment form", () =>
    visit(browser, ctx, async ({ page }) => {
      const form = savedCardForm(page);
      await form.remove(gone);
      expect(await form.listed(), "the other cards stay").toEqual(
        expect.arrayContaining(kept)
      );
    })
  );
  await allure.step("Next checkout: gone, the other two still there", () =>
    visit(browser, ctx, async ({ page }) => {
      const form = savedCardForm(page);
      await form.ready();
      // The other cards first: the list is up, so "gone" is not "not yet".
      for (const card of kept)
        await expect(form.row(card)).toBeVisible({ timeout: 20_000 });
      expect(await form.listed()).not.toContain(gone);
    })
  );
}

/** Needs a saved card on the customer. */
export async function switchOff(
  browser: Browser,
  ctx: SavedCardContext
): Promise<void> {
  await ctx.cardSwitch.set(false);
  try {
    await visit(browser, ctx, async (v) => {
      expect(v.payment.hasSession, "no session while it is off").toBe(false);
      const form = savedCardForm(v.page);
      await form.ready();
      expect(await form.listed()).toEqual([]);
      await expect(form.saveBox()).toHaveCount(0);
      // Paying is today's: type a card, pay.
      await fillStripePaymentElement(v.page, STRIPE_CARDS.VISA_SUCCESS);
      await expect(form.saveBox()).toHaveCount(0);
      await ctx.site.pay(v.page);
      await paidOnce(ctx, v);
    });
  } finally {
    await ctx.cardSwitch.set(true);
  }
}
