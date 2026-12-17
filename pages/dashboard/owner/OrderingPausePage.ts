import { type Locator, type Page, expect } from "@playwright/test";

/**
 * OrderingPausePage — the "are we taking orders" card and its delivery-app
 * rows (RestauNax feat/marketplace-menu-stage, the Uber Eats orders-only
 * launch). The same card is on Today, Store status and Store Settings →
 * Ordering & hours → Taking orders (`ordering/OrderingStatusCard.tsx`); each
 * delivery-app store has its own pause row under it, also shown on the Uber
 * Eats card (`ordering/MarketplacePauseRow.tsx`). Strings in
 * locales/en/restaurant.json `storeStatus.*` and `orderSettings.availability.*`;
 * the headlines, details, choice labels and notes are the server's.
 *
 * The four choices come from the server (`pauseChoices`); only "Until I turn
 * it back on" asks first, and Resume never asks.
 */
export const createOrderingPausePage = (page: Page) => {
  const gotoStoreStatus = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=store-status`,
      { waitUntil: "domcontentloaded" }
    );
    await expect(card()).toBeVisible({ timeout: 25_000 });
  };

  // ── The main pause ───────────────────────────────────────────────────────
  const card = (): Locator => page.getByTestId("ordering-status-card");
  const pauseButton = (): Locator =>
    card().getByRole("button", { name: "Pause online orders", exact: true });
  /** "Resume now" (or "Open now" after a day close). Never asks. */
  const resumeButton = (): Locator => card().getByTestId("ordering-resume");

  // ── The open choice menu (main or a delivery app's) ──────────────────────
  const menu = (): Locator => page.getByRole("menu");
  const choice = (label: string | RegExp): Locator =>
    menu().getByRole("menuitem", {
      name: label,
      ...(typeof label === "string" ? { exact: true } : {}),
    });
  /** The four labels in the order shown. */
  const choiceLabels = async (): Promise<string[]> =>
    (await menu().getByRole("menuitem").allTextContents()).map((t) =>
      t.replace(/\s+/g, " ").trim()
    );

  // ── A delivery app's own pause row ───────────────────────────────────────
  const uberRow = (): Locator =>
    card().getByTestId("marketplace-pause-row-UBER_EATS");
  const uberPauseButton = (): Locator =>
    uberRow().getByTestId("marketplace-pause-UBER_EATS");
  const uberResumeButton = (): Locator =>
    uberRow().getByTestId("marketplace-resume-UBER_EATS");

  // ── The confirm dialogs (the app's ConfirmProvider, named by title) ──────
  const MAIN_CONFIRM_TITLE =
    "Stop taking new online orders until you turn them back on?" as const;
  const UBER_CONFIRM_TITLE =
    "Pause Uber Eats orders until you turn them back on?" as const;
  const confirmDialog = (title: string): Locator =>
    page.getByRole("dialog", { name: title });
  const cancelIn = (dialog: Locator): Locator =>
    dialog.getByRole("button", { name: "Cancel", exact: true });

  return {
    gotoStoreStatus,
    card,
    pauseButton,
    resumeButton,
    menu,
    choice,
    choiceLabels,
    uberRow,
    uberPauseButton,
    uberResumeButton,
    MAIN_CONFIRM_TITLE,
    UBER_CONFIRM_TITLE,
    confirmDialog,
    cancelIn,
  };
};

export type OrderingPausePage = ReturnType<typeof createOrderingPausePage>;
