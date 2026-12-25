/**
 * 21-saved-cards-api.spec.ts — who gets a saved-card session at checkout
 * (RestauNax docs/features/SAVED_CARDS.md). API only.
 *
 *   TC-2473  two locations of a chain share a customer's cards; another brand
 *            never lists them
 *   TC-2474  a guest gets no session, even with the customer's phone number
 *   TC-2475  the request app 1.3.0 sends gets exactly today's answer
 *   TC-2476  the website switch: ADMIN only; off = no session, on = back
 *
 * HOW "NEVER LISTS THE CARD" IS PROVED. Stripe lists the cards of ONE Stripe
 * Customer, the one the session is for, and the answer names it
 * (`stripeCustomerId`). The card paid with is attached to the brand's
 * Customer; both chain locations answer that same Customer, and the other
 * brand answers a different one. What the form then shows is covered in the
 * browser (TC-2467..2472, TC-L93..L98).
 *
 * Fixture: three throwaway restaurants, two of them linked into a chain, and
 * one new customer (1 sign-in = 2 OTP hits; budget table in
 * 17-customer-account-wind.spec.ts). Holds HQ's switch like the browser files
 * (holdSavedCardsSwitch) and puts it back in afterAll.
 *
 * Gated: savedCardsBackend. Tag @saved-cards.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import {
  adminCreateChain,
  adminLinkRestaurantToChainRaw,
  adminUnlinkRestaurantFromChainRaw,
  apiLogin,
  apiRequestRaw,
  deleteTestRestaurant,
  getSavedCardsSwitchRaw,
  paymentIntentRaw,
  placeCustomerOrderRaw,
  putSavedCardsSwitchRaw,
  stripeConfigRaw,
  stripePublicRaw,
  type PaymentIntentBody,
} from "../../utils/apiHelper";
import { e2eSupportPresent } from "../../utils/e2eSupport";
import {
  probeSavedCardsBackend,
  requireRelease,
} from "../../utils/releaseGate";
import {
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

test.describe("Saved cards — who gets a session (API) @saved-cards", () => {
  test.describe.configure({ mode: "serial", retries: 0 });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own restaurants)"
  );

  const runId = generateRunId();
  let released = false;
  let adminToken = "";
  let cardSwitch: SavedCardsSwitch | null = null;
  const tenants: CheckoutTenant[] = [];
  /** Two locations of one chain, and a restaurant of another brand. */
  let north: CheckoutTenant;
  let south: CheckoutTenant;
  let other: CheckoutTenant;
  let chainId = "";
  const customer = newCustomer("cards-api");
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
    const res = await paymentIntentRaw(
      {
        orderId,
        ...(opts.web ? { savedCards: "web", cardNoticeShown: true } : {}),
      },
      opts.token
    );
    expect(res.status, `payment-intent: ${res.data.message ?? ""}`).toBe(200);
    return res.data;
  };
  /** Keys only: a failure must not print a secret. */
  const keys = (body: PaymentIntentBody) => Object.keys(body).sort();

  test.beforeAll(async () => {
    test.setTimeout(SWITCH_WAIT_MS + 300_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    released = await probeSavedCardsBackend(adminToken);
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

    cardSwitch = await holdSavedCardsSwitch(adminToken);
    await cardSwitch.set(true);
    token = await signInCustomer(customer, north.restaurantId);
  });

  test.afterAll(async () => {
    test.setTimeout(120_000);
    try {
      await cardSwitch?.release();
    } finally {
      // Unlinking one of two locations dissolves the chain.
      if (chainId && south)
        await adminUnlinkRestaurantFromChainRaw(
          adminToken,
          chainId,
          south.restaurantId
        );
      for (const t of tenants)
        await deleteTestRestaurant(adminToken, t.restaurantId);
    }
  });

  test.beforeEach(async () => {
    test.setTimeout(120_000);
    await allure.label("feature", "Customer Ordering");
    await allure.label("story", "Saved cards");
    await allure.label("severity", "critical");
    requireRelease("savedCardsBackend", released);
  });

  test("TC-2473: two chain locations share a customer's cards, another brand never lists them", async () => {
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
    expect(paid.data.status, "the first location's payment").toBe("succeeded");
    if (await e2eSupportPresent()) {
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

  test("TC-2474: a guest gets no saved-card session, even with the customer's phone number", async () => {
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

  test("TC-2475: the request app 1.3.0 sends gets exactly today's answer", async () => {
    await allure.description(
      "App 1.3.0 sends only {orderId}. Signed in, with a card on file and the switch on, the answer " +
        "has the four keys it has always had and nothing else."
    );
    const old = await payment(north, { token });
    expect(keys(old)).toEqual(TODAY);
    expect(old.clientSecret!.startsWith(`${old.paymentIntentId}_secret_`)).toBe(
      true
    );
    expect(typeof old.saveCardApplied).toBe("boolean");
  });

  test("TC-2476: the website switch is ADMIN only, and off means no session", async () => {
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
      await cardSwitch!.set(false);
      expect(keys(await payment(north, { token, web: true }))).toEqual(TODAY);
    } finally {
      await cardSwitch!.set(true);
    }
    expect(keys(await payment(north, { token, web: true }))).toEqual(
      WITH_SESSION
    );
  });
});
