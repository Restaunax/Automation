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
 *      `marketplace.decision.*`), the sheet's "Uber Eats code" chip and the
 *      question before Ready (`OrderDetailsDialog.tsx`, `marketplace.code`,
 *      `readyConfirm.*`).
 *
 *   4. RestauNax running the Uber Eats menu (feat/marketplace-menu-stage):
 *      the matching panel in the card's settings ("Match your Uber Eats
 *      menu", `MenuMatchingPanel.tsx`), the "Manage my Uber Eats menu from
 *      RestauNax" steps and review (`ManageMenuDialog.tsx`,
 *      data-testid manage-menu-dialog), and the managed card's status line
 *      and Send now (`ManagedMenuSection.tsx`). Strings in
 *      locales/en/restaurant.json `settings.marketplaces.{matching,takeover,
 *      managed}.*`.
 *
 * Roles and accessible names first (the takeover dialog is the one place with
 * a data-testid). The order list and the sheet's own controls (status chip,
 * "Mark as …", Customer Info tab) are reused from OwnerOrdersPage, not copied.
 */
export const createMarketplacesPage = (page: Page) => {
  // ── Store Settings → Connections ─────────────────────────────────────────
  // `settingsTab=connections` opens the group on its first section, Delivery
  // apps (storeSettingsNav.ts; "Marketplaces" until the Uber Eats
  // orders-only launch, settings.marketplaces.heading).
  const HEADING = "Delivery apps" as const;
  const heading = (): Locator =>
    page.getByRole("heading", { name: HEADING, exact: true });
  const gotoConnections = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=Store%20Settings&settingsTab=connections`,
      { waitUntil: "domcontentloaded" }
    );
    await heading().waitFor({ state: "visible", timeout: 20_000 });
  };

  // The card is a MUI Card whose title is an h6 "Uber Eats".
  const uberCard = (): Locator =>
    page.locator(".MuiCard-root").filter({
      has: page.getByRole("heading", { name: "Uber Eats", exact: true }),
    });

  // The status chip beside the title: "Not connected" with no connection at
  // all (never "Coming soon": owners are not told about a rollout), otherwise
  // where the orders go: "Orders come to RestauNax", "Orders go to the Uber
  // tablet", "Something is wrong: contact us", "Disconnected"
  // (settings.marketplaces.status.*).
  const uberCardChip = (label: string): Locator =>
    uberCard().locator(".MuiChip-label").filter({ hasText: label });

  const connectButton = (): Locator =>
    uberCard().getByRole("button", { name: "Connect", exact: true });
  const reconnectButton = (): Locator =>
    uberCard().getByRole("button", { name: "Reconnect", exact: true });
  const disconnectButton = (): Locator =>
    uberCard().getByRole("button", { name: "Disconnect", exact: true });

  // Where Uber Eats orders ring (MarketplacesTab handleOrdersPlace; it was
  // the card's "Pause" / "Resume"): hand them to the Uber tablet, which asks
  // first, or take them back. Owner-level. The card's actions are a column,
  // each with a line under it saying what it does (RestauNax 9967a1ae1); the
  // hand-over's line names the real pause.
  const HAND_OVER = "Take Uber Eats orders on the Uber tablet instead" as const;
  const TAKE_BACK = "Take Uber Eats orders on RestauNax again" as const;
  const handOverButton = (): Locator =>
    uberCard().getByRole("button", { name: HAND_OVER, exact: true });
  const takeBackButton = (): Locator =>
    uberCard().getByRole("button", { name: TAKE_BACK, exact: true });
  const HINTS = {
    handOver:
      "New Uber Eats orders ring on your Uber tablet instead of your POS. To stop taking Uber Eats orders for a while, use Pause Uber Eats orders instead.",
    takeBack:
      "New Uber Eats orders come to your POS again instead of the Uber tablet.",
    connect:
      "Sign in with the login you use for Uber Eats Manager for this restaurant.",
    reconnect:
      "Sign in to Uber again. You only need it if Uber asks you to, for example before taking orders back from the Uber tablet.",
    disconnect:
      "Removes the link to your Uber Eats store. New orders ring only on your Uber tablet until you press Connect again.",
    disconnectOnTablet:
      "Removes the link to your Uber Eats store. Orders keep ringing on your Uber tablet, and taking them here again means pressing Connect again.",
  } as const;
  /** A button's line under it, by its exact words (HINTS). */
  const hint = (text: string): Locator =>
    uberCard().getByText(text, { exact: true });
  const handOverHint = (): Locator => hint(HINTS.handOver);
  const takeBackHint = (): Locator => hint(HINTS.takeBack);
  /** The hand-over question (the app's confirm dialog, named by its title). */
  const handOverDialog = (): Locator =>
    page.getByRole("dialog", {
      name: "Take Uber Eats orders on the Uber tablet instead?",
    });

  // The support details, behind a disclosure at the foot of the card: the
  // last order or update Uber sent and the Uber Eats store number (it was
  // "Last webhook" / "Store ID" on the card itself).
  const detailsButton = (): Locator =>
    uberCard().getByRole("button", { name: /^(Details|Hide details)$/ });

  // The Uber Eats pause on the card, the same row as on Store status
  // (MarketplacePauseRow).
  const uberPauseRow = (): Locator =>
    uberCard().getByTestId("marketplace-pause-row-UBER_EATS");

  // Where Uber Eats cannot be connected here, the card asks the owner to ask
  // us, with a mailto "Email support" (AskUsNotice in MarketplacesTab.tsx).
  const ASK_US =
    "Want Uber Eats orders on your POS? Ask us to set it up." as const;
  const askUsNotice = (): Locator =>
    uberCard().getByText(ASK_US, { exact: true });
  const emailSupportLink = (): Locator =>
    uberCard().getByRole("link", { name: "Email support", exact: true });

  // Owner-level buttons (connect, reconnect, disconnect, hand the menu over,
  // stop managing) are greyed out for anyone the server says is not
  // owner-level (`canConnect: false`), with this reason under them.
  const OWNER_ONLY = "Only the owner or a co-owner can do this." as const;
  const ownerOnlyReason = (): Locator =>
    uberCard().getByText(OWNER_ONLY, { exact: true });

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

  // "Dish not matched" (locales/en/orders.json marketplace.needsMatching; it
  // was "Needs pairing") sits beside the source badge in the same Source
  // column (Orders.tsx), so it is as inside the rendered columns as the badge
  // is.
  const dishNotMatchedChip = (): Locator =>
    uberEatsRow()
      .first()
      .locator(".MuiChip-label", { hasText: /^Dish not matched$/ });

  // In the sheet (OrderDetailsDialog.tsx): a warning Alert with the help text
  // (marketplace.needsMatchingHelp) and a "Match dishes" action button (it
  // was "Pair items").
  const matchingNotice = (): Locator =>
    page
      .getByRole("alert")
      .filter({ hasText: "aren't matched to your menu yet" });
  const matchDishesButton = (): Locator =>
    matchingNotice().getByRole("button", { name: "Match dishes", exact: true });

  // The sheet's header chip with the code the courier and the customer read
  // out ("Uber Eats code E2E-1A2B3", marketplace.code), Uber Eats only.
  const uberCodeChip = (): Locator =>
    page
      .getByRole("dialog")
      .locator(".MuiChip-label", { hasText: /^Uber Eats code / });

  // The question before an Uber Eats order is marked Ready (readyConfirm.*):
  // a dialog of its own over the sheet. Asked unless Uber said cancelling is
  // no longer possible anyway; the fake marketplace says nothing, so it asks.
  const readyDialog = (): Locator =>
    page
      .getByRole("dialog")
      .filter({ hasText: "Mark this Uber Eats order ready?" });
  const readyYesButton = (): Locator =>
    readyDialog().getByRole("button", { name: "Yes, it's ready", exact: true });
  const readyNotYetButton = (): Locator =>
    readyDialog().getByRole("button", { name: "Not yet", exact: true });

  // ── The decision bar (inside the order's detail sheet) ───────────────────
  const prepGroup = (): Locator =>
    page.getByRole("radiogroup", { name: "Ready in" });
  const prepChip = (minutes: number): Locator =>
    prepGroup().getByRole("radio", { name: `${minutes} min`, exact: true });
  const acceptButton = (): Locator =>
    page.getByRole("button", { name: "Accept", exact: true });
  const refuseButton = (): Locator =>
    page.getByRole("button", { name: "Refuse", exact: true });
  // Refuse opens a window of its own: one full-width button per reason, and
  // tapping a reason sends it (except Closed, which asks, and Other, which
  // takes a note).
  const refuseDialog = (): Locator =>
    page.getByRole("dialog", { name: "Why are you refusing this order?" });
  const refuseReason = (label: string): Locator =>
    refuseDialog().getByRole("button", { name: label, exact: true });
  const refuseOrderButton = (): Locator =>
    refuseDialog().getByRole("button", { name: "Refuse order", exact: true });
  const backButton = (): Locator =>
    page.getByRole("button", { name: "Back", exact: true });

  const assertHasUberEatsRowBadge = () =>
    expect(uberEatsRow().first()).toBeVisible({ timeout: 30_000 });

  // ── The Uber Eats menu: matching ─────────────────────────────────────────
  // The card's settings open as a region below the cards. The trigger is an
  // icon button whose name flips ("Uber Eats settings" / "Hide Uber Eats
  // settings"); the region keeps the first name.
  const uberSettings = (): Locator =>
    page.getByRole("region", { name: "Uber Eats settings", exact: true });
  const openUberSettings = async () => {
    if (await uberSettings().isVisible()) return;
    await page
      .getByRole("button", { name: "Uber Eats settings", exact: true })
      .click();
    await expect(uberSettings()).toBeVisible({ timeout: 10_000 });
  };

  /** Connections, with the Uber Eats settings open on the matching list. */
  const openMatching = async (restaurantId: string) => {
    await gotoConnections(restaurantId);
    await expect(uberCard()).toHaveCount(1);
    await openUberSettings();
    await expect(
      uberSettings().getByRole("heading", {
        name: "Match your Uber Eats menu",
        exact: true,
      })
    ).toBeVisible({ timeout: 20_000 });
  };

  // "We found N items on your Uber Eats menu. …" (or one of its other
  // forms): the line right under the panel's title.
  const matchingHeadline = (): Locator =>
    uberSettings().getByText(
      /^(We found \d+ items? on your Uber Eats menu\.|We have not read your Uber Eats menu yet\.|Uber Eats did not let us read)/
    );
  const matchingNotSent = (): Locator =>
    uberSettings().getByText("Nothing here is sent to Uber Eats.", {
      exact: true,
    });
  /** "Check my Uber Eats menu" (never read) or "… again". */
  const checkMenuButton = (): Locator =>
    uberSettings().getByRole("button", {
      name: /^Check my Uber Eats menu( again)?$/,
    });
  /** The filter button "To check (N)". */
  const toCheckFilter = (): Locator =>
    uberSettings().getByRole("button", { name: /^To check \(\d+\)$/ });
  const toCheckCount = async (): Promise<number> =>
    Number(/\((\d+)\)/.exec((await toCheckFilter().textContent()) ?? "")?.[1]);

  /** One row of the list: their name, its state chip, our picker, buttons. */
  const matchRow = (theirName: string): Locator =>
    uberSettings()
      .locator(".MuiPaper-root")
      .filter({
        has: page.locator(".MuiTypography-subtitle2", {
          hasText: new RegExp(`^${theirName}$`),
        }),
      })
      .filter({ has: page.getByRole("button", { name: "Confirm" }) });

  /**
   * Confirm the dish the matcher suggested, and wait until the list read after
   * the save no longer asks about it (under "To check" the row then leaves
   * the list; under "All" it reads "Matches").
   */
  const confirmSuggestion = async (theirName: string) => {
    const row = matchRow(theirName);
    await expect(
      row.getByText("Check this match", { exact: true })
    ).toBeVisible();
    await row.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(
      row.getByText("Check this match", { exact: true })
    ).toHaveCount(0, { timeout: 20_000 });
    await expect(
      uberSettings().getByText(/^(Saving…|Waiting to save)$/)
    ).toHaveCount(0, { timeout: 20_000 });
  };

  // ── The Uber Eats menu: "Manage my Uber Eats menu from RestauNax" ─────────
  const manageMenuButton = (): Locator =>
    uberCard().getByRole("button", {
      name: "Manage my Uber Eats menu from RestauNax",
      exact: true,
    });
  const manageDialog = (): Locator => page.getByTestId("manage-menu-dialog");
  const openManageMenu = async () => {
    await expect(manageMenuButton()).toBeEnabled({ timeout: 20_000 });
    await manageMenuButton().click();
    await expect(manageDialog()).toBeVisible({ timeout: 10_000 });
  };
  const dialogButton = (name: string): Locator =>
    manageDialog().getByRole("button", { name, exact: true });
  /** Steps 1 and 2 with their defaults, to the review. */
  const goToReview = async () => {
    const dialog = manageDialog();
    await expect(dialog.getByText(/^Step 1 of 3: What changes$/)).toBeVisible();
    await dialogButton("Next").click();
    // Next on step 1 reads their menu: give it a moment.
    await expect(
      dialog.getByText(/^Step 2 of 3: Prices on Uber Eats$/)
    ).toBeVisible({ timeout: 60_000 });
    await dialogButton("Next").click();
    await expect(dialog.getByText(/^Step 3 of 3: Review$/)).toBeVisible({
      timeout: 30_000,
    });
  };
  /** A row of the review, by its headline ("3 items will be added to …"). */
  const reviewRow = (headline: string | RegExp): Locator =>
    manageDialog().getByText(headline);
  const sendMenuButton = (): Locator =>
    dialogButton("Replace my Uber Eats menu with this one");
  const sendMenu = async () => {
    await expect(sendMenuButton()).toBeEnabled({ timeout: 20_000 });
    await sendMenuButton().click();
  };

  // ── The Uber Eats menu: the managed card ─────────────────────────────────
  /**
   * "Uber Eats menu up to date · sent 2:14 PM", "Changes waiting · …". The
   * card has a second status (the store's own, StorefrontStatusStrip); the
   * menu's is the live one (MenuSyncStatusLine, aria-live polite).
   */
  const syncStatus = (): Locator =>
    uberCard().locator('[role="status"][aria-live="polite"]');
  const sendNowButton = (): Locator =>
    uberCard().getByRole("button", { name: "Send now", exact: true });
  const stopManagingButton = (): Locator =>
    uberCard().getByRole("button", {
      name: "Stop managing from RestauNax",
      exact: true,
    });

  return {
    HEADING,
    heading,
    gotoConnections,
    uberCard,
    uberCardChip,
    connectButton,
    reconnectButton,
    disconnectButton,
    HAND_OVER,
    TAKE_BACK,
    handOverButton,
    takeBackButton,
    HINTS,
    hint,
    handOverHint,
    takeBackHint,
    handOverDialog,
    detailsButton,
    uberPauseRow,
    ASK_US,
    askUsNotice,
    emailSupportLink,
    OWNER_ONLY,
    ownerOnlyReason,
    gotoPublish,
    checklistRow,
    CHECKLIST_TITLE,
    gotoOrders,
    uberEatsRow,
    openUberEatsOrder,
    dishNotMatchedChip,
    matchingNotice,
    matchDishesButton,
    uberCodeChip,
    readyDialog,
    readyYesButton,
    readyNotYetButton,
    assertHasUberEatsRowBadge,
    prepGroup,
    prepChip,
    acceptButton,
    refuseButton,
    refuseDialog,
    refuseReason,
    refuseOrderButton,
    backButton,
    uberSettings,
    openUberSettings,
    openMatching,
    matchingHeadline,
    matchingNotSent,
    checkMenuButton,
    toCheckFilter,
    toCheckCount,
    matchRow,
    confirmSuggestion,
    manageMenuButton,
    manageDialog,
    openManageMenu,
    dialogButton,
    goToReview,
    reviewRow,
    sendMenuButton,
    sendMenu,
    syncStatus,
    sendNowButton,
    stopManagingButton,
  };
};

export type MarketplacesPage = ReturnType<typeof createMarketplacesPage>;
