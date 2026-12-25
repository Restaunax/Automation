/**
 * stripeTestMode.ts — real Stripe TEST-mode payments for the deposit specs, and
 * real webhook delivery to the backend under test.
 *
 * The suite holds no Stripe key. Each call goes through the backend's test
 * support (utils/e2eSupport.ts), which makes it with the TEST key the backend
 * runs with and allows only a short list of calls. A webhook is delivered by
 * event id: the backend reads the REAL event from Stripe and posts it to its
 * own /api/stripe/webhook, signed with its own secret, so the signature check,
 * idempotency and routing all run for real. On QA Stripe delivers the same
 * event itself as well; the handler is idempotent, so both are fine.
 */
import { e2e } from "./e2eSupport";

export type StripeObject = Record<string, any>;

export function stripeApi(
  method: "GET" | "POST",
  path: string,
  params: Record<string, string> = {}
): Promise<{ status: number; data: StripeObject }> {
  return e2e<{ status: number; data: StripeObject }>("stripe", {
    method,
    path,
    params,
  });
}

/** "pi_123_secret_abc" → "pi_123". */
export const intentIdFromClientSecret = (clientSecret: string): string =>
  clientSecret.split("_secret_")[0]!;

export const retrieveIntent = async (intentId: string) =>
  (await stripeApi("GET", `/payment_intents/${intentId}`)).data;

/** The refunds of an intent, newest first. */
export const listRefunds = async (intentId: string): Promise<StripeObject[]> =>
  (
    await stripeApi("GET", "/refunds", {
      payment_intent: intentId,
      limit: "20",
    })
  ).data.data as StripeObject[];

/**
 * Confirm the intent server-side with a test PaymentMethod, the way the Payment
 * Element would. A decline answers 402, which is what the caller wants to see.
 */
export const confirmIntent = (
  intentId: string,
  paymentMethod: "pm_card_visa" | "pm_card_chargeDeclined"
) =>
  stripeApi("POST", `/payment_intents/${intentId}/confirm`, {
    payment_method: paymentMethod,
  });

/**
 * Every event of this type since `since` (Unix seconds), newest first, over as
 * many pages as Stripe has: the test account is shared, so one test's event can
 * be past the first 100. `since` is what ends the paging, so keep it recent.
 */
export async function listStripeEvents(
  type: string,
  since: number,
  call: typeof stripeApi = stripeApi
): Promise<StripeObject[]> {
  const events: StripeObject[] = [];
  for (;;) {
    const last = events.at(-1);
    const res = await call("GET", "/events", {
      type,
      "created[gte]": String(since),
      limit: "100",
      ...(last ? { starting_after: String(last.id) } : {}),
    });
    if (res.status !== 200)
      throw new Error(`Stripe events answered ${res.status}`);
    const page = res.data.data as StripeObject[];
    events.push(...page);
    if (!res.data.has_more || page.length === 0) return events;
  }
}

/** The real event Stripe emitted for this object (polls: events lag a moment). */
export async function findStripeEvent(
  type: string,
  objectId: string,
  {
    sinceSeconds = 3600,
    attempts = 30,
    match = (o: StripeObject) => o.id === objectId,
  }: {
    sinceSeconds?: number;
    attempts?: number;
    match?: (o: StripeObject) => boolean;
  } = {}
): Promise<StripeObject> {
  const gte = String(Math.floor(Date.now() / 1000) - sinceSeconds);
  for (let i = 0; i < attempts; i++) {
    const res = await stripeApi("GET", "/events", {
      type,
      "created[gte]": gte,
      limit: "100",
    });
    const hit = (res.data.data as StripeObject[] | undefined)?.find((e) =>
      match(e.data.object as StripeObject)
    );
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Stripe never emitted ${type} for ${objectId}`);
}

/** Deliver the real event to the backend's webhook route, signed. */
export function deliverStripeEvent(
  event: StripeObject
): Promise<{ status: number; body: string }> {
  return e2e<{ status: number; body: string }>("stripe-deliver", {
    eventId: event.id,
  });
}

/** The same event with a wrong signature, for the "signature is checked" test. */
export async function deliverBadlySignedEvent(
  event: StripeObject
): Promise<number> {
  return (
    await e2e<{ status: number }>("stripe-deliver", {
      eventId: event.id,
      badSignature: true,
    })
  ).status;
}

/** Find the real event for the object and deliver it; throws unless accepted. */
export async function fireStripeEvent(
  type: string,
  objectId: string,
  opts: Parameters<typeof findStripeEvent>[2] = {}
): Promise<StripeObject> {
  const event = await findStripeEvent(type, objectId, opts);
  const res = await deliverStripeEvent(event);
  if (res.status >= 400)
    throw new Error(`webhook ${type} answered ${res.status}: ${res.body}`);
  return event;
}

/** Pay an intent with 4242 and deliver payment_intent.succeeded. */
export async function payIntentAndFireWebhook(intentId: string): Promise<void> {
  const res = await confirmIntent(intentId, "pm_card_visa");
  if (res.status !== 200 || res.data.status !== "succeeded")
    throw new Error(
      `confirm failed: ${JSON.stringify(res.data.error ?? res.data.status)}`
    );
  await fireStripeEvent("payment_intent.succeeded", intentId);
}

/**
 * A real test connected account that can take a destination charge. Dummy
 * onboarding can't get there (Stripe won't let the platform accept an Express
 * account's ToS), but a Custom test account takes everything from the API; it
 * only exists in test mode and only for the tenant that asked for it.
 */
export async function createChargeableTestAccount(): Promise<string> {
  const res = await stripeApi("POST", "/accounts", {
    type: "custom",
    country: "US",
    email: "auto-deposit-account@restaunax.test",
    "capabilities[card_payments][requested]": "true",
    "capabilities[transfers][requested]": "true",
    business_type: "individual",
    "business_profile[mcc]": "5812",
    "business_profile[url]": "https://restaunax.com",
    "individual[first_name]": "Test",
    "individual[last_name]": "Owner",
    "individual[email]": "auto-deposit-account@restaunax.test",
    "individual[phone]": "+12025550100",
    "individual[dob][day]": "1",
    "individual[dob][month]": "1",
    "individual[dob][year]": "1901",
    "individual[ssn_last_4]": "0000",
    "individual[id_number]": "000000000",
    "individual[address][line1]": "address_full_match",
    "individual[address][city]": "Miami",
    "individual[address][state]": "FL",
    "individual[address][postal_code]": "33101",
    "external_account[object]": "bank_account",
    "external_account[country]": "US",
    "external_account[currency]": "usd",
    "external_account[routing_number]": "110000000",
    "external_account[account_number]": "000123456789",
    "tos_acceptance[date]": String(Math.floor(Date.now() / 1000)),
    "tos_acceptance[ip]": "203.0.113.5",
  });
  if (res.status !== 200)
    throw new Error(`test account: ${JSON.stringify(res.data.error)}`);
  const id = res.data.id as string;
  for (let i = 0; i < 60; i++) {
    const read = (await stripeApi("GET", `/accounts/${id}`)).data;
    if (read.charges_enabled && read.payouts_enabled) return id;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`test account ${id} never became chargeable`);
}
