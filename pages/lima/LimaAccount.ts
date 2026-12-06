import { type Page, expect } from "@playwright/test";
import { LIMA_ORDERING_URL } from "../../utils/testData";

/**
 * template-lima's account pages (`/account`, `/account/orders/:orderId`,
 * RestauNax plan 2026-12-05-one-customer-account, lima tasks D1–D3) on the
 * shared ordering host, where the first path segment is the tenant's slug and
 * the router's basename (`<host>/<slug>/account`, 03-routing-basename).
 *
 * A lima session lives in the tenant's namespace (utils/tenantStorage):
 * `rx:r_<restaurantId>:auth_token` and `…:auth_user` in localStorage; the cart
 * is `rx:r_<restaurantId>:cart` in sessionStorage. On load lima re-verifies a
 * saved token with the backend and replaces the saved customer with the answer,
 * so a seeded session needs only the token (the customer starts as `{}`).
 */
const LIMA_ORIGIN = new URL(LIMA_ORDERING_URL).origin;

/** `<ordering host>/<slug><path>`, path starting with "/". */
export const limaUrl = (slug: string, path: string): string =>
  `${LIMA_ORIGIN}/${slug}${path}`;

const key = (restaurantId: string, name: string): string =>
  `rx:r_${restaurantId}:${name}`;

/**
 * Start this tab signed in at `restaurantId` with a saved website token, the
 * way lima stores one. Written once per tab, so a sign-out or reload in the
 * test is not undone. `user` is the saved customer blob (default `{}`; lima
 * replaces it with the verify answer on load, so most cases need nothing
 * more); pass a real blob to exercise lima's restore of an older shape.
 */
export async function seedLimaSession(
  page: Page,
  restaurantId: string,
  token: string,
  user: unknown = {}
): Promise<void> {
  await page.addInitScript(
    ({ origin, tokenKey, userKey, value, userJson }) => {
      if (window.location.origin !== origin) return;
      if (sessionStorage.getItem("__e2eLimaSeeded")) return;
      sessionStorage.setItem("__e2eLimaSeeded", "1");
      localStorage.setItem(tokenKey, value);
      localStorage.setItem(userKey, userJson);
    },
    {
      origin: LIMA_ORIGIN,
      tokenKey: key(restaurantId, "auth_token"),
      userKey: key(restaurantId, "auth_user"),
      value: token,
      userJson: JSON.stringify(user),
    }
  );
}

/**
 * Save a session for another tenant from a page already on the lima origin
 * (seedLimaSession writes once per tab, so a second tenant needs this).
 */
export const saveLimaSession = (
  page: Page,
  restaurantId: string,
  token: string
): Promise<void> =>
  page.evaluate(
    ({ tokenKey, userKey, value }) => {
      localStorage.setItem(tokenKey, value);
      localStorage.setItem(userKey, "{}");
    },
    {
      tokenKey: key(restaurantId, "auth_token"),
      userKey: key(restaurantId, "auth_user"),
      value: token,
    }
  );

/** The saved website token at `restaurantId`, or null when signed out. */
export const limaToken = (
  page: Page,
  restaurantId: string
): Promise<string | null> =>
  page.evaluate(
    (k) => localStorage.getItem(k),
    key(restaurantId, "auth_token")
  );

export interface LimaCart {
  items: {
    menuItemId: string;
    menuItemName: string;
    price: number;
    quantity: number;
    dealEntryId?: string;
  }[];
  deals: { dealId: string; dealName: string; quantity: number }[];
  coupon: { code?: string | null } | null;
}

/** The cart as lima keeps it (tenant-scoped sessionStorage). */
export const readLimaCart = (
  page: Page,
  restaurantId: string
): Promise<LimaCart | null> =>
  page.evaluate(
    (k) => {
      const raw = sessionStorage.getItem(k);
      return raw ? (JSON.parse(raw) as LimaCart) : null;
    },
    key(restaurantId, "cart")
  );

/** À-la-carte lines only (a combo's slot lines carry a dealEntryId). */
export const looseItems = (cart: LimaCart | null): LimaCart["items"] =>
  (cart?.items ?? []).filter((i) => !i.dealEntryId);

/**
 * Lima's own sign-in dialog (Cart/OTPDialog: "Sign In"; phone, Continue,
 * Send Code, the 6-digit code, Verify), opened by /account or the nav.
 */
export const limaSignInDialog = (page: Page) => {
  const dialog = () => page.getByRole("dialog", { name: "Sign In" });
  return {
    dialog,
    /** Phone step → send step → code step → Verify. Does not wait for success. */
    async submit(phone: string, otp: string): Promise<void> {
      const d = dialog();
      const phoneField = d.getByLabel("Phone Number");
      // The nav's "Go" opens the dialog on the send step with the phone in.
      if (await phoneField.isVisible()) {
        await phoneField.fill(phone);
        await d.getByRole("button", { name: "Continue" }).click();
      }
      await d.getByRole("button", { name: "Send Code" }).click();
      await d.getByPlaceholder("000000").fill(otp);
      await d.getByRole("button", { name: "Verify" }).click();
    },
  };
};

/** The /account page's sections (data-testids from lima D3). */
export const limaAccountPage = (page: Page) => ({
  title: () => page.getByRole("heading", { name: "Your account", level: 1 }),
  orders: () => page.getByTestId("account-orders"),
  /** Each history row is a router link to its order page. */
  orderRows: () =>
    page.getByTestId("account-orders").locator('a[href*="/account/orders/"]'),
  loadMore: () =>
    page
      .getByTestId("account-orders")
      .getByRole("button", { name: "Load more" }),
  reservations: () => page.getByTestId("account-reservations"),
  profile: () => page.getByTestId("account-profile"),
  addresses: () => page.getByTestId("account-addresses"),
  deleteSection: () => page.getByTestId("account-delete"),
  signOut: () => page.getByRole("button", { name: "Sign out" }),
  /** Signed out: the inline card under the closable dialog. */
  signInCard: () => page.getByTestId("account-sign-in-card"),
});

/** The order page (/account/orders/:orderId). */
export const limaOrderPage = (page: Page) => ({
  header: () => page.getByTestId("account-order-header"),
  items: () => page.getByTestId("account-order-items"),
  summary: () => page.getByTestId("account-order-summary"),
  orderAgainBox: () => page.getByTestId("order-again"),
  orderAgain: () =>
    page.getByRole("button", { name: "Order Again", exact: true }),
  elsewhere: () => page.getByTestId("order-again-elsewhere"),
  review: () => page.getByTestId("order-again-review"),
  choose: () => page.getByTestId("order-again-choose"),
  nothing: () => page.getByTestId("order-again-nothing"),
  done: () => page.getByTestId("order-again-done"),
});

/** The signed-in avatar menu in the nav ("Account menu"). */
export const openLimaAccountMenu = async (page: Page) => {
  await page.getByRole("button", { name: "Account menu" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
};
