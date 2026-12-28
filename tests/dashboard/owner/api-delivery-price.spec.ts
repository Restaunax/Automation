/**
 * api-delivery-price.spec.ts — the delivery fee on an online order is the one
 * the server quoted for that address, whatever the request says (TC-2540..2543;
 * RestauNax docs/features/UBER_DIRECT.md → Money).
 *
 * No browser. A per-run throwaway restaurant in Miami with one $10.00 item.
 * Nothing is paid and no courier is booked: the orders stay unpaid
 * placeholders on a restaurant that is deleted at the end.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  createSeededOrder,
  deleteTestRestaurant,
  ensureBusinessHours,
  ensureTaxRate,
  quoteSeedDelivery,
  setCanAcceptDeliveriesAdminApi,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
  type SeedDeliveryAddress,
  type SeedDeliveryQuote,
} from "../../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

const HOME: SeedDeliveryAddress = {
  street: "9 Price Check Ln",
  city: "Miami",
  state: "FL",
  zipCode: "33101",
};

test.describe("The delivery fee is the one we quoted", () => {
  test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, "ADMIN credentials not set");
  test.describe.configure({ mode: "serial" });

  const runId = generateRunId();
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let item: { menuItemId: string; name: string; price: number };
  let quote: SeedDeliveryQuote;

  const order = (over: {
    deliveryFee: number;
    deliveryQuoteId: string | null;
    deliveryAddress?: SeedDeliveryAddress;
  }) =>
    createSeededOrder(ownerToken, restaurantId, item, {
      orderType: "DELIVERY",
      status: null,
      deliveryAddress: HOME,
      ...over,
    });

  test.beforeAll(async () => {
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const owner = await createSecondOwner(adminToken, `price-${runId}`, {
      // Its own restaurant: this one is deleted at the end.
      alwaysFresh: true,
    });
    if (!owner.restaurantId) throw new Error("no throwaway restaurant");
    ownerToken = owner.accessToken;
    restaurantId = owner.restaurantId;
    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      acceptingOrders: true,
    });
    await ensureTaxRate(ownerToken, restaurantId, 0);
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    await ensureBusinessHours(ownerToken, restaurantId);
    const group = await createMenuGroupNamed(ownerToken, `Price ${runId}`, {
      restaurantId,
    });
    const made = await createMenuItemFull(
      ownerToken,
      group.id,
      `Price Burger ${runId}`,
      10
    );
    item = { menuItemId: made.id, name: made.name, price: 10 };
    // Stays on: an order without a known quote is priced again.
    await setCanAcceptDeliveriesAdminApi(adminToken, restaurantId, true);
    quote = await quoteSeedDelivery(restaurantId, HOME);
  });

  test.afterAll(async () => {
    if (restaurantId) await deleteTestRestaurant(adminToken, restaurantId);
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Delivery price");
    await allure.label("severity", "critical");
  });

  test("TC-2540: a request that lowers the fee to one cent is still charged the quoted fee", async () => {
    const placed = await order({
      deliveryFee: 0.01,
      deliveryQuoteId: quote.id,
    });
    expect(placed.deliveryFee).toBeCloseTo(quote.feeCents / 100, 2);
    // In cents: 10 + 7.99 is 17.990000000000002 in floating point.
    expect(Math.round(placed.total * 100)).toBeGreaterThanOrEqual(
      1000 + quote.feeCents
    );
  });

  test("TC-2541: one cent with a made-up quote, or with none, is refused", async () => {
    for (const deliveryQuoteId of [`dqt_made_up_${runId}`, null])
      await expect(
        order({ deliveryFee: 0.01, deliveryQuoteId })
      ).rejects.toThrow(/delivery price for this address has changed/);
  });

  test("TC-2542: another address's quote does not price this one", async () => {
    await expect(
      order({
        deliveryFee: 0.01,
        deliveryQuoteId: quote.id,
        deliveryAddress: { ...HOME, street: "400 Other Address Ave" },
      })
    ).rejects.toThrow(/delivery price for this address has changed/);
  });

  test("TC-2543: an order without a known quote goes through when the fee shown covers our price", async () => {
    const placed = await order({ deliveryFee: 60, deliveryQuoteId: null });
    expect(placed.deliveryFee).toBeGreaterThan(0);
    expect(placed.deliveryFee).toBeLessThan(60);
  });
});
