/**
 * 24-app-problems.spec.ts — the embedded ordering site (template-lima)
 * reports the problems a customer hits at checkout, and reporting never gets
 * in the way of an order (RestauNax
 * docs/superpowers/specs/2026-12-26-app-problem-reporting-design.md, Task 12).
 * TC-L106 → TC-L109. Tag `@app-problems`. The wind twin is
 * tests/customer/24-app-problems-wind.spec.ts.
 *
 *   TC-L106  the order create answers 500: the customer sees lima's server
 *            error message and ONE report leaves (screen checkout, action
 *            place_order, the server's code and status, an id-free route, the
 *            message shown, this tenant's slug), with none of the name, email
 *            or phone they typed; HQ lists it with one person and this
 *            restaurant
 *   TC-L107  the order create never answers (lima's HTTP client has no
 *            timeout): STUCK / NO_RESPONSE after the 30-second attempt
 *   TC-L108  the reporting endpoint is BLOCKED (an ad blocker): a report is
 *            attempted and fails, and a full paid order still completes
 *   TC-L109  the reporting endpoint HANGS: the same
 *
 * Only this browser's requests are broken (`page.route`), never the backend.
 * The mocked 500 carries a run-unique `errorCode`, so HQ groups this run's
 * report on its own row; one session per report never reaches an alert.
 *
 * Fixture: a fresh owner's published restaurant (open all day, tax 0, one $10
 * item) with its own ordering slug, addressed by path slug on the ordering
 * host as a customer arrives (never `?restaurantId=`, which is preview: the
 * reporter sends nothing from a preview). The paid cases add a real Stripe
 * TEST account; a local backend without the Stripe test key skips them with
 * the reason (on QA they always run).
 *
 * Gated: `RELEASED_ON_QA.appProblems` (backend) and `appProblemsLima` (this
 * site). Until they are on QA the report assertions SKIP; the paid order
 * itself is asserted either way.
 */
import * as allure from "allure-js-commons";
import { test, expect, type Page } from "@playwright/test";

import { createLimaCheckoutPage } from "../../pages/lima/LimaCheckoutPage";
import { createLimaStorefrontPage } from "../../pages/lima/LimaStorefrontPage";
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
import { fillStripePaymentElement } from "../../utils/stripeHelper";
import {
  LIMA_ORDERING_URL,
  generateRunId,
  generateSeedPhone,
  generateUserEmail,
} from "../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

/** What lima shows for any 5xx at order create. */
const SERVER_ERROR_MESSAGE = "Server error. Please try again in a moment.";
/** The order route as every reporter sends it: ids removed. */
const ORDER_ROUTE_RE = /^\/?api\/order\/new\/restaurantId\/:id$/;

