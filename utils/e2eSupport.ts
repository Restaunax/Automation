/**
 * e2eSupport.ts — the backend's named test-support actions (RestauNax
 * docs/features/E2E_TEST_SUPPORT.md, POST /api/e2e/:action).
 *
 * Some product rules only show after time passes or after something no screen
 * does: a deposit hold that expired, a check open for seven hours, a refund
 * Stripe failed, the wording of a text while SMS is off. The suite reaches
 * those here. QA and local only (the backend answers 404 in production), ADMIN
 * sign-in, a fixed list of actions and nothing that deletes.
 *
 * These replace the old reaches into a developer's local database
 * (E2E_LOCAL_DATABASE_URL), which is why the reservation and receipt specs now
 * run against QA.
 */
import { apiLogin, apiRequestRaw } from "./apiHelper";
import { RELEASED_ON_QA } from "./releaseGate";

type Json = Record<string, any>;

// An access token lasts about 15 minutes and a worker lives much longer, so
// sign in again well before it runs out (TC-2401 met an expired one).
const ADMIN_TOKEN_MAX_AGE_MS = 8 * 60_000;
let adminToken: { value: Promise<string>; at: number } | undefined;

const admin = (): Promise<string> => {
  if (!adminToken || Date.now() - adminToken.at > ADMIN_TOKEN_MAX_AGE_MS)
    adminToken = {
      at: Date.now(),
      value: apiLogin(
        process.env.ADMIN_EMAIL ?? "",
        process.env.ADMIN_PASSWORD ?? ""
      ).then((s) => s.accessToken),
    };
  return adminToken.value;
};

/** Run one action; throws unless the backend accepted it. */
export async function e2e<T = Json>(
  action: string,
  body: Json = {}
): Promise<T> {
  const res = await apiRequestRaw<{
    success?: boolean;
    data?: T;
    error?: string;
  }>("POST", `/api/e2e/${action}`, body, await admin());
  if (res.status !== 200 || !res.data?.success)
    throw new Error(
      `e2e ${action} answered ${res.status}: ${JSON.stringify(res.data)}`
    );
  return res.data.data as T;
}

/**
 * Is test support on this backend? A read that changes nothing: 200 when it is
 * there, 404 before the change is deployed (and always in production).
 */
export async function probeE2eSupport(): Promise<boolean> {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) return false;
  const res = await apiRequestRaw(
    "POST",
    "/api/e2e/sms-texts",
    { toLast4: "0000", since: Date.now() },
    await admin()
  );
  return res.status === 200;
}

let present: Promise<boolean> | undefined;

/** probeE2eSupport(), asked once per worker. */
export const e2eSupportPresent = (): Promise<boolean> =>
  (present ??= probeE2eSupport());

/**
 * For an extra check inside a test that runs either way: true once the flag is
 * on (so a missing route fails the check), otherwise whether it is there.
 */
export const e2eSupportOn = async (): Promise<boolean> =>
  RELEASED_ON_QA.e2eSupport || (await e2eSupportPresent());

/**
 * Is `gift-card-disputed-payment` on this backend? Asked with no input, which
 * the action refuses before it does anything (400); an unknown action is 404.
 */
export const giftCardDisputePresent = async (): Promise<boolean> =>
  (
    await apiRequestRaw(
      "POST",
      "/api/e2e/gift-card-disputed-payment",
      {},
      await admin()
    )
  ).status === 400;

/**
 * A gift card payment that is only held, on the test card Stripe disputes once
 * it is captured. Buying the card with it captures the money.
 */
export const heldGiftCardPayment = (restaurantId: string, amount: number) =>
  e2e<{ paymentIntentId: string; clientSecret: string; status: string }>(
    "gift-card-disputed-payment",
    { restaurantId, amount }
  );

// ── Restaurant ──────────────────────────────────────────────────────────────

export const setRestaurantTimeZone = (restaurantId: string, timeZone: string) =>
  e2e("restaurant-timezone", { restaurantId, timeZone });

/** Sets the website; answers the value it had before. */
export const setRestaurantWebsite = async (
  restaurantId: string,
  website: string | null
): Promise<string | null> =>
  (
    await e2e<{ before: string | null }>("restaurant-website", {
      restaurantId,
      website,
    })
  ).before;

/** Point a tenant at a Stripe test account that can take charges. */
export const linkStripeAccount = (restaurantId: string, accountId: string) =>
  e2e("restaurant-stripe-account", { restaurantId, accountId });

export const turnServicePeriodsOff = (restaurantId: string) =>
  e2e("service-periods-off", { restaurantId });

export const ageWaitlistPause = (restaurantId: string, minutes: number) =>
  e2e("waitlist-pause-age", { restaurantId, minutes });

export const setUserLocale = (email: string, locale: "en" | "es") =>
  e2e("user-locale", { email, locale });

// ── Reservations ────────────────────────────────────────────────────────────

