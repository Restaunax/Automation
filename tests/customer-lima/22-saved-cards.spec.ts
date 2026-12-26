/**
 * 22-saved-cards.spec.ts — saved cards at checkout on the ordering site, template-lima (RestauNax
 * docs/features/SAVED_CARDS.md; design 2026-12-24-saved-cards-at-checkout).
 * The same cases as customer/20-saved-cards.spec.ts; the steps are in
 * utils/savedCardCases.ts, Stripe's form in utils/stripeHelper.ts
 * (savedCardForm).
 *
 *   TC-L93  save a card, use it on the next order: same card, charged once
 *   TC-L94  signed out, same phone number typed: no saved cards, no save box
 *   TC-L95  a saved card that needs a 3D Secure bank check completes
 *   TC-L96  a saved DEBIT card drops the card fee before it is charged
 *   TC-L97  remove a card in the form: gone on the next checkout
 *   TC-L98  HQ's website switch off: today's form, plus the notice
 *   TC-L105  two apartments saved in one building: the tapped one is on the order
 *            (utils/checkoutAddressCases.ts; not paid)
 *
 * Serial, each case builds on the cards saved before it. One throwaway
 * restaurant (so its own brand: cards never leak into another spec) and one
 * new customer per run; at the end its orders are refunded or canceled and
 * the restaurant is deleted.
 *
 * The switch reaches every website on the environment. This file holds it
 * through holdSavedCardsSwitch (utils/savedCards.ts): one file at a time, and
 * the value it had is put back in `finally` / afterAll.
 *
 * OTP: 1 sign-in = 2 hits of QA's 60 per 5 minutes. Budget table:
 * customer/17-customer-account-wind.spec.ts header. No retry: it would sign in
 * again.
 *
 * Gated: savedCardsBackend + savedCardsLima. Tag @saved-cards.
 */
import * as allure from "allure-js-commons";
import { test } from "../../fixtures/base";
import { limaSite } from "../../pages/CheckoutSite";
import { apiLogin, ensureOrderingSlug } from "../../utils/apiHelper";
import { tappedApartment } from "../../utils/checkoutAddressCases";
import {
  probeSavedCardsBackend,
  requireRelease,
} from "../../utils/releaseGate";
import {
  hiddenWhenSignedOut,
  removeCard,
  saveAndReuse,
  saved3dsCard,
  savedDebitDropsFee,
  switchOff,
  type SavedCardContext,
} from "../../utils/savedCardCases";
import {
  discardCheckoutTenant,
  holdSavedCardsSwitch,
  mintCheckoutTenant,
  newCustomer,
  signInCustomer,
  SWITCH_WAIT_MS,
  type CheckoutTenant,
  type SavedCardsSwitch,
} from "../../utils/savedCards";
import { generateRunId } from "../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

test.describe("Saved cards at checkout — template-lima @saved-cards", () => {
  test.describe.configure({ mode: "serial", retries: 0 });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own restaurant)"
  );

  const runId = generateRunId();
  let released = false;
  let adminToken = "";
  let tenant: CheckoutTenant | null = null;
  let cardSwitch: SavedCardsSwitch | null = null;
  let ctx: SavedCardContext;

  test.beforeAll(async () => {
    // It may first wait for another file to give the switch back.
    test.setTimeout(SWITCH_WAIT_MS + 300_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    released = await probeSavedCardsBackend(adminToken);
    if (!released) return;

    tenant = await mintCheckoutTenant(adminToken, `${runId}cardl`);
    const minted = tenant;
    const slug = await ensureOrderingSlug(
      adminToken,
      "restaurant",
      minted.restaurantId,
      `cards-${runId.toLowerCase()}`
    );
    if (!slug) throw new Error("no ordering slug for the restaurant");
    cardSwitch = await holdSavedCardsSwitch(adminToken);
    await cardSwitch.set(true);
    const customer = newCustomer("cards-lima");
    ctx = {
      site: limaSite(
        () => minted,
        () => slug
      ),
      tenant: minted,
      adminToken,
      customer,
      token: await signInCustomer(customer, minted.restaurantId),
      paidOrders: [],
      cardSwitch,
    };
  });

  test.afterAll(async () => {
    test.setTimeout(120_000);
    try {
      await cardSwitch?.release();
    } finally {
      if (tenant) await discardCheckoutTenant(adminToken, tenant);
    }
  });

  test.beforeEach(async () => {
    test.setTimeout(240_000);
    await allure.label("feature", "Embedded Ordering");
    await allure.label("story", "Saved cards");
    await allure.label("severity", "critical");
    requireRelease("savedCardsBackend", released);
  });

  test("TC-L93: a signed-in customer saves a card and pays the next order with it", async ({
    browser,
  }) => {
    await allure.description(
      "Card 4242 with the save box ticked (it starts unticked), then a new browser, signed in: " +
        "the card is listed, and picking it pays the total shown. Each order is charged once, and " +
        "both payments used the same stored card."
    );
    await saveAndReuse(browser, ctx);
  });

  test("TC-L94: signed out, the saved card is hidden, even with the same phone number", async ({
    browser,
  }) => {
    await allure.description(
      "A guest types the phone number of the customer who saved a card. The payment answer has no " +
        "saved-card session, the form lists no card and offers no save box; the notice still shows."
    );
    await hiddenWhenSignedOut(browser, ctx);
  });

  test("TC-L95: a saved card that needs a 3D Secure bank check completes", async ({
    browser,
  }) => {
    await allure.description(
      "Card 4000 0027 6000 3184 asks the bank on every payment. Saved on the first order, picked " +
        "on the second: the bank check opens, Complete, order confirmed, charged once."
    );
    await saved3dsCard(browser, ctx);
  });

  test("TC-L96: a saved debit card drops the card fee before it is charged", async ({
    browser,
  }) => {
    await allure.description(
      "The restaurant passes the card fee on. Paying with a saved DEBIT card first shows the lower " +
        "total without the fee; the second press charges exactly that. The stored order has no fee."
    );
    await savedDebitDropsFee(browser, ctx);
  });

  test("TC-L97: a card removed in the payment form is gone on the next checkout", async ({
    browser,
  }) => {
    await allure.description(
      "Remove card 4242 through Stripe's own menu. The other saved cards stay; in a new browser the " +
        "removed card is not offered again."
    );
    await removeCard(browser, ctx);
  });

  test("TC-L98: with HQ's website switch off the card form is today's, plus the notice", async ({
    browser,
  }) => {
    await allure.description(
      "Same signed-in customer with saved cards, switch off: no session in the payment answer, no " +
        "saved cards, no save box, the notice shows, and a typed card pays once."
    );
    await switchOff(browser, ctx);
  });

  test("TC-L105: of two apartments saved in one building, the tapped one is on the order", async ({
    page,
  }) => {
    await allure.label("story", "Checkout address");
    await allure.description(
      "The customer saved 1A (the default) and 2B at the same street. Checkout opens with 1A; they tap 2B " +
        "and go on to payment. The order at the restaurant says 2B (read from the API). Here because the " +
        "file already has a signed-in customer: QA's sign-in code budget has no room for another."
    );
    await tappedApartment(page, ctx.site, ctx.tenant, adminToken, ctx.token);
  });
});
