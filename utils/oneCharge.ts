/**
 * oneCharge.ts — "the customer was charged once", proved in Stripe and in the
 * owner's orders, never from what the page says; and the ways a payment gets
 * lost on its way (utils for the one-charge and saved-card specs, both
 * websites).
 *
 * How a charge is counted: every POST /api/stripe/payment-intent the page made
 * is remembered, and each payment is read back from Stripe. A PaymentIntent
 * can take money at most once, so the payments that `succeeded` ARE the
 * charges. Every other payment must be `canceled`: one that is merely unpaid
 * could still charge later, which is how a double charge happens. Through the
 * backend's test support, the amount Stripe took is compared with the order's
 * total, and Stripe's own `charge.succeeded` events for those orders are
 * counted as well.
 *
 * Our own books are a separate question: assertOnePaymentRecord reads the
 * owner's transactions export.
 */
import { expect, type Page, type Response, type Route } from "@playwright/test";
import { transactionsCsvRaw } from "./apiHelper";
import { isLocalBackend } from "./comboFoodSurfaces";
import { csvToObjects } from "./csvHelper";
import { e2eSupportOn } from "./e2eSupport";
import { ownerOrder, ownerOrdersFor, paymentIntentStatus } from "./stripe3ds";
import {
  fireStripeEvent,
  listStripeEvents,
  retrieveIntent,
  type StripeObject,
} from "./stripeTestMode";

export interface PagePayment {
  orderId: string;
  paymentIntentId: string;
  clientSecret: string;
  /** Whether the answer carried a saved-card session (never the secret). */
  hasSession: boolean;
}

export interface PaymentTracker {
  /** When the tracking began (Unix seconds): no payment here is older. */
  since: number;
  /** Every payment the page asked for so far, in order. */
  all(): Promise<PagePayment[]>;
  /** The newest one; waits for it when the page has not asked yet. */
  latest(count?: number): Promise<PagePayment>;
}

/**
 * Remember every payment this page creates. Call before the first load.
 * `orders` collects the orders it asked to pay, for the clean-up.
 */
export function trackPayments(page: Page, orders: string[]): PaymentTracker {
  // A minute early, in case this machine's clock is ahead of Stripe's.
  const since = Math.floor(Date.now() / 1000) - 60;
  const seen: Promise<PagePayment>[] = [];
  page.on("response", (r: Response) => {
    if (
      r.request().method() !== "POST" ||
      !/\/api\/stripe\/payment-intent$/.test(r.url())
    )
      return;
    const sent = (r.request().postDataJSON() ?? {}) as { orderId?: string };
    if (sent.orderId && !orders.includes(sent.orderId))
      orders.push(sent.orderId);
    const read = (async () => {
      const text = await r.text();
      expect(r.status(), `payment-intent: ${text.slice(0, 200)}`).toBe(200);
      const body = JSON.parse(text) as {
        clientSecret?: string;
        customerSessionClientSecret?: string;
      };
      const clientSecret = body.clientSecret ?? "";
      const paymentIntentId = clientSecret.split("_secret_")[0] ?? "";
      expect(paymentIntentId).toMatch(/^pi_/);
      expect(sent.orderId, "the request names the order").toBeTruthy();
      return {
        orderId: sent.orderId!,
        paymentIntentId,
        clientSecret,
        hasSession: !!body.customerSessionClientSecret,
      };
    })();
    // Reported when a test asks; not as an unhandled rejection before that.
    read.catch(() => {});
    seen.push(read);
  });
  const all = () => Promise.all(seen);
  return {
    since,
    all,
    latest: async (count = 1) => {
      await expect
        .poll(() => seen.length, {
          timeout: 30_000,
          message: `the page asked for payment ${count}`,
        })
        .toBeGreaterThanOrEqual(count);
      return (await all()).at(-1)!;
    },
  };
}

/** Successful charges Stripe reported for these payments or their orders. */
async function chargeEvents(
  payments: PagePayment[],
  since: number
): Promise<string[]> {
  const intents = new Set(payments.map((p) => p.paymentIntentId));
  const orders = new Set(payments.map((p) => p.orderId));
  const ids = (await listStripeEvents("charge.succeeded", since))
    .map((e) => e.data.object as StripeObject)
    .filter(
      (c) =>
        intents.has(String(c.payment_intent)) ||
        orders.has(String(c.metadata?.orderId))
    )
    .map((c) => String(c.id));
  return [...new Set(ids)];
}

