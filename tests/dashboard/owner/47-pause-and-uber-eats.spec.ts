/**
 * 47-pause-and-uber-eats.spec.ts — the owner's screens for pausing orders,
 * pausing Uber Eats on its own, and the Uber Eats words (TC-2411 → TC-2414,
 * TC-2421, TC-2422; RestauNax feat/marketplace-menu-stage, the Uber Eats
 * orders-only launch).
 *
 * The fake Uber Eats store (`POST /api/e2e/marketplace-order`) stands in for
 * Uber: what it was told is read back through `marketplace-calls`.
 *
 * TC-2411 Store status: Pause online orders offers the four choices from
 *         the server (30 minutes, 1 hour, Rest of today, Until I turn it back
 *         on) with the line that the Uber Eats store keeps taking orders
 *         unless it is paused too. With the store taking orders here every
 *         choice asks (Task 26), with "Also pause Uber Eats orders for the
 *         same time": "Until I turn it back on" names only the online
 *         channels and starts with the box ticked, Cancel pauses nothing;
 *         "30 minutes" asks "Pause online orders?" with the box unticked, and
 *         confirming it leaves Uber Eats taking orders; Resume now never
 *         asks. The Uber Eats row pauses on its own (its untimed choice
 *         asks too), then offers Resume only, and resumes; the store is told
 *         OFFLINE, then ONLINE.
 * TC-2412 The Uber Eats card: "Orders come to RestauNax", no 30-day or
 *         sign-in line, no "Last webhook" or "Store ID" (the store number
 *         sits under Details), the Uber Eats pause row on the card, and
 *         "Take Uber Eats orders on the Uber tablet instead" with its hint;
 *         pressing it asks (customers can still order; it ends the Uber Eats
 *         pause), and Cancel changes nothing and sends nothing; confirmed,
 *         the card says the orders go to the Uber tablet (the pause over),
 *         and taking them back brings them here again.
 * TC-2413 An Uber Eats order shows "Uber Eats code …"; on a pickup order the
 *         Ready question never mentions a courier, Not yet changes nothing
 *         and tells Uber nothing, Yes marks it Ready. A second test makes a
 *         taxed Uber Eats order (total without the tax, as Uber sends it):
 *         "Tax (Uber Eats collects and pays it): $1.23" is an info line and
 *         the Total stays $26.24.
 * TC-2414 The sold-out dialog's Uber Eats line, where it is true: none
 *         without a connection; with a live store that does not take our
 *         menu, a dish matched to one of theirs gets no line (its mark
 *         reaches Uber Eats) and an unmatched dish gets "Uber Eats is not
 *         updated when you mark this item sold out…" (not for an in-person
 *         only mark); once its orders go to the Uber tablet (PAUSED), every
 *         dish gets the store-wide "This does not reach Uber Eats…".
 * TC-2421 "Rest of today" asks with the box ticked; confirmed, Uber Eats is
 *         paused with the same end (the store told OFFLINE until it); the
 *         card's resume note says Uber Eats stays paused, Resume now lifts
 *         only the main pause, and the row's own Resume ends the other.
 * TC-2422 Daily Report → Close Day, last step (hours 6 AM – 10 PM): "Stop
 *         orders on your website, app, phone, registers and kiosks until the
 *         next opening?" on, and "Also pause Uber Eats orders for the same
 *         time" ticked with the server's day-close line; closed as it is, the
 *         night is closed and Uber Eats is paused until the opening (told
 *         OFFLINE until it; Store status's row says so).
 *
 * Two throwaway tenants (fresh owner, one published restaurant each): one
 * with the fake Uber Eats store for TC-2411..2413, TC-2421 and TC-2422, and
 * one that starts with none for TC-2414. Removed in afterAll after the
 * connections are let go.
 *
 * Deploy gates: `RELEASED_ON_QA.pauseAndUberEats` (backend) and
 * `pauseAndUberEatsDashboard` (these screens), and `marketplaceOrders` for
 * the fake store. `@pause-and-uber-eats`.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createMarketplacesPage } from "../../../pages/dashboard/owner/MarketplacesPage";
import { createOwnerDailyReportPage } from "../../../pages/dashboard/owner/OwnerDailyReportPage";
import { createOrderingPausePage } from "../../../pages/dashboard/owner/OrderingPausePage";
import { createOwnerOrdersPage } from "../../../pages/dashboard/owner/OwnerOrdersPage";
import { createMenuAvailabilityPage } from "../../../pages/dashboard/restaurant/MenuManagementPage";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { e2e } from "../../../utils/e2eSupport";
import { DESKTOP, expectSeenByUser } from "../../../utils/humanQa";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  deleteTestRestaurant,
  ensureBusinessHours,
  ensureTaxRate,
  getOrderByIdRaw,
  setBusinessHoursApi,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import { connectionsRaw } from "../../../utils/marketplaceMenuApi";
import { readDashboardLines } from "../../../utils/orderBreakdown";
import {
  fakeStoreCalls,
  handOverToTabletRaw,
  lastStorePush,
  takeBackFromTabletRaw,
  orderingStatusView,
  pauseMarketplaceOrdersRaw,
  resumeMarketplaceOrdersRaw,
  resumeOrderingRaw,
} from "../../../utils/orderingPauseApi";
import {
  probeMarketplaceOrders,
  probePauseAndUberEats,
  probePauseAndUberEatsDashboard,
  requireRelease,
} from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** The server's sentences these screens show (restaunax-backend locales). */
const STORE_SOLD_OUT_NOTE =
  "This does not reach Uber Eats. Mark it sold out on your Uber tablet or in Uber Eats Manager too.";
const ITEM_SOLD_OUT_NOTE =
  "Uber Eats is not updated when you mark this item sold out. Mark it sold out on your Uber tablet or in Uber Eats Manager too.";
/** The main pause's note: it never closes the store by itself (Task 26). */
const MAIN_PAUSE_NOTE =
  "Your Uber Eats store keeps taking orders unless you pause Uber Eats orders too.";
/** The dashboard's own line in the main pause's question. */
const MAIN_STOPS_ON =
  "New orders stop on your website, app and phone. Your registers and kiosks keep taking orders.";
const HINT_TIMED =
  "Uber Eats customers can't order from you until your pause ends.";
const HINT_UNTIMED =
  "Uber Eats customers can't order from you until you turn Uber Eats orders back on.";
