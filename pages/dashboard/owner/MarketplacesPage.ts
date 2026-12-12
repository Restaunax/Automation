import { type Locator, type Page, expect } from "@playwright/test";

/**
 * MarketplacesPage — where a restaurant's marketplace (Uber Eats) orders show
 * up in the owner portal, as one page object for the three places:
 *
 *   1. Store Settings → Connections → the Uber Eats card
 *      (`MarketplacesTab.tsx`, strings in locales/en/restaurant.json
 *      `settings.marketplaces.*`).
 *   2. The publish checklist's optional "Receive marketplace orders" row
 *      (`Publish.tsx`, locales/en/common.json `publish.checklist.
 *      marketplaceOrders.*`).
 *   3. The Accept / Refuse bar at the foot of an Uber Eats order's detail
 *      sheet (`MarketplaceDecisionBar.tsx`, locales/en/orders.json
 *      `marketplace.decision.*`).
 *
 * Roles and accessible names only: none of these screens has a data-testid.
 * The order list and the sheet's own controls (status chip, "Mark as …",
 * Customer Info tab) are reused from OwnerOrdersPage, not copied.
 */
export const createMarketplacesPage = (page: Page) => {
  // ── Store Settings → Connections ─────────────────────────────────────────
  // `settingsTab=connections` opens the group on its first section,
  // Marketplaces (storeSettingsNav.ts).
  const gotoConnections = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=Store%20Settings&settingsTab=connections`,
      { waitUntil: "domcontentloaded" }
    );
    await page
      .getByRole("heading", { name: "Marketplaces", exact: true })
      .waitFor({ state: "visible", timeout: 20_000 });
  };

  // The card is a MUI Card whose title is an h6 "Uber Eats".
  const uberCard = (): Locator =>
    page.locator(".MuiCard-root").filter({
      has: page.getByRole("heading", { name: "Uber Eats", exact: true }),
    });

  // The status chip beside the title: "Coming soon" while connecting is not
  // open for this restaurant, otherwise Live / Paused / Error / Disconnected.
  const uberCardChip = (label: string): Locator =>
    uberCard().locator(".MuiChip-label").filter({ hasText: label });

  const connectButton = (): Locator =>
    uberCard().getByRole("button", { name: "Connect", exact: true });

  // ── Publish checklist ────────────────────────────────────────────────────
  const gotoPublish = async (restaurantId: string) => {
    await page.goto(`/restaurant/restaurantId/${restaurantId}/publish`, {
      waitUntil: "domcontentloaded",
    });
    await page
      .getByRole("heading", { name: "Publication Checklist", exact: true })
      .waitFor({ state: "visible", timeout: 20_000 });
  };

  const CHECKLIST_TITLE = "Receive marketplace orders";
  // Same ancestor depth OwnerPublishPage documents: title Stack → text Box →
  // row Stack, i.e. the 3rd `div` ancestor of the title text.
  const checklistRow = (): Locator =>
    page
      .getByText(CHECKLIST_TITLE, { exact: true })
      .locator("xpath=ancestor::div[3]");

  // ── Orders list ──────────────────────────────────────────────────────────
  const gotoOrders = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=Orders`,
      { waitUntil: "domcontentloaded" }
    );
  };

  // The one row in a throwaway restaurant that came from Uber Eats.
  const uberEatsRow = (): Locator =>
    page.getByRole("row").filter({
      has: page.locator(".MuiChip-label", { hasText: /^Uber Eats$/ }),
    });

  // Click the row itself (the grid's onRowClick opens the sheet), on a cell
  // that is always rendered. The "View Details" icon sits in the last column,
  // which the grid does not render at a 1280px viewport. The Source column
  // (where the badge is) is the 5th, well inside the viewport.
  const openUberEatsOrder = async () => {
    await uberEatsRow()
      .first()
      .locator(".MuiChip-label", { hasText: /^Uber Eats$/ })
      .click({ timeout: 25_000 });
  };

  // "Needs pairing" (locales/en/orders.json marketplace.needsMatching) sits
  // beside the source badge in the same Source column (Orders.tsx), so it is
  // as inside the rendered columns as the badge is.
  const needsPairingChip = (): Locator =>
    uberEatsRow()
      .first()
      .locator(".MuiChip-label", { hasText: /^Needs pairing$/ });

  // In the sheet (OrderDetailsDialog.tsx): a warning Alert with the help text
  // (marketplace.needsMatchingHelp) and a "Pair items" action button.
  const pairingNotice = (): Locator =>
    page
      .getByRole("alert")
      .filter({ hasText: "not paired with your menu yet" });
  const pairItemsButton = (): Locator =>
    pairingNotice().getByRole("button", { name: "Pair items", exact: true });

  // ── The decision bar (inside the order's detail sheet) ───────────────────
  const prepGroup = (): Locator =>
    page.getByRole("radiogroup", { name: "Ready in" });
  const prepChip = (minutes: number): Locator =>
    prepGroup().getByRole("radio", { name: `${minutes} min`, exact: true });
  const acceptButton = (): Locator =>
    page.getByRole("button", { name: "Accept", exact: true });
  const refuseButton = (): Locator =>
    page.getByRole("button", { name: "Refuse", exact: true });
  const refuseReasonGroup = (): Locator =>
    page.getByRole("radiogroup", {
      name: "Why are you refusing this order?",
    });
  const refuseReason = (label: string): Locator =>
    refuseReasonGroup().getByRole("radio", { name: label, exact: true });
  const refuseOrderButton = (): Locator =>
    page.getByRole("button", { name: "Refuse order", exact: true });
  const backButton = (): Locator =>
    page.getByRole("button", { name: "Back", exact: true });

  const assertHasUberEatsRowBadge = () =>
    expect(uberEatsRow().first()).toBeVisible({ timeout: 30_000 });

  return {
    gotoConnections,
    uberCard,
    uberCardChip,
    connectButton,
    gotoPublish,
    checklistRow,
    CHECKLIST_TITLE,
    gotoOrders,
    uberEatsRow,
    openUberEatsOrder,
    needsPairingChip,
    pairingNotice,
    pairItemsButton,
    assertHasUberEatsRowBadge,
    prepGroup,
    prepChip,
    acceptButton,
    refuseButton,
    refuseReasonGroup,
    refuseReason,
    refuseOrderButton,
    backButton,
  };
};

export type MarketplacesPage = ReturnType<typeof createMarketplacesPage>;
