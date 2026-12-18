import { type Locator, type Page, expect } from "@playwright/test";

/**
 * OwnerDailyReportPage — the owner "Daily Report" tab (Store Operations →
 * "Daily Report", PortalShell id "store-daily-close" → ?tab=store-daily-close,
 * rendering DailyCloseTab). The default view is the CURRENT business day's live
 * report: an "At a Glance" comparison-KPI block (Net Sales / Orders / Avg Order
 * Value / Customers) plus a "Sales" section, aggregated from the day's orders.
 *
 * Store Operations is a SidebarFlyoutSection — on desktop the sub-items live in
 * a flyout that opens when its header is clicked; then the "Daily Report" row is
 * clickable. Selectors use roles/visible text (no test-ids), consistent with the
 * other owner POMs.
 */
export const createOwnerDailyReportPage = (page: Page) => {
  const drawer = () => page.locator(".MuiDrawer-paper").first();

  const navigateToDailyReportTab = async () => {
    // Open the Store Operations flyout (desktop: click the header opens it).
    await drawer().getByRole("button", { name: "Store Operations" }).click();
    // Click the "Daily Report" row that appears in the flyout.
    await page
      .getByRole("button", { name: "Daily Report", exact: true })
      .click();
    await page.waitForURL(/tab=store-daily-close/, { timeout: 10_000 });
    await comparisonsSection().waitFor({ state: "visible", timeout: 20_000 });
  };

  // "At a Glance" — the comparison-KPI block; a unique, stable signal that the
  // live current-day report finished loading.
  const comparisonsSection = () =>
    page.getByText("At a Glance", { exact: true });

  // The comparison tiles show the current day's headline figures.
  const netSalesTile = () => page.getByText("Net Sales", { exact: true });
  const ordersTile = () => page.getByText("Orders", { exact: true }).first();

  const assertReportLoaded = async () => {
    await expect(comparisonsSection()).toBeVisible({ timeout: 20_000 });
    await expect(netSalesTile()).toBeVisible({ timeout: 10_000 });
    await expect(ordersTile()).toBeVisible({ timeout: 10_000 });
  };

  /** Straight to the Daily Report (?tab=store-daily-close). */
  const gotoDailyReport = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=store-daily-close`,
      { waitUntil: "domcontentloaded" }
    );
    await expect(
      page.getByRole("heading", { name: "Daily Report", level: 1 })
    ).toBeVisible({ timeout: 25_000 });
  };

  // ── The Close Day wizard (CloseDayWizardDialog.tsx) ──────────────────────
  /** "Close Day" opens the wizard; the dialog is named by its title. */
  const openCloseDayWizard = async (): Promise<Locator> => {
    await page.getByRole("button", { name: "Close Day" }).click();
    const dialog = page.getByRole("dialog", { name: "Close Day" });
    await expect(dialog.getByText(/^Business day: /)).toBeVisible({
      timeout: 20_000,
    });
    return dialog;
  };
  /** The last step's "Stop orders on … until the next opening?" switch. */
  const CLOSE_DAY_PAUSE_LABEL =
    "Stop orders on your website, app, phone, registers and kiosks until the next opening?" as const;
  /** Its input (the data-testid lands on MUI's root span; this Switch's
   *  input carries no `switch` role, so it reads as a checkbox). */
  const closeDayPauseSwitch = (dialog: Locator): Locator =>
    dialog.getByTestId("close-day-pause-ordering").locator("input");
  /** The "Also pause Uber Eats orders for the same time" box under it (the
   *  server's label and line), and that line. */
  const closeDayAlsoPauseBox = (dialog: Locator): Locator =>
    dialog.getByRole("checkbox", {
      name: "Also pause Uber Eats orders for the same time",
      exact: true,
    });
  const closeDayAlsoPauseHint = (dialog: Locator): Locator =>
    dialog.locator("#close-day-also-pause-marketplaces-hint");

  const assertNoLoadError = () =>
    expect(page.getByText("Failed to load", { exact: false })).toHaveCount(0);

  return {
    navigateToDailyReportTab,
    gotoDailyReport,
    openCloseDayWizard,
    CLOSE_DAY_PAUSE_LABEL,
    closeDayPauseSwitch,
    closeDayAlsoPauseBox,
    closeDayAlsoPauseHint,
    comparisonsSection,
    netSalesTile,
    ordersTile,
    assertReportLoaded,
    assertNoLoadError,
  };
};
