/**
 * orderingPauseApi.ts — pausing orders and pausing a delivery app's orders
 * (RestauNax feat/marketplace-menu-stage, the Uber Eats orders-only launch;
 * restaunax docs/features/HOLIDAY_HOURS.md, "Endpoints" and "Endpoints (POS)").
 *
 * Two doors to the same steps, answering the same status view:
 *   owner / manager  GET  /api/restaurantId/:rid/ordering-status
 *                    POST /api/restaurantId/:rid/ordering/pause   { choice } (old: { minutes })
 *                    POST /api/restaurantId/:rid/ordering/resume
 *                    POST /api/restaurantId/:rid/marketplace-orders/:connectionId/pause  { choice }
 *                    POST /api/restaurantId/:rid/marketplace-orders/:connectionId/resume
 *   POS (device)     GET  /api/tablet/ordering-status           (+ canChange)
 *                    POST /api/tablet/ordering/pause|resume      { choice } only
 *                    POST /api/tablet/marketplace-orders/:connectionId/pause|resume
 *
 * Handing a store's orders to the delivery app's own tablet (owner-level) is
 * `POST /api/marketplace/connections/:id/pause`, and taking them back `…/resume`
 * (the routes kept their old names; they never paused anything).
 *
 * What the fake marketplace store was told (pushStoreStatus) is read back
 * through the e2e action `marketplace-calls` (utils/e2eSupport.ts).
 */
import { apiRequestRaw, type RawResponse } from "./apiHelper";
import { normalizeSpaces } from "./dealSchedule";
import { e2e } from "./e2eSupport";

export const PAUSE_CHOICE_KEYS = [
  "MINUTES_30",
  "MINUTES_60",
  "REST_OF_TODAY",
  "UNTIL_RESUMED",
] as const;
export type PauseChoiceKey = (typeof PAUSE_CHOICE_KEYS)[number];

export interface PauseChoice {
  key: PauseChoiceKey;
  label: string;
  /** When this choice would end, ISO; null for "Until I turn it back on". */
  until: string | null;
  /** Only "Until I turn it back on" asks before it pauses. */
  asksFirst: boolean;
}

/** One delivery-app store's own orders (MarketplaceOrdersView). */
export interface MarketplaceOrdersRow {
  connectionId: string;
  platform: string;
  name: string;
  mode: "TAKING_ORDERS" | "PAUSED" | "ON_MARKETPLACE_TABLET";
  /** The store's OWN pause end (null: none, or until turned back on). */
  pausedUntil: string | null;
  headline: string;
  detail: string;
  pauseNote: string | null;
  storeNote: string | null;
  pauseChoices: PauseChoice[];
}

export interface OrderingStatusView {
  state: "OPEN" | "PAUSED" | "CLOSED_FOR_NIGHT" | "CLOSED_BY_HOURS" | string;
  acceptingOrders: boolean;
  pausedAt: string | null;
  pausedUntil: string | null;
  headline: string;
  detail: string;
  pauseChoices: PauseChoice[];
  /** The POS banner for the main pause; null unless PAUSED. */
  bannerLine: string | null;
  marketplaces: MarketplaceOrdersRow[];
  pauseNote: string | null;
  resumeNote: string | null;
  hoursNote: string | null;
  /** Tablet door only. */
  canChange?: boolean;
}

export interface StatusAnswer {
  success?: boolean;
  data?: OrderingStatusView;
  message?: string;
  errorCode?: string;
  code?: string;
}

type PauseBody = { choice?: string } | { minutes?: number | null };

// ── Owner / manager door ──────────────────────────────────────────────────

export const orderingStatusViewRaw = (token: string, restaurantId: string) =>
  apiRequestRaw<StatusAnswer>(
    "GET",
    `/api/restaurantId/${restaurantId}/ordering-status`,
    undefined,
    token
  );

/** The status view, or a throw naming the answer. */
export async function orderingStatusView(
  token: string,
  restaurantId: string
): Promise<OrderingStatusView> {
  const res = await orderingStatusViewRaw(token, restaurantId);
  if (res.status !== 200 || !res.data?.data)
    throw new Error(
      `GET ordering-status → ${res.status}: ${JSON.stringify(res.data)}`
    );
  return res.data.data;
}

export const pauseOrderingRaw = (
  token: string,
  restaurantId: string,
  body: PauseBody
) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    `/api/restaurantId/${restaurantId}/ordering/pause`,
    body,
    token
  );

export const resumeOrderingRaw = (token: string, restaurantId: string) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    `/api/restaurantId/${restaurantId}/ordering/resume`,
    {},
    token
  );

export const pauseMarketplaceOrdersRaw = (
  token: string,
  restaurantId: string,
  connectionId: string,
  body: PauseBody
) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    `/api/restaurantId/${restaurantId}/marketplace-orders/${connectionId}/pause`,
    body,
    token
  );

export const resumeMarketplaceOrdersRaw = (
  token: string,
  restaurantId: string,
  connectionId: string
) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    `/api/restaurantId/${restaurantId}/marketplace-orders/${connectionId}/resume`,
    {},
    token
  );

