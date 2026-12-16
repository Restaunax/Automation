/**
 * 47-pause-and-uber-eats.spec.ts — the owner's screens for pausing orders,
 * pausing Uber Eats on its own, and the Uber Eats words (TC-2395 → TC-2398;
 * RestauNax feat/marketplace-menu-stage, the Uber Eats orders-only launch).
 *
 * The fake Uber Eats store (`POST /api/e2e/marketplace-order`) stands in for
 * Uber: what it was told is read back through `marketplace-calls`.
 *
 * TC-2395 Store status: Pause orders offers the four choices from the server
 *         (30 minutes, 1 hour, Rest of today, Until I turn it back on) with
 *         the line about the Uber Eats store; only "Until I turn it back on"
 *         asks (it names every channel the pause stops, Uber Eats too), and
 *         Cancel pauses nothing; 30 minutes pauses at once; Resume now never
 *         asks. The Uber Eats row pauses on its own (its untimed choice asks
 *         too), then offers Resume only, and resumes; the store is told
 *         OFFLINE, then ONLINE.
 * TC-2396 The Uber Eats card: "Orders come to RestauNax", no 30-day or
 *         sign-in line, no "Last webhook" or "Store ID" (the store number
 *         sits under Details), the Uber Eats pause row on the card, and
 *         "Take Uber Eats orders on the Uber tablet instead" with its hint;
 *         pressing it asks (customers can still order; it ends the Uber Eats
 *         pause), and Cancel changes nothing and sends nothing.
 * TC-2397 An Uber Eats order shows "Uber Eats code …"; on a pickup order the
 *         Ready question never mentions a courier, Not yet changes nothing
 *         and tells Uber nothing, Yes marks it Ready. A second test reads
 *         the tax line, "Tax (Uber Eats collects and pays it): $X", and runs
 *         only where the e2e action can make a taxed Uber Eats order (see
 *         its skip reason).
 * TC-2398 The sold-out dialog's Uber Eats line, where it is true: none
 *         without a connection; with a live store that does not take our
 *         menu, a dish matched to one of theirs gets no line (its mark
 *         reaches Uber Eats) and an unmatched dish gets "Uber Eats is not
 *         updated when you mark this item sold out…" (not for an in-person
 *         only mark).
 *
 * Two throwaway tenants (fresh owner, one published restaurant each): one
 * with the fake Uber Eats store for TC-2395..2397, and one that starts with
 * none for TC-2398. Removed in afterAll after the connections are let go.
 *
 * Deploy gates: `RELEASED_ON_QA.pauseAndUberEats` (backend) and
 * `pauseAndUberEatsDashboard` (these screens), and `marketplaceOrders` for
 * the fake store. `@pause-and-uber-eats`.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createMarketplacesPage } from "../../../pages/dashboard/owner/MarketplacesPage";
import { createOrderingPausePage } from "../../../pages/dashboard/owner/OrderingPausePage";
import { createOwnerOrdersPage } from "../../../pages/dashboard/owner/OwnerOrdersPage";
import { createMenuAvailabilityPage } from "../../../pages/dashboard/restaurant/MenuManagementPage";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { e2e } from "../../../utils/e2eSupport";
import { DESKTOP } from "../../../utils/humanQa";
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
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import { connectionsRaw } from "../../../utils/marketplaceMenuApi";
import {
  lastStorePush,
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
const ITEM_SOLD_OUT_NOTE =
  "Uber Eats is not updated when you mark this item sold out. Mark it sold out on your Uber tablet or in Uber Eats Manager too.";
const MAIN_PAUSE_NOTE =
  "This also closes your store on Uber Eats. Uber Eats can take a few minutes to show it closed. Uber Eats orders that still come in while Uber catches up are refused for you.";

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

      // The fake Uber Eats store, made with a pickup order (TC-2397's).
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

    test("TC-2395: Store status offers the four choices, only 'Until I turn it back on' asks, Resume now doesn't; the Uber Eats row pauses and resumes", async () => {
      await allure.description(
        "Store status → Pause orders lists '30 minutes', '1 hour', 'Rest of today (until …)' and 'Until I " +
          "turn it back on', with the server's line that this also closes the Uber Eats store. 'Until I " +
          "turn it back on' asks first, naming every channel the pause stops (website, app, kiosk, POS, " +
          "phone and Uber Eats); Cancel pauses nothing. '30 minutes' pauses at once (no question), and " +
          "Resume now resumes at once. The Uber Eats row: Pause Uber Eats orders offers the same four, its " +
          "untimed choice asks too (Cancel changes nothing); '1 hour' pauses Uber Eats only (the store is " +
          "told OFFLINE until that end), the row then offers Resume only, and Resume brings Uber Eats back " +
          "(told ONLINE)."
      );
      const ordering = createOrderingPausePage(page());
      const open = /^Open · taking orders$/;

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
        "Only 'Until I turn it back on' asks; Cancel pauses nothing",
        async () => {
          await ordering.choice("Until I turn it back on").click();
          const dialog = ordering.confirmDialog(ordering.MAIN_CONFIRM_TITLE);
          await expect(dialog).toBeVisible();
          await expect(
            dialog.getByText(
              "New orders stop on your website, app, kiosk, POS, phone and Uber Eats.",
              { exact: true }
            )
          ).toBeVisible();
          await expect(
            dialog.getByRole("button", {
              name: "Stop taking orders",
              exact: true,
            })
          ).toBeVisible();
          await ordering.cancelIn(dialog).click();
          await expect(dialog).toBeHidden();
          await expect(ordering.card().getByText(open)).toBeVisible();
          expect((await status()).acceptingOrders).toBe(true);
        }
      );

      await allure.step(
        "30 minutes pauses at once; Resume now resumes at once",
        async () => {
          await ordering.pauseButton().click();
          await ordering.choice("30 minutes").click();
          await expect(
            ordering.card().getByText(/^Paused · resumes /)
          ).toBeVisible({ timeout: 15_000 });
          await expect(page().getByRole("dialog")).toHaveCount(0);
          const paused = await status();
          expect(paused.state).toBe("PAUSED");
          expect(new Date(paused.pausedUntil ?? "").getTime()).toBeGreaterThan(
            Date.now() + 25 * 60_000
          );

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

    test("TC-2396: the Uber Eats card has no 30-day line; 'Take Uber Eats orders on the Uber tablet instead' asks, and Cancel changes nothing", async () => {
      await allure.description(
        "Store Settings → Connections → Delivery apps. The Uber Eats card reads 'Orders come to RestauNax', " +
          "says nothing about a 30-day sign-in or an authorization, and shows no 'Last webhook' or 'Store ID'; " +
          "Details opens the Uber Eats store number. The card carries the Uber Eats pause row. With Uber Eats " +
          "orders paused, 'Take Uber Eats orders on the Uber tablet instead' (with its hint pointing to the " +
          "real pause) asks first: customers can still order on Uber Eats, and this also ends the Uber Eats " +
          "pause. Cancel sends nothing: the orders still come to RestauNax and the pause is still on."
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

      const resumed = await resumeMarketplaceOrdersRaw(
        ownerToken,
        restaurantId,
        uberId
      );
      expect(resumed.status, JSON.stringify(resumed.data)).toBe(200);
    });

    test("TC-2397: an Uber Eats order shows its Uber Eats code, and Ready on a pickup order never mentions a courier", async () => {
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

    test("TC-2397: the tax on an Uber Eats order reads 'Uber Eats collects and pays it'", async () => {
      await allure.description(
        "An Uber Eats order whose total leaves out the tax (Uber collects and pays it) shows the tax as an " +
          "info line, 'Tax (Uber Eats collects and pays it): $1.23', not added into the total. Needs an e2e " +
          "action that can make a taxed Uber Eats order (`tax` on `marketplace-order`)."
      );
      const made = await e2e<Injected>("marketplace-order", {
        restaurantId,
        fulfillment: "PICKUP",
        tax: 1.23,
      });
      const order = await getOrderByIdRaw(ownerToken, made.orderId);
      expect(order.status, JSON.stringify(order.data)).toBe(200);
      test.skip(
        Number((order.data as { tax?: number }).tax ?? 0) === 0,
        "The e2e action marketplace-order can't make a taxed Uber Eats order on this backend (it sets the tax to 0 and ignores `tax`; RestauNax marketplaceOrderAction.ts), so the tax line has nothing to show"
      );
      const orders = createOwnerOrdersPage(page());
      await orders.gotoOrderDetail(restaurantId, made.orderId);
      await expect(
        orders
          .detailSheet()
          .getByText("Tax (Uber Eats collects and pays it): $1.23", {
            exact: true,
          })
      ).toBeVisible({ timeout: 20_000 });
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

    test("TC-2398: the sold-out dialog shows the Uber Eats line with a live connection, for an unmatched dish only, and not without one", async () => {
      await allure.description(
        "Without a delivery app, marking a dish sold out asks where, with no Uber Eats line. With the fake " +
          "Uber Eats store connected (orders come here, its menu is Uber's own, none of ours sent), the " +
          "Burger matched to one of Uber's dishes and the Lemon Tart not: the server's menu read gives the Lemon Tart " +
          "the line and the Burger none; the dialog shows 'Uber Eats is not updated when you mark this item " +
          "sold out. Mark it sold out on your Uber tablet or in Uber Eats Manager too.' for the Lemon Tart (not " +
          "for an in-person only mark) and nothing for the Burger. Cancel saves nothing."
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
          // The fake store, made with an order whose second dish is
          // "Big Apple Burger" (e2e-item-2).
          await e2e("marketplace-order", {
            restaurantId,
            fulfillment: "PICKUP",
          });
          const list = await connectionsRaw(ownerToken, restaurantId);
          const uber = (list.data.connections ?? []).find(
            (c) => c.platform === "UBER_EATS"
          );
          expect(uber, JSON.stringify(list.data)).toBeTruthy();
          const paired = await apiRequestRaw(
            "POST",
            `/api/marketplace/connections/${uber?.id}/pair-item`,
            { externalId: "e2e-item-2", menuItemId: burgerId },
            ownerToken
          );
          expect(paired.status, JSON.stringify(paired.data)).toBe(200);

          // What the server says, item by item: the line is true only for
          // the unmatched dish.
          const read = await apiRequestRaw<{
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
          expect(read.status, JSON.stringify(read.data)).toBe(200);
          const items = (read.data.menus ?? []).flatMap((m) =>
            (m.groups ?? []).flatMap((g) => g.items ?? [])
          );
          expect(items.find((i) => i.name === "Lemon Tart")?.soldOutNote).toBe(
            ITEM_SOLD_OUT_NOTE
          );
          expect(items.find((i) => i.name === "Burger")?.soldOutNote).toBe(
            undefined
          );
          // A live store: no store-wide line.
          expect(read.data.soldOutNote).toBe(undefined);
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
    });
  }
);