/**
 * Hand Stripe's "paid" event to a backend on this machine, which Stripe can't
 * reach; QA gets it from Stripe. Call before waiting for the confirmation: the
 * page says "confirmed" only once the backend has that event.
 */
export async function reportCharge(
  payment: Pick<PagePayment, "paymentIntentId">
): Promise<void> {
  if (isLocalBackend())
    await fireStripeEvent("payment_intent.succeeded", payment.paymentIntentId);
}

/**
 * The same for a declined card. Call once the page shows the decline and before
 * the next card pays: the backend records a declined try only while the order
 * is unpaid.
 */
export async function reportDecline(
  payment: Pick<PagePayment, "paymentIntentId">
): Promise<void> {
  if (isLocalBackend())
    await fireStripeEvent(
      "payment_intent.payment_failed",
      payment.paymentIntentId
    );
}

/** Deliver this payment's charge.succeeded; answers once it is handled. */
const deliverChargeSucceeded = (
  payment: Pick<PagePayment, "paymentIntentId">
) =>
  fireStripeEvent("charge.succeeded", payment.paymentIntentId, {
    match: (c) => String(c.payment_intent) === payment.paymentIntentId,
  });

/** Stripe sends charge.succeeded before "paid"; a local backend needs both. */
export async function reportChargeSucceeded(
  payment: Pick<PagePayment, "paymentIntentId">
): Promise<void> {
  if (isLocalBackend()) await deliverChargeSucceeded(payment);
}

const cents = (dollars: number) => Math.round(dollars * 100);

/**
 * One order, one charge, of the order's total. Returns the payment that paid.
 * `earlierOrders` = orders this customer had already paid before this page.
 */
export async function assertOneCharge(opts: {
  payments: PaymentTracker;
  ownerToken: string;
  restaurantId: string;
  /** The customer's email, unique to them. */
  email: string;
  earlierOrders?: string[];
  /** The total the customer saw when they pressed pay, in dollars. */
  shownTotal?: number;
}): Promise<PagePayment> {
  const payments = await opts.payments.all();
  expect(payments.length, "payments the page asked for").toBeGreaterThan(0);
  const intents = [
    ...new Map(payments.map((p) => [p.paymentIntentId, p])).values(),
  ];

  const statuses = async () =>
    Promise.all(intents.map((p) => paymentIntentStatus(p.clientSecret)));
  await expect
    .poll(
      async () => (await statuses()).filter((s) => s === "succeeded").length,
      {
        timeout: 30_000,
        message: "payments that took money",
      }
    )
    .toBe(1);
  const final = await statuses();
  expect(
    final.filter((s) => s !== "succeeded" && s !== "canceled"),
    "payments that could still charge later"
  ).toEqual([]);
  const paid = intents[final.indexOf("succeeded")]!;

  // Again for the cases that waited for a page first: twice does no harm.
  await reportCharge(paid);

  await expect
    .poll(
      async () =>
        (await ownerOrder(opts.ownerToken, paid.orderId)).paymentStatus,
      { timeout: 30_000, message: "the paid order" }
    )
    .toBe("COMPLETED");
  const orders = await ownerOrdersFor(
    opts.ownerToken,
    opts.restaurantId,
    opts.email
  );
  expect(orders.map((o) => o.id).sort(), "orders the restaurant sees").toEqual(
    [...(opts.earlierOrders ?? []), paid.orderId].sort()
  );

  if (await e2eSupportOn()) {
    const { total } = await ownerOrder(opts.ownerToken, paid.orderId);
    expect(total, "the order's total").toBeGreaterThan(0);
    const took = (await retrieveIntent(paid.paymentIntentId)).amount_received;
    expect(took, "cents Stripe took = the order's total").toBe(cents(total!));
    if (opts.shownTotal !== undefined)
      expect(took, "cents Stripe took = the total shown").toBe(
        cents(opts.shownTotal)
      );

    const charges = () => chargeEvents(payments, opts.payments.since);
    await expect
      .poll(async () => (await charges()).length, {
        timeout: 45_000,
        message: "Stripe reported the charge",
      })
      .toBeGreaterThan(0);
    expect(await charges(), "successful charges").toHaveLength(1);
  }
  return paid;
}

/** How long to watch the records where the events can't be waited for. */
const RECORDS_SETTLE_MS = 20_000;

