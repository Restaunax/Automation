/**
 * api-promo-cards-list.spec.ts — promo cards are made only in the supply
 * shop, and the owner lists and turns off their own (TC-1990..1993,
 * `@promo-cards`).
 *
 * RestauNax docs/features/PROMO_CARD_DESIGNS.md §11:
 *
 *   - The builder's money offer takes "first order only" and an optional
 *     last day; Add to cart creates the card's code at once.
 *   - `GET /restaurant/:id/promo-card/cards` lists the restaurant's cards
 *     with claimed count, end date and state.
 *   - `POST …/cards/:cardId/turn-off` is one-way, harmless to repeat, and a
 *     customer's scan is refused afterwards.
 *   - Another restaurant's owner can neither list nor turn off the card.
 *   - The HQ Promo Cards endpoints are gone; the public claim check stays.
 *
 * No browser. Its own always-fresh tenant with SUPPLY_SHOP. Nothing is
 * checked out or charged: the card is created when the line enters the cart.
 * The cart line goes in through the owner's door when the product is
 * launched on this environment, otherwise through HQ's (HQ shopping in the
 * restaurant's shop may order products that are not live yet). Deploy-gated
 * on `promoCardsShopOnly` (utils/releaseGate.ts) until the change is on QA.
 */
import * as allure from "allure-js-commons";

