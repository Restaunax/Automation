import { type Locator, type Page, expect } from "@playwright/test";

/**
 * Owner — Promotions › Send to customers
 * (/restaurant/restaurantId/:id/restaurantManagement?tab=promotion-campaigns,
 * optionally `&promotion=<id>` to start on one promotion) and the list it
 * links to, "Emails to your customers", at the bottom of Promotions › Results
 * (?tab=promotion-results#send-history).
 *
 * The send screen, top to bottom (copy: restaunax-frontend
 * public/locales/en/promotions.json → send, emailHistory):
 *   - "What to send": "One of your promotions" (a list named "Promotion") or
 *     "One-time discount";
 *   - a card with "Recently sent to your customers" (last 14 days, "You" or
 *     "RestauNax, for you") and "Coming up" (holiday emails due in 14 days);
 *   - "Who gets it": three radios, then "This send": N customers picked /
 *     N will get it / N won't get this one (customers emailed inside the
 *     spacing window), and a warning when nobody is left;
 *   - the Send button ("Send to N customers"; "Sent", off, after a send).
 *
 * Until RestauNax #1222 (2026-12) this screen carried a per-promotion "Send
 * history" panel. It is gone from the owner portal (HQ keeps it); "Emails to
 * your customers" lists GROUP emails only, so a send to one person is not on
 * either screen.
 *
 * Locator strategy: no test ids here. Headings, the named list / radiogroup,
 * buttons by name, and rows by the text of one cell.
 */

export type SendSegmentLabel =
  | "Customers who haven't ordered lately"
  | "Rewards members"
  | "All customers";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "1 customer" / "2 customers": the dashboard's own plural rule (i18next `_one` / `_other`). */
const customers = (n: number) => `${n} customer${n === 1 ? "" : "s"}`;

