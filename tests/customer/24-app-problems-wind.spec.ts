/**
 * 24-app-problems-wind.spec.ts — the restaurant website (template-wind)
 * reports the problems a customer hits at checkout, and reporting never gets
 * in the way of an order (RestauNax
 * docs/superpowers/specs/2026-12-26-app-problem-reporting-design.md, Task 12).
 * TC-2513 → TC-2517. Tag `@app-problems`.
 *
 *   TC-2513  the order create answers 500: the customer sees the message and
 *            ONE report leaves (screen checkout, action place_order, the
 *            server's code and status, an id-free route, the message shown),
 *            with none of the name, email or phone they typed; HQ lists it
 *            with one person
 *   TC-2514  the order create never answers: wind's HTTP client gives up at
 *            10 s, the customer sees "Failed to create order", and that is
 *            the ONE report (an answered attempt sends no NO_RESPONSE later)
 *   TC-2515  Stripe's card step never answers: STUCK / NO_RESPONSE for `pay`
 *            after its 30-second attempt (the order create cannot produce a
 *            NO_RESPONSE on wind: its client timeout answers first)
 *   TC-2516  the reporting endpoint is BLOCKED (an ad blocker): a report is
 *            attempted and fails, and a full paid order still completes
 *   TC-2517  the reporting endpoint HANGS: the same
 *
 * Only this browser's requests are broken (`page.route`), never the backend.
 * The mocked 500 carries a run-unique `errorCode` (utils/appProblems e2eCode),
 * so HQ groups this run's report on its own row and never into a real
 * problem, and one session per report never reaches an alert.
 *
 * Fixture: a fresh owner's published restaurant (open all day, tax 0, one $10
 * item), pinned for this page through wind's own `/api/config` (pinWind), so
 * the site runs as a customer sees it. Never `?restaurantId=`: that is admin
 * preview, and the reporter (like analytics) sends nothing from a preview.
 * The paid cases add a real Stripe TEST account; a local backend without the
 * Stripe test key skips them with the reason (on QA they always run).
 *
 * Gated: `RELEASED_ON_QA.appProblems` (backend) and `appProblemsWind` (this
 * website). Until they are on QA the report assertions SKIP; the paid order
 * itself is asserted either way.
 */
import * as allure from "allure-js-commons";
import { test, expect, type Page, type Route } from "@playwright/test";

import { createCustomerCheckoutPage } from "../../pages/customer/CustomerCheckoutPage";
import { createCustomerOrderConfirmationPage } from "../../pages/customer/CustomerOrderConfirmationPage";
import { pinWind, windUrl } from "../../pages/customer/WindAccount";
import { apiLogin, deleteTestRestaurant } from "../../utils/apiHelper";
import {
  breakOrderCreate,
  breakProblemReports,
  e2eCode,
  expectContractKeysOnly,
  expectNothingPersonal,
  getAppProblemRaw,
  linkStripeOrExplain,
  mintProblemTenant,
  waitForHqProblem,
  watchProblemReports,
  type BreakMode,
  type ProblemTenant,
  type TypedIdentity,
} from "../../utils/appProblems";
import {
  probeAppProblems,
  releasePresent,
  requireRelease,
} from "../../utils/releaseGate";
import { STRIPE_CARDS } from "../../utils/stripeCards";
import {
  TEMPLATE_WIND_URL,
  generateRunId,
  generateSeedPhone,
  generateUserEmail,
} from "../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** What wind shows for a server error at order create (its server message). */
const SERVER_MESSAGE = "The kitchen system is not answering right now.";
/** The order route as every reporter sends it: ids removed. */
const ORDER_ROUTE = "/api/order/new/restaurantId/:id";
/** What wind shows when its HTTP client gives up on the order (10 s). */
const GIVE_UP_MESSAGE = "Failed to create order. Please try again.";