test.describe("Ordering site (lima) — app problem reporting @app-problems", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !LIMA_ORDERING_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "LIMA_ORDERING_URL, ADMIN_EMAIL and ADMIN_PASSWORD must be set (the file mints its own tenant)"
  );

  const runId = generateRunId();
  const slug = `auto-problems-${runId}`;
  let tenant: ProblemTenant;
  let backendHasIt = false;
  let cannotPay: string | null | undefined;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    const adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD))
      .accessToken;
    tenant = await mintProblemTenant(adminToken, runId, {
      label: "lima",
      slug,
    });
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

  /** Menu → item → cart → checkout, form filled, Pickup (the default). */
  const reachCheckout = async (page: Page, who: TypedIdentity) => {
    const lima = createLimaStorefrontPage(page);
    const checkout = createLimaCheckoutPage(page);
    await lima.gotoMenu(slug);
    await lima.assertOnMenu();
    await lima.openItemModal(tenant.item.name);
    await lima.clickAddToCart();
    await page.goto(`${lima.tenantRoot(slug)}/cart`, {
      waitUntil: "domcontentloaded",
    });
    await expect(checkout.proceedToCheckoutButton()).toBeVisible({
      timeout: 20_000,
    });
    await checkout.goToCheckout();
    await checkout.assertPickupSelected();
    await checkout.fillCustomerInfo(who);
    return checkout;
  };

  const pressProceedToPayment = (page: Page) =>
    page.getByRole("button", { name: /^proceed to payment$/i }).click();

  const needStripe = async () => {
    if (cannotPay === undefined) {
      const linked = await linkStripeOrExplain(tenant);
      cannotPay = linked.ok ? null : linked.why;
    }
    test.skip(cannotPay !== null, cannotPay ?? "");
  };

  const requireReporting = (siteSent: boolean) => {
    requireRelease("appProblems", backendHasIt);
    requireRelease("appProblemsLima", siteSent);
  };

  test("TC-L106: a failed order create shows the message and sends one report with nothing personal", async ({
    page,
  }) => {
    const who = person();
    const code = e2eCode(runId, "lima_500");
    const watch = watchProblemReports(page);
    const broken = await breakOrderCreate(page, "500", {
      body: {
        success: false,
        message: "The kitchen system is not answering right now.",
        errorCode: code,
      },
    });

    await reachCheckout(page, who);
    await pressProceedToPayment(page);

    await allure.step("The customer sees lima's server error", async () => {
      await expect(page.getByText(SERVER_ERROR_MESSAGE).first()).toBeVisible({
        timeout: 20_000,
      });
      expect(broken.calls()).toBe(1);
    });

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
        message: SERVER_ERROR_MESSAGE,
      });
      expect(report.route ?? "").toMatch(ORDER_ROUTE_RE);
      // eslint-disable-next-line playwright/no-wait-for-timeout -- proving that nothing MORE is sent takes waiting out the window
      await page.waitForTimeout(4_000);
      expect(
        watch.problems().filter((p) => p.kind !== "STUCK"),
        "one report for one failure"
      ).toHaveLength(1);
      const batch = watch
        .batches()
        .find((b) => b.problems.some((p) => p.id === report.id))!;
      expect(batch).toMatchObject({ v: 1, app: "lima", siteSlug: slug });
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

    await allure.step(
      "HQ lists it: one person, this restaurant (from the slug)",
      async () => {
        const row = await waitForHqProblem(
          tenant.adminToken,
          (r) => r.code === code,
          { app: "lima" }
        );
        expect(row).toMatchObject({
          kind: "ERROR_SHOWN",
          screen: "checkout",
          action: "place_order",
          people: 1,
          restaurants: 1,
        });
        const detail = await getAppProblemRaw(tenant.adminToken, row.id);
        expect(detail.status).toBe(200);
        expect(
          detail.data.data?.restaurants.map((r) => r.id),
          "the restaurant comes from the ordering host + slug"
        ).toEqual([tenant.restaurantId]);
        expectNothingPersonal([JSON.stringify(detail.data)], who);
      }
    );
  });

  test("TC-L107: an order create that never answers sends NO_RESPONSE", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const who = person();
    const watch = watchProblemReports(page);
    const broken = await breakOrderCreate(page, "hanging");

    try {
      await reachCheckout(page, who);
      await pressProceedToPayment(page);
      await expect.poll(() => broken.calls()).toBe(1);

      // 30 seconds with no outcome, then the 1-second batching.
      const sent = await watch
        .waitFor((p) => p.kind === "STUCK", 45_000)
        .catch(() => null);
      requireReporting(!!sent);
      expect(sent).toMatchObject({
        kind: "STUCK",
        screen: "checkout",
        action: "place_order",
        code: "NO_RESPONSE",
      });
      expect(
        watch.problems().filter((p) => p.kind === "STUCK"),
        "one NO_RESPONSE"
      ).toHaveLength(1);
      expectNothingPersonal(watch.bodies(), who);
    } finally {
      await broken.release();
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
        message: "The kitchen system is not answering right now.",
        errorCode: e2eCode(runId, `lima_${mode}`),
      },
    });

    try {
      const checkout = await reachCheckout(page, who);

      await allure.step("The first try fails and is reported", async () => {
        await pressProceedToPayment(page);
        await expect(page.getByText(SERVER_ERROR_MESSAGE).first()).toBeVisible({
          timeout: 20_000,
        });
        const tried = await expect
          .poll(() => watch.attempts(), { timeout: 15_000 })
          .toBeGreaterThan(0)
          .then(() => true)
          .catch(() => false);
        if (releasePresent("appProblemsLima", tried))
          await allure.parameter("report attempts", String(watch.attempts()));
      });

      await allure.step(
        `With the reporting endpoint ${mode}, the order is paid`,
        async () => {
          await checkout.proceedToPayment();
          expect(broken.calls()).toBe(2);
          await fillStripePaymentElement(page, STRIPE_CARDS.VISA_SUCCESS);
          await checkout.placeOrderAndConfirm();
          await checkout.assertOrderConfirmed();
          expect(page.url()).toContain(`/${slug}/order-confirmation/`);
        }
      );
    } finally {
      await release();
    }
  };

  test("TC-L108: with the reporting endpoint blocked, a paid order still completes", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await payWithReportingBroken(page, "blocked");
  });

  test("TC-L109: with the reporting endpoint hanging, a paid order still completes", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await payWithReportingBroken(page, "hanging");
  });
});