const HINT_DAY_CLOSE =
  "Uber Eats customers can't order from you until your next opening time.";
const DAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

interface Injected {
  orderId: string;
  externalDisplayId: string;
}

/** A throwaway owner with one published restaurant open around the clock. */
async function mintTenant(adminToken: string, runId: string) {
  const tenant = await createSecondOwner(adminToken, runId, {
    alwaysFresh: true,
  });
  if (!tenant.restaurantId || !tenant.password)
    throw new Error("[pause-and-uber-eats] no throwaway tenant");
  const restaurantId = tenant.restaurantId;
  await updateRestaurantSettingsApi(tenant.accessToken, restaurantId, {
    acceptingOrders: true,
  });
  await setRestaurantPublishedApi(adminToken, restaurantId, true);
  await ensureBusinessHours(tenant.accessToken, restaurantId);
  await ensureTaxRate(tenant.accessToken, restaurantId);
  return { ...tenant, restaurantId, password: tenant.password };
}

/** Disconnect every store, then remove the restaurant. Never throws. */
async function removeTenant(
  adminToken: string,
  ownerToken: string,
  restaurantId: string
) {
  if (!restaurantId) return;
  if (ownerToken) {
    const list = await connectionsRaw(ownerToken, restaurantId).catch(
      () => null
    );
    for (const c of list?.data.connections ?? [])
      await apiRequestRaw(
        "DELETE",
        `/api/marketplace/connections/${c.id}`,
        undefined,
        ownerToken
      ).catch(() => {});
  }
  if (adminToken)
    await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
      console.warn(
        `[pause-and-uber-eats] cleanup of restaurant ${restaurantId}:`,
        err
      )
    );
}

test.describe.configure({ mode: "serial" });