/**
 * Move a booking's time. The API refuses a booking in the past, and no booking
 * can be a no-show before its own time (409 RESERVATION_NO_SHOW_TOO_EARLY), so
 * a test that needs a booking that is already due books it ahead and then ages
 * it here instead of waiting.
 */
export const setReservationTime = (reservationId: string, at: Date) =>
  e2e("reservation-time", { reservationId, at: at.toISOString() });

export const markReservationNoShow = (reservationId: string) =>
  e2e("reservation-no-show", { reservationId });

export interface ReservationRow {
  status: string;
  manageToken: string;
  guestLocale: string | null;
  deposit: { status: string; stripePaymentIntentId: string | null } | null;
}

export const readReservation = (reservationId: string) =>
  e2e<ReservationRow>("reservation-read", { reservationId });

/** Those deposits' holds ran out a minute ago; the real sweep does the rest. */
export const expireDeposits = (reservationIds: string[]) =>
  e2e("deposit-expire", { reservationIds });

export const setDepositRefundFailed = (
  reservationId: string,
  failed: boolean
) => e2e("deposit-refund-failed", { reservationId, failed });

// ── Orders ──────────────────────────────────────────────────────────────────

export const ageOpenCheck = (orderId: string, minutes: number) =>
  e2e("order-seated-ago", { orderId, minutes });

export const ageOrder = (orderId: string, minutes: number) =>
  e2e("order-created-ago", { orderId, minutes });

export const setOrderCardLast4 = (orderId: string, last4: string) =>
  e2e("order-card-last4", { orderId, last4 });

/** A succeeded refund on record and the order marked refunded. */
export const markOrderRefunded = (orderId: string, amount: number) =>
  e2e("order-refunded", { orderId, amount });

/** The order's receipt link tokens, oldest first. */
export const receiptTokensOf = async (orderId: string): Promise<string[]> =>
  (await e2e<{ tokens: string[] }>("order-receipt-tokens", { orderId })).tokens;

// ── Texts ───────────────────────────────────────────────────────────────────

/** The kinds of text logged for a booking, oldest first. */
export const smsTypesOf = async (reservationId: string): Promise<string[]> =>
  (await e2e<{ types: string[] }>("sms-log", { reservationId })).types;

export const ageSmsLog = (reservationId: string, minutes: number) =>
  e2e("sms-log-age", { reservationId, minutes });

/** The exact texts the backend would have sent this phone since `since`. */
export const smsTextsTo = async (
  guestPhone: string,
  since: number
): Promise<string[]> =>
  (
    await e2e<{ messages: string[] }>("sms-texts", {
      toLast4: guestPhone.replace(/\D/g, "").slice(-4),
      since,
    })
  ).messages;

// ── Worker code that has no route ───────────────────────────────────────────

export const runTonight = (restaurantId: string, now?: Date) =>
  e2e<Json>("job-tonight", {
    restaurantId,
    ...(now && { now: now.toISOString() }),
  });

export const runMorningSummary = (restaurantId: string, date: string) =>
  e2e<Json>("job-morning", { restaurantId, date });

export const runReservationReminders = () => e2e("job-reminders");

// ── Google review requests ──────────────────────────────────────────────────

export interface ReviewSweepResult {
  sent: number;
  skipped: number;
  failed: number;
}

/** The "How was your order?" sweep for this restaurant only. */
export const runReviewRequests = (restaurantId: string, now?: Date) =>
  e2e<ReviewSweepResult>("job-review-requests", {
    restaurantId,
    ...(now ? { now: now.toISOString() } : {}),
  });

/** What the sweep decided for the order, or null when it has not yet. */
export const readReviewRequest = async (
  orderId: string
): Promise<{ status: string; reason: string | null } | null> =>
  (
    await e2e<{
      request: { status: string; reason: string | null } | null;
    }>("review-request-read", { orderId })
  ).request;

/** Are the review request actions on this backend? A read that changes nothing. */
export async function probeReviewRequestJob(): Promise<boolean> {
  try {
    await readReviewRequest("probe");
    return true;
  } catch {
    return false;
  }
}

export const resendStaffConfirmation = (
  restaurantId: string,
  reservationId: string
) => e2e("job-confirm", { restaurantId, reservationId });

// ── Add-on trials ───────────────────────────────────────────────────────────

export interface EndedTrial {
  endedAt: string | null;
  canceledAt: string | null;
  decision: string | null;
  endMode: string;
}

/**
 * End an add-on trial now: its end a minute ago, then the real trial-ending
 * sweep for that trial only (kept → bills, not kept → the add-on goes off).
 * Asked again on an ended trial it answers the stored state.
 */
export const endAddonTrial = (trialId: string) =>
  e2e<EndedTrial>("addon-trial-end", { trialId });

/**
 * Move a running trial's end to `minutes` from now, clear both reminder
 * stamps and run the reminder sweep for that trial only.
 */
export const addonTrialEndsIn = (trialId: string, minutes: number) =>
  e2e<{
    endsAt: string;
    reminderSentAt: string | null;
    oneDayReminderSentAt: string | null;
  }>("addon-trial-ends-in", { trialId, minutes });
