import { type Page, expect } from "@playwright/test";

/**
 * Admin — Marketing → Coupons & Campaigns → "Email activity" (HQ's view of
 * every promotional email), and the holiday send log under Campaigns.
 *
 * Email activity has three views kept in the URL (`&view=usage`,
 * `&view=lookup`; Sends is the default). Locators come from the screens'
 * English strings (admin.json → marketingManagement.emailActivity) and the
 * grids' own attributes: a DataGrid row carries `data-id` (the send's id /
 * the usage unit key) and each cell `data-field`.
 *
 * The send grid hides lower-priority columns on narrow windows (opened,
 * left out and the rest are "lg"): call `useWideWindow()` before reading them.
 */
export const createAdminEmailActivityPage = (page: Page) => {
  const ACTIVITY = "/admin?tab=marketing&section=coupons&sub=activity";

  /** The count columns need a window wide enough that none is hidden. */
  const useWideWindow = () =>
    page.setViewportSize({ width: 1700, height: 1000 });

  const views = () =>
    page.getByRole("tablist", { name: "Email activity views" });

  // ── Sends ──────────────────────────────────────────────────────────────────
  const gotoSends = async () => {
    await page.goto(ACTIVITY, { waitUntil: "domcontentloaded" });
    await expect(
      views().getByRole("tab", { name: "Sends", exact: true })
    ).toHaveAttribute("aria-selected", "true");
  };

  const searchInput = () => page.locator("#email-activity-search");

  /** Types in the search box; the list reloads after its 300 ms debounce. */
  const searchFor = async (text: string) => {
    await searchInput().fill(text);
  };

  const sentByFilter = () => page.locator("#email-activity-sent-by");

  /** Picks one sender in the "Sent by" multi-select, then closes its menu. */
  const filterSentBy = async (label: string) => {
    await sentByFilter().click();
    await page.getByRole("option", { name: label, exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toBeHidden();
  };

  const sendRow = (sendId: string) => page.locator(`[data-id="${sendId}"]`);
  const sendRows = () => page.locator(".MuiDataGrid-row");

  /** The text of one cell of a send row (`data-field` = the column's field). */
  const cellText = async (rowId: string, field: string) =>
    (
      await page
        .locator(`[data-id="${rowId}"] [data-field="${field}"]`)
        .innerText()
    ).trim();

  /** One of the summary cards above the list, by its label. */
  const summaryCard = (label: string) =>
    page.getByText(label, { exact: true }).locator("xpath=..");

  /** The number inside a summary card (the card's second paragraph, after its label). */
  const summaryValue = (label: string) =>
    summaryCard(label).locator("p").nth(1);

  const emptyState = () => page.getByText("No emails in this period");

  // ── Usage by restaurant ────────────────────────────────────────────────────
  const gotoUsage = async (
    month: string,
    pageNumber: number,
    limit: number
  ) => {
    await page.goto(
      `${ACTIVITY}&view=usage&month=${month}&page=${pageNumber}&limit=${limit}`,
      { waitUntil: "domcontentloaded" }
    );
    await expect(
      views().getByRole("tab", { name: "Usage by restaurant" })
    ).toHaveAttribute("aria-selected", "true");
  };

  const usageRow = (unitKey: string) => page.locator(`[data-id="${unitKey}"]`);

  // ── Customer lookup ────────────────────────────────────────────────────────
  const gotoLookup = async () => {
    await page.goto(`${ACTIVITY}&view=lookup`, {
      waitUntil: "domcontentloaded",
    });
    await expect(
      views().getByRole("tab", { name: "Customer lookup" })
    ).toHaveAttribute("aria-selected", "true");
  };

  const lookupEmailInput = () => page.locator("#email-activity-lookup-email");

  const lookUp = async (email: string) => {
    await lookupEmailInput().fill(email);
    await page.getByRole("button", { name: "Look up", exact: true }).click();
  };

  /** The table's body rows: one per email. */
  const lookupRows = () => page.locator("tbody tr");

  const lookupEmpty = () =>
    page.getByText("No promotional emails to this address in this period.");

  // ── Holiday send log (Campaigns sub-tab → View Logs) ───────────────────────
  const campaignSearch = () => page.getByPlaceholder("Search campaigns...");

  /** The campaign list row of one holiday offer, matched by the event's name. */
  const campaignRow = (eventName: string) =>
    page.getByRole("row").filter({ hasText: eventName });

  /** Opens Campaigns, finds the offer's row by name. */
  const openCampaignList = async (eventName: string) => {
    await page.goto("/admin?tab=marketing&section=coupons", {
      waitUntil: "domcontentloaded",
    });
    await page
      .locator('[aria-label="coupons and campaigns tabs" i]')
      .getByRole("tab", { name: "Campaigns" })
      .click();
    await page
      .locator('[aria-label="campaign scheduler tabs"]')
      .getByRole("tab", { name: "Campaigns" })
      .click();
    await campaignSearch().fill(eventName);
    await expect(campaignRow(eventName)).toHaveCount(1);
  };

  const openLogs = async (eventName: string) => {
    await campaignRow(eventName)
      .getByRole("button", { name: "View Logs" })
      .click();
    await expect(
      page.getByRole("button", { name: "Back to All Campaigns" })
    ).toBeVisible();
  };

  const logRows = () => page.locator(".MuiDataGrid-row");

  const logsSearch = () => page.getByPlaceholder("Search by email...");

  /** The log's status filter, found by its current value (the grid's rows-per-page select is a combobox too). */
  const filterLogsByStatus = async (label: "Sent" | "Failed" | "Skipped") => {
    await page
      .getByRole("combobox")
      .filter({ hasText: "All Statuses" })
      .click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };

  // ── Retry dialog ───────────────────────────────────────────────────────────
  const retryButtonOfRow = (eventName: string) =>
    campaignRow(eventName).getByRole("button", { name: "Retry Campaign" });

  const retryDialog = () => page.getByRole("dialog");

  const confirmRetry = () =>
    retryDialog().getByRole("button", { name: "Retry Campaign" }).click();

  return {
    useWideWindow,
    gotoSends,
    searchInput,
    searchFor,
    sentByFilter,
    filterSentBy,
    sendRow,
    sendRows,
    cellText,
    summaryCard,
    summaryValue,
    emptyState,
    gotoUsage,
    usageRow,
    gotoLookup,
    lookupEmailInput,
    lookUp,
    lookupRows,
    lookupEmpty,
    openCampaignList,
    openLogs,
    logRows,
    logsSearch,
    filterLogsByStatus,
    retryButtonOfRow,
    retryDialog,
    confirmRetry,
  };
};

export type AdminEmailActivityPage = ReturnType<
  typeof createAdminEmailActivityPage
>;
