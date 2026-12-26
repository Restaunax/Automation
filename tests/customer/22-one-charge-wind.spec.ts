/**
 * 22-one-charge-wind.spec.ts — a customer is never charged twice on the restaurant website, template-wind
 * (RestauNax docs/features/SAVED_CARDS.md, "Paying again safely"). The same
 * cases as customer-lima/23-one-charge.spec.ts; the steps are in
 * utils/oneChargeCases.ts, the counting in utils/oneCharge.ts.
 *
 *   TC-2501  Stripe charged, the answer was lost: straight to the order
 *   TC-2502  the charge never left: checkout reopens, pay again
 *   TC-2503  reload while the charge is on its way: the late one is refused
 *   TC-2504  reload after Stripe charged, before the answer: the order
 *   TC-2505  a declined card, then a good one: one COMPLETED payment record too
 *   TC-2511  an address typed over, not picked: Pay is blocked, and the order goes
 *            to the one picked next (utils/checkoutAddressCases.ts; not paid)
 *
 * Every payment case ends the same way: ONE order at the restaurant, ONE payment that
 * took money in Stripe, every other payment canceled.
 *
 * Guests only, on this run's own restaurant: no sign-in (no OTP), and HQ's
 * saved-card switch does not matter. QA allows 10 payment calls a minute for
 * all guests of a run together, so each case first waits until there is room
 * (utils/paymentLimit.ts). A refusal that still reaches the page fails the
 * case and names the limit.
 *
 * Gated: savedCardsBackend + savedCardsWind. Tag @one-charge.
 */
import * as allure from "allure-js-commons";
import { test } from "../../fixtures/base";
import { windSite, type CheckoutSite } from "../../pages/CheckoutSite";
import { apiLogin } from "../../utils/apiHelper";
import { typedOverAddress } from "../../utils/checkoutAddressCases";
import {
  answerLost,
  declinedThenGood,
  neverSent,
  reloadAfterCharge,
  reloadWhileSending,
} from "../../utils/oneChargeCases";
import {
  probeSavedCardsBackend,
  requireRelease,
} from "../../utils/releaseGate";
import {
  discardCheckoutTenant,
  mintCheckoutTenant,
  type CheckoutTenant,
} from "../../utils/savedCards";
import { generateRunId } from "../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

test.describe("One charge per order — template-wind @one-charge", () => {
  // A second try would hide the very thing these look for.
  test.describe.configure({ retries: 0 });
  test.skip(
    !process.env.TEMPLATE_WIND_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "TEMPLATE_WIND_URL, ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own restaurant)"
  );

  // Set in beforeAll, which runs again after a failure (new worker): its own
  // id each time, because the id is in the new owner's email.
  let released = false;
  let adminToken = "";
  let tenant: CheckoutTenant;
  let site: CheckoutSite;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    released = await probeSavedCardsBackend(adminToken);
    if (!released) return;
    const runId = generateRunId();
    tenant = await mintCheckoutTenant(adminToken, `${runId}onew`);
    site = windSite(() => tenant);
  });

  test.afterAll(async () => {
    test.setTimeout(120_000);
    if (tenant) await discardCheckoutTenant(adminToken, tenant);
  });

  test.beforeEach(async () => {
    test.setTimeout(240_000);
    await allure.label("feature", "Customer Ordering");
    await allure.label("story", "One charge per order");
    await allure.label("severity", "blocker");
    requireRelease("savedCardsBackend", released);
  });

  test("TC-2501: the connection drops after Stripe charged — the order is confirmed, charged once", async ({
    page,
  }) => {
    await allure.description(
      "The browser's charge request reaches Stripe and succeeds; its answer is cut. The page asks " +
        "Stripe itself and lands on this order's confirmation, without offering to pay again."
    );
    await answerLost(page, site, tenant);
  });

  test("TC-2502: the connection drops before Stripe hears of it — pay again, charged once", async ({
    page,
  }) => {
    await allure.description(
      "The charge request never leaves the browser. Checkout reopens and says nothing was charged; " +
        "the lost payment is canceled in Stripe. Paying again makes one paid order."
    );
    await neverSent(page, site, tenant);
  });

  test("TC-2503: reload while the payment is sending — the late charge is refused, charged once", async ({
    page,
  }) => {
    await allure.description(
      "The charge request is stuck on its way and the customer reloads. Checkout reopens only after " +
        "the old payment is canceled; when the old request then reaches Stripe it is refused. Paying " +
        "again makes one paid order."
    );
    await reloadWhileSending(page, site, tenant);
  });

  test("TC-2504: reload after Stripe charged but before the answer — the order is confirmed, charged once", async ({
    page,
  }) => {
    await allure.description(
      "Stripe charged the card and the page is still waiting when the customer reloads. They land " +
        "on this order's confirmation; no second payment is made."
    );
    await reloadAfterCharge(page, site, tenant);
  });

  test("TC-2505: a declined card, then a good one — one order, one charge, one payment record", async ({
    page,
  }) => {
    await allure.description(
      "Card 4000 0000 0000 0002 is declined and the form stays; card 4242 on the same form pays. " +
        "One order at the restaurant, one successful charge, and one COMPLETED payment record of the " +
        "order's total in the owner's transactions export; the declined try stays FAILED."
    );
    await declinedThenGood(page, site, tenant);
  });

  test("TC-2511: text typed over a picked address blocks Pay — the order goes to the address picked next", async ({
    page,
  }) => {
    await allure.label("story", "Checkout address");
    await allure.description(
      "A guest picks a delivery address, then types another over it without picking a suggestion: the box " +
        "says so and Pay is blocked, so nothing goes to the old address. Once the new one is picked, the " +
        "order at the restaurant carries it (read from the API). Not paid, so no courier is asked for."
    );
    await typedOverAddress(page, site, tenant, adminToken);
  });
});
