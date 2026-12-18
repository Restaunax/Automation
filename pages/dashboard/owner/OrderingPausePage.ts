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
 * The four choices come from the server (`pauseChoices`). While a delivery
 * app's orders come here, every main choice asks, so the owner sees "Also
 * pause Uber Eats orders for the same time" (Task 26; the box's label, line
 * and starting tick are the server's); with no such store only "Until I turn
 * it back on" asks. Resume never asks.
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
  /** A timed main choice's question (only while the box is offered). */
  const MAIN_TIMED_CONFIRM_TITLE = "Pause online orders?" as const;
  const UBER_CONFIRM_TITLE =
    "Pause Uber Eats orders until you turn them back on?" as const;
  const confirmDialog = (title: string): Locator =>
    page.getByRole("dialog", { name: title });
  const cancelIn = (dialog: Locator): Locator =>
    dialog.getByRole("button", { name: "Cancel", exact: true });
  /** The "Also pause Uber Eats orders for the same time" box in a question
   *  (`ordering/AlsoPauseCheckbox.tsx`), and the server's line under it. */
  const ALSO_PAUSE_LABEL = "Also pause Uber Eats orders for the same time";
  const alsoPauseBox = (dialog: Locator): Locator =>
    dialog.getByRole("checkbox", { name: ALSO_PAUSE_LABEL, exact: true });
  const alsoPauseHint = (dialog: Locator): Locator =>
    dialog.locator("#also-pause-marketplaces-hint");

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
    MAIN_TIMED_CONFIRM_TITLE,
    UBER_CONFIRM_TITLE,
    confirmDialog,
    cancelIn,
    ALSO_PAUSE_LABEL,
    alsoPauseBox,
    alsoPauseHint,
  };
};

export type OrderingPausePage = ReturnType<typeof createOrderingPausePage>;
