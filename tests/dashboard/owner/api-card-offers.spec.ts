/**
 * api-card-offers.spec.ts — the three offers a printed card can carry, from
 * the card going into the cart to a customer's order (TC-2359..2366,
 * `@card-offers`).
 *
 * RestauNax docs/features/PROMO_CARD_DESIGNS.md §12 and
 * docs/features/RESTAURANT_BUSINESS_CARDS.md. A promo card and a business
 * card carry the same offers:
 *
 *   - Give money toward an order: the customer claims the card (a texted
 *     code on the ordering site, or the Claim button in the app), the money
 *     is on their balance, a signed-in checkout takes it off, a paid order
 *     takes it from the balance, and a cancelled order gives it back.
 *   - Use one of my coupons: the card prints a coupon the restaurant has.
 *   - Create a new coupon: made when the card goes into the cart.
 *
 * Before this file nothing proved the money came off an order: the suite
 * stopped at "the card is in the owner's list" and one balance read.
 *
 * No browser, no Stripe: the menu item costs less than the card gives, so
 * the money covers the whole order and nothing is charged. Its own two
 * always-fresh tenants with SUPPLY_SHOP. Cards go in through the owner's
 * door when the product is launched on this environment, otherwise HQ's.
 * Deploy-gated on `cardOffersCheckout` (utils/releaseGate.ts).
 */
import * as allure from "allure-js-commons";

