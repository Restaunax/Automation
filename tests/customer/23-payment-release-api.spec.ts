/**
 * 23-payment-release-api.spec.ts — POST /api/stripe/payment-intent/release,
 * the endpoint a website calls before it lets a customer pay again (RestauNax
 * docs/features/SAVED_CARDS.md, "Paying again safely"). API only, real Stripe
 * test-mode payments with the PUBLISHABLE key.
 *
 *   TC-2477  an unpaid payment is released and can never be paid afterwards
 *   TC-2478  a paid one answers `paid` with its order, and stays paid
 *   TC-2479  a wrong secret is refused and releases nothing
 *   TC-2480  the order can still be paid with a new payment; releasing the old
 *            one then answers `paid` with the order
 *
 * No answer may carry a secret, a key or a Stripe id (checked in every case).
 * Guests on this run's own restaurant: no sign-in, no HQ switch. Its payment
 * calls wait for QA's limit (utils/paymentLimit.ts).
 *
 * Gated: savedCardsBackend. Tag @one-charge.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import {
  apiLogin,
  paymentIntentRaw,
  placeOrderRaw,
  releasePaymentIntentRaw,
  stripeConfigRaw,
  stripePublicRaw,
} from "../../utils/apiHelper";
import {
  isLocalBackend,
  placePaidOnlineOrder,
} from "../../utils/comboFoodSurfaces";
import { pastPaymentLimit, roomForPayments } from "../../utils/paymentLimit";
import {
  probeSavedCardsBackend,
  requireRelease,
} from "../../utils/releaseGate";
import {
  discardCheckoutTenant,
  mintCheckoutTenant,
  newCustomer,
  pickupOrderBody,
  type CheckoutTenant,
} from "../../utils/savedCards";
import { ownerOrder, paymentIntentStatus } from "../../utils/stripe3ds";
import { fireStripeEvent } from "../../utils/stripeTestMode";
import { generateRunId } from "../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

test.describe("Releasing a payment before paying again (API) @one-charge", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own restaurant)"
  );

  let released = false;
  let adminToken = "";
  let tenant: CheckoutTenant;
  let pk = "";

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    released = await probeSavedCardsBackend(adminToken);
    if (!released) return;
    tenant = await mintCheckoutTenant(adminToken, `${generateRunId()}rel`);
    pk = String((await stripeConfigRaw()).data.data?.publishableKey ?? "");
    expect(pk).toMatch(/^pk_test_/);
  });

  test.afterAll(async () => {
    test.setTimeout(120_000);
    if (tenant) await discardCheckoutTenant(adminToken, tenant);
  });

  test.beforeEach(async () => {
    test.setTimeout(120_000);
    await allure.label("feature", "Customer Ordering");
    await allure.label("story", "One charge per order");
    await allure.label("severity", "critical");
    requireRelease("savedCardsBackend", released);
    // Leave the guest checkouts running beside this file room to pay.
    await roomForPayments(6);
  });

  const unpaidOrder = async () => {
    const placed = await placeOrderRaw(
      tenant.restaurantId,
      pickupOrderBody(tenant.item, newCustomer("release"))
    );
    expect(placed.status, JSON.stringify(placed.data)).toBe(201);
    const id = String((placed.data as { id?: string }).id);
    tenant.orders.push(id);
    return id;
  };

  const newPayment = async (orderId: string): Promise<string> => {
    const res = await pastPaymentLimit(() => paymentIntentRaw({ orderId }));
    expect(res.status, res.data.message).toBe(200);
    return res.data.clientSecret!;
  };

  /** Pay the way a browser can: a test card and the client secret. */
  const payWithCard = async (clientSecret: string) => {
    const card = await stripePublicRaw(pk, "POST", "/payment_methods", {
      type: "card",
      "card[token]": "tok_visa",
    });
    expect(card.status, "a test card").toBe(200);
    return stripePublicRaw(
      pk,
      "POST",
      `/payment_intents/${clientSecret.split("_secret_")[0]}/confirm`,
      { client_secret: clientSecret, payment_method: String(card.data.id) }
    );
  };

  /** Release, and check the answer leaks nothing. */
  const release = async (clientSecret: string) => {
    const res = await releasePaymentIntentRaw(clientSecret);
    expect(
      /_secret_|\b(?:pi|cus|pm|ch|acct|sk|rk|pk|ek|cuss)_/.test(
        JSON.stringify(res.data)
      ),
      "the answer has no secret, key or Stripe id"
    ).toBe(false);
    return res;
  };

  test("TC-2477: an unpaid payment is released, and can't be paid afterwards", async () => {
    const orderId = await unpaidOrder();
    const secret = await newPayment(orderId);

    const res = await release(secret);
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({
      success: true,
      data: { outcome: "released" },
    });
    expect(await paymentIntentStatus(secret)).toBe("canceled");

    const late = await payWithCard(secret);
    expect(late.status, "Stripe refuses the charge").toBe(400);
    expect(late.data.error?.code).toBe("payment_intent_unexpected_state");
    expect(await paymentIntentStatus(secret)).toBe("canceled");

    const order = await ownerOrder(tenant.ownerToken, orderId);
    expect(order.status, "still an unpaid placeholder").toBe("INITIALIZED");
    expect(order.paymentStatus).not.toBe("COMPLETED");

    const again = await release(secret);
    expect(again.status, "asking twice is safe").toBe(200);
    expect(again.data.data?.outcome).toBe("released");
  });

  test("TC-2478: a paid payment answers paid, with its order, and stays paid", async () => {
    const order = await placePaidOnlineOrder(
      pk,
      tenant.restaurantId,
      pickupOrderBody(tenant.item, newCustomer("release"))
    );
    tenant.orders.push(order.id);
    const res = await release(order.clientSecret);
    expect(res.status).toBe(200);
    expect(res.data.data).toMatchObject({
      outcome: "paid",
      orderId: order.id,
    });
    expect(await paymentIntentStatus(order.clientSecret)).toBe("succeeded");
    await expect
      .poll(
        async () =>
          (await ownerOrder(tenant.ownerToken, order.id)).paymentStatus,
        { timeout: 30_000 }
      )
      .toBe("COMPLETED");
  });

  test("TC-2479: a wrong secret is refused and releases nothing", async () => {
    const secret = await newPayment(await unpaidOrder());
    const flipped = secret.slice(0, -1) + (secret.endsWith("A") ? "B" : "A");
    const wrong = await release(flipped);
    expect(wrong.status).toBe(404);
    expect(wrong.data.errorCode).toBe("PAYMENT_NOT_FOUND");

    // The id alone is not proof of anything.
    const idOnly = await release(secret.split("_secret_")[0]!);
    expect(idOnly.status).toBe(400);
    expect(idOnly.data.errorCode).toBe("PAYMENT_VALIDATION_FAILED");

    expect(await paymentIntentStatus(secret), "untouched").toBe(
      "requires_payment_method"
    );
  });

  test("TC-2480: after a release the order is paid once with a new payment, and the old one answers paid", async () => {
    const orderId = await unpaidOrder();
    const old = await newPayment(orderId);
    expect((await release(old)).data.data?.outcome).toBe("released");

    const fresh = await newPayment(orderId);
    expect(fresh === old, "a new payment, not the canceled one").toBe(false);
    expect((await payWithCard(fresh)).data.status).toBe("succeeded");
    if (isLocalBackend())
      await fireStripeEvent(
        "payment_intent.succeeded",
        fresh.split("_secret_")[0]!
      );
    await expect
      .poll(
        async () =>
          (await ownerOrder(tenant.ownerToken, orderId)).paymentStatus,
        { timeout: 30_000 }
      )
      .toBe("COMPLETED");

    const res = await release(old);
    expect(res.data.data).toMatchObject({ outcome: "paid", orderId });
    expect(await paymentIntentStatus(old), "never charged").toBe("canceled");
  });
});
