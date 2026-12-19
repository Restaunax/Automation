/**
 * 48-uber-scheduled-orders.spec.ts — an Uber Eats order for later shows its
 * delivery window on the dashboard and follows a change (TC-2423 → TC-2426;
 * RestauNax feat/marketplace-menu-stage, Task 29, the Uber Eats orders-only
 * launch).
 *
 * Uber gives the customer's window only on its order read (`/v1`), so the
 * backend stores it on the order (`externalScheduledStart/End`) and writes the
 * line itself (`externalScheduledLine`, e.g. "Scheduled: pick up 3:00–3:30
 * PM", in the restaurant's zone) plus, once Uber moved it, a note
 * (`externalScheduleChangeNote`). The dashboard shows both as sent. The fake
 * Uber Eats store (`POST /api/e2e/marketplace-order`, ids all `e2e-`, never a
 * real connection) takes `scheduledStart` / `scheduledEnd` (minutes from now)
 * and answers the stored window with the English lines; `POST
 * /api/e2e/marketplace-order-window` moves it through the same refresh a real
 * Uber notification triggers. The dashboard sends no language, so its text is
 * the English one the action returns.
 *
 * TC-2423 API: the order payloads (list, detail) carry externalScheduledStart
 *         and End, the exact line and no change note; `scheduledFor` stays
 *         null (the order is not one of the dashboard's own scheduled
 *         orders); an ASAP Uber order carries no line and no note.
 * TC-2424 The Orders list shows the window line under the order's date and
 *         the order's sheet shows it too (exact text), with no change note
 *         and no "Scheduled For" line of its own.
 * TC-2425 Uber moves the window: once the backend has it (polled over the
 *         API, no sleeps) and the page is reloaded, the list and the sheet
 *         show the NEW line and the note "Uber Eats changed the pickup time
 *         to …"; the old time is gone.
 * TC-2426 An ASAP Uber Eats order shows no window line, in the list or in its
 *         sheet.
 *
 * One throwaway tenant (fresh owner, one published restaurant, the fake
 * store), removed in afterAll after the connection is let go. Deploy gates:
 * `RELEASED_ON_QA.uberScheduledWindow` and `marketplaceOrders`; the three
 * browser cases also `uberScheduledWindowDashboard`.
 * `@uber-scheduled-orders`.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createMarketplacesPage } from "../../../pages/dashboard/owner/MarketplacesPage";
import { createOwnerOrdersPage } from "../../../pages/dashboard/owner/OwnerOrdersPage";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { e2e } from "../../../utils/e2eSupport";
import { DESKTOP } from "../../../utils/humanQa";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  deleteTestRestaurant,
  ensureBusinessHours,
  listOrdersRaw,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import {
  probeMarketplaceOrders,
  probeUberScheduledWindow,
  probeUberScheduledWindowDashboard,
  requireRelease,
} from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

interface Injected {
  orderId: string;
  orderNumber: number | null;
  receiptNumber: string;
  externalDisplayId: string;
  externalScheduledStart?: string | null;
  externalScheduledEnd?: string | null;
  externalScheduleChangedAt?: string | null;
  externalScheduledLine?: string | null;
  externalScheduleChangeNote?: string | null;
}
interface Moved {
  outcome: string;
  externalScheduledStart: string | null;
  externalScheduledEnd: string | null;
  externalScheduleChangedAt: string | null;
  externalScheduledLine: string | null;
  externalScheduleChangeNote: string | null;
}
interface OrderRow {
  id?: string;
  scheduledFor?: string | null;
  externalScheduledStart?: string | null;
  externalScheduledEnd?: string | null;
  externalScheduleChangedAt?: string | null;
  externalScheduledLine?: string | null;
  externalScheduleChangeNote?: string | null;
}

test.describe.configure({ mode: "serial" });

test.describe("Owner — an Uber Eats order for later shows its delivery window and follows a change (UI + API) @uber-scheduled-orders", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
  );

  const runId = generateRunId();
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let backendPresent = false;
  let windowPresent = false;
  let dashboardPresent = false;
  let scheduled: Injected;
  let asap: Injected;
  let session: UiLoginSession | undefined;

  const page = (): Page => {
    if (!session) throw new Error("no browser session");
    return session.page;
  };

  /** The order as the dashboard's detail feed sends it. */
  const detail = async (orderId: string): Promise<OrderRow> => {
    const res = await apiRequestRaw<OrderRow & { order?: OrderRow }>(
      "GET",
      `/api/order/statistics/${orderId}`,
      undefined,
      ownerToken
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return (res.data?.order ?? res.data) as OrderRow;
  };
  /** The same order as the dashboard's list feed sends it. */
  const inList = async (orderId: string): Promise<OrderRow | undefined> => {
    const res = await listOrdersRaw(ownerToken, restaurantId, {});
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const rows = ((res.data as { orders?: OrderRow[] }).orders ??
      []) as OrderRow[];
    return rows.find((o) => o.id === orderId);
  };

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    backendPresent = await probeMarketplaceOrders(adminToken);
    windowPresent = await probeUberScheduledWindow(adminToken);
    dashboardPresent = await probeUberScheduledWindowDashboard();
    if (!backendPresent || !windowPresent) return;

    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId || !tenant.password)
      throw new Error("[uber-scheduled] no throwaway tenant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;
    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      acceptingOrders: true,
    });
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    await ensureBusinessHours(ownerToken, restaurantId);

    // For later: a 30-minute window starting in three hours (minutes from now).
    scheduled = await e2e<Injected>("marketplace-order", {
      restaurantId,
      fulfillment: "PICKUP",
      scheduledStart: 180,
      scheduledEnd: 210,
    });
    // An ordinary (ASAP) order beside it, same store.
    asap = await e2e<Injected>("marketplace-order", {
      restaurantId,
      fulfillment: "PICKUP",
    });

    session = await loginViaUi(browser, tenant.email, tenant.password);
  });

  test.afterAll(async () => {
    if (ownerToken && restaurantId) {
      await apiRequestRaw<{ connections?: Array<{ id: string }> }>(
        "GET",
        `/api/marketplace/connections?restaurantId=${restaurantId}`,
        undefined,
        ownerToken
      )
        .then(async (res) => {
          for (const c of res.data?.connections ?? [])
            await apiRequestRaw(
              "DELETE",
              `/api/marketplace/connections/${c.id}`,
              undefined,
              ownerToken
            );
        })
        .catch(() => {});
    }
    if (adminToken && restaurantId)
      await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
        console.warn(
          `[uber-scheduled] cleanup of restaurant ${restaurantId}:`,
          err
        )
      );
    if (session) await session.context.close().catch(() => {});
  });

  test.beforeEach(async () => {
    requireRelease("marketplaceOrders", backendPresent);
    requireRelease("uberScheduledWindow", windowPresent);
    await allure.label("feature", "Marketplace orders");
    await allure.label("severity", "critical");
    await page().setViewportSize(DESKTOP);
  });

  test("TC-2423: the order payloads carry the window and the server's line, scheduledFor stays empty, and an ASAP order carries none", async () => {
    await allure.description(
      "The fake store sent an Uber Eats order for later (window 3 h out, 30 minutes long). The " +
        "action's answer, the dashboard's detail feed and its list feed all hold the same " +
        "externalScheduledStart/End and the exact line ('Scheduled: pick up …'), with no change " +
        "note and a null scheduledFor. The ASAP order beside it has no window, no line, no note."
    );
    const line = scheduled.externalScheduledLine ?? "";
    expect(line).toMatch(/^Scheduled: pick up .*\d{1,2}:\d{2}/);
    expect(scheduled.externalScheduledStart).toBeTruthy();
    expect(scheduled.externalScheduledEnd).toBeTruthy();
    const start = Date.parse(scheduled.externalScheduledStart ?? "");
    const end = Date.parse(scheduled.externalScheduledEnd ?? "");
    expect(end - start).toBe(30 * 60_000);
    // About three hours out (the minutes were counted from the call).
    expect(Math.abs(start - Date.now() - 180 * 60_000)).toBeLessThan(
      10 * 60_000
    );

    const one = await detail(scheduled.orderId);
    expect(one.externalScheduledStart).toBe(scheduled.externalScheduledStart);
    expect(one.externalScheduledEnd).toBe(scheduled.externalScheduledEnd);
    expect(one.externalScheduledLine).toBe(line);
    expect(one.externalScheduleChangeNote ?? null).toBeNull();
    expect(one.externalScheduleChangedAt ?? null).toBeNull();
    expect(one.scheduledFor ?? null).toBeNull();

    const row = await inList(scheduled.orderId);
    expect(row, "the order is in the list feed").toBeTruthy();
    expect(row?.externalScheduledStart).toBe(scheduled.externalScheduledStart);
    expect(row?.externalScheduledEnd).toBe(scheduled.externalScheduledEnd);
    expect(row?.externalScheduledLine).toBe(line);
    expect(row?.scheduledFor ?? null).toBeNull();

    const plain = await detail(asap.orderId);
    expect(plain.externalScheduledLine ?? null).toBeNull();
    expect(plain.externalScheduleChangeNote ?? null).toBeNull();
    expect(plain.externalScheduledStart ?? null).toBeNull();
    expect(plain.scheduledFor ?? null).toBeNull();
    const plainRow = await inList(asap.orderId);
    expect(plainRow?.externalScheduledLine ?? null).toBeNull();
  });

  test("TC-2424: the Orders list and the order's sheet show the window line, as the server wrote it", async () => {
    requireRelease("uberScheduledWindowDashboard", dashboardPresent);
    await allure.description(
      "Orders tab: exactly one row carries the window line (the scheduled order's), with the " +
        "server's text. Its sheet shows the same text, no change note, and no 'Scheduled For' line."
    );
    const line = scheduled.externalScheduledLine ?? "";
    const market = createMarketplacesPage(page());
    const orders = createOwnerOrdersPage(page());
    await market.gotoOrders(restaurantId);
    await market.assertHasUberEatsRowBadge();
    await expect(market.uberEatsRow()).toHaveCount(2, { timeout: 30_000 });

    const withWindow = market
      .uberEatsRow()
      .filter({ has: page().getByTestId("order-scheduled-window") });
    await expect(withWindow).toHaveCount(1);
    await expect(withWindow.getByTestId("order-scheduled-window")).toHaveText(
      line
    );

    await withWindow
      .locator(".MuiChip-label", { hasText: /^Uber Eats$/ })
      .click();
    const sheet = orders.detailSheet();
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByTestId("order-scheduled-window")).toHaveText(line);
    await expect(sheet.getByTestId("order-schedule-change-note")).toHaveCount(
      0
    );
    await expect(sheet.getByText("Scheduled For:")).toHaveCount(0);
    await page().keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("TC-2425: Uber moves the window; after the backend picks it up and the page reloads, the new window and the change note show", async () => {
    requireRelease("uberScheduledWindowDashboard", dashboardPresent);
    await allure.description(
      "marketplace-order-window moves the fake order to 5 h out. Polled over the API until the " +
        "detail feed holds the change note (no sleeps), then the page is reloaded: the list and " +
        "the sheet show the new line and 'Uber Eats changed the pickup time to …'; the old " +
        "line is gone."
    );
    const oldLine = scheduled.externalScheduledLine ?? "";
    const moved = await e2e<Moved>("marketplace-order-window", {
      orderId: scheduled.orderId,
      scheduledStart: 300,
      scheduledEnd: 330,
    });
    expect(moved.outcome).toBe("CHANGED");
    const newLine = moved.externalScheduledLine ?? "";
    const note = moved.externalScheduleChangeNote ?? "";
    expect(newLine).toMatch(/^Scheduled: pick up /);
    expect(newLine).not.toBe(oldLine);
    expect(note).toMatch(/^Uber Eats changed the pickup time to /);
    expect(moved.externalScheduleChangedAt).toBeTruthy();

    await expect
      .poll(
        async () =>
          (await detail(scheduled.orderId)).externalScheduleChangeNote,
        {
          timeout: 30_000,
          message: "the detail feed carries the change note",
        }
      )
      .toBe(note);
    const one = await detail(scheduled.orderId);
    expect(one.externalScheduledLine).toBe(newLine);
    expect(one.externalScheduledStart).toBe(moved.externalScheduledStart);
    expect(one.externalScheduledEnd).toBe(moved.externalScheduledEnd);
    expect(one.scheduledFor ?? null).toBeNull();

    const market = createMarketplacesPage(page());
    const orders = createOwnerOrdersPage(page());
    await page().reload({ waitUntil: "domcontentloaded" });
    await market.assertHasUberEatsRowBadge();
    const withWindow = market
      .uberEatsRow()
      .filter({ has: page().getByTestId("order-scheduled-window") });
    await expect(withWindow).toHaveCount(1, { timeout: 30_000 });
    await expect(withWindow.getByTestId("order-scheduled-window")).toHaveText(
      newLine
    );
    await expect(page().getByText(oldLine, { exact: true })).toHaveCount(0);

    await withWindow
      .locator(".MuiChip-label", { hasText: /^Uber Eats$/ })
      .click();
    const sheet = orders.detailSheet();
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    // The block holds the line and, under it, the change note.
    await expect(sheet.getByTestId("order-scheduled-window")).toContainText(
      newLine
    );
    await expect(sheet.getByTestId("order-schedule-change-note")).toHaveText(
      note
    );
    await page().keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("TC-2426: an ASAP Uber Eats order shows no window line, in the list or in its sheet", async () => {
    requireRelease("uberScheduledWindowDashboard", dashboardPresent);
    await allure.description(
      "Next to the scheduled order, the ASAP Uber Eats order's row has no window line and its " +
        "sheet has neither the line nor a change note."
    );
    const market = createMarketplacesPage(page());
    const orders = createOwnerOrdersPage(page());
    await market.gotoOrders(restaurantId);
    await market.assertHasUberEatsRowBadge();
    await expect(market.uberEatsRow()).toHaveCount(2, { timeout: 30_000 });

    const plain = market
      .uberEatsRow()
      .filter({ hasNot: page().getByTestId("order-scheduled-window") });
    await expect(plain).toHaveCount(1);
    await expect(plain.getByTestId("order-scheduled-window")).toHaveCount(0);

    await plain.locator(".MuiChip-label", { hasText: /^Uber Eats$/ }).click();
    const sheet = orders.detailSheet();
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByText(/^Accept within /)).toBeVisible();
    await expect(sheet.getByTestId("order-scheduled-window")).toHaveCount(0);
    await expect(sheet.getByTestId("order-schedule-change-note")).toHaveCount(
      0
    );
  });
});