import { test, expect } from "../../../fixtures/base";
import {
  apiLogin,
  apiRequestRaw,
  cancelOrderRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  CUSTOMER_TEST_OTP,
  deleteFeatureOverrideAdminRaw,
  deleteTestRestaurant,
  getOrderByIdRaw,
  getSupplyCatalogOwnerRaw,
  placeCustomerOrderRaw,
  setFeatureOverrideAdminRaw,
  setOpenAllDayHours,
  setRestaurantPublishedApi,
  storeCreditBalanceRaw,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import {
  addBusinessCardToCartRaw,
  addPromoCardToCartRaw,
  getBusinessCardSetupRaw,
  listPromoCardsRaw,
  redeemPromoCardInAppRaw,
  sendPromoClaimCodeRaw,
  turnOffPromoCardRaw,
  validatePromoCodePublicRaw,
  verifyPromoClaimCodeRaw,
  type PromoCardListItem,
} from "../../../utils/printBuildersApi";
import { createCouponPromotion } from "../../../utils/promotionsApi";
import {
  probeCardOffersCheckout,
  requireRelease,
} from "../../../utils/releaseGate";
import { deleteSupplyCartItemRaw } from "../../../utils/supplyShopCartApi";
import { generateRunId, generateSeedPhone } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** What the card gives. More than the dish, so the money covers an order. */
const AMOUNT = 7;
const DISH = 5;
const QUANTITY = 250;
/** Far enough out that nothing ends during a run. */
const END_DATE = "2031-06-30";

type CatalogRow = {
  slug: string;
  availability?: "ORDER" | "QUOTE";
  variants: { id: string }[];
};

interface Quote {
  grandTotal: number;
  couponDiscount: number;
  storeCreditApplied: number;
  amountToCharge: number;
  breakdown?: { totals?: { kind: string; amount: number }[] };
}

const show = (v: unknown) => JSON.stringify(v).slice(0, 600);

test.describe("Card offers, from the cart to a customer's order @card-offers", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env (the file mints its own throwaway tenants)"
  );

  const runId = generateRunId();
  let adminToken = "";
  let ownerEmail = "";
  let ownerPassword = "";
  let restaurantId = "";
  let otherEmail = "";
  let otherPassword = "";
  let otherRestaurantId = "";
  let dishId = "";
  let deployed = false;

  /** The signed-in customer of TC-2359, and the card they claimed. */
  let customerToken = "";
  let customerPhone = "";
  let moneyCard: PromoCardListItem;
  let orderId = "";

  /** Raw owner tokens have no refresh path: log in again per test. */
  const ownerToken = async () =>
    (await apiLogin(ownerEmail, ownerPassword)).accessToken;

  /** A card product's first variant, and the door that may order it here. */
  const product = async (owner: string, slug: string) => {
    const catalog = await getSupplyCatalogOwnerRaw(owner, restaurantId);
    expect(catalog.status, show(catalog.data)).toBe(200);
    const row = (catalog.data.data as unknown as CatalogRow[]).find(
      (p) => p.slug === slug
    );
    expect(row, `${slug} is in the catalog`).toBeTruthy();
    const variantId = row!.variants[0]?.id;
    expect(variantId, `${slug} has a variant`).toBeTruthy();
    // Launched: the owner's own door. Not launched: HQ's.
    return {
      variantId: variantId!,
      door: row!.availability === "ORDER" ? owner : adminToken,
    };
  };

  const cards = async (owner: string): Promise<PromoCardListItem[]> => {
    const listed = await listPromoCardsRaw(owner, restaurantId);
    expect(listed.status, show(listed.data)).toBe(200);
    return listed.data.data.cards;
  };

  /** Put a promo card that gives money in the cart; returns its list row. */
  const addMoneyCard = async (
    owner: string
  ): Promise<{ card: PromoCardListItem; lineId: string }> => {
    const before = (await cards(owner)).map((c) => c.id);
    const { variantId, door } = await product(owner, "promo-card");
    const added = await addPromoCardToCartRaw(door, restaurantId, {
      variantId,
      quantity: QUANTITY,
      design: "clean",
      codes: "ORDER",
      offer: {
        kind: "PROMO_CARD",
        amount: AMOUNT,
        maxRedemptions: null,
        newCustomersOnly: false,
        endDate: END_DATE,
      },
    });
    expect(added.status, show(added.data)).toBe(200);
    const made = (await cards(owner)).filter((c) => !before.includes(c.id));
    expect(made, "one new card in the owner's list").toHaveLength(1);
    return { card: made[0]!, lineId: added.data.data.orderId };
  };

  /** Claim with a texted code; returns the customer's sign-in. */
  const claim = async (code: string, phone = generateSeedPhone()) => {
    const sent = await sendPromoClaimCodeRaw(restaurantId, code, phone);
    expect(sent.status, show(sent.data)).toBe(200);
    const verified = await verifyPromoClaimCodeRaw(
      restaurantId,
      code,
      phone,
      CUSTOMER_TEST_OTP
    );
    expect(verified.status, show(verified.data)).toBe(200);
    const token = verified.data.data?.token ?? "";
    expect(token, "the claim signs the customer in").toBeTruthy();
    return { token, phone };
  };

  const balance = async (token: string): Promise<number> => {
    const res = await storeCreditBalanceRaw(token, { restaurantId });
    expect(res.status, show(res.data)).toBe(200);
    return res.data.balance ?? 0;
  };

  /** The balance changes after the order is answered: wait for it. */
  const balanceBecomes = async (token: string, want: number) => {
    await expect
      .poll(() => balance(token), { timeout: 20_000 })
      .toBeCloseTo(want, 2);
  };

  const quote = async (
    extra: Record<string, unknown>,
    token?: string
  ): Promise<Quote> => {
    const res = await apiRequestRaw<{ quote?: Quote }>(
      "POST",
      `/api/order/${restaurantId}/quote`,
      {
        orderType: "PICKUP",
        items: [{ menuItemId: dishId, quantity: 1 }],
        deals: [],
        ...extra,
      },
      token
    );
    expect(res.status, show(res.data)).toBe(200);
    expect(res.data.quote, show(res.data)).toBeTruthy();
    return res.data.quote!;
  };

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    deployed = await probeCardOffersCheckout();
    if (!deployed) return;

    const tenant = await createSecondOwner(adminToken, `${runId}co`, {
      alwaysFresh: true,
    });
    const other = await createSecondOwner(adminToken, `${runId}cx`, {
      alwaysFresh: true,
    });
    if (
      !tenant.restaurantId ||
      !tenant.password ||
      !other.restaurantId ||
      !other.password
    ) {
      throw new Error("[card-offers] could not mint the throwaway tenants");
    }
    restaurantId = tenant.restaurantId;
    ownerEmail = tenant.email;
    ownerPassword = tenant.password;
    otherRestaurantId = other.restaurantId;
    otherEmail = other.email;
    otherPassword = other.password;

    for (const id of [restaurantId, otherRestaurantId]) {
      const grant = await setFeatureOverrideAdminRaw(
        adminToken,
        id,
        "SUPPLY_SHOP",
        true
      );
      if (!grant.ok) {
        throw new Error(
          `[card-offers] could not grant SUPPLY_SHOP: ${show(grant.data)}`
        );
      }
    }

    // A restaurant a customer can order from: open, published, no tax (so
    // the totals below are the dish's price), one dish.
    await updateRestaurantSettingsApi(tenant.accessToken, restaurantId, {
      acceptingOrders: true,
      tax: 0,
    });
    await setOpenAllDayHours(tenant.accessToken, restaurantId);
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    const group = await createMenuGroupNamed(
      tenant.accessToken,
      `AUTO Card Offers ${runId}`,
      { restaurantId }
    );
    dishId = (
      await createMenuItemFull(
        tenant.accessToken,
        group.id,
        `Card Dish ${runId}`,
        DISH
      )
    ).id;
  });

  test.afterAll(async () => {
    if (!adminToken) return;
    for (const id of [restaurantId, otherRestaurantId]) {
      if (!id) continue;
      await deleteFeatureOverrideAdminRaw(adminToken, id, "SUPPLY_SHOP").catch(
        () => {
          /* override may already be gone */
        }
      );
      await deleteTestRestaurant(adminToken, id).catch(() => {
        /* archive is best-effort; globalTeardown sweeps the user */
      });
    }
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Supply shop");
    await allure.label("story", "Card offers at checkout");
    await allure.label("severity", "critical");
    requireRelease("cardOffersCheckout", deployed);
  });

  test("TC-2359: money claimed from a promo card is on the customer's balance and comes off a signed-in checkout, never more than the order", async () => {
    await allure.description(
      "A promo card that gives $7 goes into the cart. A customer claims it with a texted code: their " +
        "balance is $7 and the owner's list counts one claim. A signed-in quote for a $5 dish takes $5 " +
        "off and charges nothing; asked for $2 it takes $2 and charges $3; a guest, or a customer who " +
        "does not ask, pays the full $5."
    );
    const owner = await ownerToken();
    moneyCard = (await addMoneyCard(owner)).card;
    expect(moneyCard.state).toBe("ACTIVE");
    expect(moneyCard.amount).toBe(AMOUNT);
    expect(moneyCard.maxRedemptions).toBe(QUANTITY);

    const claimed = await claim(moneyCard.code);
    customerToken = claimed.token;
    customerPhone = claimed.phone;
    expect(await balance(customerToken)).toBe(AMOUNT);
    const listed = (await cards(owner)).find((c) => c.id === moneyCard.id);
    expect(listed?.claimedCount).toBe(1);
    expect(listed?.state).toBe("ACTIVE");

    const covered = await quote({ usePromoCredit: true }, customerToken);
    expect(covered.grandTotal).toBe(DISH);
    expect(covered.storeCreditApplied).toBe(DISH);
    expect(covered.amountToCharge).toBe(0);
    expect(
      (covered.breakdown?.totals ?? []).some((l) => l.kind === "STORE_CREDIT"),
      "the totals carry the money as its own line"
    ).toBe(true);

    const part = await quote(
      { usePromoCredit: true, promoCreditRequested: 2 },
      customerToken
    );
    expect(part.storeCreditApplied).toBe(2);
    expect(part.amountToCharge).toBe(DISH - 2);

    const notAsked = await quote({ usePromoCredit: false }, customerToken);
    expect(notAsked.storeCreditApplied).toBe(0);
    expect(notAsked.amountToCharge).toBe(DISH);

    const guest = await quote({ usePromoCredit: true });
    expect(guest.storeCreditApplied).toBe(0);
    expect(guest.amountToCharge).toBe(DISH);
  });

  test("TC-2360: an order the money covers is placed with no card payment, the balance goes down by its total, and cancelling it gives the money back once", async () => {
    await allure.description(
      "The customer of TC-2359 orders the $5 dish with their money. The order is placed and paid " +
        "(no card), it records $5 of the money, and the balance reads $2. The owner cancels the order: " +
        "the balance is $7 again. A second quote can use all $7 worth again, capped at the order."
    );
    test.skip(!customerToken, "TC-2359 claimed no card");
    const owner = await ownerToken();

    const placed = await placeCustomerOrderRaw(customerToken, restaurantId, {
      orderType: "PICKUP",
      orderSource: "WEB",
      orderItems: [{ menuItemId: dishId, quantity: 1 }],
      orderDeals: [],
      firstName: "AUTO",
      lastName: "Card",
      customerPhone,
      customerEmail: `auto-card-${customerPhone}@restaunax-test.com`,
      promoCreditUsed: AMOUNT,
    });
    expect(placed.status, show(placed.data)).toBe(201);
    orderId = placed.data.order?.id ?? placed.data.id ?? "";
    expect(orderId).toBeTruthy();

    const order = await getOrderByIdRaw(owner, orderId);
    expect(order.status, show(order.data)).toBe(200);
    const row = order.data as { status?: string; promoCreditUsed?: number };
    expect(row.status, "paid with the money: a real order").not.toBe(
      "INITIALIZED"
    );
    expect(row.promoCreditUsed).toBe(DISH);

    await balanceBecomes(customerToken, AMOUNT - DISH);
    // What is left is all the next order can use.
    const next = await quote({ usePromoCredit: true }, customerToken);
    expect(next.storeCreditApplied).toBe(AMOUNT - DISH);
    expect(next.amountToCharge).toBe(DISH - (AMOUNT - DISH));

    const cancelled = await cancelOrderRaw(owner, orderId, {
      reason: "AUTO card offers: give the money back",
    });
    expect(cancelled.status, show(cancelled.data)).toBeLessThan(300);
    await balanceBecomes(customerToken, AMOUNT);
  });

  test("TC-2361: a card keeps its rules when the code is entered: one claim per phone, not after it is turned off, not at another restaurant", async () => {
    await allure.description(
      "The phone that claimed the card is refused a second code. A second customer is texted a code, " +
        "the owner turns the card off, and that code no longer works; nobody new is texted one. The " +
        "first customer keeps their money. Another restaurant's site cannot claim this restaurant's card."
    );
    test.skip(!customerToken, "TC-2359 claimed no card");
    const owner = await ownerToken();

    const again = await sendPromoClaimCodeRaw(
      restaurantId,
      moneyCard.code,
      customerPhone
    );
    expect(again.status, show(again.data)).toBe(400);

    const elsewhere = await sendPromoClaimCodeRaw(
      otherRestaurantId,
      moneyCard.code,
      generateSeedPhone()
    );
    expect(elsewhere.status, show(elsewhere.data)).toBe(400);

    const waiting = generateSeedPhone();
    const sent = await sendPromoClaimCodeRaw(
      restaurantId,
      moneyCard.code,
      waiting
    );
    expect(sent.status, show(sent.data)).toBe(200);

    const off = await turnOffPromoCardRaw(owner, restaurantId, moneyCard.id);
    expect(off.status, show(off.data)).toBe(200);

    const late = await verifyPromoClaimCodeRaw(
      restaurantId,
      moneyCard.code,
      waiting,
      CUSTOMER_TEST_OTP
    );
    expect(late.status, show(late.data)).toBe(400);
    const fresh = await sendPromoClaimCodeRaw(
      restaurantId,
      moneyCard.code,
      generateSeedPhone()
    );
    expect(fresh.status, show(fresh.data)).toBe(400);

    const listed = (await cards(owner)).find((c) => c.id === moneyCard.id);
    expect(listed?.state).toBe("OFF");
    expect(listed?.claimedCount, "the refused claims were not counted").toBe(1);
    expect(
      await balance(customerToken),
      "money already claimed stays the customer's"
    ).toBe(AMOUNT);
  });

  test("TC-2362: the app's Claim adds the money for the signed-in customer and leaves the card for the next one; nobody signed out can use a card up", async () => {
    await allure.description(
      "POST /api/promo/redeem/:code is the mobile app's Claim button. With no customer sign-in it is " +
        "refused (401) and the card is untouched. For the signed-in customer it adds the card's amount " +
        "to their balance once, a second try is refused, and the card stays on for other customers."
    );
    test.skip(!customerToken, "TC-2359 claimed no card");
    const owner = await ownerToken();
    const { card } = await addMoneyCard(owner);

    const anonymous = await redeemPromoCardInAppRaw(card.code, restaurantId);
    expect(anonymous.status, show(anonymous.data)).toBe(401);
    let row = (await cards(owner)).find((c) => c.id === card.id);
    expect(row?.state).toBe("ACTIVE");
    expect(row?.claimedCount).toBe(0);

    const before = await balance(customerToken);
    const claimed = await redeemPromoCardInAppRaw(
      card.code,
      restaurantId,
      customerToken
    );
    expect(claimed.status, show(claimed.data)).toBe(200);
    expect(claimed.data.creditAmount).toBe(AMOUNT);
    expect(await balance(customerToken)).toBe(before + AMOUNT);

    const twice = await redeemPromoCardInAppRaw(
      card.code,
      restaurantId,
      customerToken
    );
    expect(twice.status, show(twice.data)).toBe(400);
    expect(await balance(customerToken)).toBe(before + AMOUNT);

    row = (await cards(owner)).find((c) => c.id === card.id);
    expect(row?.state, "one claim does not use the card up").toBe("ACTIVE");
    expect(row?.claimedCount).toBe(1);
    // The next customer still can.
    await claim(card.code);
    row = (await cards(owner)).find((c) => c.id === card.id);
    expect(row?.claimedCount).toBe(2);
  });

  test("TC-2363: a new coupon made for a promo card takes its amount off at checkout, and its code cannot be made twice", async () => {
    await allure.description(
      "Add to cart with 'create a new coupon' ($2 off, a last day) makes the coupon at once: a quote " +
        "with its code takes $2 off the $5 dish. It is a coupon, not a money card: the owner's Promo " +
        "cards list does not grow. Asking for the same code again is refused."
    );
    const owner = await ownerToken();
    const { variantId, door } = await product(owner, "promo-card");
    const code = `AUTOCARD${runId}`.toUpperCase().slice(0, 30);
    const listedBefore = (await cards(owner)).length;
    const offer = {
      kind: "NEW_COUPON" as const,
      code,
      type: "FIXED_AMOUNT" as const,
      value: 2,
      endDate: END_DATE,
    };

    const added = await addPromoCardToCartRaw(door, restaurantId, {
      variantId,
      quantity: QUANTITY,
      design: "clean",
      codes: "ORDER",
      offer,
    });
    expect(added.status, show(added.data)).toBe(200);
    expect((await cards(owner)).length).toBe(listedBefore);

    const q = await quote({ couponCode: code });
    expect(q.couponDiscount).toBe(2);
    expect(q.amountToCharge).toBe(DISH - 2);

    const dup = await addPromoCardToCartRaw(door, restaurantId, {
      variantId,
      quantity: QUANTITY,
      design: "clean",
      codes: "ORDER",
      offer,
    });
    expect(dup.status, show(dup.data)).toBeGreaterThanOrEqual(400);
    expect(dup.status).toBeLessThan(500);
  });

  test("TC-2364: a promo card prints one of the restaurant's own coupons, and never another restaurant's", async () => {
    await allure.description(
      "The owner has a 10% coupon. 'Use one of my coupons' puts the card in the cart and the coupon " +
        "still takes 10% off at checkout. A coupon that belongs to another restaurant is refused and " +
        "nothing goes into the cart for it."
    );
    const owner = await ownerToken();
    const { variantId, door } = await product(owner, "promo-card");
    const mine = await createCouponPromotion(owner, restaurantId, {
      name: `AUTO Card coupon ${runId}`,
      code: `AUTOOWN${runId}`.toUpperCase().slice(0, 30),
      type: "PERCENTAGE",
      value: 10,
    });
    const other = await apiLogin(otherEmail, otherPassword);
    const theirs = await createCouponPromotion(
      other.accessToken,
      otherRestaurantId,
      {
        name: `AUTO Other coupon ${runId}`,
        code: `AUTOOTH${runId}`.toUpperCase().slice(0, 30),
        type: "PERCENTAGE",
        value: 10,
      }
    );

    const added = await addPromoCardToCartRaw(door, restaurantId, {
      variantId,
      quantity: QUANTITY,
      design: "clean",
      codes: "ORDER",
      offer: { kind: "COUPON", couponId: mine.id },
    });
    expect(added.status, show(added.data)).toBe(200);
    const q = await quote({ couponCode: mine.code });
    expect(q.couponDiscount).toBeCloseTo(DISH * 0.1, 2);

    const refused = await addPromoCardToCartRaw(door, restaurantId, {
      variantId,
      quantity: QUANTITY,
      design: "clean",
      codes: "ORDER",
      offer: { kind: "COUPON", couponId: theirs.id },
    });
    expect(refused.status, show(refused.data)).toBe(400);
  });

  test("TC-2365: a business card carries the same offers: its money can be claimed by as many customers as cards ordered, and its new coupon works at checkout", async () => {
    await allure.description(
      "The business card builder answers its setup. A business card with a $7 money offer goes into " +
        "the cart: the owner's list shows a new card whose limit is the 250 ordered, and a customer " +
        "claims it. A second business card with a new $2 coupon makes that coupon: a quote takes $2 off."
    );
    const owner = await ownerToken();
    const setup = await getBusinessCardSetupRaw(owner, restaurantId);
    expect(setup.status, show(setup.data)).toBe(200);
    const { variantId, door } = await product(owner, "business-card");
    const before = (await cards(owner)).map((c) => c.id);
    const base = {
      variantId,
      quantity: QUANTITY,
      design: "logo",
      codes: "ORDER",
      who: "RESTAURANT" as const,
      contact: { phone: "(555) 201-0100" },
    };

    const withMoney = await addBusinessCardToCartRaw(door, restaurantId, {
      ...base,
      offer: {
        kind: "PROMO_CARD",
        amount: AMOUNT,
        maxRedemptions: null,
        newCustomersOnly: false,
        endDate: END_DATE,
      },
    });
    expect(withMoney.status, show(withMoney.data)).toBe(200);
    const made = (await cards(owner)).filter((c) => !before.includes(c.id));
    expect(made).toHaveLength(1);
    expect(made[0]!.amount).toBe(AMOUNT);
    expect(made[0]!.maxRedemptions).toBe(QUANTITY);
    const claimed = await claim(made[0]!.code);
    expect(await balance(claimed.token)).toBe(AMOUNT);

    const code = `AUTOBIZ${runId}`.toUpperCase().slice(0, 30);
    const withCoupon = await addBusinessCardToCartRaw(door, restaurantId, {
      ...base,
      offer: {
        kind: "NEW_COUPON",
        code,
        type: "FIXED_AMOUNT",
        value: 2,
        endDate: END_DATE,
      },
    });
    expect(withCoupon.status, show(withCoupon.data)).toBe(200);
    const q = await quote({ couponCode: code });
    expect(q.couponDiscount).toBe(2);

    // A plain business card makes no offer at all.
    const listedBefore = (await cards(owner)).length;
    const plain = await addBusinessCardToCartRaw(door, restaurantId, {
      ...base,
      offer: null,
    });
    expect(plain.status, show(plain.data)).toBe(200);
    expect((await cards(owner)).length).toBe(listedBefore);
  });

  test("TC-2366: a card removed from the cart is turned off: nothing will be printed, so nobody can claim it", async () => {
    await allure.description(
      "A promo card with a money offer goes into the cart and is claimable. The line is removed from " +
        "the cart: the owner's list shows the card OFF and a customer's scan is refused."
    );
    const owner = await ownerToken();
    const { card, lineId } = await addMoneyCard(owner);
    const live = await validatePromoCodePublicRaw(card.code, restaurantId);
    expect(live.data.valid).toBe(true);

    // The line belongs to whoever put it in: the owner, or HQ shopping for
    // the restaurant.
    const { door } = await product(owner, "promo-card");
    const removed = await deleteSupplyCartItemRaw(door, restaurantId, lineId);
    expect(removed.status, show(removed.data)).toBeLessThan(300);

    const row = (await cards(owner)).find((c) => c.id === card.id);
    expect(row?.state).toBe("OFF");
    const scan = await validatePromoCodePublicRaw(card.code, restaurantId);
    expect(scan.data.valid ?? false).toBe(false);
    const text = await sendPromoClaimCodeRaw(
      restaurantId,
      card.code,
      generateSeedPhone()
    );
    expect(text.status, show(text.data)).toBe(400);
  });
});
