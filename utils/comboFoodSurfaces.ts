import { expect } from "@playwright/test";
import {
  BACKEND_URL,
  apiRequestRaw,
  getOrderFullRaw,
  stripePublicRaw,
} from "./apiHelper";
import { pastPaymentLimit } from "./paymentLimit";
import { fireStripeEvent } from "./stripeTestMode";

/**
 * Is the backend under test on this machine? Stripe's webhooks cannot reach
 * localhost, so only there does a test deliver `payment_intent.succeeded`
 * itself. A bare or malformed value is not local.
 */
export function isLocalBackend(url: string = BACKEND_URL): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

/**
 * Place a PAID online order with no browser — the storefront's own calls, in
 * the storefront's order (template-wind checkout/page.tsx + PaymentSection):
 *   1. POST /api/order/new/restaurantId/:rid  (public placeOrder → INITIALIZED)
 *   2. POST /api/stripe/payment-intent {orderId} → clientSecret
 *   3. Stripe (PUBLISHABLE key only): a card PaymentMethod from tok_visa, then
 *      confirm the intent with its client secret — never a secret key
 *   4. POST /api/stripe/confirm-payment {paymentIntentId} (it records the
 *      payment, but does not move the order on purpose: the webhook does)
 *   5. LOCAL backend only: Stripe's real `payment_intent.succeeded`, delivered
 *      to the backend's webhook through e2e support (fireStripeEvent) → the
 *      order is paid and leaves INITIALIZED. Stripe can't reach localhost, so
 *      without this the order stays INITIALIZED there and every report leaves
 *      it out; a failure there is fatal. On QA Stripe's own webhook delivers
 *      it, so the test does not: a redelivery there only adds a failure path
 *      (Stripe's event list lags, or the endpoint answers 400+).
 * The restaurant needs a Stripe TEST Connect account
 * (stripeTestOnboardingRaw) and open business hours. Returns the order as
 * placeOrder recorded it (server-priced).
 */
export async function placePaidOnlineOrder(
  publishableKey: string,
  restaurantId: string,
  body: Record<string, unknown>
): Promise<{ id: string; total: number; clientSecret: string }> {
  const placed = await apiRequestRaw<{ id?: string; total?: number }>(
    "POST",
    `/api/order/new/restaurantId/${restaurantId}`,
    body
  );
  expect(placed.status, `placeOrder: ${JSON.stringify(placed.data)}`).toBe(201);
  const orderId = String(placed.data.id);

  const intent = await pastPaymentLimit(() =>
    apiRequestRaw<{ clientSecret?: string; paymentIntentId?: string }>(
      "POST",
      "/api/stripe/payment-intent",
      { orderId }
    )
  );
  expect(intent.status, `payment-intent: ${JSON.stringify(intent.data)}`).toBe(
    200
  );
  const clientSecret = String(intent.data.clientSecret ?? "");
  const piId = clientSecret.split("_secret_")[0];
  expect(piId, "clientSecret carries the intent id").toMatch(/^pi_/);

  const pm = await stripePublicRaw(publishableKey, "POST", "/payment_methods", {
    type: "card",
    "card[token]": "tok_visa",
  });
  expect(pm.status, JSON.stringify(pm.data)).toBe(200);
  const confirmed = await stripePublicRaw(
    publishableKey,
    "POST",
    `/payment_intents/${piId}/confirm`,
    { client_secret: clientSecret, payment_method: String(pm.data.id) }
  );
  expect(confirmed.status, JSON.stringify(confirmed.data)).toBe(200);
  expect(["succeeded", "requires_capture"]).toContain(
    String(confirmed.data.status)
  );

  const done = await pastPaymentLimit(() =>
    apiRequestRaw("POST", "/api/stripe/confirm-payment", {
      paymentIntentId: piId,
    })
  );
  expect(done.status, `confirm-payment: ${JSON.stringify(done.data)}`).toBe(
    200
  );
  // A capture-later intent has no `succeeded` event until it is captured.
  if (String(confirmed.data.status) === "succeeded" && isLocalBackend())
    await fireStripeEvent("payment_intent.succeeded", String(piId));
  return { id: orderId, total: Number(placed.data.total), clientSecret };
}

/**
 * Wait until the order counts as paid. On QA that happens when Stripe's
 * `payment_intent.succeeded` webhook lands, a moment AFTER placePaidOnlineOrder
 * returns. Call it before a refund: until then the refund answers 400 "Only
 * completed payments can be refunded".
 */
export async function waitForOrderPaid(
  ownerToken: string,
  orderId: string
): Promise<void> {
  await expect
    .poll(
      async () => {
        const r = await getOrderFullRaw(ownerToken, orderId);
        return (r.data as { paymentStatus?: string } | null)?.paymentStatus;
      },
      {
        message: `order ${orderId} is paid (Stripe's webhook landed)`,
        timeout: 60_000,
        intervals: [500, 1_000, 2_000, 5_000],
      }
    )
    .toBe("COMPLETED");
}
