/**
 * checkoutAddressCases.ts — a delivery order goes to the address the customer
 * sees, once for both websites (customer/22-one-charge-wind and 20-saved-cards,
 * customer-lima/23-one-charge and 22-saved-cards).
 *
 * What counts is the address on the order the restaurant gets, read from the
 * API. Every order here stops at the card form: it is never paid, so no
 * courier is asked for, and the clean-up cancels it.
 *
 * The browser's address lookup (Google) and delivery price (Uber) are answered
 * here: both cost money per call, and neither knows a throwaway restaurant.
 */
import * as allure from "allure-js-commons";
import { expect, type Page } from "@playwright/test";
import type { CheckoutSite } from "../pages/CheckoutSite";
import {
  customerAddressesRaw,
  getOrderFullRaw,
  setCanAcceptDeliveriesAdminApi,
} from "./apiHelper";
import { trackPayments } from "./oneCharge";
import { roomForPayments } from "./paymentLimit";
import { requireRelease } from "./releaseGate";
import { newCustomer, type CheckoutTenant } from "./savedCards";

const CITY = { city: "Miami", state: "FL", zipCode: "33101" };

/** The addresses the lookup knows. */
const OLD = { street: "100 Old Town Rd", latitude: 25.7741, longitude: -80.19 };
const NEW = { street: "200 New Town Rd", latitude: 25.7801, longitude: -80.2 };
const PLACES = [OLD, NEW].map((p, i) => ({ ...p, placeId: `e2e-place-${i}` }));

/** Said under the address box while its text is not the order's address. */
const PICK_FROM_LIST = "Pick your address from the list.";

const DELIVERY_PRICED = /^Delivery Available/;

async function answerAddressCalls(page: Page): Promise<void> {
  const answer = (data: unknown) => ({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data }),
  });
  await page.route("**/api/public/geo/autocomplete", (route) => {
    const { input = "" } = route.request().postDataJSON() as { input?: string };
    return route.fulfill(
      answer(
        PLACES.filter((p) =>
          p.street.toLowerCase().startsWith(input.trim().toLowerCase())
        ).map((p) => ({
          placeId: p.placeId,
          description: `${p.street}, ${CITY.city}, ${CITY.state}`,
          mainText: p.street,
          secondaryText: `${CITY.city}, ${CITY.state}`,
        }))
      )
    );
  });
  await page.route("**/api/public/geo/details", (route) => {
    const { placeId } = route.request().postDataJSON() as { placeId?: string };
    const p = PLACES.find((x) => x.placeId === placeId)!;
    return route.fulfill(
      answer({
        placeId: p.placeId,
        formattedAddress: `${p.street}, ${CITY.city}, ${CITY.state} ${CITY.zipCode}, USA`,
        street: p.street,
        city: CITY.city,
        state: CITY.state,
        postalCode: CITY.zipCode,
        country: "US",
        latitude: p.latitude,
        longitude: p.longitude,
      })
    );
  });
  await page.route("**/api/delivery/quote", (route) => {
    const at = (minutes: number) =>
      new Date(Date.now() + minutes * 60_000).toISOString();
    return route.fulfill(
      answer({
        quote: {
          id: "e2e-quote",
          fee: 799,
          currency: "USD",
          estimatedPickupTime: at(20),
          estimatedDropoffTime: at(45),
          duration: 45,
          quotedAt: at(0),
          prepTimeMinutes: 20,
          customerEtaMinutes: 45,
        },
        provider: "UBER",
      })
    );
  });
}

/** Where the restaurant is told to bring this order. */
async function deliveredTo(
  ownerToken: string,
  orderId: string
): Promise<{ street?: string; unit?: string | null }> {
  const res = await getOrderFullRaw(ownerToken, orderId);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(res.data.orderType).toBe("DELIVERY");
  const to = res.data.deliveryAddress as {
    street?: string;
    unit?: string | null;
  } | null;
  expect(to, "the order has a delivery address").toBeTruthy();
  return { street: to!.street, unit: to!.unit };
}

/**
 * A guest picks an address, then types another over it without picking: Pay is
 * blocked. Once the new one is picked, the order goes there.
 */
export async function typedOverAddress(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant,
  adminToken: string
): Promise<void> {
  await setCanAcceptDeliveriesAdminApi(adminToken, tenant.restaurantId);
  await answerAddressCalls(page);
  const payments = trackPayments(page, tenant.orders);
  await site.open(page);
  await site.fillGuest(page, newCustomer("address"));

  await allure.step("Pick an address: the order can be paid", async () => {
    await site.address.open(page);
    await site.address.box(page).fill("100 Old");
    await site.address.choice(page, OLD.street).click();
    await expect(page.getByText(DELIVERY_PRICED).first()).toBeVisible({
      timeout: 20_000,
    });
    await site.address.leave(page);
    await expect(site.proceedButton(page)).toBeEnabled({ timeout: 30_000 });
  });

  await allure.step("Type over it, pick nothing: Pay is blocked", async () => {
    await site.address.open(page);
    await site.address.box(page).fill("200 New");
    const says = page.getByText(PICK_FROM_LIST);
    const shown = await says
      .waitFor({ state: "visible", timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    requireRelease(site.gate, shown);
    await expect(says).toBeVisible();
    await site.address.leave(page);
    await expect(site.address.payBlocked(page)).toBeVisible({
      timeout: 15_000,
    });
    // Absent, or there and disabled.
    await expect(
      site.proceedButton(page).and(page.locator(":enabled"))
    ).toHaveCount(0);
  });

  await allure.step("Pick the new one: the order goes there", async () => {
    await site.address.open(page);
    await site.address.box(page).fill("200 New Town");
    await site.address.choice(page, NEW.street).click();
    await expect(page.getByText(DELIVERY_PRICED).first()).toBeVisible({
      timeout: 20_000,
    });
    await site.address.leave(page);
    await roomForPayments(1);
    await site.proceed(page);
    const { orderId } = await payments.latest();
    expect((await deliveredTo(tenant.ownerToken, orderId)).street).toBe(
      NEW.street
    );
  });
}

/**
 * Two apartments saved in one building, the first is the default: the one the
 * customer taps is on the order. `token` is their website session.
 */
export async function tappedApartment(
  page: Page,
  site: CheckoutSite,
  tenant: CheckoutTenant,
  adminToken: string,
  token: string
): Promise<void> {
  await setCanAcceptDeliveriesAdminApi(adminToken, tenant.restaurantId);
  const save = async (label: string, unit: string, isDefault: boolean) => {
    const res = await customerAddressesRaw(token, {
      restaurantId: tenant.restaurantId,
      method: "POST",
      body: { ...OLD, ...CITY, label, unit, isDefault },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(201);
  };
  await save("First apartment", "1A", true);
  await save("Second apartment", "2B", false);

  await answerAddressCalls(page);
  const payments = trackPayments(page, tenant.orders);
  await site.open(page, token);
  await site.address.open(page);
  // The default one is on the order, priced, before the other is tapped.
  await expect(page.getByText(DELIVERY_PRICED).first()).toBeVisible({
    timeout: 20_000,
  });
  await site.address.choice(page, "Second apartment").click();
  await site.address.leave(page);
  await site.proceed(page);
  const { orderId } = await payments.latest();
  requireRelease(
    site.gate,
    (await page.getByTestId("card-kept-notice").count()) > 0
  );
  expect(await deliveredTo(tenant.ownerToken, orderId)).toEqual({
    street: OLD.street,
    unit: "2B",
  });
}
