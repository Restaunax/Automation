/**
 * 48-uber-scheduled-orders.spec.ts — an Uber Eats order for later shows its
 * delivery window on the dashboard and follows a change (TC-2434 → TC-2437;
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
 * Task 30 (Neaj, 2026-12-19): the window used to be cut off in the narrow
 * Date & Time column, so the server now also writes it as pieces the
 * dashboard lays out — `externalScheduledWanted` ("pick up 3:00–3:30 PM"),
 * `externalScheduledSummary` ("The customer wants to pick it up Sat, Dec 19,
 * 3:00–3:30 PM.") and `externalScheduledReleaseNote` ("Uber Eats sends it to
 * you when it's time to start.") — and keeps the window a change replaced,
 * so the note ends "(was …)". The list row shows "Placed …" and "Wanted …"
 * on their own lines, never truncated, with a "Scheduled" chip beside the
 * type chip; the sheet opens with a "Scheduled order" block.
 *
 * TC-2434 API: the order payloads (list, detail) carry externalScheduledStart
 *         and End, the exact line and no change note; `scheduledFor` stays
 *         null (the order is not one of the dashboard's own scheduled
 *         orders); an ASAP Uber order carries no line and no note. With Task
 *         30, also the exact wanted phrase, summary and release line.
 * TC-2435 The Orders list row shows "Placed …" and "Wanted pick up …" (exact,
 *         not cut off) and the "Scheduled" chip; the order's sheet shows the
 *         "Scheduled order" block (exact summary and release line), with no
 *         change note and no "Scheduled For" line of its own.
 * TC-2436 Uber moves the window: once the backend has it (polled over the
 *         API, no sleeps) and the page is reloaded, the list shows the NEW
 *         wanted time and the sheet the note "Uber Eats changed the pickup
 *         time to <new> (was <old>)." exactly; the old time is gone.
 * TC-2437 An ASAP Uber Eats order shows no window lines, no chip, and no
 *         block in its sheet.
 *
 * One throwaway tenant (fresh owner, one published restaurant, the fake
 * store), removed in afterAll after the connection is let go. Deploy gates:
 * `RELEASED_ON_QA.uberScheduledWindow` and `marketplaceOrders`; the three
 * browser cases also `uberScheduledWindowDashboard`, and TC-2435/2425 also
 * `uberScheduledWindowTimes` (Task 30's backend pieces).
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
  hasUberScheduledWindowPieces,
  probeMarketplaceOrders,
  probeUberScheduledWindow,
  probeUberScheduledWindowDashboard,
  releasePresent,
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
  externalScheduledWanted?: string | null;
  externalScheduledSummary?: string | null;
  externalScheduledReleaseNote?: string | null;
}
interface Moved {
  outcome: string;
  externalScheduledStart: string | null;
  externalScheduledEnd: string | null;
  externalScheduleChangedAt: string | null;
  externalScheduledPrevStart?: string | null;
  externalScheduledPrevEnd?: string | null;
  externalScheduledLine: string | null;
  externalScheduledWanted?: string | null;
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
  externalScheduledWanted?: string | null;
  externalScheduledSummary?: string | null;
  externalScheduledReleaseNote?: string | null;
}

/** "pick up 3:00–3:30 PM" → "3:00–3:30 PM": the time the note names. */
const timeOf = (wanted: string): string => wanted.replace(/^pick up /, "");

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
  let piecesPresent = false;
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
    piecesPresent = hasUberScheduledWindowPieces(scheduled);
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

  test("TC-2434: the order payloads carry the window and the server's line, scheduledFor stays empty, and an ASAP order carries none", async () => {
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

    // Task 30 · the pieces the dashboard lays out, the same in every feed.
    if (releasePresent("uberScheduledWindowTimes", piecesPresent)) {
      const wanted = scheduled.externalScheduledWanted ?? "";
      expect(wanted).toBe(line.replace(/^Scheduled: /, ""));
      expect(scheduled.externalScheduledSummary).toMatch(
        /^The customer wants to pick it up \w{3}, \w{3} \d{1,2}, .*\d{1,2}:\d{2}.*\.$/
      );
      expect(scheduled.externalScheduledReleaseNote).toBe(
        "Uber Eats sends a scheduled order when it's time to start cooking."
      );
      for (const fed of [one, row]) {
        expect(fed?.externalScheduledWanted).toBe(wanted);
        expect(fed?.externalScheduledSummary).toBe(
          scheduled.externalScheduledSummary
        );
        expect(fed?.externalScheduledReleaseNote).toBe(
          scheduled.externalScheduledReleaseNote
        );
      }
      expect(plain.externalScheduledWanted ?? null).toBeNull();
      expect(plain.externalScheduledSummary ?? null).toBeNull();
    }
  });

  test("TC-2435: the Orders list row labels when it was placed and when it is wanted, with a Scheduled chip, and the sheet opens with the Scheduled order block", async () => {
    requireRelease("uberScheduledWindowDashboard", dashboardPresent);
    requireRelease("uberScheduledWindowTimes", piecesPresent);
    await allure.description(
      "Orders tab: exactly one row carries the window. Its Date & Time cell reads 'Placed …' and " +
        "'Wanted pick up …' (the server's phrase, exact), on their own lines and not cut off, and " +
        "a 'Scheduled' chip sits beside the Pickup chip. Its sheet opens with 'Scheduled order', " +
        "the server's sentence and release line (exact), no change note and no 'Scheduled For' line."
    );
    const wanted = scheduled.externalScheduledWanted ?? "";
    const market = createMarketplacesPage(page());
    const orders = createOwnerOrdersPage(page());
    await market.gotoOrders(restaurantId);
    await market.assertHasUberEatsRowBadge();
    await expect(market.uberEatsRow()).toHaveCount(2, { timeout: 30_000 });

    const withWindow = market
      .uberEatsRow()
      .filter({ has: page().getByTestId("order-scheduled-window") });
    await expect(withWindow).toHaveCount(1);
    const wantedLine = withWindow.getByTestId("order-scheduled-window");
    await expect(wantedLine).toHaveText(`Wanted ${wanted}`);
    await expect(withWindow.getByTestId("order-window-placed")).toHaveText(
      /^Placed \w{3} \d{1,2}, \d{4} \d{1,2}:\d{2} [AP]M$/
    );
    await expect(withWindow.getByTestId("order-scheduled-chip")).toHaveText(
      "Scheduled"
    );
    // Not cut off: the line wraps instead of clipping, and its cell holds it.
    const clipped = await wantedLine.evaluate((el) => {
      const style = getComputedStyle(el);
      const cell = el.closest(".MuiDataGrid-cell") as HTMLElement | null;
      return {
        ellipsis: style.textOverflow === "ellipsis",
        nowrap: style.whiteSpace === "nowrap",
        overflowX: el.scrollWidth > el.clientWidth + 1,
        cellOverflowY: cell ? cell.scrollHeight > cell.clientHeight + 1 : false,
      };
    });
    expect(clipped).toEqual({
      ellipsis: false,
      nowrap: false,
      overflowX: false,
      cellOverflowY: false,
    });

    await withWindow
      .locator(".MuiChip-label", { hasText: /^Uber Eats$/ })
      .click();
    const sheet = orders.detailSheet();
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    const block = sheet.getByTestId("order-scheduled-window-block");
    await expect(block).toContainText("Scheduled order");
    await expect(sheet.getByTestId("order-scheduled-summary")).toHaveText(
      scheduled.externalScheduledSummary ?? ""
    );
    await expect(sheet.getByTestId("order-scheduled-release-note")).toHaveText(
      "Uber Eats sends a scheduled order when it's time to start cooking."
    );
    await expect(sheet.getByTestId("order-schedule-change-note")).toHaveCount(
      0
    );
    await expect(sheet.getByText("Scheduled For:")).toHaveCount(0);
    await page().keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("TC-2436: Uber moves the window; after the backend picks it up and the page reloads, the new time and the change note with the old time show", async () => {
    requireRelease("uberScheduledWindowDashboard", dashboardPresent);
    requireRelease("uberScheduledWindowTimes", piecesPresent);
    await allure.description(
      "marketplace-order-window moves the fake order to 5 h out. The backend keeps the window it " +
        "replaced, and the note reads 'Uber Eats changed the pickup time to <new> (was <old>).' " +
        "exactly. Polled over the API until the detail feed holds it (no sleeps), then the page " +
        "is reloaded: the list's Wanted line has the new time and the sheet the note; the old " +
        "time is gone from the list."
    );
    const oldWanted = scheduled.externalScheduledWanted ?? "";
    const moved = await e2e<Moved>("marketplace-order-window", {
      orderId: scheduled.orderId,
      scheduledStart: 300,
      scheduledEnd: 330,
    });
    expect(moved.outcome).toBe("CHANGED");
    const newWanted = moved.externalScheduledWanted ?? "";
    expect(newWanted).toMatch(/^pick up /);
    expect(newWanted).not.toBe(oldWanted);
    expect(moved.externalScheduledLine).toBe(`Scheduled: ${newWanted}`);
    // The window it replaced is kept, and the note says it.
    expect(moved.externalScheduledPrevStart).toBe(
      scheduled.externalScheduledStart
    );
    expect(moved.externalScheduledPrevEnd).toBe(scheduled.externalScheduledEnd);
    const note = moved.externalScheduleChangeNote ?? "";
    expect(note).toBe(
      `Uber Eats changed the pickup time to ${timeOf(newWanted)} (was ${timeOf(
        oldWanted
      )}).`
    );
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
    expect(one.externalScheduledWanted).toBe(newWanted);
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
      `Wanted ${newWanted}`
    );
    await expect(withWindow.getByTestId("order-scheduled-chip")).toHaveText(
      "Scheduled"
    );
    await expect(
      page().getByText(`Wanted ${oldWanted}`, { exact: true })
    ).toHaveCount(0);

    await withWindow
      .locator(".MuiChip-label", { hasText: /^Uber Eats$/ })
      .click();
    const sheet = orders.detailSheet();
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByTestId("order-scheduled-summary")).toHaveText(
      one.externalScheduledSummary ?? ""
    );
    await expect(sheet.getByTestId("order-schedule-change-note")).toHaveText(
      note
    );
    await page().keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("TC-2437: an ASAP Uber Eats order shows no window lines, no chip and no block, in the list or in its sheet", async () => {
    requireRelease("uberScheduledWindowDashboard", dashboardPresent);
    await allure.description(
      "Next to the scheduled order, the ASAP Uber Eats order's row has no Wanted line, no " +
        "Placed label and no Scheduled chip, and its sheet has no Scheduled order block and no " +
        "change note."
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
    await expect(plain.getByTestId("order-window-placed")).toHaveCount(0);
    await expect(plain.getByTestId("order-scheduled-chip")).toHaveCount(0);

    await plain.locator(".MuiChip-label", { hasText: /^Uber Eats$/ }).click();
    const sheet = orders.detailSheet();
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByText(/^Accept within /)).toBeVisible();
    await expect(sheet.getByTestId("order-scheduled-window-block")).toHaveCount(
      0
    );
    await expect(sheet.getByTestId("order-schedule-change-note")).toHaveCount(
      0
    );
  });
});