test.describe("Website (wind) — app problem reporting @app-problems", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !TEMPLATE_WIND_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "TEMPLATE_WIND_URL, ADMIN_EMAIL and ADMIN_PASSWORD must be set (the file mints its own tenant)"
  );

  const runId = generateRunId();
  let tenant: ProblemTenant;
  let backendHasIt = false;
  /** Set once for the paid cases: null = can pay, else why it can't. */
  let cannotPay: string | null | undefined;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    const adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD))
      .accessToken;
    tenant = await mintProblemTenant(adminToken, runId, { label: "wind" });
    backendHasIt = await probeAppProblems();
  });

  test.afterAll(async () => {
    if (tenant)
      await deleteTestRestaurant(tenant.adminToken, tenant.restaurantId);
  });

  test.beforeEach(async () => {
    await allure.label("feature", "App problem reporting");
    await allure.label("severity", "critical");
  });

  const person = (): TypedIdentity => ({
    firstName: "Zelda",
    lastName: `Quorn${runId}`,
    email: generateUserEmail("appprob"),
    phone: generateSeedPhone(),
  });

  /**
   * This page as a customer of the tenant: wind pinned to it, the item in
   * the cart (wind's own sessionStorage shape), on /checkout with the form
   * filled and Pickup chosen. Ready to press Proceed to Payment.
   */
  const reachCheckout = async (page: Page, who: TypedIdentity) => {
    await pinWind(page, { restaurantId: tenant.restaurantId });
    await page.addInitScript(
      ({ rid, item }) => {
        if (sessionStorage.getItem("__e2eCartSeeded")) return;
        sessionStorage.setItem("__e2eCartSeeded", "1");
        sessionStorage.setItem(
          "cart",
          JSON.stringify({
            items: [
              {
                cartId: "auto-problem-1",
                menuItemId: item.id,
                name: item.name,
                price: item.price,
                quantity: 1,
                selectedModifiers: [],
                modifiersPrice: 0,
              },
            ],
            deals: [],
            subtotal: item.price,
            tax: 0,
            total: item.price,
            deliveryFee: 0,
            tip: 0,
            coupon: null,
            restaurantId: rid,
          })
        );
      },
      {
        rid: tenant.restaurantId,
        item: {
          id: tenant.item.id,
          name: tenant.item.name,
          price: tenant.item.price,
        },
      }
    );
    const checkout = createCustomerCheckoutPage(page);
    // The menu first, as a customer arrives: the visit starts the browsing
    // session whose key the reports carry.
    await page.goto(windUrl("/menu"), { waitUntil: "domcontentloaded" });
    await page.goto(windUrl("/checkout"), { waitUntil: "domcontentloaded" });
    await checkout.assertFormVisible();
    await checkout.fillCustomerInfo(
      who.firstName,
      who.lastName,
      who.email,
      who.phone
    );
    await checkout.selectPickup();
    return checkout;
  };

  /** A real Stripe test card for the tenant, or skip on a local stack without it. */
  const needStripe = async () => {
    if (cannotPay === undefined) {
      const linked = await linkStripeOrExplain(tenant);
      cannotPay = linked.ok ? null : linked.why;
    }
    test.skip(cannotPay !== null, cannotPay ?? "");
  };

  /** Skip (gate off) or fail (gate on) when either half is missing. */
  const requireReporting = (siteSent: boolean) => {
    requireRelease("appProblems", backendHasIt);
    requireRelease("appProblemsWind", siteSent);
  };

  test("TC-2513: a failed order create shows the message and sends one report with nothing personal", async ({
    page,
  }) => {
    const who = person();
    const code = e2eCode(runId, "wind_500");
    const watch = watchProblemReports(page);
    const broken = await breakOrderCreate(page, "500", {
      body: { success: false, message: SERVER_MESSAGE, errorCode: code },
    });

    const checkout = await reachCheckout(page, who);
    await checkout.clickProceedToPayment();

    await allure.step("The customer sees the server's message", async () => {
      await expect(page.getByText(SERVER_MESSAGE).first()).toBeVisible({
        timeout: 20_000,
      });
      expect(broken.calls()).toBe(1);
    });

    // The report waits for the 1-second batching, plus the 3-second hold of
    // the failed request it replaces.
    const sent = await watch
      .waitFor((p) => p.code === code, 15_000)
      .catch(() => null);
    requireReporting(!!sent);
    const report = sent!;

    await allure.step("One report, the right screen and action", async () => {
      expect(report).toMatchObject({
        kind: "ERROR_SHOWN",
        screen: "checkout",
        action: "place_order",
        code,
        status: 500,
        method: "POST",
        route: ORDER_ROUTE,
        message: SERVER_MESSAGE,
      });
      // The failed request and the message shown are ONE problem.
      // eslint-disable-next-line playwright/no-wait-for-timeout -- proving that nothing MORE is sent takes waiting out the window
      await page.waitForTimeout(4_000);
      expect(
        watch.problems().filter((p) => p.kind !== "STUCK"),
        "one report for one failure"
      ).toHaveLength(1);
      const batch = watch
        .batches()
        .find((b) => b.problems.some((p) => p.id === report.id))!;
      expect(batch).toMatchObject({ v: 1, app: "wind" });
      expect(batch.sessionKey, "the browsing session's key").toMatch(
        /^[0-9a-f-]{36}$/
      );
      expectContractKeysOnly(batch);
    });

    await allure.step(
      "Nothing the customer typed left the device",
      async () => {
        expectNothingPersonal(watch.bodies(), who);
      }
    );

    await allure.step("HQ lists it: one person, nothing personal", async () => {
      const row = await waitForHqProblem(
        tenant.adminToken,
        (r) => r.code === code,
        { app: "wind" }
      );
      expect(row).toMatchObject({
        kind: "ERROR_SHOWN",
        screen: "checkout",
        action: "place_order",
        people: 1,
      });
      const detail = await getAppProblemRaw(tenant.adminToken, row.id);
      expect(detail.status).toBe(200);
      expectNothingPersonal([JSON.stringify(detail.data)], who);
    });
  });

  test("TC-2514: an order create that never answers: the site gives up, says so, and reports it once", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const who = person();
    const watch = watchProblemReports(page);
    const broken = await breakOrderCreate(page, "hanging");

    try {
      const checkout = await reachCheckout(page, who);
      await checkout.clickProceedToPayment();
      await expect.poll(() => broken.calls()).toBe(1);

      // wind's HTTP client gives up after 10 seconds: that is an outcome, so
      // the customer sees a message and the report is that message, not a
      // NO_RESPONSE (the 30-second attempt ended at the 10-second answer).
      await expect(page.getByText(GIVE_UP_MESSAGE).first()).toBeVisible({
        timeout: 20_000,
      });
      const sent = await watch
        .waitFor((p) => p.action === "place_order", 15_000)
        .catch(() => null);
      requireReporting(!!sent);
      expect(sent).toMatchObject({
        kind: "ERROR_SHOWN",
        screen: "checkout",
        action: "place_order",
        method: "POST",
        route: ORDER_ROUTE,
        message: GIVE_UP_MESSAGE,
      });
      expect(sent!.status ?? null, "no answer, so no HTTP status").toBeNull();

      // Past the 30-second attempt: no STUCK follows an answered attempt.
      // eslint-disable-next-line playwright/no-wait-for-timeout -- proving that nothing MORE is sent takes waiting out the window
      await page.waitForTimeout(25_000);
      expect(
        watch.problems().map((p) => `${p.kind}/${p.action}/${p.code}`),
        "one report, and no NO_RESPONSE after the message"
      ).toEqual([`ERROR_SHOWN/place_order/${sent!.code ?? null}`]);
      expectNothingPersonal(watch.bodies(), who);
    } finally {
      await broken.release();
    }
  });

  test("TC-2515: a card step that never answers sends NO_RESPONSE for pay", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await needStripe();
    const who = person();
    const watch = watchProblemReports(page);
    // Stripe's confirmation-token call, for this page only: the first thing
    // Complete Order sends once the 30-second `pay` attempt has started
    // (PaymentSection's createToken; it was payment_methods before saved cards).
    const held: Route[] = [];
    await page.route(/api\.stripe\.com\/v1\/confirmation_tokens/, (route) => {
      if (route.request().method() !== "POST") return route.continue();
      held.push(route);
    });

    try {
      const checkout = await reachCheckout(page, who);
      await checkout.clickProceedToPayment();
      await checkout.assertPaymentSectionVisible();
      await checkout.fillStripeCard(STRIPE_CARDS.VISA_SUCCESS);
      await checkout.completeOrder();
      await expect.poll(() => held.length, { timeout: 20_000 }).toBe(1);

      const sent = await watch
        .waitFor((p) => p.kind === "STUCK", 50_000)
        .catch(() => null);
      requireReporting(!!sent);
      expect(sent).toMatchObject({
        kind: "STUCK",
        screen: "checkout",
        action: "pay",
        code: "NO_RESPONSE",
      });
      expectNothingPersonal(watch.bodies(), who);
    } finally {
      for (const r of held.splice(0)) await r.abort("timedout").catch(() => {});
    }
  });

  /**
   * The reporting endpoint broken for this page, the first order create
   * answering 500 (so the site has a report to send, and tries), then the
   * customer presses again and pays with a real Stripe test card.
   */
  const payWithReportingBroken = async (page: Page, mode: BreakMode) => {
    await needStripe();

    const who = person();
    const watch = watchProblemReports(page);
    const release = await breakProblemReports(page, mode);
    const broken = await breakOrderCreate(page, "500", {
      times: 1,
      body: {
        success: false,
        message: SERVER_MESSAGE,
        errorCode: e2eCode(runId, `wind_${mode}`),
      },
    });
    const confirmation = createCustomerOrderConfirmationPage(page);

    try {
      const checkout = await reachCheckout(page, who);

      await allure.step("The first try fails and is reported", async () => {
        await checkout.clickProceedToPayment();
        await expect(page.getByText(SERVER_MESSAGE).first()).toBeVisible({
          timeout: 20_000,
        });
        const tried = await expect
          .poll(() => watch.attempts(), { timeout: 15_000 })
          .toBeGreaterThan(0)
          .then(() => true)
          .catch(() => false);
        // The paid order below is asserted whether or not the site reports.
        if (releasePresent("appProblemsWind", tried))
          await allure.parameter("report attempts", String(watch.attempts()));
      });

      await allure.step(
        `With the reporting endpoint ${mode}, the order is paid`,
        async () => {
          await checkout.clickProceedToPayment();
          await checkout.assertPaymentSectionVisible();
          expect(broken.calls()).toBe(2);
          await checkout.fillStripeCard(STRIPE_CARDS.VISA_SUCCESS);
          await checkout.completeOrder();
          await confirmation.assertConfirmed();
          await confirmation.assertCustomerName(who.firstName);
        }
      );
    } finally {
      await release();
    }
  };

  test("TC-2516: with the reporting endpoint blocked, a paid order still completes", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await payWithReportingBroken(page, "blocked");
  });

  test("TC-2517: with the reporting endpoint hanging, a paid order still completes", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await payWithReportingBroken(page, "hanging");
  });
});
