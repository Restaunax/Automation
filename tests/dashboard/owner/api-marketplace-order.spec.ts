/**
 * api-marketplace-order.spec.ts — a restaurant's Uber Eats order, from
 * arrival to handed over, without Uber (TC-2396, TC-2397; RestauNax
 * feat/marketplace-stage-1).
 *
 * Uber gives no way to place a test order on demand, so the backend has a
 * test-only action: `POST /api/e2e/marketplace-order` ({ restaurantId,
 * platform?, fulfillment?, items? }) puts a CONNECTED fake Uber Eats store on
 * the restaurant (ids all start `e2e-`; it answers 409
 * REAL_MARKETPLACE_CONNECTION_EXISTS rather than touch a real connection) and
 * ingests one order through the real code, returning { orderId, orderNumber,
 * receiptNumber, externalDisplayId }, where `orderNumber` is the DAILY number
 * (the list's "Order #") and `receiptNumber` the permanent one ("Receipt #"). Everything after that is the real product: Accept,
 * Refuse, status changes and the customer-privacy rule all run unchanged;
 * only the outbound call to Uber lands in a recording fake. `POST
 * /api/e2e/marketplace-calls` ({ orderId? }) returns what that fake was told,
 * newest last: [{ method, externalId, args, at }].
 *
 * Browser + API, on a throwaway tenant (fresh owner, one restaurant, deleted
 * in afterAll), so no other run sees this order, the restaurant is never
 * left with a live connection, and the next run's marketplace-order cannot
 * answer 409. The order ends Picked Up.
 *
 * QA needs RESTAUNAX_DASHBOARD_URL for the action to work. Nothing is switched
 * on for it: RestauNax's one release check (marketplaceRelease.ts) makes the
 * marketplace live on QA and every local backend, and off in production only;
 * there is no env switch or pilot list. The calls record is in
 * the backend's memory, so a QA with several backend instances may not show a
 * call made on another one.
 *
 * TC-2396 The order is in the owner's list with the Uber Eats badge and opens
 *         on a decision: the accept clock, the store, "Ready in" choices from
 *         the server with one preselected; Refuse opens a window of reasons (tapping one sends it)
 *         press and Back undoes it, sending nothing. Accept with 15 min →
 *         Confirmed, and the marketplace was told exactly that (prepMinutes
 *         15) and never told "deny". Preparing → Ready, after the Ready
 *         question is answered (the marketplace is told ready for pickup) →
 *         Picked Up, and no further step is offered. The injected items carry
 *         ids that match no menu item, so a dish is "not matched": the "Dish
 *         not matched" mark on its row, and in the sheet the explanation with
 *         a "Match dishes" button.
 * TC-2397 Privacy: the eater's name and contact stay on the order and are
 *         never a customer. The owner's customer list (the route the
 *         dashboard's Customers tab calls) holds nothing for the order, by
 *         name, phone or email and unfiltered, while an ordinary order from
 *         the same restaurant IS listed (so empty is not just "the list
 *         broke"); no customer profile exists for the eater's email.
 *
 * Deploy gates: `RELEASED_ON_QA.marketplaceOrders` (backend) and
 * `marketplaceOrdersDashboard` (Accept / Refuse bar), both off until RestauNax
 * feat/marketplace-stage-1 is merged and deployed to QA; TC-2396 also needs
 * `pauseAndUberEatsDashboard` (the words of the Uber Eats orders-only launch:
 * "Dish not matched", "Match dishes", the Ready question). `@marketplace-orders`.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createOwnerOrdersPage } from "../../../pages/dashboard/owner/OwnerOrdersPage";
import { createMarketplacesPage } from "../../../pages/dashboard/owner/MarketplacesPage";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { e2e } from "../../../utils/e2eSupport";
import { DESKTOP } from "../../../utils/humanQa";
import { generateRunId, generateSeedPhone } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  createSeededOrder,
  getOrderByIdRaw,
  deleteTestRestaurant,
  ensureBusinessHours,
  ensureTaxRate,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import {
  probeMarketplaceOrders,
  probeMarketplaceOrdersDashboard,
  probePauseAndUberEatsDashboard,
  requireRelease,
} from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** What the action's fixed eater is called (marketplaceOrderAction.ts). */
const EATER = {
  first: "E2E",
  last: "Tester",
  fullName: "E2E Tester",
  phoneDigits: "5550100199",
  email: "e2e.tester@relay.example.com",
};