test.describe(
  "Owner — pausing orders, pausing Uber Eats, and the Uber Eats words (UI)",
  { tag: ["@pause-and-uber-eats", "@marketplace-orders"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenants)"
    );

    const runId = generateRunId();
    let adminToken = "";
    let ownerToken = "";
    let restaurantId = "";
    let uberId = "";
    let uberStore = "";
    let injected: Injected;
    let marketplacePresent = false;
    let backendPresent = false;
    let dashboardPresent = false;
    let session: UiLoginSession | undefined;

    const page = (): Page => {
      if (!session) throw new Error("no browser session");
      return session.page;
    };
    const status = () => orderingStatusView(ownerToken, restaurantId);
    const uberRowOf = async () =>
      (await status()).marketplaces.find((r) => r.connectionId === uberId);
    /** 6:00 AM – 10:00 PM every day, or back to around the clock. */
    const setHours = (allDay: boolean) =>
      setBusinessHoursApi(
        ownerToken,
        restaurantId,
        DAYS.map((day) => ({
          day,
          openingTime: allDay ? null : "06:00:00",
          closingTime: allDay ? null : "22:00:00",
          isClosed: false,
          is24Hours: allDay,
        }))
      );

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(240_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      // Probe before minting anything: nothing is created on a stack without it.
      marketplacePresent = await probeMarketplaceOrders(adminToken);
      dashboardPresent = await probePauseAndUberEatsDashboard();
      if (!marketplacePresent || !dashboardPresent) return;

      const tenant = await mintTenant(adminToken, runId);
      restaurantId = tenant.restaurantId;
      ownerToken = tenant.accessToken;
      backendPresent = await probePauseAndUberEats(ownerToken, restaurantId);
      if (!backendPresent) return;

      // The fake Uber Eats store, made with a pickup order (TC-2413's).
      injected = await e2e<Injected>("marketplace-order", {
        restaurantId,
        fulfillment: "PICKUP",
      });
      const list = await connectionsRaw(ownerToken, restaurantId);
      const uber = (list.data.connections ?? []).find(
        (c) => c.platform === "UBER_EATS"
      ) as { id: string; externalStoreId?: string } | undefined;
      if (!uber?.externalStoreId)
        throw new Error(
          `[pause-and-uber-eats] no fake Uber Eats store: ${JSON.stringify(list.data)}`
        );
      uberId = uber.id;
      uberStore = uber.externalStoreId;

      session = await loginViaUi(browser, tenant.email, tenant.password);
    });

    test.afterAll(async () => {
      if (ownerToken && restaurantId) {
        await resumeOrderingRaw(ownerToken, restaurantId).catch(() => {});
        if (uberId)
          await resumeMarketplaceOrdersRaw(
            ownerToken,
            restaurantId,
            uberId
          ).catch(() => {});
      }
      await removeTenant(adminToken, ownerToken, restaurantId);
      if (session) await session.context.close().catch(() => {});
    });

    test.beforeEach(async () => {
      requireRelease("marketplaceOrders", marketplacePresent);
      requireRelease("pauseAndUberEatsDashboard", dashboardPresent);
      requireRelease("pauseAndUberEats", backendPresent);
      await allure.label("feature", "Pause orders and Uber Eats");
      await allure.label("severity", "critical");
      await page().setViewportSize(DESKTOP);
    });

    test("TC-2411: Store status offers the four choices, each asks about Uber Eats, Resume now doesn't; the Uber Eats row pauses and resumes", async () => {
      await allure.description(
        "Store status → Pause online orders lists '30 minutes', '1 hour', 'Rest of today (until …)' and 'Until I " +
          "turn it back on', with the server's line that the Uber Eats store keeps taking orders unless it is " +
          "paused too. With the store taking orders here, every choice asks (Task 26). 'Until I turn it back " +
          "on' names the online channels only (website, app and phone; the registers and kiosks keep taking " +
          "orders) and shows 'Also pause Uber Eats orders for the same time' ticked, with its line; Cancel " +
          "pauses nothing. '30 minutes' asks 'Pause online orders?' with the box unticked; confirmed, online " +
          "orders pause and Uber Eats keeps taking orders (the store is told nothing). Resume now resumes at " +
          "once. The Uber Eats row: Pause Uber Eats orders offers the same four, its untimed choice asks too " +
          "(Cancel changes nothing); '1 hour' pauses Uber Eats only (the store is told OFFLINE until that " +
          "end), the row then offers Resume only, and Resume brings Uber Eats back (told ONLINE)."
      );
      const ordering = createOrderingPausePage(page());
      const open = /^Open · taking online orders$/;

      await allure.step("The four choices, from the server", async () => {
        await ordering.gotoStoreStatus(restaurantId);
        await expect(ordering.card().getByText(open)).toBeVisible();
        await ordering.pauseButton().click();
        await expect(ordering.menu()).toBeVisible();
        const labels = await ordering.choiceLabels();
        expect(labels).toHaveLength(4);
        expect(labels[0]).toBe("30 minutes");
        expect(labels[1]).toBe("1 hour");
        expect(labels[2]).toMatch(/^Rest of today \(until .+\)$/);
        expect(labels[3]).toBe("Until I turn it back on");
        await expect(
          ordering.menu().getByText(MAIN_PAUSE_NOTE, { exact: true })
        ).toBeVisible();
      });

      await allure.step(
        "'Until I turn it back on' asks, with the Uber Eats box ticked; Cancel pauses nothing",
        async () => {
          await ordering.choice("Until I turn it back on").click();
          const dialog = ordering.confirmDialog(ordering.MAIN_CONFIRM_TITLE);
          await expect(dialog).toBeVisible();
          await expect(
            dialog.getByText(MAIN_STOPS_ON, { exact: true })
          ).toBeVisible();
          await expect(ordering.alsoPauseBox(dialog)).toBeChecked();
          await expect(ordering.alsoPauseHint(dialog)).toHaveText(HINT_UNTIMED);
          await expect(
            dialog.getByRole("button", {
              name: "Stop taking online orders",
              exact: true,
            })
          ).toBeVisible();
          await ordering.cancelIn(dialog).click();
          await expect(dialog).toBeHidden();
          await expect(ordering.card().getByText(open)).toBeVisible();
          const after = await status();
          expect(after.acceptingOrders).toBe(true);
          expect(
            after.marketplaces.find((r) => r.connectionId === uberId)?.mode
          ).toBe("TAKING_ORDERS");
        }
      );

      await allure.step(
        "30 minutes asks with the box unticked; confirmed, Uber Eats keeps taking orders; Resume now resumes at once",
        async () => {
          const since = new Date().toISOString();
          await ordering.pauseButton().click();
          await ordering.choice("30 minutes").click();
          const dialog = ordering.confirmDialog(
            ordering.MAIN_TIMED_CONFIRM_TITLE
          );
          await expect(dialog).toBeVisible();
          await expect(
            dialog.getByText("How long: 30 minutes.", { exact: true })
          ).toBeVisible();
          await expect(
            dialog.getByText(MAIN_STOPS_ON, { exact: true })
          ).toBeVisible();
          await expect(ordering.alsoPauseBox(dialog)).not.toBeChecked();
          await expect(ordering.alsoPauseHint(dialog)).toHaveText(HINT_TIMED);
          await dialog
            .getByRole("button", { name: "Pause online orders", exact: true })
            .click();
          await expect(dialog).toBeHidden();
          await expect(
            ordering.card().getByText(/^Paused · resumes /)
          ).toBeVisible({ timeout: 15_000 });
          await expect(
            ordering.uberRow().getByText("Taking Uber Eats orders", {
              exact: true,
            })
          ).toBeVisible();
          const paused = await status();
          expect(paused.state).toBe("PAUSED");
          expect(new Date(paused.pausedUntil ?? "").getTime()).toBeGreaterThan(
            Date.now() + 25 * 60_000
          );
          expect((await uberRowOf())?.mode).toBe("TAKING_ORDERS");
          expect(
            (await fakeStoreCalls(uberStore)).filter(
              (c) => c.method === "pushStoreStatus" && c.at >= since
            )
          ).toEqual([]);

          await expect(ordering.resumeButton()).toHaveText("Resume now");
          await ordering.resumeButton().click();
          await expect(ordering.card().getByText(open)).toBeVisible({
            timeout: 15_000,
          });
          await expect(page().getByRole("dialog")).toHaveCount(0);
          expect((await status()).state).toBe("OPEN");
        }
      );

      await allure.step(
        "The Uber Eats row: the same four, and its untimed choice asks too",
        async () => {
          const row = ordering.uberRow();
          await expect(
            row.getByText("Taking Uber Eats orders", { exact: true })
          ).toBeVisible();
          await expect(ordering.uberPauseButton()).toHaveText(
            "Pause Uber Eats orders"
          );
          await ordering.uberPauseButton().click();
          const labels = await ordering.choiceLabels();
          expect(labels).toHaveLength(4);
          expect(labels[3]).toBe("Until I turn it back on");
          await ordering.choice("Until I turn it back on").click();
          const dialog = ordering.confirmDialog(ordering.UBER_CONFIRM_TITLE);
          await expect(dialog).toBeVisible();
          await ordering.cancelIn(dialog).click();
          await expect(dialog).toBeHidden();
          expect((await uberRowOf())?.mode).toBe("TAKING_ORDERS");
        }
      );

      await allure.step(
        "1 hour pauses Uber Eats only; the row then offers Resume only",
        async () => {
          await ordering.uberPauseButton().click();
          await ordering.choice("1 hour").click();
          await expect(
            ordering.uberRow().getByText(/^Uber Eats orders paused until /)
          ).toBeVisible({ timeout: 15_000 });
          await expect(page().getByRole("dialog")).toHaveCount(0);
          await expect(ordering.uberPauseButton()).toHaveCount(0);
          await expect(ordering.uberResumeButton()).toHaveText("Resume now");
          // The restaurant itself still takes orders.
          await expect(ordering.card().getByText(open)).toBeVisible();
          const row = await uberRowOf();
          expect(row?.mode).toBe("PAUSED");
          await expect
            .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
            .toMatchObject({
              intent: "OFFLINE",
              offlineUntil: new Date(row?.pausedUntil ?? "").toISOString(),
            });
        }
      );

      await allure.step("Resume brings Uber Eats back", async () => {
        await ordering.uberResumeButton().click();
        await expect(
          ordering.uberRow().getByText("Taking Uber Eats orders", {
            exact: true,
          })
        ).toBeVisible({ timeout: 15_000 });
        await expect(ordering.uberPauseButton()).toBeVisible();
        expect((await uberRowOf())?.mode).toBe("TAKING_ORDERS");
        await expect
          .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
          .toMatchObject({ intent: "ONLINE", offlineUntil: null });
      });
    });

    test("TC-2421: 'Rest of today' asks with the Uber Eats box ticked; confirmed, Uber Eats pauses with the same end, and Resume now lifts only the main pause", async () => {
      await allure.description(
        "Store status → Pause online orders → 'Rest of today (until …)' asks 'Pause online orders?' with " +
          "'How long: Rest of today (until …).' and 'Also pause Uber Eats orders for the same time' ticked " +
          "to start (the server's default for this choice), with its line. Confirmed: the card is paused, " +
          "the Uber Eats row reads 'Uber Eats orders paused until …', the server has the store's own pause " +
          "ending exactly when the main one does, and the store is told OFFLINE until then. Under Resume " +
          "the card says Uber Eats stays paused, and the row's button is named 'Resume Uber Eats orders'. " +
          "Resume now lifts the main pause only: the row stays paused. The row's Resume ends it (told ONLINE)."
      );
      const ordering = createOrderingPausePage(page());
      const open = /^Open · taking online orders$/;
      await ordering.gotoStoreStatus(restaurantId);
      await expect(ordering.card().getByText(open)).toBeVisible();
      expect((await uberRowOf())?.mode).toBe("TAKING_ORDERS");

      let end = "";
      await allure.step(
        "Rest of today asks with the box ticked; confirmed, both pause with the same end",
        async () => {
          await ordering.pauseButton().click();
          await ordering.choice(/^Rest of today \(until .+\)$/).click();
          const dialog = ordering.confirmDialog(
            ordering.MAIN_TIMED_CONFIRM_TITLE
          );
          await expect(dialog).toBeVisible();
          await expect(
            dialog.getByText(/^How long: Rest of today \(until .+\)\.$/)
          ).toBeVisible();
          await expect(ordering.alsoPauseBox(dialog)).toBeChecked();
          await expect(ordering.alsoPauseHint(dialog)).toHaveText(HINT_TIMED);
          await dialog
            .getByRole("button", { name: "Pause online orders", exact: true })
            .click();
          await expect(dialog).toBeHidden();
          await expect(
            ordering.card().getByText(/^Paused · resumes /)
          ).toBeVisible({ timeout: 15_000 });
          await expect(
            ordering.uberRow().getByText(/^Uber Eats orders paused until /)
          ).toBeVisible({ timeout: 15_000 });
          const view = await status();
          expect(view.state).toBe("PAUSED");
          end = view.pausedUntil ?? "";
          expect(new Date(end).getTime()).toBeGreaterThan(Date.now());
          const row = view.marketplaces.find((r) => r.connectionId === uberId);
          expect(row?.mode).toBe("PAUSED");
          expect(row?.pausedUntil).toBe(end);
          await expect
            .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
            .toMatchObject({
              intent: "OFFLINE",
              offlineUntil: new Date(end).toISOString(),
            });
        }
      );

      await allure.step(
        "Resume now lifts only the main pause; the row's Resume ends the other",
        async () => {
          await expect(
            ordering.card().getByTestId("ordering-resume-note")
          ).toHaveText(
            /^Uber Eats orders stay paused until .+, because the Uber Eats pause is still on\.$/
          );
          await expect(ordering.uberResumeButton()).toHaveText(
            "Resume Uber Eats orders"
          );
          await ordering.resumeButton().click();
          await expect(ordering.card().getByText(open)).toBeVisible({
            timeout: 15_000,
          });
          await expect(
            ordering.uberRow().getByText(/^Uber Eats orders paused until /)
          ).toBeVisible();
          await expect(ordering.uberResumeButton()).toHaveText("Resume now");
          const row = await uberRowOf();
          expect(row?.mode).toBe("PAUSED");
          expect(row?.pausedUntil).toBe(end);

          await ordering.uberResumeButton().click();
          await expect(
            ordering.uberRow().getByText("Taking Uber Eats orders", {
              exact: true,
            })
          ).toBeVisible({ timeout: 15_000 });
          expect((await uberRowOf())?.mode).toBe("TAKING_ORDERS");
          await expect
            .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
            .toMatchObject({ intent: "ONLINE", offlineUntil: null });
        }
      );
    });

    test("TC-2412: the Uber Eats card has no 30-day line; 'Take Uber Eats orders on the Uber tablet instead' asks, Cancel changes nothing, and confirming hands the orders over until they are taken back", async () => {
      await allure.description(
        "Store Settings → Connections → Delivery apps. The Uber Eats card reads 'Orders come to RestauNax', " +
          "says nothing about a 30-day sign-in or an authorization, and shows no 'Last webhook' or 'Store ID'; " +
          "Details opens the Uber Eats store number. The card carries the Uber Eats pause row. With Uber Eats " +
          "orders paused, 'Take Uber Eats orders on the Uber tablet instead' (with its hint pointing to the " +
          "real pause) asks first: customers can still order on Uber Eats, and this also ends the Uber Eats " +
          "pause. Cancel sends nothing: the orders still come to RestauNax and the pause is still on. " +
          "Asked again and confirmed ('Use the Uber tablet'): the card reads 'Orders go to the Uber tablet', " +
          "its row 'Uber Eats orders go to the Uber tablet' with no pause button, and offers 'Take Uber Eats " +
          "orders on RestauNax again'; the Uber Eats pause is over and the fake store was switched off. " +
          "Taking them back (no question) brings the card back to 'Orders come to RestauNax', taking Uber " +
          "Eats orders, and the store is switched on again."
      );
      const market = createMarketplacesPage(page());
      const card = market.uberCard();
      // The question says what letting go does to a paused store.
      const paused = await pauseMarketplaceOrdersRaw(
        ownerToken,
        restaurantId,
        uberId,
        { choice: "UNTIL_RESUMED" }
      );
      expect(paused.status, JSON.stringify(paused.data)).toBe(200);

      await allure.step(
        "The card says where the orders go, and only that",
        async () => {
          await market.gotoConnections(restaurantId);
          await expect(
            market.uberCardChip("Orders come to RestauNax")
          ).toBeVisible({
            timeout: 20_000,
          });
          await expect(
            card.getByText(
              /30 days|30-day|re-?authori[sz]|authori[sz]ation|Last webhook|Store ID/i
            )
          ).toHaveCount(0);
          await expect(
            card.getByText(
              "New orders arrive on your POS. Keep your Uber tablet in the restaurant as a backup.",
              { exact: true }
            )
          ).toBeVisible();
          // Each action has a line under it saying what it does.
          for (const line of [
            market.HINTS.reconnect,
            market.HINTS.handOver,
            market.HINTS.disconnect,
          ])
            await expect(market.hint(line), line).toBeVisible();
          await expect(market.takeBackHint()).toHaveCount(0);
          await expect(market.uberPauseRow()).toBeVisible();
          await expect(
            market
              .uberPauseRow()
              .getByText("Uber Eats orders paused until you turn it back on", {
                exact: true,
              })
          ).toBeVisible();
        }
      );

      await allure.step("Details holds the store number", async () => {
        await expect(market.detailsButton()).toHaveText("Details");
        await expect(market.detailsButton()).toHaveAttribute(
          "aria-expanded",
          "false"
        );
        await market.detailsButton().click();
        await expect(market.detailsButton()).toHaveAttribute(
          "aria-expanded",
          "true"
        );
        await expect(
          card.getByText("Uber Eats store number (support may ask for it):", {
            exact: false,
          })
        ).toContainText(uberStore);
        await market.detailsButton().click();
      });

      await allure.step(
        "Handing the orders to the Uber tablet asks first; Cancel sends nothing",
        async () => {
          await expect(market.handOverHint()).toBeVisible();
          const sent: string[] = [];
          const watch = (req: { method(): string; url(): string }) => {
            if (
              req.method() === "POST" &&
              req.url().includes(`/api/marketplace/connections/${uberId}/`)
            )
              sent.push(req.url());
          };
          page().on("request", watch);
          try {
            await market.handOverButton().click();
            const dialog = market.handOverDialog();
            await expect(dialog).toBeVisible();
            await expect(dialog).toContainText(
              "Customers can still order on Uber Eats."
            );
            await expect(dialog).toContainText(
              "This does not close your store on Uber Eats."
            );
            await expect(dialog).toContainText(
              "This also ends the Uber Eats pause, so your Uber Eats store opens again."
            );
            await expect(
              dialog.getByRole("button", {
                name: "Use the Uber tablet",
                exact: true,
              })
            ).toBeVisible();
            await dialog
              .getByRole("button", { name: "Cancel", exact: true })
              .click();
            await expect(dialog).toBeHidden();
          } finally {
            page().off("request", watch);
          }
          expect(sent).toEqual([]);
          await expect(
            market.uberCardChip("Orders come to RestauNax")
          ).toBeVisible();
          await expect(market.handOverButton()).toBeVisible();
          const list = await connectionsRaw(ownerToken, restaurantId);
          expect(
            (list.data.connections ?? []).find((c) => c.id === uberId)
          ).toMatchObject({ status: "CONNECTED", integrationEnabled: true });
          expect((await uberRowOf())?.mode).toBe("PAUSED");
        }
      );

      /** The provisioning calls the fake Uber Eats store got since `at`. */
      const provisioningSince = async (at: string) =>
        (await fakeStoreCalls(uberStore))
          .filter(
            (c) =>
              ["disable", "enable", "provision"].includes(c.method) &&
              c.at >= at
          )
          .map((c) => c.method);

      await allure.step(
        "Confirmed: the orders go to the Uber tablet, and the Uber Eats pause is over",
        async () => {
          const since = new Date().toISOString();
          await market.handOverButton().click();
          const dialog = market.handOverDialog();
          await expect(dialog).toBeVisible();
          await dialog
            .getByRole("button", { name: "Use the Uber tablet", exact: true })
            .click();
          await expect(dialog).toBeHidden();
          await expect(
            market.uberCardChip("Orders go to the Uber tablet")
          ).toBeVisible({ timeout: 30_000 });
          await expect(market.takeBackButton()).toBeVisible();
          await expect(market.takeBackHint()).toBeVisible();
          await expect(market.handOverButton()).toHaveCount(0);
          await expect(market.handOverHint()).toHaveCount(0);
          // Disconnect now says the orders keep ringing on the tablet.
          await expect(
            market.hint(market.HINTS.disconnectOnTablet)
          ).toBeVisible();
          await expect(market.hint(market.HINTS.disconnect)).toHaveCount(0);
          await expect(
            market
              .uberPauseRow()
              .getByText("Uber Eats orders go to the Uber tablet", {
                exact: true,
              })
          ).toBeVisible({ timeout: 15_000 });
          await expect(market.uberPauseRow().getByRole("button")).toHaveCount(
            0
          );
          // No "may still show closed" warning: the store was reopened first.
          await expect(
            card.getByText(/may still show your store as closed/)
          ).toHaveCount(0);
          const list = await connectionsRaw(ownerToken, restaurantId);
          expect(
            (list.data.connections ?? []).find((c) => c.id === uberId)
          ).toMatchObject({ status: "PAUSED", integrationEnabled: false });
          expect(await uberRowOf()).toMatchObject({
            mode: "ON_MARKETPLACE_TABLET",
            pausedUntil: null,
          });
          expect(await provisioningSince(since)).toEqual(["disable"]);
        }
      );

      await allure.step(
        "Taken back: the orders come to RestauNax again",
        async () => {
          const since = new Date().toISOString();
          await market.takeBackButton().click();
          await expect(market.handOverDialog()).toHaveCount(0);
          await expect(
            market.uberCardChip("Orders come to RestauNax")
          ).toBeVisible({ timeout: 30_000 });
          await expect(market.handOverButton()).toBeVisible();
          await expect(market.handOverHint()).toBeVisible();
          await expect(market.takeBackHint()).toHaveCount(0);
          await expect(market.hint(market.HINTS.disconnect)).toBeVisible();
          await expect(
            market.uberPauseRow().getByText("Taking Uber Eats orders", {
              exact: true,
            })
          ).toBeVisible({ timeout: 15_000 });
          const list = await connectionsRaw(ownerToken, restaurantId);
          expect(
            (list.data.connections ?? []).find((c) => c.id === uberId)
          ).toMatchObject({ status: "CONNECTED", integrationEnabled: true });
          expect((await uberRowOf())?.mode).toBe("TAKING_ORDERS");
          expect(await provisioningSince(since)).toEqual([
            "enable",
            "provision",
          ]);
        }
      );
    });

    test("TC-2413: an Uber Eats order shows its Uber Eats code, and Ready on a pickup order never mentions a courier", async () => {
      await allure.description(
        "The injected Uber Eats pickup order's sheet shows the chip 'Uber Eats code <code>' (Uber's own " +
          "code, the one a courier or the customer reads out), 'If nobody answers in time, Uber Eats " +
          "cancels the order.' under the decision, and 'Check with Uber Eats' with its hint that it " +
          "changes nothing on Uber Eats. Accepted and Preparing, Mark as Ready asks " +
          "'Mark this Uber Eats order ready?' with 'Uber Eats will tell the customer their food is ready.' and " +
          "the hedged 'After this you may not be able to cancel the order from here.' (Uber said nothing " +
          "about cancelling); nothing on the question or the sheet speaks of a courier. Not yet changes " +
          "nothing and tells Uber nothing; Yes, it's ready marks it Ready and tells Uber."
      );
      const market = createMarketplacesPage(page());
      const orders = createOwnerOrdersPage(page());
      // What the fake marketplace was told about this order.
      const readyPushes = async () =>
        (
          await e2e<{ method: string; args: Record<string, unknown> }[]>(
            "marketplace-calls",
            { orderId: injected.orderId }
          )
        ).filter(
          (c) =>
            c.method === "pushOrderStatus" &&
            c.args.status === "READY_FOR_PICKUP"
        ).length;

      await allure.step(
        "The sheet shows Uber's code and says things in plain words",
        async () => {
          await orders.gotoOrderDetail(restaurantId, injected.orderId);
          const sheet = orders.detailSheet();
          await expect(sheet).toBeVisible({ timeout: 20_000 });
          await expect(market.uberCodeChip()).toHaveText(
            `Uber Eats code ${injected.externalDisplayId}`
          );
          // What silence does, on an Uber Eats order awaiting a decision.
          await expect(
            page().getByText(
              "If nobody answers in time, Uber Eats cancels the order.",
              { exact: true }
            )
          ).toBeVisible();
          // "Check with Uber Eats" (it was "Sync with Uber Eats") says it
          // changes nothing there.
          await expect(
            sheet.getByRole("button", {
              name: "Check with Uber Eats",
              exact: true,
            })
          ).toBeVisible();
          await expect(
            sheet.getByText(
              "Asks Uber Eats how this order stands now. It doesn't change anything on Uber Eats.",
              { exact: true }
            )
          ).toBeVisible();
          await expect(sheet.getByText(/\bSync with\b/)).toHaveCount(0);
        }
      );

      await allure.step("Accept, then Preparing", async () => {
        await market.prepChip(15).click();
        await market.acceptButton().click();
        await expect(orders.statusChip()).toHaveText("Confirmed", {
          timeout: 30_000,
        });
        await orders.clickMarkAsNext();
        await expect(orders.statusChip()).toHaveText("Preparing", {
          timeout: 30_000,
        });
      });

      const before = await readyPushes();
      await allure.step(
        "The Ready question: the customer, never a courier; Not yet changes nothing",
        async () => {
          await expect(orders.markAsNextButton()).toHaveText("Mark as Ready");
          await orders.clickMarkAsNext();
          const dialog = market.readyDialog();
          await expect(dialog).toBeVisible();
          await expect(dialog).toContainText(
            "Uber Eats will tell the customer their food is ready."
          );
          await expect(dialog).toContainText(
            "After this you may not be able to cancel the order from here."
          );
          await expect(dialog.getByText(/courier/i)).toHaveCount(0);
          await expect(orders.detailSheet().getByText(/courier/i)).toHaveCount(
            0
          );
          await market.readyNotYetButton().click();
          await expect(dialog).toBeHidden();
          await expect(orders.statusChip()).toHaveText("Preparing");
          expect(await readyPushes()).toBe(before);
          const order = await getOrderByIdRaw(ownerToken, injected.orderId);
          expect((order.data as { status?: string }).status).toBe("PREPARING");
        }
      );

      await allure.step(
        "Yes, it's ready: Ready, and Uber is told",
        async () => {
          await orders.clickMarkAsNext();
          await expect(market.readyDialog()).toBeVisible();
          await market.readyYesButton().click();
          await expect(orders.statusChip()).toHaveText("Ready", {
            timeout: 30_000,
          });
          await expect.poll(readyPushes, { timeout: 30_000 }).toBe(before + 1);
        }
      );
    });

    test("TC-2413: the tax on an Uber Eats order reads 'Uber Eats collects and pays it'", async () => {
      await allure.description(
        "An Uber Eats order arrives the way Uber sends it: subtotal $26.24, tax $1.23, total $26.24 (Uber " +
          "collects and pays the tax, so the total leaves it out). The server's breakdown moves the tax to an " +
          "info line, MARKETPLACE_TAX 'Tax (Uber Eats collects and pays it): $1.23', with no TAX line in the " +
          "totals and TOTAL $26.24. The sheet shows the same: the info line, a Total of $26.24 (never " +
          "$27.47), and no tax line added into the money."
      );
      const made = await e2e<Injected>("marketplace-order", {
        restaurantId,
        fulfillment: "PICKUP",
        tax: 1.23,
      });
      const order = await getOrderByIdRaw(ownerToken, made.orderId);
      expect(order.status, JSON.stringify(order.data)).toBe(200);
      const stored = order.data as {
        subtotal?: number;
        tax?: number;
        total?: number;
        breakdown?: {
          totals?: { kind: string; label: string; amount: number }[];
          info?: { kind: string; label: string; amount: number }[];
        };
      };
      // Not a skip: a backend whose action ignores `tax` fails here, by name.
      expect(
        stored.tax,
        "the e2e action marketplace-order did not store the tax it was given (RestauNax 81e66ceeb added `tax`)"
      ).toBe(1.23);
      expect(stored.subtotal).toBe(26.24);
      expect(stored.total).toBe(26.24);

      await allure.step(
        "The server's breakdown: an info line, not a total",
        async () => {
          const totals = stored.breakdown?.totals ?? [];
          expect(totals.find((l) => l.kind === "TAX")).toBeUndefined();
          expect(totals.find((l) => l.kind === "TOTAL")?.amount).toBe(26.24);
          expect(
            (stored.breakdown?.info ?? []).find(
              (l) => l.kind === "MARKETPLACE_TAX"
            )
          ).toMatchObject({
            label: "Tax (Uber Eats collects and pays it): $1.23",
            amount: 1.23,
          });
        }
      );

      await allure.step("The sheet says the same", async () => {
        const orders = createOwnerOrdersPage(page());
        await orders.gotoOrderDetail(restaurantId, made.orderId);
        const sheet = orders.detailSheet();
        await expect(
          sheet.getByText("Tax (Uber Eats collects and pays it): $1.23", {
            exact: true,
          })
        ).toBeVisible({ timeout: 20_000 });
        const lines = await readDashboardLines(sheet);
        const total = lines.find((l) => /^Total$/i.test(l.label));
        expect(total?.amount, JSON.stringify(lines)).toBe(26.24);
        expect(
          lines.map((l) => l.amount),
          JSON.stringify(lines)
        ).not.toContain(27.47);
        expect(
          lines.filter((l) => /^Tax\b/i.test(l.label)),
          JSON.stringify(lines)
        ).toEqual([]);
      });
    });

    test("TC-2422: Close Day asks to stop every order until the next opening and to pause Uber Eats too (ticked); closed with the box ticked, Uber Eats is paused until the opening", async () => {
      test.setTimeout(180_000);
      await allure.description(
        "Open 6:00 AM – 10:00 PM. Daily Report → Close Day → the last step: the switch 'Stop orders on your " +
          "website, app, phone, registers and kiosks until the next opening?' is on, and under it 'Also pause " +
          "Uber Eats orders for the same time' is ticked to start, with the server's line 'Uber Eats customers " +
          "can't order from you until your next opening time.' Closed as it is: the day is closed for the " +
          "night, the server has the Uber Eats store's own pause ending at the night's end, the store is told " +
          "OFFLINE until it, and Store status's Uber Eats row reads 'Uber Eats orders paused until …'."
      );
      const report = createOwnerDailyReportPage(page());
      const ordering = createOrderingPausePage(page());
      // Real hours: a restaurant open around the clock reopens "now", so its
      // night (and the Uber Eats pause with it) would end at once.
      await setHours(false);
      try {
        // The store takes orders here, its own pause off: the box is offered.
        await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId);
        await resumeOrderingRaw(ownerToken, restaurantId);
        expect((await uberRowOf())?.mode).toBe("TAKING_ORDERS");

        await report.gotoDailyReport(restaurantId);
        const dialog = await report.openCloseDayWizard();
        await allure.step(
          "The last step asks to stop every order, and to pause Uber Eats too, ticked",
          async () => {
            await dialog.getByRole("button", { name: "Next" }).click();
            await dialog.getByRole("button", { name: "Next" }).click();
            const pauseSwitch = report.closeDayPauseSwitch(dialog);
            await expect(pauseSwitch).toBeChecked();
            // The switch is named by the question.
            await expect(pauseSwitch).toHaveAccessibleName(
              report.CLOSE_DAY_PAUSE_LABEL
            );
            await expectSeenByUser(
              dialog.getByText(report.CLOSE_DAY_PAUSE_LABEL, { exact: true }),
              "the close-day question"
            );
            await expectSeenByUser(
              report.closeDayAlsoPauseBox(dialog),
              "the Also pause Uber Eats box"
            );
            await expect(report.closeDayAlsoPauseBox(dialog)).toBeChecked();
            await expect(report.closeDayAlsoPauseHint(dialog)).toHaveText(
              HINT_DAY_CLOSE
            );
          }
        );

        await allure.step(
          "Closed with the box ticked: the night is closed and Uber Eats is paused until the opening",
          async () => {
            await dialog
              .getByRole("button", { name: "Close Day", exact: true })
              .click();
            await expect(dialog).toBeHidden({ timeout: 20_000 });
            const view = await status();
            expect(view.state).toBe("CLOSED_FOR_NIGHT");
            const reopens = view.nightResumesAt ?? "";
            expect(new Date(reopens).getTime()).toBeGreaterThan(Date.now());
            const row = view.marketplaces.find(
              (r) => r.connectionId === uberId
            );
            expect(row?.mode).toBe("PAUSED");
            expect(row?.pausedUntil).toBe(reopens);
            await expect
              .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
              .toMatchObject({
                intent: "OFFLINE",
                offlineUntil: new Date(reopens).toISOString(),
              });
            await ordering.gotoStoreStatus(restaurantId);
            await expect(
              ordering.uberRow().getByText(/^Uber Eats orders paused until /)
            ).toBeVisible({ timeout: 15_000 });
          }
        );
      } finally {
        await resumeOrderingRaw(ownerToken, restaurantId).catch(() => {});
        await resumeMarketplaceOrdersRaw(
          ownerToken,
          restaurantId,
          uberId
        ).catch(() => {});
        await setHours(true);
      }
    });
  }
);

