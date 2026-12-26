/**
 * 20-saved-cards.spec.ts — saved cards at checkout (RestauNax
 * docs/features/SAVED_CARDS.md; design 2026-12-24-saved-cards-at-checkout): on
 * the restaurant website, template-wind, and who gets a saved-card session
 * from the API.
 *
 * On template-wind. The same cases as customer-lima/22-saved-cards.spec.ts;
 * the steps are in utils/savedCardCases.ts, Stripe's form in
 * utils/stripeHelper.ts (savedCardForm).
 *   TC-2487  save a card, use it on the next order: same card, charged once
 *   TC-2488  signed out, same phone number typed: no saved cards, no save box
 *   TC-2489  a saved card that needs a 3D Secure bank check completes
 *   TC-2490  a saved DEBIT card drops the card fee before it is charged
 *   TC-2491  remove a card in the form: gone on the next checkout
 *   TC-2492  HQ's website switch off: today's form, plus the notice
 *   TC-2512  two apartments saved in one building: the tapped one is on the order
 *            (utils/checkoutAddressCases.ts; not paid)
 *
 * API only (runs without TEMPLATE_WIND_URL too):
 *   TC-2493  two locations of a chain share a customer's cards; another brand
 *            never lists them
 *   TC-2494  a guest gets no session, even with the customer's phone number
 *   TC-2495  the request app 1.3.0 sends gets exactly today's answer
 *   TC-2496  the website switch: ADMIN only; off = no session, on = back
 *
 * HOW "NEVER LISTS THE CARD" IS PROVED (TC-2493). Stripe lists the cards of ONE
 * Stripe Customer, the one the session is for, and the answer names it
 * (`stripeCustomerId`). The card paid with is attached to the brand's
 * Customer; both chain locations answer that same Customer, and the other
 * brand answers a different one.
 *
 * Both halves are in one file because both need HQ's switch, which only one
 * file may hold at a time: as two files, one of CI's two workers would stand
 * still while the other held it. They also share one signed-in customer.
 * Each half is serial and has its own throwaway restaurants (so their own
 * brands: cards never leak into another spec); at the end their orders are
 * refunded or canceled and the restaurants deleted.
 *
 * The switch reaches every website on the environment. This file holds it
 * through holdSavedCardsSwitch (utils/savedCards.ts), and the value it had is
 * put back in `finally` / afterAll.
 *
 * OTP: 1 sign-in = 2 hits of QA's 60 per 5 minutes. Budget table:
 * customer/17-customer-account-wind.spec.ts header. No retry: it would sign in
 * again.
 *
 * Gated: savedCardsBackend (all), savedCardsWind (TC-2487..2492). Tag
 * @saved-cards.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import { windSite } from "../../pages/CheckoutSite";
import {
  adminCreateChain,
  adminLinkRestaurantToChainRaw,
  adminUnlinkRestaurantFromChainRaw,
  apiLogin,
  apiRequestRaw,
  getSavedCardsSwitchRaw,
  paymentIntentRaw,
  placeCustomerOrderRaw,
  putSavedCardsSwitchRaw,
  stripeConfigRaw,
  stripePublicRaw,
  type PaymentIntentBody,
} from "../../utils/apiHelper";
import { e2eSupportOn } from "../../utils/e2eSupport";
import { pastPaymentLimit } from "../../utils/paymentLimit";
import { tappedApartment } from "../../utils/checkoutAddressCases";
import {
  probeSavedCardsBackend,
  requireRelease,
} from "../../utils/releaseGate";
import { reportCharge } from "../../utils/oneCharge";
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
  pickupOrderBody,
  signInCustomer,
  SWITCH_WAIT_MS,
  type CheckoutCustomer,
  type CheckoutTenant,
  type SavedCardsSwitch,
} from "../../utils/savedCards";
import { retrieveIntent } from "../../utils/stripeTestMode";
import { generateRunId } from "../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** The answer before saved cards, and still the answer without a session. */
const TODAY = [
  "clientSecret",
  "onBehalfOf",
  "paymentIntentId",
  "saveCardApplied",
];
const WITH_SESSION = [
  ...TODAY,
  "customerSessionClientSecret",
  "stripeCustomerId",
].sort();