// ── POS door (device token, optional staff session) ───────────────────────

const staff = (session?: string) =>
  session ? { "X-Staff-Session": session } : undefined;

export const tabletOrderingStatusRaw = (tablet: string, session?: string) =>
  apiRequestRaw<StatusAnswer>(
    "GET",
    "/api/tablet/ordering-status",
    undefined,
    tablet,
    staff(session)
  );

export const tabletPauseOrderingRaw = (
  tablet: string,
  body: PauseBody,
  session?: string
) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    "/api/tablet/ordering/pause",
    body,
    tablet,
    staff(session)
  );

export const tabletResumeOrderingRaw = (tablet: string, session?: string) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    "/api/tablet/ordering/resume",
    {},
    tablet,
    staff(session)
  );

export const tabletPauseMarketplaceOrdersRaw = (
  tablet: string,
  connectionId: string,
  body: PauseBody,
  session?: string
) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    `/api/tablet/marketplace-orders/${connectionId}/pause`,
    body,
    tablet,
    staff(session)
  );

export const tabletResumeMarketplaceOrdersRaw = (
  tablet: string,
  connectionId: string,
  session?: string
) =>
  apiRequestRaw<StatusAnswer>(
    "POST",
    `/api/tablet/marketplace-orders/${connectionId}/resume`,
    {},
    tablet,
    staff(session)
  );

// ── Where a delivery app's orders ring (owner-level) ──────────────────────

export interface ConnectionAnswer {
  connection?: { id: string; status: string; integrationEnabled: boolean };
  storeNote?: string | null;
  error?: string;
  code?: string;
  ownerName?: string;
}

/** Hand the store's orders to the delivery app's own tablet. On the fake
 *  Uber Eats store the switch-off goes to the fake too (RestauNax 81e66ceeb):
 *  `disable` in `marketplace-calls`; take-back records `enable` and
 *  `provision`. */
export const handOverToTabletRaw = (
  token: string,
  connectionId: string
): Promise<RawResponse<ConnectionAnswer>> =>
  apiRequestRaw<ConnectionAnswer>(
    "POST",
    `/api/marketplace/connections/${connectionId}/pause`,
    undefined,
    token
  );

/** Take them back to RestauNax. */
export const takeBackFromTabletRaw = (
  token: string,
  connectionId: string
): Promise<RawResponse<ConnectionAnswer>> =>
  apiRequestRaw<ConnectionAnswer>(
    "POST",
    `/api/marketplace/connections/${connectionId}/resume`,
    undefined,
    token
  );

// ── The fake marketplace store ────────────────────────────────────────────

export interface StorePush {
  intent: "ONLINE" | "OFFLINE" | string;
  offlineUntil: string | null;
  at: string;
}

interface FakeCall {
  method: string;
  externalId: string;
  args: Record<string, unknown>;
  at: string;
}

/** Every call the fake marketplace got about this store (or its orders). */
export async function fakeStoreCalls(
  storeExternalId: string
): Promise<FakeCall[]> {
  const calls = await e2e<FakeCall[]>("marketplace-calls", {});
  return calls.filter(
    (c) =>
      c.externalId === storeExternalId ||
      c.args.storeExternalId === storeExternalId
  );
}

/** What the store was told to be, oldest first. */
export async function storePushes(
  storeExternalId: string
): Promise<StorePush[]> {
  return (await fakeStoreCalls(storeExternalId))
    .filter((c) => c.method === "pushStoreStatus")
    .map((c) => ({
      intent: String(c.args.intent),
      offlineUntil:
        typeof c.args.offlineUntil === "string" ? c.args.offlineUntil : null,
      at: c.at,
    }));
}

/** The last thing the store was told, or null. */
export async function lastStorePush(
  storeExternalId: string
): Promise<StorePush | null> {
  return (await storePushes(storeExternalId)).at(-1) ?? null;
}

/**
 * `POST /api/e2e/marketplace-order`, raw: an order refused at the door
 * answers 409 `MARKETPLACE_INGEST_<kind>` (e.g. STORE_NOT_ACCEPTING), which
 * `e2e()` would throw on.
 */
export const injectMarketplaceOrderRaw = (
  adminToken: string,
  body: Record<string, unknown>
) =>
  apiRequestRaw<{
    success?: boolean;
    error?: string;
    data?: { orderId: string; externalDisplayId: string };
  }>("POST", "/api/e2e/marketplace-order", body, adminToken);

/**
 * An end time the way the server words it (isRestaurantOpen.ts
 * formatLocalTime, English): "8:30 PM" on the restaurant's today, "Thu 6:00
 * AM" on any other day. Spaces normalised (ICU puts U+202F before AM/PM):
 * compare against `normalizeSpaces(serverText)`.
 */
export function localWhenEn(
  timeZone: string,
  at: Date,
  now: Date = new Date()
): string {
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(at);
  const dateKey = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  const words =
    dateKey(at) === dateKey(now)
      ? time
      : `${new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(at)} ${time}`;
  return normalizeSpaces(words);
}