import { test, expect } from "../../../fixtures/base";
import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  deleteFeatureOverrideAdminRaw,
  deleteTestRestaurant,
  getSupplyCatalogOwnerRaw,
  setFeatureOverrideAdminRaw,
} from "../../../utils/apiHelper";
import {
  addPromoCardToCartRaw,
  listPromoCardsRaw,
  turnOffPromoCardRaw,
  validatePromoCodePublicRaw,
  type PromoCardListItem,
} from "../../../utils/printBuildersApi";
import {
  probePromoCardsShopOnly,
  RELEASED_ON_QA,
  requireRelease,
} from "../../../utils/releaseGate";
import { generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

const PROMO_SLUG = "promo-card";
const AMOUNT = 7;
const CAP = 40;
const QUANTITY = 250;
/** Once the limit follows the quantity, the limit a request sends is ignored. */
const LIMIT_IS_QUANTITY = RELEASED_ON_QA.promoCardLimitIsQuantity;
/** Far enough out that the card never ends during a run. */
const END_DATE = "2031-06-30";

type CatalogRow = {
  slug: string;
  availability?: "ORDER" | "QUOTE";
  variants: { id: string }[];
};

test.describe("Owner — Promo cards list API @promo-cards", () => {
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
  let deployed = false;
  let card: PromoCardListItem;

  /** Raw owner tokens have no refresh path — log in again per test. */
  const ownerToken = async () =>
    (await apiLogin(ownerEmail, ownerPassword)).accessToken;

  test.beforeAll(async () => {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    const other = await createSecondOwner(adminToken, `${runId}b`, {
      alwaysFresh: true,
    });
    if (
      !tenant.restaurantId ||
      !tenant.password ||
      !other.restaurantId ||
      !other.password
    ) {
      throw new Error("[promo-cards] could not mint the throwaway tenants");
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
          `[promo-cards] could not grant SUPPLY_SHOP: ${JSON.stringify(grant.data)}`
        );
      }
    }
    deployed = await probePromoCardsShopOnly(tenant.accessToken, restaurantId);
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
    await allure.label("story", "Promo cards list");
    await allure.label("severity", "critical");
    requireRelease("promoCardsShopOnly", deployed);
  });

  test("TC-1990: a card made in the builder appears in the owner's list with its amount, cap, audience and last day", async () => {
    await allure.description(
      "A fresh restaurant's list is empty. Add to cart with a money offer for everyone " +
        "(newCustomersOnly false), a cap and a last day creates the card at once: the list shows one " +
        "ACTIVE card with that amount, cap, audience and end date, nothing claimed yet. A customer's " +
        "scan (public /api/promo/validate) accepts the code and says it is not first-order-only."
    );
    const owner = await ownerToken();
    const empty = await listPromoCardsRaw(owner, restaurantId);
    expect(empty.status, JSON.stringify(empty.data)).toBe(200);
    expect(empty.data.data.cards).toEqual([]);

    const catalog = await getSupplyCatalogOwnerRaw(owner, restaurantId);
    expect(catalog.status, JSON.stringify(catalog.data)).toBe(200);
    const promo = (catalog.data.data as unknown as CatalogRow[]).find(
      (p) => p.slug === PROMO_SLUG
    );
    expect(promo, `${PROMO_SLUG} is in the catalog`).toBeTruthy();
    const variantId = promo!.variants[0]?.id;
    expect(variantId, "promo card has a variant").toBeTruthy();

    // Launched → the owner's own door; not launched → HQ's.
    const door = promo!.availability === "ORDER" ? owner : adminToken;
    await allure.parameter(
      "door",
      promo!.availability === "ORDER" ? "owner" : "HQ"
    );
    const added = await addPromoCardToCartRaw(door, restaurantId, {
      variantId: variantId!,
      quantity: QUANTITY,
      design: "clean",
      codes: "ORDER",
      offer: {
        kind: "PROMO_CARD",
        amount: AMOUNT,
        maxRedemptions: CAP,
        newCustomersOnly: false,
        endDate: END_DATE,
      },
    });
    expect(added.status, JSON.stringify(added.data)).toBe(200);

    const listed = await listPromoCardsRaw(owner, restaurantId);
    expect(listed.status, JSON.stringify(listed.data)).toBe(200);
    expect(listed.data.data.cards).toHaveLength(1);
    card = listed.data.data.cards[0]!;
    expect(card.state).toBe("ACTIVE");
    expect(card.amount).toBe(AMOUNT);
    // One claim per printed card; before that release, the limit sent.
    expect(card.maxRedemptions).toBe(LIMIT_IS_QUANTITY ? QUANTITY : CAP);
    expect(card.newCustomersOnly).toBe(false);
    expect(card.claimedCount).toBe(0);
    expect(card.chainWide).toBe(false);
    expect(card.code).toMatch(/^PROMO-/);
    // End of that day on the restaurant's clock: a US zone lands on the
    // picked day or early the next one in UTC.
    expect(card.endsAt, "the last day is kept").toBeTruthy();
    expect(card.endsAt!.slice(0, 10) >= END_DATE).toBe(true);
    expect(card.endsAt!.slice(0, 10) <= "2031-07-01").toBe(true);

    const scan = await validatePromoCodePublicRaw(card.code, restaurantId);
    expect(scan.status, JSON.stringify(scan.data)).toBe(200);
    expect(scan.data.valid).toBe(true);
    expect(scan.data.data?.amount).toBe(AMOUNT);
    expect(scan.data.data?.requiresNewCustomer).toBe(false);
  });

  test("TC-1991: an offer that sends no audience or last day gets first order only and no end date; a bad last day is refused", async () => {
    await allure.description(
      "An older dashboard sends only amount and cap: the card it makes is first order only with no " +
        "end date (today's behaviour). A last day that is not a real date is refused 400 with a " +
        "resolved message, and no card is made."
    );
    test.skip(!card, "TC-1990 made no card");
    const owner = await ownerToken();
    const catalog = await getSupplyCatalogOwnerRaw(owner, restaurantId);
    const promo = (catalog.data.data as unknown as CatalogRow[]).find(
      (p) => p.slug === PROMO_SLUG
    )!;
    const door = promo.availability === "ORDER" ? owner : adminToken;
    const variantId = promo.variants[0]!.id;

    const refused = await addPromoCardToCartRaw(door, restaurantId, {
      variantId,
      quantity: QUANTITY,
      offer: {
        kind: "PROMO_CARD",
        amount: 5,
        maxRedemptions: null,
        endDate: "2031-02-30",
      },
    });
    expect(refused.status, JSON.stringify(refused.data)).toBe(400);
    expect(refused.data.message, "a resolved message").toBeTruthy();
    expect(refused.data.message).not.toMatch(/^[a-z]+:[\w.]+$/);

    const legacy = await addPromoCardToCartRaw(door, restaurantId, {
      variantId,
      quantity: QUANTITY,
      offer: { kind: "PROMO_CARD", amount: 5, maxRedemptions: null },
    });
    expect(legacy.status, JSON.stringify(legacy.data)).toBe(200);

    const listed = await listPromoCardsRaw(owner, restaurantId);
    expect(listed.data.data.cards).toHaveLength(2);
    const made = listed.data.data.cards.find((c) => c.id !== card.id)!;
    expect(made.amount).toBe(5);
    expect(made.newCustomersOnly).toBe(true);
    expect(made.endsAt).toBeNull();
    expect(made.maxRedemptions).toBe(LIMIT_IS_QUANTITY ? QUANTITY : null);
    expect(made.state).toBe("ACTIVE");
  });

  test("TC-1992: another restaurant's owner can neither see nor turn off the card", async () => {
    await allure.description(
      "The second owner's own list does not hold the card. Asking for the first restaurant's list " +
        "answers 404 (a restaurant that is not theirs does not exist to them), and so does turning " +
        "the card off through either restaurant — the card stays ACTIVE."
    );
    test.skip(!card, "TC-1990 made no card");
    const other = (await apiLogin(otherEmail, otherPassword)).accessToken;

    const own = await listPromoCardsRaw(other, otherRestaurantId);
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect(own.data.data.cards.some((c) => c.id === card.id)).toBe(false);

    const foreign = await listPromoCardsRaw(other, restaurantId);
    expect(foreign.status, JSON.stringify(foreign.data)).toBe(404);

    const viaOwn = await turnOffPromoCardRaw(other, otherRestaurantId, card.id);
    expect(viaOwn.status, JSON.stringify(viaOwn.data)).toBe(404);
    const viaForeign = await turnOffPromoCardRaw(other, restaurantId, card.id);
    expect(viaForeign.status, JSON.stringify(viaForeign.data)).toBe(404);

    const owner = await ownerToken();
    const listed = await listPromoCardsRaw(owner, restaurantId);
    expect(listed.data.data.cards.find((c) => c.id === card.id)?.state).toBe(
      "ACTIVE"
    );
  });

  test("TC-1993: Turn off is one-way and stops a customer's scan; the HQ Promo Cards endpoints are gone", async () => {
    await allure.description(
      "The owner turns the card off: it answers the card as OFF with a resolved message, the list " +
        "shows OFF, a second turn-off answers the same card unchanged, and the public scan no longer " +
        "accepts the code. The removed HQ endpoints (list, create, analytics, revoke) answer 404 for RestauNax " +
        "staff."
    );
    test.skip(!card, "TC-1990 made no card");
    const owner = await ownerToken();

    const off = await turnOffPromoCardRaw(owner, restaurantId, card.id);
    expect(off.status, JSON.stringify(off.data)).toBe(200);
    expect(off.data.data.card.state).toBe("OFF");
    expect(off.data.message, "a resolved message").toBeTruthy();
    expect(off.data.message).not.toMatch(/^[a-z]+:[\w.]+$/);

    const again = await turnOffPromoCardRaw(owner, restaurantId, card.id);
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    expect(again.data.data.card.state).toBe("OFF");

    const listed = await listPromoCardsRaw(owner, restaurantId);
    expect(listed.data.data.cards.find((c) => c.id === card.id)?.state).toBe(
      "OFF"
    );

    const scan = await validatePromoCodePublicRaw(card.code, restaurantId);
    expect(scan.data.valid, JSON.stringify(scan.data)).not.toBe(true);

    for (const [method, path] of [
      ["GET", "/api/promo/all"],
      ["GET", `/api/promo/restaurant/${restaurantId}`],
      ["GET", `/api/promo/analytics/restaurant/${restaurantId}`],
      ["POST", "/api/promo"],
      ["PUT", `/api/promo/${card.id}/revoke`],
    ] as const) {
      const gone = await apiRequestRaw(
        method,
        path,
        method === "GET" ? undefined : {},
        adminToken
      );
      expect(gone.status, `${method} ${path}`).toBe(404);
    }
  });
});