export const createOwnerSendToCustomersPage = (page: Page) => {
  // ── Send screen ───────────────────────────────────────────────────────────
  const heading = () =>
    page.getByRole("heading", {
      name: "Send to customers",
      level: 1,
      exact: true,
    });

  const goto = async (restaurantId: string, promotionId?: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=promotion-campaigns${
        promotionId ? `&promotion=${promotionId}` : ""
      }`,
      { waitUntil: "domcontentloaded" }
    );
    await expect(heading()).toBeVisible({ timeout: 20_000 });
  };

  /** A row of the "Promotion" picker, by the promotion's title. */
  const promotionOption = (title: string): Locator =>
    page
      .getByRole("list", { name: "Promotion", exact: true })
      .getByRole("button")
      .filter({ has: page.getByText(title, { exact: true }) });

  /** Picks a promotion and waits until the picker shows it selected. */
  const pickPromotion = async (title: string) => {
    const option = promotionOption(title);
    await option.click();
    await expect(option).toHaveClass(/Mui-selected/);
  };

  /** Picks who gets it and waits for the count to finish loading. */
  const pickSegment = async (label: SendSegmentLabel) => {
    await page
      .getByRole("radiogroup", { name: "Who gets it", exact: true })
      .getByRole("radio", { name: new RegExp(`^${escapeRegex(label)}`) })
      .check();
    await expectAudienceLoaded();
  };

  /** "Counting customers…" is gone: the plan (or the empty state) is final. */
  const expectAudienceLoaded = () =>
    expect(page.getByText("Counting customers…", { exact: true })).toHaveCount(
      0
    );

  /** Re-reads the audience (the "Refresh" button beside "Who gets it"). */
  const refreshAudience = async () => {
    const refreshed = page.waitForResponse(
      (r) =>
        /\/api\/coupons\/customers\/(all|reward|inactive)\//.test(
          new URL(r.url()).pathname
        ) && r.request().method() === "GET"
    );
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await refreshed;
    await expectAudienceLoaded();
  };

  /**
   * "This send": how many customers the group holds, how many a send reaches
   * and how many the spacing rule holds back (the line is absent at 0).
   */
  const expectPlan = async (plan: {
    picked: number;
    willGet: number;
    wontGet: number;
    spacingDays: number;
  }) => {
    await expect(
      page.getByText(`${customers(plan.picked)} picked`, { exact: true })
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText(`${plan.willGet} will get it`, { exact: true })
    ).toBeVisible();
    const wontGet = page.getByText(
      /won't get this one: they got an email from you in the last \d+ days/
    );
    if (plan.wontGet > 0) {
      await expect(wontGet.first()).toHaveText(
        `${plan.wontGet} won't get this one: they got an email from you in the last ${plan.spacingDays} days`
      );
    } else {
      await expect(wontGet).toHaveCount(0);
    }
  };

  /** The warning shown when every picked customer is inside the window. */
  const blockedAlert = () =>
    page
      .getByRole("alert")
      .filter({ hasText: "All of these customers got an email from you" });

  /** The Send button in any of its states ("Send to N customers", "Sending…", "Sent"). */
  const sendButton = () =>
    page.getByRole("button", {
      name: /^(Send to \d+ customers?|Sending…|Sent)$/,
    });

  const expectSendButton = async (
    state: { reach: number; enabled: boolean } | "sent"
  ) => {
    if (state === "sent") {
      await expect(sendButton()).toHaveText("Sent");
      await expect(sendButton()).toBeDisabled();
      return;
    }
    await expect(sendButton()).toHaveText(`Send to ${customers(state.reach)}`);
    if (state.enabled) await expect(sendButton()).toBeEnabled();
    else await expect(sendButton()).toBeDisabled();
  };

  /** The "Send this promotion?" confirmation. */
  const confirmDialog = () =>
    page.getByRole("dialog").filter({ hasText: "Send this promotion?" });

  /**
   * Presses Send, confirms, and resolves with the group send's response
   * (POST /api/coupons/customers/email-campaign or …/one-time-campaign).
   * `expectInDialog` lines are checked in the confirmation before confirming.
   */
  const send = async (
    expectInDialog: string[] = []
  ): Promise<{
    status: number;
    body: {
      campaignId?: string;
      totalQueued?: number;
      totalSkippedRecent?: number;
      /** true on a non-production server: only the first 2 customers are emailed. */
      isDevMode?: boolean;
    } | null;
  }> => {
    await sendButton().click();
    const dialog = confirmDialog();
    await expect(dialog).toBeVisible();
    for (const line of expectInDialog) {
      await expect(dialog.getByText(line, { exact: true })).toBeVisible();
    }
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          /\/api\/coupons\/customers\/(email-campaign|one-time-campaign)$/.test(
            new URL(r.url()).pathname
          ) && r.request().method() === "POST"
      ),
      dialog.getByRole("button", { name: "Send", exact: true }).click(),
    ]);
    await expect(dialog).toBeHidden();
    return {
      status: res.status(),
      // A non-JSON error body leaves only the status to assert on.
      body: (await res.json().catch(() => null)) as {
        campaignId?: string;
        totalQueued?: number;
        totalSkippedRecent?: number;
        /** true on a non-production server: only the first 2 customers are emailed. */
        isDevMode?: boolean;
      } | null,
    };
  };

  /** The confirmation kept on screen after a send ("Sent to N customers at h:mm AM."). */
  const sentAlert = () =>
    page.getByRole("alert").filter({ hasText: /Sent to \d+ customers? at / });

  /** One of the two lists of the activity card, found by its heading. */
  const activityList = (
    title: "Recently sent to your customers" | "Coming up"
  ) =>
    page
      .getByRole("heading", { name: title, exact: true })
      .locator("xpath=following-sibling::ul[1]");

  /** A "Recently sent to your customers" row, by its title (the email's subject line). */
  const recentRow = (title: string | RegExp): Locator =>
    activityList("Recently sent to your customers")
      .getByRole("listitem")
      .filter({ hasText: title });

  /** A "Coming up" row, by the holiday offer's name. */
  const upcomingRow = (name: string | RegExp): Locator =>
    activityList("Coming up").getByRole("listitem").filter({ hasText: name });

  // ── "Emails to your customers" (Promotions › Results) ─────────────────────
  const emailsHeading = () =>
    page.getByRole("heading", {
      name: "Emails to your customers",
      exact: true,
    });

  /** The list's own section (the Results page has other tables above it). */
  const emailsSection = () => page.locator("#send-history");

  /** The send screen's "See emails to your customers" button → the list. */
  const openEmailsToCustomers = async () => {
    await page
      .getByRole("button", {
        name: "See emails to your customers",
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/[?&]tab=promotion-results/);
    await expectEmailsLoaded();
  };

  const gotoEmailsToCustomers = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=promotion-results#send-history`,
      { waitUntil: "domcontentloaded" }
    );
    await expectEmailsLoaded();
  };

  /** The list finished loading: its table or its empty state is on screen. */
  const expectEmailsLoaded = async () => {
    await expect(emailsHeading()).toBeVisible({ timeout: 20_000 });
    await expect(
      emailsSection()
        .getByRole("table")
        .or(
          emailsSection().getByText(
            "No emails to your customers in this period.",
            { exact: true }
          )
        )
    ).toBeVisible({ timeout: 20_000 });
  };

  /**
   * A row of the list, by text of its "What was offered" cell (for example a
   * promotion's code or a holiday offer's name). Cells: 0 date · 1 what was
   * offered (+ "N left out…" under it) · 2 sent by · 3 people reached · 4 opened ·
   * 5 used the offer · 6 unsubscribed · 7 "See who got it".
   */
  const emailRow = (offered: string | RegExp): Locator =>
    emailsSection()
      .getByRole("row")
      .filter({ has: page.getByRole("cell").filter({ hasText: offered }) });

  const emailRowCell = (offered: string | RegExp, index: number): Locator =>
    emailRow(offered).getByRole("cell").nth(index);

  return {
    heading,
    goto,
    promotionOption,
    pickPromotion,
    pickSegment,
    expectAudienceLoaded,
    refreshAudience,
    expectPlan,
    blockedAlert,
    sendButton,
    expectSendButton,
    confirmDialog,
    send,
    sentAlert,
    recentRow,
    upcomingRow,
    emailsHeading,
    emailsSection,
    openEmailsToCustomers,
    gotoEmailsToCustomers,
    expectEmailsLoaded,
    emailRow,
    emailRowCell,
  };
};

export type OwnerSendToCustomersPage = ReturnType<
  typeof createOwnerSendToCustomersPage
>;
