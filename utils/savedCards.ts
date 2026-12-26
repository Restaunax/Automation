/**
 * savedCards.ts — fixtures for the saved-card and one-charge specs (RestauNax
 * docs/features/SAVED_CARDS.md): HQ's website switch, a throwaway restaurant
 * that can take a card, and a signed-in customer.
 *
 * THE SWITCH reaches every restaurant website on the environment, so a spec
 * may touch it only through `holdSavedCardsSwitch`:
 * one file at a time, the earlier value put back on release, also after a run
 * that died (utils/sharedSwitch.ts).
 * No other spec depends on the switch: it only changes what a signed-in
 * customer with a card they chose to save sees, and only these files make one.
 */
import { expect } from "@playwright/test";
import {
  BACKEND_URL,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  deleteTestRestaurant,
  customerProfileRaw,
  getSavedCardsSwitchRaw,
  putSavedCardsSwitchRaw,
  setOpenAllDayHours,
  setRestaurantPublishedApi,
  stripeTestOnboardingRaw,
  updateRestaurantSettingsApi,
  webSignInRaw,
  type ApiMenuItem,
} from "./apiHelper";
import { holdSharedSwitch, type HeldSwitch } from "./sharedSwitch";
import { cleanUpOrders } from "./stripe3ds";
import { generateSeedPhone, generateUserEmail } from "./testData";

// ── The switch ──────────────────────────────────────────────────────────────

/** Longer than two saved-card files need together. */
export const SWITCH_WAIT_MS = 20 * 60_000;

export type SavedCardsSwitch = HeldSwitch;

/** Wait for the switch, note its value, and hold it until `release`. */
export const holdSavedCardsSwitch = (
  adminToken: string
): Promise<SavedCardsSwitch> =>
  holdSharedSwitch({
    name: `saved-cards-switch-${new URL(BACKEND_URL).host.replace(/[^\w-]/g, "_")}`,
    waitMs: SWITCH_WAIT_MS,
    read: async () => {
      const res = await getSavedCardsSwitchRaw(adminToken);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const { webEnabled, updatedAt } = res.data.data ?? {};
      expect(typeof webEnabled, "webEnabled").toBe("boolean");
      return { on: webEnabled!, stamp: String(updatedAt) };
    },
    write: async (on) => {
      const res = await putSavedCardsSwitchRaw(adminToken, on);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    },
  });

// ── A restaurant that can take a card ───────────────────────────────────────

export interface CheckoutTenant {
  restaurantId: string;
  ownerToken: string;
  item: ApiMenuItem;
  /** Every order made here: `discardCheckoutTenant` refunds or cancels them. */
  orders: string[];
  owner: { email: string; password: string };
}

/** A fresh restaurant: open all day, no tax, Stripe test account, one item. */
export async function mintCheckoutTenant(
  adminToken: string,
  /** Unique per restaurant: it is in the owner's email. */
  runId: string
): Promise<CheckoutTenant> {
  const owner = await createSecondOwner(adminToken, runId, {
    alwaysFresh: true,
  });
  if (!owner.restaurantId) throw new Error(`no restaurant minted for ${runId}`);
  const restaurantId = owner.restaurantId;
  const ownerToken = owner.accessToken;
  try {
    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      acceptingOrders: true,
      tax: 0,
    });
    await setOpenAllDayHours(ownerToken, restaurantId);
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    const onboarded = await stripeTestOnboardingRaw(ownerToken, restaurantId);
    expect(onboarded.status, JSON.stringify(onboarded.data)).toBe(200);
    const group = await createMenuGroupNamed(ownerToken, `Food ${runId}`, {
      restaurantId,
    });
    const item = await createMenuItemFull(ownerToken, group.id, "Burger", 20);
    return {
      restaurantId,
      ownerToken,
      item,
      orders: [],
      owner: { email: owner.email, password: owner.password ?? "" },
    };
  } catch (e) {
    // The caller has nothing to clean up with yet.
    await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
    throw e;
  }
}

/** Refund the paid orders, cancel the unpaid ones, delete the restaurant. */
export async function discardCheckoutTenant(
  adminToken: string,
  { restaurantId, owner, orders }: CheckoutTenant
): Promise<void> {
  try {
    await cleanUpOrders(owner.email, owner.password, orders, "checkout");
  } finally {
    await deleteTestRestaurant(adminToken, restaurantId);
  }
}

// ── Customers ───────────────────────────────────────────────────────────────

export interface CheckoutCustomer {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export const newCustomer = (label: string): CheckoutCustomer => ({
  firstName: "Auto",
  lastName: "Cardholder",
  email: generateUserEmail(label),
  phone: generateSeedPhone(),
});

/**
 * Sign a new customer in on the website door and save their name and email, so
 * checkout opens filled in. One sign-in = 2 of QA's 60 OTP hits per 5 minutes
 * (budget: 17-customer-account-wind header).
 */
export async function signInCustomer(
  who: CheckoutCustomer,
  restaurantId: string
): Promise<string> {
  const res = await webSignInRaw(who.phone, restaurantId);
  expect(res.status, "verify-otp").toBe(200);
  const token = (res.data as { token?: string }).token;
  expect(token, "a website session").toBeTruthy();
  const saved = await customerProfileRaw(token, {
    firstName: who.firstName,
    lastName: who.lastName,
    email: who.email,
    restaurantId,
  });
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);
  return token!;
}

/** A one-item PICKUP order, the body both websites send. */
export const pickupOrderBody = (
  item: ApiMenuItem,
  who: CheckoutCustomer
): Record<string, unknown> => ({
  orderType: "PICKUP",
  orderSource: "WEB",
  subtotal: item.price,
  tax: 0,
  tip: 0,
  deliveryFee: 0,
  total: item.price,
  customerEmail: who.email,
  customerPhone: who.phone,
  firstName: who.firstName,
  lastName: who.lastName,
  orderItems: [
    {
      menuItemId: item.id,
      menuItemName: item.name,
      quantity: 1,
      price: item.price,
    },
  ],
});

/** The line under the card form, on both websites, guests included. */
export const CARD_KEPT_NOTICE =
  /^We keep the card used for this order so .+ can settle changes to it\.$/;

/** Checkout reopened after our server canceled the lost payment. */
export const NOT_CHARGED =
  /Your payment didn.t go through, so nothing was charged/;
