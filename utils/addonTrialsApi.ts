/**
 * addonTrialsApi.ts — add-on trials HQ starts (RestauNax
 * docs/superpowers/specs/2026-12-09-addon-trials-design.md, branch
 * docs/addon-trials-design; gate `RELEASED_ON_QA.addonTrials`).
 *
 * HQ starts a free trial when it turns an add-on on (`trial: { lengthDays |
 * lengthMonths, endMode: END | CONTINUE }`), only on a `tryable` add-on (just
 * Reservations at first), once per feature per restaurant, ever. END = it
 * turns off unless the owner keeps it; CONTINUE = it bills unless they say
 * Don't keep it. The hourly sweep applies the answer when the trial ends; the
 * suite ends one now through e2e support (`endAddonTrial`).
 *
 * A trial needs a LIVE subscription with a real Stripe price, and a restaurant
 * can try a feature only once, so every trial test gets its own throwaway
 * restaurant with a Stripe TEST-mode subscription (`liveSubscriptionTenant`):
 * the owner's self-serve subscribe (`POST /api/subscriptions/restaurants/:id`,
 * `default_incomplete`), its first invoice paid with 4242 through e2e support,
 * and the real webhook delivered. `closeTenant` cancels it now (close-out) and
 * removes the restaurant.
 */
import { expect } from "@playwright/test";
import {
  apiRequestRaw,
  createSecondOwner,
  createTableOwnerRaw,
  deleteTestRestaurant,
  type RawResponse,
} from "./apiHelper";
import { confirmIntent, fireStripeEvent } from "./stripeTestMode";

type Rec = Record<string, any>;

export const RESERVATIONS = "TABLE_RESERVATIONS";

export interface TrialTerms {
  lengthDays?: number;
  lengthMonths?: number;
  endMode: "END" | "CONTINUE";
}

