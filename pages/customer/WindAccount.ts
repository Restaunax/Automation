import { type Page, expect } from "@playwright/test";
import { TEMPLATE_WIND_URL } from "../../utils/testData";

/**
 * template-wind as ONE throwaway tenant, plus its account pages
 * (`/account`, `/account/orders/[orderId]`, RestauNax plan
 * 2026-12-05-one-customer-account, wind tasks C1–C3).
 *
 * Which restaurant or chain a wind deployment renders is decided at runtime by
 * its own `GET /api/config` ({mode, chainId, restaurantId}: env pin, else the
 * request's host). The `?restaurantId=` query override does not reach the
 * account pages (history is scoped from `/api/config`), so a spec that mints
 * its own tenant answers `/api/config` for its page instead. Everything else
 * (restaurant, menu, sign-in, history) is the real site against the real API.
 */
export type WindSite =
  | { restaurantId: string }
  | {
      chainId: string;
      /** The location picked in this tab (wind keeps it in localStorage). */
      locationId?: string;
    };

const WIND_ORIGIN = new URL(TEMPLATE_WIND_URL).origin;

export const windUrl = (path: string): string => `${WIND_ORIGIN}${path}`;

/**
 * Pin this page's wind to `site`, and optionally start it signed in with a
 * saved website token (what wind restores on load: `rewardToken` +
 * `rewardAuthenticated` in localStorage). The token and the picked location
 * are written once per tab, so a sign-out or reload is not undone.
 */
export async function pinWind(
  page: Page,
  site: WindSite,
  opts: { token?: string } = {}
): Promise<void> {
  const config =
    "chainId" in site
      ? { mode: "chain", chainId: site.chainId, restaurantId: "" }
      : { mode: "single", chainId: "", restaurantId: site.restaurantId };
  await page.route(`${WIND_ORIGIN}/api/config`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify(config),
    })
  );
  await page.addInitScript(
    ({ origin, token, chainKey, locationId }) => {
      if (window.location.origin !== origin) return;
      if (sessionStorage.getItem("__e2eWindSeeded")) return;
      sessionStorage.setItem("__e2eWindSeeded", "1");
      if (token) {
        localStorage.setItem("rewardToken", token);
        localStorage.setItem("rewardAuthenticated", "true");
      }
      if (chainKey && locationId) localStorage.setItem(chainKey, locationId);
    },
    {
      origin: WIND_ORIGIN,
      token: opts.token ?? null,
      chainKey:
        "chainId" in site ? `chainSelectedLocationId-${site.chainId}` : null,
      locationId: "chainId" in site ? (site.locationId ?? null) : null,
    }
  );
}

/**
 * Put one item in this tab's cart, once: unlike CustomerCheckoutPage.seedCart
 * it does not fill the cart again on a later load, so a test can reload, or
 * come back from a payment, and see the cart the site really kept. Call with
 * `pinWind`, before the first page load.
 */
export async function seedWindCartOnce(
  page: Page,
  restaurantId: string,
  item: { id: string; name: string; price: number }
): Promise<void> {
  await page.addInitScript(
    ({ origin, rid, it }) => {
      if (window.location.origin !== origin) return;
      if (sessionStorage.getItem("__e2eWindCartSeeded")) return;
      sessionStorage.setItem("__e2eWindCartSeeded", "1");
      sessionStorage.setItem(
        "cart",
        JSON.stringify({
          items: [
            {
              cartId: "auto-test-1",
              menuItemId: it.id,
              name: it.name,
              price: it.price,
              quantity: 1,
              selectedModifiers: [],
              modifiersPrice: 0,
            },
          ],
          deals: [],
          subtotal: it.price,
          tax: 0,
          total: it.price,
          deliveryFee: 0,
          tip: 0,
          coupon: null,
          restaurantId: rid,
        })
      );
    },
    { origin: WIND_ORIGIN, rid: restaurantId, it: item }
  );
}

/** The saved website token, or null when signed out. */
export const windToken = (page: Page): Promise<string | null> =>
  page.evaluate(() => localStorage.getItem("rewardToken"));

/** The "Sign In" modal (AuthModal) on any wind page. */
export const signInModal = (page: Page) => {
  const heading = () =>
    page.getByRole("heading", { name: "Sign In", exact: true });
  const phone = () => page.getByPlaceholder("(555) 123-4567");
  const code = () => page.getByPlaceholder("123456");
  const send = () =>
    page.getByRole("button", { name: "Send Verification Code" });
  const verify = () => page.getByRole("button", { name: "Verify Code" });
  return {
    heading,
    /** Phone -> send -> code -> verify. Does not wait for success. */
    async submit(phoneNumber: string, otp: string): Promise<void> {
      await phone().fill(phoneNumber);
      await send().click();
      await code().fill(otp);
      await verify().click();
    },
    /**
     * Signed in: the token is saved and the modal is gone. (Opened by
     * /account itself, the modal unmounts as soon as the account shows, so
     * its "Successfully signed in" step is not always seen.)
     */
    async expectSignedIn(): Promise<void> {
      await expect
        .poll(() => windToken(page), { timeout: 20_000 })
        .toBeTruthy();
      await expect(heading()).toBeHidden({ timeout: 10_000 });
    },
  };
};

/** The /account page's sections (data-testids from wind C3). */
export const accountPage = (page: Page) => ({
  title: () => page.getByRole("heading", { name: "Your account" }),
  orders: () => page.getByTestId("account-orders"),
  /** Each history row is a link to its order page. */
  orderRows: () =>
    page.getByTestId("account-orders").locator('a[href^="/account/orders/"]'),
  loadMore: () =>
    page
      .getByTestId("account-orders")
      .getByRole("button", { name: "Load more" }),
  reservations: () => page.getByTestId("account-reservations"),
  profile: () => page.getByTestId("account-profile"),
  addresses: () => page.getByTestId("account-addresses"),
  deleteSection: () => page.getByTestId("account-delete"),
  signOut: () => page.getByRole("button", { name: "Sign out" }),
  signInCard: () => page.getByText("Sign in to see your orders."),
});

/** The order page (/account/orders/[orderId]). */
export const accountOrderPage = (page: Page) => ({
  header: () => page.getByTestId("account-order-header"),
  orderAgainBox: () => page.getByTestId("order-again"),
  orderAgain: () =>
    page.getByRole("button", { name: "Order Again", exact: true }),
  review: () => page.getByTestId("order-again-review"),
  choose: () => page.getByTestId("order-again-choose"),
  nothing: () => page.getByTestId("order-again-nothing"),
  done: () => page.getByTestId("order-again-done"),
});

export interface WindCart {
  items: {
    menuItemId: string;
    name: string;
    price: number;
    quantity: number;
    dealItemId?: string;
  }[];
  deals: { dealId: string; quantity: number }[];
  coupon: { code?: string | null } | null;
  restaurantId?: string;
}

/** The cart as wind keeps it (sessionStorage "cart"). */
export const readWindCart = (page: Page): Promise<WindCart | null> =>
  page.evaluate(() => {
    const raw = sessionStorage.getItem("cart");
    return raw ? (JSON.parse(raw) as WindCart) : null;
  });