test.describe(
  "Owner — the sold-out dialog's Uber Eats line, only where it is true (UI)",
  { tag: ["@pause-and-uber-eats", "@marketplace-orders"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenants)"
    );

    const runId = generateRunId();
    let adminToken = "";
    let ownerToken = "";
    let restaurantId = "";
    let burgerId = "";
    let uberId = "";
    let marketplacePresent = false;
    let backendPresent = false;
    let dashboardPresent = false;
    let session: UiLoginSession | undefined;

    const page = (): Page => {
      if (!session) throw new Error("no browser session");
      return session.page;
    };

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(240_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      marketplacePresent = await probeMarketplaceOrders(adminToken);
      dashboardPresent = await probePauseAndUberEatsDashboard();
      if (!marketplacePresent || !dashboardPresent) return;
      const tenant = await mintTenant(adminToken, `${runId}so`);
      restaurantId = tenant.restaurantId;
      ownerToken = tenant.accessToken;
      backendPresent = await probePauseAndUberEats(ownerToken, restaurantId);
      if (!backendPresent) return;
      const mains = await createMenuGroupNamed(ownerToken, "Mains", {
        restaurantId,
      });
      burgerId = (await createMenuItemFull(ownerToken, mains.id, "Burger", 12))
        .id;
      // Not on the fake store's menu (Burger, Salad, Fries, Beer, Water…), so
      // nothing ever matches it.
      await createMenuItemFull(ownerToken, mains.id, "Lemon Tart", 4);
      session = await loginViaUi(browser, tenant.email, tenant.password);
    });

    test.afterAll(async () => {
      await removeTenant(adminToken, ownerToken, restaurantId);
      if (session) await session.context.close().catch(() => {});
    });

    test.beforeEach(async () => {
      requireRelease("marketplaceOrders", marketplacePresent);
      requireRelease("pauseAndUberEatsDashboard", dashboardPresent);
      requireRelease("pauseAndUberEats", backendPresent);
      await allure.label("feature", "Pause orders and Uber Eats");
      await allure.label("severity", "normal");
      await page().setViewportSize(DESKTOP);
    });

    test("TC-2414: the sold-out dialog shows the Uber Eats line where it is true: for an unmatched dish on a live store, for every dish once the orders go to the Uber tablet, never without a connection", async () => {
      await allure.description(
        "Without a delivery app, marking a dish sold out asks where, with no Uber Eats line. With the fake " +
          "Uber Eats store connected (orders come here, its menu is Uber's own, none of ours sent), the " +
          "Burger matched to one of Uber's dishes and the Lemon Tart not: the server's menu read gives the Lemon Tart " +
          "the line and the Burger none; the dialog shows 'Uber Eats is not updated when you mark this item " +
          "sold out. Mark it sold out on your Uber tablet or in Uber Eats Manager too.' for the Lemon Tart (not " +
          "for an in-person only mark) and nothing for the Burger. Once the orders are handed to the Uber " +
          "tablet (the store PAUSED, the sold-out sync off), the read carries the store-wide 'This does not " +
          "reach Uber Eats…' and no per-dish line, and the dialog shows it for both dishes (not for an " +
          "in-person only mark). Cancel saves nothing."
      );
      const menu = createMenuAvailabilityPage(page());
      const reachNote = () =>
        page().getByTestId("unavailable-scope-reach-note");
      const scopeDialog = (name: string) =>
        page().getByRole("dialog", { name: `Mark "${name}" as sold out?` });
      /** Open the dialog for a dish, read it, and Cancel (nothing saved). */
      const openAndCancel = async (
        name: string,
        check: () => Promise<void>
      ) => {
        await menu.availabilitySwitch("Mains", name).click();
        const dialog = scopeDialog(name);
        await expect(dialog).toBeVisible({ timeout: 10_000 });
        await check();
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(dialog).toBeHidden();
        await expect(menu.availabilitySwitch("Mains", name)).toBeChecked();
      };
      const openMenu = async () => {
        await menu.goto(restaurantId);
        await menu.expandCategory("Mains");
      };
      /** The owner's own menu read, as the Menu page asks for it. */
      const ownerMenuRead = async () => {
        const res = await apiRequestRaw<{
          soldOutNote?: string;
          menus?: {
            groups?: { items?: { name: string; soldOutNote?: string }[] }[];
          }[];
        }>(
          "GET",
          `/menu/restaurants/${restaurantId}/menus?channel=owner`,
          undefined,
          ownerToken
        );
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        return {
          soldOutNote: res.data.soldOutNote,
          items: (res.data.menus ?? []).flatMap((m) =>
            (m.groups ?? []).flatMap((g) => g.items ?? [])
          ),
        };
      };

      await allure.step("No delivery app: no Uber Eats line", async () => {
        await openMenu();
        for (const name of ["Burger", "Lemon Tart"])
          await openAndCancel(name, async () => {
            await expect(reachNote()).toHaveCount(0);
          });
      });

      await allure.step(
        "Uber Eats connected; the Burger matched to their burger",
        async () => {
          // The fake store, made with an order (its dishes are House Salad
          // e2e-item-1 and Big Apple Burger e2e-item-2). Pairing e2e-item-2
          // with our Burger also re-matches the store's own menu, the fake's
          // default (Burger, Salad, Fries, Beer, Water), by name: our Burger
          // is matched either way; the Lemon Tart never is.
          await e2e("marketplace-order", {
            restaurantId,
            fulfillment: "PICKUP",
          });
          const list = await connectionsRaw(ownerToken, restaurantId);
          const uber = (list.data.connections ?? []).find(
            (c) => c.platform === "UBER_EATS"
          );
          expect(uber, JSON.stringify(list.data)).toBeTruthy();
          uberId = uber?.id ?? "";
          const paired = await apiRequestRaw(
            "POST",
            `/api/marketplace/connections/${uber?.id}/pair-item`,
            { externalId: "e2e-item-2", menuItemId: burgerId },
            ownerToken
          );
          expect(paired.status, JSON.stringify(paired.data)).toBe(200);

          // What the server says, item by item: the line is true only for
          // the unmatched dish.
          const read = await ownerMenuRead();
          expect(
            read.items.find((i) => i.name === "Lemon Tart")?.soldOutNote
          ).toBe(ITEM_SOLD_OUT_NOTE);
          expect(read.items.find((i) => i.name === "Burger")?.soldOutNote).toBe(
            undefined
          );
          // A live store: no store-wide line.
          expect(read.soldOutNote).toBe(undefined);
        }
      );

      await allure.step(
        "The dialog: the line for the unmatched Lemon Tart, none for the matched Burger",
        async () => {
          await openMenu();
          await openAndCancel("Lemon Tart", async () => {
            await expect(reachNote()).toHaveText(ITEM_SOLD_OUT_NOTE);
            // An in-person only mark isn't meant to reach Uber Eats.
            await scopeDialog("Lemon Tart")
              .getByRole("radio", { name: /^In-person orders only/ })
              .check();
            await expect(reachNote()).toHaveCount(0);
            await scopeDialog("Lemon Tart")
              .getByRole("radio", { name: /^Everywhere/ })
              .check();
            await expect(reachNote()).toHaveText(ITEM_SOLD_OUT_NOTE);
          });
          await openAndCancel("Burger", async () => {
            await expect(reachNote()).toHaveCount(0);
          });
        }
      );

      await allure.step(
        "Uber Eats orders on the Uber tablet: no mark reaches Uber Eats, for any dish",
        async () => {
          // Handed over (PAUSED): the sold-out sync never runs for it.
          const handed = await handOverToTabletRaw(ownerToken, uberId);
          expect(handed.status, JSON.stringify(handed.data)).toBe(200);
          expect(handed.data.connection?.status).toBe("PAUSED");
          const read = await ownerMenuRead();
          expect(read.soldOutNote).toBe(STORE_SOLD_OUT_NOTE);
          expect(
            read.items.filter((i) => i.soldOutNote !== undefined),
            "a store-wide line, not one per dish"
          ).toEqual([]);
          await openMenu();
          for (const name of ["Burger", "Lemon Tart"])
            await openAndCancel(name, async () => {
              await expect(reachNote()).toHaveText(STORE_SOLD_OUT_NOTE);
              await scopeDialog(name)
                .getByRole("radio", { name: /^In-person orders only/ })
                .check();
              await expect(reachNote()).toHaveCount(0);
            });
          const back = await takeBackFromTabletRaw(ownerToken, uberId);
          expect(back.status, JSON.stringify(back.data)).toBe(200);
        }
      );
    });
  }
);