test.describe("Saved cards at checkout @saved-cards", () => {
  test.describe.configure({ retries: 0 });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own restaurants)"
  );

  const runId = generateRunId();
  let released = false;
  let adminToken = "";
  let cardSwitch: SavedCardsSwitch;
  const customer = newCustomer("cards");
  let session = "";
  /** The customer's website session: one sign-in for the whole file. */
  const signedInAt = async (restaurantId: string): Promise<string> =>
    (session ||= await signInCustomer(customer, restaurantId));

  test.beforeAll(async () => {
    // It may first wait for another file to give the switch back.
    test.setTimeout(SWITCH_WAIT_MS + 60_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    released = await probeSavedCardsBackend(adminToken);
    if (!released) return;
    cardSwitch = await holdSavedCardsSwitch(adminToken);
    await cardSwitch.set(true);
  });

  test.afterAll(async () => {
    await cardSwitch?.release();
  });

  test.beforeEach(async () => {
    test.setTimeout(240_000);
    await allure.label("feature", "Customer Ordering");
    await allure.label("story", "Saved cards");
    await allure.label("severity", "critical");
    requireRelease("savedCardsBackend", released);
  });

  test.describe("on template-wind", () => {
    test.describe.configure({ mode: "serial" });
    test.skip(!process.env.TEMPLATE_WIND_URL, "TEMPLATE_WIND_URL not set");

    let tenant: CheckoutTenant | null = null;
    let ctx: SavedCardContext;

    test.beforeAll(async () => {
      test.setTimeout(180_000);
      if (!released) return;
      const minted = await mintCheckoutTenant(adminToken, `${runId}cardw`);
      tenant = minted;
      ctx = {
        site: windSite(() => minted),
        tenant: minted,
        adminToken,
        customer,
        token: await signedInAt(minted.restaurantId),
        paidOrders: [],
        cardSwitch,
      };
    });

    test.afterAll(async () => {
      test.setTimeout(120_000);
      if (tenant) await discardCheckoutTenant(adminToken, tenant);
    });

    test("TC-2487: a signed-in customer saves a card and pays the next order with it", async ({
      browser,
    }) => {
      await allure.description(
        "Card 4242 with the save box ticked (it starts unticked), then a new browser, signed in: " +
          "the card is listed, and picking it pays the total shown. Each order is charged once, and " +
          "both payments used the same stored card."
      );
      await saveAndReuse(browser, ctx);
    });

    test("TC-2488: signed out, the saved card is hidden, even with the same phone number", async ({
      browser,
    }) => {
      await allure.description(
        "A guest types the phone number of the customer who saved a card. The payment answer has no " +
          "saved-card session, the form lists no card and offers no save box; the notice still shows."
      );
      await hiddenWhenSignedOut(browser, ctx);
    });

    test("TC-2489: a saved card that needs a 3D Secure bank check completes", async ({
      browser,
    }) => {
      await allure.description(
        "Card 4000 0027 6000 3184 asks the bank on every payment. Saved on the first order, picked " +
          "on the second: the bank check opens, Complete, order confirmed, charged once."
      );
      await saved3dsCard(browser, ctx);
    });

    test("TC-2490: a saved debit card drops the card fee before it is charged", async ({
      browser,
    }) => {
      await allure.description(
        "The restaurant passes the card fee on. Paying with a saved DEBIT card first shows the lower " +
          "total without the fee; the second press charges exactly that. The stored order has no fee."
      );
      await savedDebitDropsFee(browser, ctx);
    });

    test("TC-2491: a card removed in the payment form is gone on the next checkout", async ({
      browser,
    }) => {
      await allure.description(
        "Remove card 4242 through Stripe's own menu. The other saved cards stay; in a new browser the " +
          "removed card is not offered again."
      );
      await removeCard(browser, ctx);
    });

    test("TC-2492: with HQ's website switch off the card form is today's, plus the notice", async ({
      browser,
    }) => {
      await allure.description(
        "Same signed-in customer with saved cards, switch off: no session in the payment answer, no " +
          "saved cards, no save box, the notice shows, and a typed card pays once."
      );
      await switchOff(browser, ctx);
    });

    test("TC-2512: of two apartments saved in one building, the tapped one is on the order", async ({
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

  test.describe("who gets a session (API)", () => {
    test.describe.configure({ mode: "serial" });

    const tenants: CheckoutTenant[] = [];
    /** Two locations of one chain, and a restaurant of another brand. */
    let north: CheckoutTenant;
    let south: CheckoutTenant;
    let other: CheckoutTenant;
    let chainId = "";
    let token = "";

    /** Place an order and ask for its payment; no `session` = app 1.3.0. */
    const payment = async (
      at: CheckoutTenant,
      opts: { who?: CheckoutCustomer; token?: string; web?: boolean }
    ): Promise<PaymentIntentBody> => {
      const placed = await placeCustomerOrderRaw(
        opts.token,
        at.restaurantId,
        pickupOrderBody(at.item, opts.who ?? customer)
      );
      expect(placed.status, JSON.stringify(placed.data)).toBe(201);
      const orderId = placed.data.order?.id ?? placed.data.id ?? "";
      at.orders.push(orderId);
      const res = await pastPaymentLimit(
        () =>
          paymentIntentRaw(
            {
              orderId,
              ...(opts.web ? { savedCards: "web", cardNoticeShown: true } : {}),
            },
            opts.token
          ),
        { token: opts.token }
      );
      expect(res.status, `payment-intent: ${res.data.message ?? ""}`).toBe(200);
      return res.data;
    };
    /** Keys only: a failure must not print a secret. */
    const keys = (body: PaymentIntentBody) => Object.keys(body).sort();

    test.beforeAll(async () => {
      test.setTimeout(300_000);
      if (!released) return;
      for (const name of ["north", "south", "other"])
        tenants.push(await mintCheckoutTenant(adminToken, `${runId}${name}`));
      [north, south, other] = tenants as [
        CheckoutTenant,
        CheckoutTenant,
        CheckoutTenant,
      ];
      chainId = (
        await adminCreateChain(
          adminToken,
          north.restaurantId,
          `AUTO Cards Chain ${runId}`
        )
      ).id;
      const linked = await adminLinkRestaurantToChainRaw(
        adminToken,
        chainId,
        south.restaurantId,
        { seedMaster: false }
      );
      expect(linked.ok, JSON.stringify(linked.data)).toBe(true);
      token = await signedInAt(north.restaurantId);
    });

    test.afterAll(async () => {
      test.setTimeout(180_000);
      // Unlinking one of two locations dissolves the chain.
      if (chainId)
        await adminUnlinkRestaurantFromChainRaw(
          adminToken,
          chainId,
          south.restaurantId
        );
      // Every restaurant gets its turn, also after one that failed.
      const done = await Promise.allSettled(
        tenants.map((t) => discardCheckoutTenant(adminToken, t))
      );
      expect(done.filter((d) => d.status === "rejected")).toEqual([]);
    });

    test("TC-2493: two chain locations share a customer's cards, another brand never lists them", async () => {
      await allure.description(
        "The customer pays at the chain's first location. The card is attached to the chain's Stripe " +
          "Customer; the second location's session is for that same Customer, and another restaurant's " +
          "session is for a different one."
      );
      const first = await payment(north, { token, web: true });
      expect(keys(first)).toEqual(WITH_SESSION);
      const brand = first.stripeCustomerId;
      expect(brand).toMatch(/^cus_/);

      const pk = String(
        (await stripeConfigRaw()).data.data?.publishableKey ?? ""
      );
      const card = await stripePublicRaw(pk, "POST", "/payment_methods", {
        type: "card",
        "card[token]": "tok_visa",
      });
      expect(card.status, "a test card").toBe(200);
      const paid = await stripePublicRaw(
        pk,
        "POST",
        `/payment_intents/${first.paymentIntentId}/confirm`,
        {
          client_secret: first.clientSecret!,
          payment_method: String(card.data.id),
        }
      );
      expect(paid.data.status, "the first location's payment").toBe(
        "succeeded"
      );
      // So the clean-up sees a paid order and refunds it.
      await reportCharge({ paymentIntentId: first.paymentIntentId! });
      if (await e2eSupportOn()) {
        const intent = await retrieveIntent(first.paymentIntentId!);
        expect(intent.customer, "the card's Stripe Customer").toBe(brand);
      }

      const second = await payment(south, { token, web: true });
      expect(keys(second)).toEqual(WITH_SESSION);
      expect(second.stripeCustomerId, "the same chain").toBe(brand);

      const elsewhere = await payment(other, { token, web: true });
      expect(keys(elsewhere)).toEqual(WITH_SESSION);
      expect(elsewhere.stripeCustomerId, "another brand").toMatch(/^cus_/);
      expect(elsewhere.stripeCustomerId).not.toBe(brand);
    });

    test("TC-2494: a guest gets no saved-card session, even with the customer's phone number", async () => {
      await allure.description(
        "Two guest orders ask for saved cards: a stranger's, and one with the phone number and email " +
          "of the customer who has a card. Both get today's answer."
      );
      const stranger = await payment(north, {
        who: newCustomer("cards-stranger"),
        web: true,
      });
      expect(keys(stranger)).toEqual(TODAY);
      const samePhone = await payment(north, { who: customer, web: true });
      expect(keys(samePhone)).toEqual(TODAY);
    });

    test("TC-2495: the request app 1.3.0 sends gets exactly today's answer", async () => {
      await allure.description(
        "App 1.3.0 sends only {orderId}. Signed in, with a card on file and the switch on, the answer " +
          "has the four keys it has always had and nothing else."
      );
      const old = await payment(north, { token });
      expect(keys(old)).toEqual(TODAY);
      expect(
        old.clientSecret!.startsWith(`${old.paymentIntentId}_secret_`)
      ).toBe(true);
      expect(typeof old.saveCardApplied).toBe("boolean");
    });

    test("TC-2496: the website switch is ADMIN only, and off means no session", async () => {
      await allure.description(
        "Signed out 401, an owner 403, and neither moves the switch. Off: the same signed-in web " +
          "request gets today's answer. On again: the session is back, for the same Customer."
      );
      const none = await putSavedCardsSwitchRaw(undefined, false);
      expect(none.status).toBe(401);
      const owner = await putSavedCardsSwitchRaw(north.ownerToken, false);
      expect(owner.status).toBe(403);
      const wrongType = await apiRequestRaw(
        "PUT",
        "/api/admin/saved-cards",
        { webEnabled: "false" },
        adminToken
      );
      expect(wrongType.status, "not a boolean").toBe(400);
      const now = await getSavedCardsSwitchRaw(adminToken);
      expect(now.data.data?.webEnabled, "unchanged").toBe(true);

      try {
        await cardSwitch.set(false);
        expect(keys(await payment(north, { token, web: true }))).toEqual(TODAY);
      } finally {
        await cardSwitch.set(true);
      }
      expect(keys(await payment(north, { token, web: true }))).toEqual(
        WITH_SESSION
      );
    });
  });
});