export interface LiveTenant {
  ownerToken: string;
  email: string;
  password: string;
  restaurantId: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The owner's add-ons page data (`GET /restaurant/:id/addons`). */
export async function ownerAddonsPage(
  token: string,
  restaurantId: string
): Promise<Rec> {
  const res = await apiRequestRaw<{ data?: Rec }>(
    "GET",
    `/restaurant/${restaurantId}/addons`,
    undefined,
    token
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data?.data ?? {};
}

/**
 * The owner's add-on row for one product (`addons[]`). RestauNax Products
 * such as Reservations are never in `features` (that list is the per-location
 * packages plus held components), so their `trial` block lives here:
 * `status` ACTIVE / AVAILABLE, `activeInstanceId`, `canRequestAdd`, `trial`.
 */
export const ownerRow = (page: Rec, feature: string): Rec | undefined =>
  (Array.isArray(page.addons) ? (page.addons as Rec[]) : []).find(
    (a) => a.feature === feature
  );

/**
 * A fresh owner + restaurant on a live (ACTIVE) Stripe test-mode plan that
 * doesn't include Reservations. Throws with the step that failed.
 */
export async function liveSubscriptionTenant(
  adminToken: string,
  runId: string
): Promise<LiveTenant> {
  const tenant = await createSecondOwner(adminToken, runId, {
    alwaysFresh: true,
  });
  if (!tenant.restaurantId || !tenant.password)
    throw new Error("[addonTrials] no throwaway restaurant");
  const restaurantId = tenant.restaurantId;
  const ownerToken = tenant.accessToken;
  try {
    await subscribeAndPay(ownerToken, restaurantId);
  } catch (error) {
    await closeTenant(adminToken, { restaurantId, ownerToken });
    throw error;
  }
  return {
    ownerToken,
    email: tenant.email,
    password: tenant.password,
    restaurantId,
  };
}

/** The owner subscribes; the first invoice is paid; wait for ACTIVE. */
async function subscribeAndPay(
  ownerToken: string,
  restaurantId: string
): Promise<void> {
  const plans = await apiRequestRaw<Rec[]>(
    "GET",
    "/api/subscriptions/plans",
    undefined,
    ownerToken
  );
  // A restaurant plan ("RestauNax Basic"), never the home-seller one.
  const usable = (Array.isArray(plans.data) ? plans.data : []).filter(
    (p) =>
      p.isActive !== false &&
      !!p.stripePriceIdMonthly &&
      !(Array.isArray(p.features) && p.features.includes(RESERVATIONS))
  );
  const plan =
    usable.find((p) => /basic/i.test(String(p.name))) ??
    usable.find((p) => !/home/i.test(String(p.name)));
  if (!plan)
    throw new Error(
      "[addonTrials] no active plan with a monthly price that leaves Reservations out"
    );

  const created = await apiRequestRaw<Rec>(
    "POST",
    `/api/subscriptions/restaurants/${restaurantId}`,
    { planId: plan.id, billingInterval: "month" },
    ownerToken
  );
  if (created.status !== 201)
    throw new Error(
      `[addonTrials] subscribe answered ${created.status}: ${JSON.stringify(created.data)}`
    );
  const stripeSubscriptionId = String(
    created.data?.subscription?.stripeSubscriptionId ?? ""
  );
  const clientSecret = String(created.data?.clientSecret ?? "");
  if (clientSecret) {
    const intentId = clientSecret.split("_secret_")[0]!;
    const paid = await confirmIntent(intentId, "pm_card_visa");
    if (paid.status !== 200 || paid.data.status !== "succeeded")
      throw new Error(
        `[addonTrials] first invoice not paid: ${JSON.stringify(paid.data.error ?? paid.data.status)}`
      );
  }
  // QA gets Stripe's own delivery too; delivering it here makes it not wait.
  await fireStripeEvent("customer.subscription.updated", stripeSubscriptionId, {
    match: (o) => o.id === stripeSubscriptionId && o.status === "active",
  }).catch(() => {});

  for (let i = 0; i < 30; i++) {
    const page = await ownerAddonsPage(ownerToken, restaurantId);
    if (page.subscriptionStatus === "ACTIVE") return;
    await sleep(2_000);
  }
  throw new Error(
    `[addonTrials] subscription ${stripeSubscriptionId} never became ACTIVE`
  );
}

/**
 * Cancel the tenant's plan now (HQ's immediate deactivation runs the
 * close-out and cancels the Stripe subscription), confirm the owner's
 * subscription reads CANCELED, and remove the restaurant. Never throws (it
 * runs in afterAll), but every step that fails says so with the restaurant id,
 * since a live Stripe test subscription left behind keeps billing until
 * Stripe's 90-day test-mode auto-cancel.
 */
export async function closeTenant(
  adminToken: string,
  tenant: { restaurantId: string; ownerToken: string }
): Promise<boolean> {
  const { restaurantId, ownerToken } = tenant;
  const warn = (what: string, detail: unknown) =>
    console.warn(
      `[addonTrials] cleanup of restaurant ${restaurantId}: ${what}: ${
        typeof detail === "string" ? detail : JSON.stringify(detail)
      }`
    );
  let cancelled = false;
  try {
    const res = await apiRequestRaw(
      "PUT",
      `/api/admin/restaurants/${restaurantId}/status`,
      { field: "isActive", value: false, timing: "immediate" },
      adminToken
    );
    if (res.status >= 300)
      warn(`deactivation answered ${res.status}`, res.data);
    let status: unknown = "unread";
    for (let i = 0; i < 15 && !cancelled; i++) {
      const page = await apiRequestRaw<{ data?: Rec }>(
        "GET",
        `/restaurant/${restaurantId}/addons`,
        undefined,
        ownerToken
      );
      status =
        page.status === 200
          ? (page.data?.data?.subscriptionStatus ?? null)
          : `HTTP ${page.status}`;
      cancelled = status === "CANCELED";
      if (!cancelled) await sleep(2_000);
    }
    if (!cancelled)
      warn(
        "the subscription was NOT confirmed cancelled (cancel it in Stripe test mode)",
        `last status ${String(status)}`
      );
  } catch (error) {
    warn("deactivation failed", String(error));
  }
  try {
    await deleteTestRestaurant(adminToken, restaurantId);
  } catch (error) {
    warn("delete failed", String(error));
  }
  return cancelled;
}

/** HQ's row for the Reservations add-on on this restaurant (with `trialed`). */
export async function hqReservationsRow(
  adminToken: string,
  restaurantId: string
): Promise<Rec> {
  const res = await apiRequestRaw<Rec[]>(
    "GET",
    `/api/admin/addons/restaurants/${restaurantId}`,
    undefined,
    adminToken
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const row = (Array.isArray(res.data) ? res.data : []).find(
    (r) => r.addon?.feature === RESERVATIONS
  );
  if (!row)
    throw new Error(
      "[addonTrials] QA's add-on catalog has no active Reservations add-on"
    );
  return row;
}

/** HQ turns an add-on on, with or without a trial. 201 = the instance row. */
export const hqAttachRaw = (
  adminToken: string,
  restaurantId: string,
  addonId: string,
  trial?: TrialTerms | Rec
): Promise<RawResponse<Rec>> =>
  apiRequestRaw(
    "POST",
    `/api/admin/addons/restaurants/${restaurantId}`,
    { addonId, billingInterval: "monthly", ...(trial && { trial }) },
    adminToken
  );

/** HQ's trial list (`?status=running|ended`). */
export async function hqTrials(
  adminToken: string,
  status: "running" | "ended"
): Promise<Rec[]> {
  const res = await apiRequestRaw<{ data?: Rec[] }>(
    "GET",
    `/api/admin/addons/trials?status=${status}`,
    undefined,
    adminToken
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data?.data ?? [];
}

/** This restaurant's trial in HQ's list, or undefined. */
export const hqTrialOf = async (
  adminToken: string,
  status: "running" | "ended",
  restaurantId: string
): Promise<Rec | undefined> =>
  (await hqTrials(adminToken, status)).find(
    (t) => t.restaurantId === restaurantId
  );

export const extendTrialRaw = (
  adminToken: string,
  trialId: string,
  endsAt: string
): Promise<RawResponse<Rec>> =>
  apiRequestRaw(
    "POST",
    `/api/admin/addons/trials/${trialId}/extend`,
    { endsAt },
    adminToken
  );

export const trialDecisionRaw = (
  token: string,
  restaurantId: string,
  instanceId: string,
  decision: unknown
): Promise<RawResponse<Rec>> =>
  apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/addons/${instanceId}/trial-decision`,
    { decision },
    token
  );

/** The restaurant's entitlement keys (`/restaurant/restaurantId/:id/features`). */
export async function featuresOf(
  token: string,
  restaurantId: string
): Promise<string[]> {
  const res = await apiRequestRaw<{ data?: { features?: string[] } }>(
    "GET",
    `/restaurant/restaurantId/${restaurantId}/features`,
    undefined,
    token
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data?.data?.features ?? [];
}

/**
 * Online booking on: one bookable table with a seat count and one capped
 * service period every day (the backend refuses online booking without
 * either), then the setting.
 */
export async function openOnlineBooking(
  ownerToken: string,
  restaurantId: string,
  runId: string
): Promise<void> {
  const table = await createTableOwnerRaw(ownerToken, restaurantId, {
    name: `T ${runId}`.slice(0, 40),
    capacity: 4,
    isBookable: true,
    isActive: true,
  });
  expect([200, 201], JSON.stringify(table.data)).toContain(table.status);
  for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
    const period = await apiRequestRaw(
      "POST",
      `/restaurant/${restaurantId}/reservation-service-periods`,
      {
        name: `Trial ${dayOfWeek} ${runId}`,
        dayOfWeek,
        startTime: "11:00",
        endTime: "21:00",
        slotIntervalMinutes: 30,
        maxPartiesPerSlot: 4,
        isActive: true,
      },
      ownerToken
    );
    expect(period.status, JSON.stringify(period.data)).toBe(201);
  }
  const settings = await apiRequestRaw(
    "PUT",
    `/restaurant/${restaurantId}/reservation-settings`,
    { onlineBookingEnabled: true },
    ownerToken
  );
  expect(settings.status, JSON.stringify(settings.data)).toBe(200);
}

/** The public booking widget's availability read (no auth). */
export const publicAvailabilityRaw = (
  restaurantId: string,
  date: string
): Promise<RawResponse<Rec>> =>
  apiRequestRaw(
    "GET",
    `/api/public/restaurants/${restaurantId}/reservation-availability?date=${date}&partySize=2`
  );

/** A date N days from now, YYYY-MM-DD (UTC is fine: only open/closed is read). */
export const dayFromNow = (days: number): string =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export interface InvoiceLine {
  kind: string;
  feature: string | null;
  description: string;
  detail: string | null;
  amountUsd: number;
  discountUsd: number;
  discountNames: string[];
  proration: boolean;
}

/**
 * The restaurant's next RestauNax invoice, line by line, as Stripe would bill
 * it now (`GET /api/subscriptions/restaurants/:id/invoice-lines/upcoming`, the
 * owner's Billing read: subscription items with their coupons, pending invoice
 * items such as a trial's remainder). Throws when the owner can't see it or
 * there is no live subscription.
 */
export async function upcomingInvoiceLines(
  ownerToken: string,
  restaurantId: string
): Promise<InvoiceLine[]> {
  const res = await apiRequestRaw<{ data?: Rec }>(
    "GET",
    `/api/subscriptions/restaurants/${restaurantId}/invoice-lines/upcoming`,
    undefined,
    ownerToken
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(res.data?.data?.canView, "the owner can see billing").toBe(true);
  const invoice = res.data?.data?.invoice as Rec | null;
  expect(invoice, "an upcoming invoice exists").toBeTruthy();
  return (invoice!.lines ?? []) as InvoiceLine[];
}

/** What a line charges after its discounts. */
export const netUsd = (l: InvoiceLine): number =>
  Math.round((l.amountUsd - l.discountUsd) * 100) / 100;

/** The trial coupon's name on a line (api:invoiceLines.discounts.freeTrial). */
export const FREE_TRIAL = "Free trial";

/** The pending line the sweep adds for the rest of the period after a kept
 *  trial (api:addonBilling.invoice.afterTrial, metadata addon_trial_remainder). */
export const isTrialRemainder = (l: InvoiceLine): boolean =>
  /\(after the free trial\)/.test(l.description);

/** Reservations' recurring (not prorated) subscription line. */
export const reservationsItem = (lines: InvoiceLine[]) =>
  lines.find((l) => l.feature === RESERVATIONS && !l.proration);