/**
 * One charge is one COMPLETED payment record, of the order's total, in the
 * owner's transactions export. A declined try of the same payment has its own
 * record, and that one stays FAILED. Call after assertOneCharge: the paid
 * order's own record exists from then on.
 *
 * charge.succeeded is what once turned the declined record COMPLETED, so the
 * records are read after the backend has handled it. With test support the
 * real event is delivered here, also on QA: an event already handled is
 * ignored, and the answer comes only when it is done. Without it the records
 * are watched for a while instead.
 */
export async function assertOnePaymentRecord(opts: {
  payment: PagePayment;
  ownerToken: string;
  restaurantId: string;
}): Promise<void> {
  const { payment, ownerToken, restaurantId } = opts;
  const { total } = await ownerOrder(ownerToken, payment.orderId);
  expect(total, "the order's total").toBeGreaterThan(0);

  const check = async () => {
    const res = await transactionsCsvRaw(ownerToken, restaurantId);
    expect(res.status, "the transactions export").toBe(200);
    const records = csvToObjects(String(res.data)).rows.filter(
      (r) => r.stripePaymentId === payment.paymentIntentId
    );
    const completed = records.filter((r) => r.status === "COMPLETED");
    expect(
      completed.map((r) => cents(Number(r.amount))),
      "COMPLETED payment records for one charge, in cents"
    ).toEqual([cents(total!)]);
    const others = records
      .filter((r) => r.status !== "COMPLETED")
      .map((r) => r.status);
    expect(
      others.filter((s) => s !== "FAILED"),
      "other records are declined tries"
    ).toEqual([]);
    // Delivered by this test: without its record nothing was proved.
    if (isLocalBackend())
      expect(others, "the declined try's own record").toEqual(["FAILED"]);
  };

  if (await e2eSupportOn()) {
    await deliverChargeSucceeded(payment);
    await check();
    return;
  }
  const until = Date.now() + RECORDS_SETTLE_MS;
  for (;;) {
    await check();
    if (Date.now() >= until) return;
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

const CONFIRM_URL =
  /api\.stripe\.com\/v1\/payment_intents\/[^/]+\/confirm(?:\?|$)/;

/**
 * What happens to the browser's "charge this card" request:
 *  - answer-lost: Stripe charges, then the connection drops
 *  - no-answer:   Stripe charges, and no answer ever comes back
 *  - never-sent:  the connection drops before Stripe hears about it
 *  - held:        it is stuck on the way; `deliver()` lets it reach Stripe later
 */
export type ConfirmFault = "answer-lost" | "no-answer" | "never-sent" | "held";

export interface BrokenConfirm {
  /** Resolves once the page has tried to charge (and Stripe, where it does). */
  hit(): Promise<void>;
  /** `held`: let the request reach Stripe now. Answers what Stripe said. */
  deliver(): Promise<string>;
  /** The connection works again. */
  restore(): Promise<void>;
}

/** Break the page's connection to Stripe for the charge itself, only. */
export async function breakConfirm(
  page: Page,
  fault: ConfirmFault
): Promise<BrokenConfirm> {
  let send: (() => Promise<string>) | null = null;
  let done = false;
  let failure: unknown = null;

  const handler = async (route: Route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    // Stripe.js may try again by itself: that one never gets through either,
    // or the test would not know which request charged the card.
    if (send) return route.abort("connectionreset");
    const headers = { ...req.headers() };
    delete headers["content-length"];
    const url = req.url();
    const body = req.postData() ?? "";
    // From Node, so it reaches Stripe whatever becomes of the page.
    send = async () => {
      const res = await fetch(url, { method: "POST", headers, body });
      const data = (await res.json()) as {
        status?: string;
        error?: { code?: string };
      };
      return data.status ?? `refused: ${data.error?.code ?? res.status}`;
    };
    try {
      if (fault === "answer-lost" || fault === "no-answer")
        expect(await send(), "Stripe charged the card").toBe("succeeded");
    } catch (e) {
      failure = e;
    }
    done = true;
    if (fault === "answer-lost" || fault === "never-sent")
      await route.abort("connectionreset");
    // no-answer / held: the page is left waiting.
  };
  await page.route(CONFIRM_URL, handler);

  return {
    hit: async () => {
      await expect
        .poll(() => done, {
          timeout: 60_000,
          message: "the page sent the charge to Stripe",
        })
        .toBe(true);
      if (failure) throw failure;
    },
    deliver: async () => {
      if (!send) throw new Error("the page has not sent the charge yet");
      return send();
    },
    restore: () => page.unroute(CONFIRM_URL, handler),
  };
}