interface Injected {
  orderId: string;
  /** The DAILY order number, shown as "Order #". */
  orderNumber: number | null;
  /** The permanent number, shown as "Receipt #". */
  receiptNumber: string;
  externalDisplayId: string;
}
interface FakeCall {
  method: string;
  externalId: string;
  args: Record<string, unknown>;
  at: string;
}
type Rec = Record<string, unknown>;
interface CustomerList {
  success?: boolean;
  customers?: Array<{
    name?: string;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    phone?: string | null;
  }>;
  pagination?: { total?: number };
  stats?: { total?: number };
}

test.describe.configure({ mode: "serial" });

test.describe("Owner — an Uber Eats order, accepted and handed over, and its eater never a customer (UI + API) @marketplace-orders", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
  );

  const runId = generateRunId();
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let backendPresent = false;
  let dashboardPresent = false;
  /** The orders-only launch's words are on this dashboard. */
  let launchWordsPresent = false;
  let injected: Injected;
  let control = { firstName: "", lastName: "", email: "", phone: "" };
  let session: UiLoginSession | undefined;

  const page = (): Page => {
    if (!session) throw new Error("no browser session");
    return session.page;
  };
  const callsFor = (orderId: string) =>
    e2e<FakeCall[]>("marketplace-calls", { orderId });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    // Probe before minting anything: nothing is created on a stack without it.
    backendPresent = await probeMarketplaceOrders(adminToken);
    dashboardPresent = await probeMarketplaceOrdersDashboard();
    launchWordsPresent = await probePauseAndUberEatsDashboard();
    if (!backendPresent || !dashboardPresent) return;

    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId || !tenant.password)
      throw new Error("[marketplace-order] no throwaway tenant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;
    // An order is refused up front while the restaurant is not taking orders.
    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      acceptingOrders: true,
    });
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    await ensureBusinessHours(ownerToken, restaurantId);
    // A new restaurant has no tax rate, and the control order below is priced
    // by the storefront endpoint, which refuses without one.
    await ensureTaxRate(ownerToken, restaurantId);

    // Throws on a 409 or a stack that cannot take the order: a real finding.
    injected = await e2e<Injected>("marketplace-order", {
      restaurantId,
      fulfillment: "PICKUP",
    });

    // An ordinary order, from a named customer, for TC-2397's control.
    const food = await createMenuGroupNamed(ownerToken, `Food ${runId}`, {
      restaurantId,
    });
    const burger = await createMenuItemFull(ownerToken, food.id, "Burger", 12);
    control = {
      // Fixed, letters only: none of it can contain "e2e", "tester" or the
      // eater's digits whatever the run id is (it is hex, so it could).
      firstName: "Control",
      lastName: "Hollyhock",
      email: "control.hollyhock@restaunax-test.com",
      phone: generateSeedPhone(),
    };
    await createSeededOrder(
      ownerToken,
      restaurantId,
      { menuItemId: burger.id, name: "Burger", price: 12 },
      {
        firstName: control.firstName,
        lastName: control.lastName,
        customerEmail: control.email,
        customerPhone: control.phone,
      }
    );

    session = await loginViaUi(browser, tenant.email, tenant.password);
  });

  test.afterAll(async () => {
    // Leave nothing connected: disconnect the fake store, then remove the
    // tenant (which takes the connection and the order with it).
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
          `[marketplace-order] cleanup of restaurant ${restaurantId}:`,
          err
        )
      );
    if (session) await session.context.close().catch(() => {});
  });

  test.beforeEach(async () => {
    requireRelease("marketplaceOrders", backendPresent);
    requireRelease("marketplaceOrdersDashboard", dashboardPresent);
    await allure.label("feature", "Marketplace orders");
    await allure.label("severity", "critical");
    await page().setViewportSize(DESKTOP);
  });

  test("TC-2396: an Uber Eats order arrives with its badge, is accepted with 15 minutes (the marketplace is told), and goes Preparing → Ready → Picked Up", async () => {
    requireRelease("pauseAndUberEatsDashboard", launchWordsPresent);
    await allure.description(
      "The injected order is in the owner's Orders list with the Uber Eats source badge and the " +
        "'Dish not matched' mark. Its sheet shows the accept clock, 'From E2E Test Store', the " +
        "'Match dishes' notice and the 'Ready in' choices with one chosen; Refuse then needs a " +
        "reason before 'Refuse order' is enabled, and Back sends nothing. Accept with 15 min → " +
        "Confirmed; the fake marketplace got acceptOrder with prepMinutes 15 and no denyOrder. " +
        "Mark Preparing, then Ready: the Ready question is answered 'Yes, it's ready' " +
        "(pushOrderStatus READY_FOR_PICKUP reaches the marketplace), then Picked Up; nothing is " +
        "offered after that."
    );
    const market = createMarketplacesPage(page());
    const orders = createOwnerOrdersPage(page());

    await allure.step(
      "The order is in the list with the Uber Eats badge",
      async () => {
        await market.gotoOrders(restaurantId);
        await market.assertHasUberEatsRowBadge();
        await expect(market.uberEatsRow()).toHaveCount(1);
        // The e2e items' external ids match no menu item, so ingest sets
        // hasUnmappedItems and the row carries the "Dish not matched" mark.
        await expect(market.dishNotMatchedChip()).toBeVisible();
      }
    );

    await allure.step(
      "It opens on a decision, with the choices from the server",
      async () => {
        await market.openUberEatsOrder();
        const sheet = orders.detailSheet();
        await expect(sheet).toBeVisible({ timeout: 20_000 });
        await expect(orders.statusChip()).toHaveText("Pending");
        await expect(sheet.getByText(/^Accept within /)).toBeVisible();
        await expect(sheet.getByText("From E2E Test Store")).toBeVisible();
        await expect(market.matchingNotice()).toBeVisible();
        await expect(market.matchDishesButton()).toBeVisible();
        // Not clicked: it closes the sheet and leaves for Store Settings →
        // Connections, which would cut the decision flow below.
        await expect(market.prepGroup()).toBeVisible();
        await expect(market.prepChip(15)).toBeVisible();
        await expect(
          market.prepGroup().locator('[role="radio"][aria-checked="true"]')
        ).toHaveCount(1);
        await expect(market.acceptButton()).toBeEnabled();
        // Before the decision there is no ordinary "Mark as" step.
        await expect(orders.markAsNextButton()).toHaveCount(0);
      }
    );

    await allure.step(
      "Refuse opens a window of reasons; Back sends nothing",
      async () => {
        await market.refuseButton().click();
        await expect(market.refuseDialog()).toBeVisible();
        await expect(market.refuseReason("Too busy")).toBeEnabled();
        await expect(market.refuseOrderButton()).toHaveCount(0);
        await market
          .refuseDialog()
          .getByRole("button", { name: "Back", exact: true })
          .click();
        await expect(market.refuseDialog()).toHaveCount(0);
        await expect(market.prepGroup()).toBeVisible();
        await expect(orders.statusChip()).toHaveText("Pending");
        expect(
          (await callsFor(injected.orderId)).filter(
            (c) => c.method === "denyOrder"
          )
        ).toHaveLength(0);
      }
    );

    await allure.step(
      "Accept with 15 minutes → Confirmed, and the marketplace is told",
      async () => {
        await market.prepChip(15).click();
        await expect(market.prepChip(15)).toHaveAttribute(
          "aria-checked",
          "true"
        );
        await market.acceptButton().click();
        await expect(orders.statusChip()).toHaveText("Confirmed", {
          timeout: 30_000,
        });
        await expect(market.acceptButton()).toHaveCount(0);
        const calls = await callsFor(injected.orderId);
        const accepts = calls.filter((c) => c.method === "acceptOrder");
        expect(accepts, JSON.stringify(calls)).toHaveLength(1);
        expect(accepts[0]?.args.prepMinutes).toBe(15);
        expect(calls.filter((c) => c.method === "denyOrder")).toHaveLength(0);
      }
    );

    await allure.step(
      "Preparing, then Ready — the marketplace is told ready for pickup",
      async () => {
        await expect(orders.markAsNextButton()).toHaveText("Mark as Preparing");
        await orders.clickMarkAsNext();
        await expect(orders.statusChip()).toHaveText("Preparing", {
          timeout: 30_000,
        });
        await expect(orders.markAsNextButton()).toHaveText("Mark as Ready");
        await orders.clickMarkAsNext();
        // Uber said nothing about cancelling (the fake answers no
        // eligibility), so the Ready question is asked (TC-2424 reads its
        // words).
        await expect(market.readyDialog()).toBeVisible();
        await market.readyYesButton().click();
        await expect(market.readyDialog()).toBeHidden();
        await expect(orders.statusChip()).toHaveText("Ready", {
          timeout: 30_000,
        });
        // Told in the background after the status is saved.
        await expect
          .poll(
            async () =>
              (await callsFor(injected.orderId)).filter(
                (c) =>
                  c.method === "pushOrderStatus" &&
                  c.args.status === "READY_FOR_PICKUP"
              ).length,
            { timeout: 30_000 }
          )
          .toBe(1);
      }
    );

    await allure.step(
      "Picked Up ends it: no further step is offered",
      async () => {
        await expect(orders.markAsNextButton()).toHaveText("Mark as Picked Up");
        await orders.clickMarkAsNext();
        await expect(orders.statusChip()).toHaveText("Picked Up", {
          timeout: 30_000,
        });
        await expect(orders.markAsNextButton()).toHaveCount(0);
      }
    );
  });

  test("TC-2397: the eater's name and contact stay on the order and never become a customer", async () => {
    await allure.description(
      "The order's Customer Info tab shows the eater (the data is kept there). The owner's customer " +
        "list, called as the Customers tab does, has nothing for the eater by name, phone or email, " +
        "nor unfiltered, and no customer profile exists for their email; yet an ordinary order from the " +
        "same restaurant is listed. Run after the order was handed over, when it counts everywhere."
    );
    const orders = createOwnerOrdersPage(page());

    await allure.step("The eater is on the order itself", async () => {
      await orders.gotoOrderDetail(restaurantId, injected.orderId);
      await orders.openTab("Customer Info");
      await expect(orders.customerInfoValue("Customer Name")).toHaveText(
        EATER.fullName
      );
    });

    const list = async (query: string) => {
      const res = await apiRequestRaw<CustomerList>(
        "GET",
        `/api/customers/restaurant/${restaurantId}?${query}`,
        undefined,
        ownerToken
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data;
    };

    await allure.step(
      "An ordinary customer is listed (so an empty answer means something)",
      async () => {
        const found = await list(
          `search=${encodeURIComponent(control.lastName)}`
        );
        expect(
          // By phone: the list answers a guest's email as null (the email
          // stays on the order), so the phone is what identifies the row.
          (found.customers ?? []).map((c) => c.phone),
          JSON.stringify(found)
        ).toContain(control.phone);
      }
    );

    await allure.step(
      "The eater is not in the list, by any way of asking",
      async () => {
        for (const term of [
          EATER.first,
          EATER.last,
          EATER.phoneDigits,
          EATER.email,
        ]) {
          const found = await list(`search=${encodeURIComponent(term)}`);
          expect(found.customers ?? [], `search "${term}"`).toEqual([]);
        }
        // Unfiltered: the only customer at this restaurant is the control.
        const all = await list("limit=100");
        const customers = all.customers ?? [];
        expect(customers.map((c) => c.phone)).toEqual([control.phone]);
        expect(
          customers.some((c) =>
            [c.name, c.firstName, c.lastName, c.email, c.phone].some((v) =>
              /e2e|tester|5550100199/i.test(String(v ?? ""))
            )
          )
        ).toBe(false);
        expect(all.pagination?.total).toBe(1);
        expect(all.stats?.total).toBe(1);
      }
    );

    await allure.step(
      "The order's own customer record (the restaurant's walk-in guest) holds none of the eater's details",
      async () => {
        // GET /api/order/:id with an owner token returns the full row
        // (orderController.getOrderById: `...found`), i.e. `customerId` and the
        // linked `customer { firstName, lastName, email, phone }`. For a
        // marketplace order that record is the walk-in sentinel, which the
        // customer list excludes by design, so this is the only way to see it.
        const order = await getOrderByIdRaw(ownerToken, injected.orderId);
        expect(order.status, JSON.stringify(order.data)).toBe(200);
        const row = order.data as {
          customerId?: string;
          customer?: Rec;
        };
        expect(
          row.customerId,
          "the order names its customer record"
        ).toBeTruthy();
        const none = (v: unknown, what: string) =>
          expect(String(v ?? ""), what).not.toMatch(/e2e|tester|5550100199/i);
        for (const k of ["firstName", "lastName", "email", "phone"])
          none(row.customer?.[k], `order.customer.${k}`);
        // The same record through the owner's profile route, by id.
        const profile = await apiRequestRaw<{ customer?: Rec }>(
          "GET",
          `/api/customers/restaurant/${restaurantId}/${row.customerId}`,
          undefined,
          ownerToken
        );
        expect(profile.status, JSON.stringify(profile.data)).toBe(200);
        expect(profile.data.customer?.id).toBe(row.customerId);
        for (const k of ["firstName", "lastName", "name", "email", "phone"])
          none(profile.data.customer?.[k], `profile.customer.${k}`);
      }
    );

    await allure.step(
      "No customer profile exists for the eater's email",
      async () => {
        const profile = await apiRequestRaw(
          "GET",
          `/api/customers/restaurant/${restaurantId}/${encodeURIComponent(EATER.email)}`,
          undefined,
          ownerToken
        );
        expect(profile.status, JSON.stringify(profile.data)).toBe(404);
      }
    );
  });
});
