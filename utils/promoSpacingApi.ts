/**
 * promoSpacingApi.ts — helpers for the customer email spacing rule (RestauNax
 * #1210 / #1214 / #1222; spec: restaunax docs/features/
 * MARKETING_CAMPAIGN_EVENTS.md → "Spacing between promotional emails" and
 * "Emails to your customers").
 *
 * The rule: a customer gets at most one promotional email from a restaurant
 * (or its chain) in any `promoSpacingDays` local days (HQ setting, default 3).
 * A group send that reaches a customer holds that customer for the whole
 * window and nothing can release it, so EVERY send made through these helpers
 * must go to a throwaway restaurant with its own fresh customers
 * (`createSpacingTenant` + `addOptedInCustomer`). Never point them at the seed
 * restaurant, the Automation Chain or a simulator restaurant: the hold would
 * block later runs and other people's tests for days.
 *
 * QA is a non-production server: an owner group send emails only the first 2
 * recipients of its first batch and gives the others back (the dashboard says
 * so: "Test environment: only the first 2 customers get the email"). Keep an
 * owner send's reachable segment at 2 or fewer, or its counts stop being
 * deterministic. Holiday offers are not capped on QA (Mailpit is unmetered).
 *
 * Raw wrappers: one request each, the response is the assertion.
 */

import {
  apiLogin,
  apiRequestRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  createSeededOrder,
  ensureBusinessHours,
  ensureTaxRate,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
  type RawResponse,
} from "./apiHelper";
import { generateSeedPhone, generateUserEmail } from "./testData";

export const PROMO_SPACING_ALL_RECENT = "PROMO_SPACING_ALL_RECENT";

export type SendSegment = "all" | "reward" | "inactive";

/** A restaurant or a chain, as the owner endpoints address them. */
export type EmailScope = { restaurantId: string } | { groupId: string };

const scopePath = (scope: EmailScope): string =>
  "groupId" in scope
    ? `chain/${scope.groupId}`
    : `restaurant/${scope.restaurantId}`;

// ── Throwaway tenant ────────────────────────────────────────────────────────

export interface SpacingTenant {
  ownerToken: string;
  ownerEmail: string;
  ownerPassword: string;
  restaurantId: string;
  /** As emails and the dashboard show it. */
  restaurantName: string;
  /** One menu item: what every fixture customer orders. */
  item: { menuItemId: string; name: string; price: number };
}

export interface SpacingCustomer {
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
}

/**
 * A fresh OWNER with one throwaway restaurant that promotional email can be
 * sent from: accepting orders, taxed, published (holiday offers skip an
 * unpublished restaurant), open hours and one menu item. No customers yet:
 * add them with `addOptedInCustomer`. The caller deletes the restaurant
 * (`deleteTestRestaurant`); the owner user is recorded for globalTeardown.
 */
export async function createSpacingTenant(
  adminToken: string,
  runId: string
): Promise<SpacingTenant> {
  const tenant = await createSecondOwner(adminToken, runId, {
    alwaysFresh: true,
  });
  if (!tenant.restaurantId || !tenant.password) {
    throw new Error("[createSpacingTenant] no throwaway restaurant was made");
  }
  const restaurantId = tenant.restaurantId;
  const ownerToken = tenant.accessToken;
  await updateRestaurantSettingsApi(ownerToken, restaurantId, {
    acceptingOrders: true,
  });
  await ensureTaxRate(ownerToken, restaurantId, 7);
  await setRestaurantPublishedApi(adminToken, restaurantId, true);
  await ensureBusinessHours(ownerToken, restaurantId);
  const group = await createMenuGroupNamed(ownerToken, `AUTO Food ${runId}`, {
    restaurantId,
  });
  const name = `AUTO Burger ${runId}`;
  const price = 12;
  const item = await createMenuItemFull(ownerToken, group.id, name, price);
  const restaurant = await apiRequestRaw<{ restaurant?: { name?: string } }>(
    "GET",
    `/restaurant/restaurantId/${restaurantId}`,
    undefined,
    ownerToken
  );
  const restaurantName = restaurant.data?.restaurant?.name?.trim();
  if (!restaurantName) {
    throw new Error("[createSpacingTenant] the restaurant has no name");
  }
  return {
    ownerToken,
    ownerEmail: tenant.email,
    ownerPassword: tenant.password,
    restaurantId,
    restaurantName,
    item: { menuItemId: item.id, name, price },
  };
}

/**
 * Tokens last 15 minutes and a spacing spec file runs longer than that with
 * its emails in flight: log the tenant's owner in again instead of caching.
 */
export async function spacingOwnerToken(
  tenant: Pick<SpacingTenant, "ownerEmail" | "ownerPassword">
): Promise<string> {
  return (await apiLogin(tenant.ownerEmail, tenant.ownerPassword)).accessToken;
}

/**
 * One new customer the restaurant may email: a confirmed pickup order placed
 * with the "send me offers by email" box ticked. Unique email (the Mailpit
 * address the tests read) and phone, so the order never lands on an existing
 * customer. There is no customer-delete API: the row goes away with a purged
 * restaurant and otherwise stays as AUTO residue, like every seeded order.
 */
export async function addOptedInCustomer(
  ownerToken: string,
  tenant: Pick<SpacingTenant, "restaurantId" | "item">,
  label: string
): Promise<SpacingCustomer> {
  const customer: SpacingCustomer = {
    email: generateUserEmail(`spacing_${label}`),
    phone: generateSeedPhone(),
    firstName: "Auto",
    lastName: `Spacing ${label}`,
  };
  await createSeededOrder(ownerToken, tenant.restaurantId, tenant.item, {
    customerEmail: customer.email,
    customerPhone: customer.phone,
    firstName: customer.firstName,
    lastName: customer.lastName,
    emailMarketingOptIn: true,
  });
  return customer;
}

// ── Owner group sends ───────────────────────────────────────────────────────

/** A queued group send (200) or the spacing refusal (409). */
export interface GroupSendResponse {
  success: boolean;
  message?: string;
  campaignId?: string;
  totalQueued?: number;
  /** Customers the spacing rule held back from this send. */
  totalSkippedRecent?: number;
  status?: string;
  isDevMode?: boolean;
  /** Refusal only: PROMO_SPACING_ALL_RECENT. */
  code?: string;
  errorCode?: string;
  /** Refusal only: the first local day ("YYYY-MM-DD") a send can go again. */
  nextSendDate?: string | null;
  spacingDays?: number;
}

/**
 * POST /api/coupons/customers/email-campaign — a coupon (`couponId`) or a deal
 * (`dealId`) to a customer segment. 409 PROMO_SPACING_ALL_RECENT when every
 * recipient was emailed inside the window.
 */
export function groupSendRaw(
  ownerToken: string,
  body: {
    restaurantId: string;
    targetingCategory: SendSegment;
    couponId?: string;
    dealId?: string;
    inactiveDays?: number;
    customMessage?: string;
  }
): Promise<RawResponse<GroupSendResponse>> {
  return apiRequestRaw(
    "POST",
    "/api/coupons/customers/email-campaign",
    body,
    ownerToken
  );
}

/** POST /api/coupons/customers/one-time-campaign — a one-time discount to a segment. */
export function oneTimeGroupSendRaw(
  ownerToken: string,
  body: {
    restaurantId: string;
    targetingCategory: SendSegment;
    discountType: "PERCENTAGE" | "FIXED_AMOUNT";
    discountValue: number;
    expiresInDays: number;
    inactiveDays?: number;
    customMessage?: string;
  }
): Promise<RawResponse<GroupSendResponse>> {
  return apiRequestRaw(
    "POST",
    "/api/coupons/customers/one-time-campaign",
    body,
    ownerToken
  );
}

/**
 * POST /api/coupons/:couponId/send-to-contact — one promotion to one typed-in
 * email. Exempt from the spacing rule: it is never held back and never starts
 * the clock.
 */
export function sendToContactRaw(
  ownerToken: string,
  couponId: string,
  body: { restaurantId: string; email: string; customMessage?: string }
): Promise<RawResponse<{ success?: boolean; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/coupons/${couponId}/send-to-contact`,
    { channel: "EMAIL", ...body },
    ownerToken
  );
}

/** What a send to this segment would reach, after the spacing rule. */
export interface AudiencePreview {
  success: boolean;
  /** Customers a send would reach. */
  count: number;
  /** Customers the rule would hold back. */
  recentlyContactedCount?: number;
  nextSendDate?: string | null;
  spacingDays?: number | null;
}

/** GET /api/coupons/customers/{all|reward|inactive}/:restaurantId. Never reserves anyone. */
export function audiencePreviewRaw(
  ownerToken: string,
  restaurantId: string,
  segment: SendSegment
): Promise<RawResponse<AudiencePreview>> {
  return apiRequestRaw(
    "GET",
    `/api/coupons/customers/${segment}/${restaurantId}`,
    undefined,
    ownerToken
  );
}

// ── What the owner is shown ─────────────────────────────────────────────────

export interface RecentEmailRow {
  sendId: string;
  sentAt: string;
  title: string;
  sentBy: "YOU" | "RESTAUNAX";
  /** Finished text: "You" / "RestauNax, for you". */
  sentByLabel: string;
  recipients: number;
}

export interface UpcomingEmailRow {
  eventId: string;
  phaseId: string;
  name: string;
  /** ISO. */
  sendAt: string;
  /** "YYYY-MM-DD", the restaurant's local day. */
  sendDay: string;
  sentByLabel: string;
  insideWindow?: boolean;
}

export interface CustomerEmailActivity {
  spacingDays: number;
  recent: RecentEmailRow[];
  upcoming: UpcomingEmailRow[];
}

/** GET /api/promotions/{restaurant|chain}/:id/customer-emails — the send screen's "recently sent" and "coming up". */
export function customerEmailsRaw(
  ownerToken: string,
  scope: EmailScope
): Promise<RawResponse<{ success: boolean; data?: CustomerEmailActivity }>> {
  return apiRequestRaw(
    "GET",
    `/api/promotions/${scopePath(scope)}/customer-emails`,
    undefined,
    ownerToken
  );
}

export interface EmailHistoryRow {
  /** "c:<id>" owner send · "h:<id>" holiday email · "q:<id>" HQ send · "a:<automation>:<day>" an offer that sends on its own. */
  id: string;
  title: string;
  sentBy: "YOU" | "RESTAUNAX";
  sentByLabel: string;
  sentAt: string;
  reached: number;
  opened: number;
  used: number | null;
  usedWithLatest?: boolean;
  /** Customers the spacing rule held back from this send. */
  leftOut: number;
  unsubscribed: number | null;
  recipientsCampaignId: string | null;
}

export interface EmailHistoryPage {
  rows: EmailHistoryRow[];
  nextCursor: string | null;
  completeSince: string | null;
}

/** GET /api/promotions/{restaurant|chain}/:id/customer-emails/history — "Emails to your customers". */
export function customerEmailHistoryRaw(
  ownerToken: string,
  scope: EmailScope,
  query: { from?: string; cursor?: string; limit?: number } = {}
): Promise<RawResponse<{ success: boolean; data?: EmailHistoryPage }>> {
  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.cursor) params.set("cursor", query.cursor);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const qs = params.toString();
  return apiRequestRaw(
    "GET",
    `/api/promotions/${scopePath(scope)}/customer-emails/history${qs ? `?${qs}` : ""}`,
    undefined,
    ownerToken
  );
}

/** One row of the list by its id, or undefined. Throws when the list cannot be read. */
export async function findEmailHistoryRow(
  ownerToken: string,
  scope: EmailScope,
  rowId: string
): Promise<EmailHistoryRow | undefined> {
  const res = await customerEmailHistoryRaw(ownerToken, scope, { limit: 50 });
  if (!res.ok || !res.data.data) {
    throw new Error(
      `customer-emails/history → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
  return res.data.data.rows.find((r) => r.id === rowId);
}

export interface CouponSendEvent {
  id: string;
  /** "campaign" = a group send; "direct" = sends to one person, one row per business day. */
  type: "campaign" | "direct";
  /** "Direct sends (N)" for a direct row. */
  label?: string;
  /** People the send went to. */
  totalCustomers?: number;
  totalSent?: number;
}

/**
 * GET /api/coupons/:couponId/sends — the per-promotion send history. The
 * owner's send screen no longer shows it (RestauNax #1222 replaced it with
 * "Emails to your customers", which lists group emails only); HQ and owner
 * app builds in the field still read it, and it is the one place a send to a
 * single typed-in email is recorded for the owner.
 */
export function couponSendsRaw(
  ownerToken: string,
  couponId: string
): Promise<RawResponse<{ success?: boolean; events?: CouponSendEvent[] }>> {
  return apiRequestRaw(
    "GET",
    `/api/coupons/${couponId}/sends`,
    undefined,
    ownerToken
  );
}

/** A holiday offer as the owner's list carries it. */
export interface OwnerHolidayOffer {
  id: string;
  code: string;
  description: string | null;
  isEnrolled: boolean;
  /** Local days ("YYYY-MM-DD"), today and later, on which the offer's emails go out. */
  emailDays?: string[];
  marketingEvent?: { id: string; name: string } | null;
}

/** GET /api/coupons/organization/restaurant/:restaurantId — "Holiday offers we send for you". */
export function ownerHolidayOffersRaw(
  ownerToken: string,
  restaurantId: string
): Promise<RawResponse<{ success: boolean; coupons?: OwnerHolidayOffer[] }>> {
  return apiRequestRaw(
    "GET",
    `/api/coupons/organization/restaurant/${restaurantId}`,
    undefined,
    ownerToken
  );
}

// ── HQ: a holiday offer for chosen restaurants only ─────────────────────────

export interface HolidayCampaign {
  id: string;
  status: string;
  /** Set when the campaign finished without reaching anyone, e.g. "all_recently_contacted". */
  resultReason?: string | null;
  totalCustomers?: number;
  emailsSent?: number;
  [k: string]: unknown;
}

export interface HolidayOfferResponse {
  success: boolean;
  message?: string;
  event?: { id: string; name: string; couponId?: string | null };
  campaign?: HolidayCampaign | null;
  /** true when the event was saved but its immediate send was refused. */
  campaignError?: boolean;
}

/** The id of an active HQ email template (a send needs one). */
export async function anyMarketingTemplateId(
  adminToken: string
): Promise<string> {
  const res = await apiRequestRaw<{
    templates?: { id: string; slug?: string; isActive?: boolean }[];
  }>("GET", "/api/marketing/templates?isActive=true", undefined, adminToken);
  const templates = res.data?.templates ?? [];
  const pick = templates.find((t) => t.slug === "generic") ?? templates[0];
  if (!res.ok || !pick) {
    throw new Error(
      `[anyMarketingTemplateId] no active template → ${res.status}: ${JSON.stringify(res.data)}`
    );
  }
  return pick.id;
}

/**
 * POST /api/marketing/events with an inline coupon whose audience is ONLY the
 * given restaurants (`audience.kind = SPECIFIC`), so the holiday offer can
 * reach nobody else's customers. `sendNow` runs the send inside the request
 * (a "send immediately" event); otherwise pass `scheduledSendTime` for a
 * single email at that moment. The code must start with AUTO (globalTeardown
 * sweeps AUTO* coupons) and the caller deletes the event and the coupon.
 */
export function createHolidayOfferRaw(
  adminToken: string,
  input: {
    name: string;
    code: string;
    restaurantIds: string[];
    templateId: string;
    percentOff?: number;
    sendNow?: boolean;
    /** ISO moment, in the future. */
    scheduledSendTime?: string;
  }
): Promise<RawResponse<HolidayOfferResponse>> {
  const now = Date.now();
  const day = 86_400_000;
  const sendAt = input.scheduledSendTime
    ? new Date(input.scheduledSendTime)
    : new Date(now);
  return apiRequestRaw(
    "POST",
    "/api/marketing/events",
    {
      name: input.name,
      description: "Automation holiday offer — safe to delete",
      eventDate: sendAt.toISOString(),
      isRecurring: false,
      isEnabled: true,
      templateId: input.templateId,
      isSingleDay: true,
      sendImmediately: Boolean(input.sendNow),
      ...(input.scheduledSendTime
        ? { scheduledSendTime: input.scheduledSendTime }
        : {}),
      newCoupon: {
        code: input.code,
        type: "PERCENTAGE",
        value: input.percentOff ?? 15,
        description: input.name,
        startDate: new Date(now - day).toISOString(),
        endDate: new Date(now + 30 * day).toISOString(),
      },
      audience: { kind: "SPECIFIC", restaurantIds: input.restaurantIds },
    },
    adminToken
  );
}

/** GET /api/marketing/campaigns/:id — one holiday email run (status, resultReason, counts). */
export function holidayCampaignRaw(
  adminToken: string,
  campaignId: string
): Promise<RawResponse<{ success: boolean; campaign?: HolidayCampaign }>> {
  return apiRequestRaw(
    "GET",
    `/api/marketing/campaigns/${campaignId}`,
    undefined,
    adminToken
  );
}

/** One log row of a holiday email run (AutomatedCampaignLog), as the send log lists it. */
export interface CampaignLogRow {
  id: string;
  customerEmail: string;
  emailStatus: "SENT" | "FAILED" | "SKIPPED" | null;
  skipReason?: string | null;
  restaurantId: string;
  restaurantName: string | null;
  [k: string]: unknown;
}

export interface CampaignLogsResponse {
  success: boolean;
  logs?: CampaignLogRow[];
  total?: number;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  message?: string;
}

/**
 * GET /api/marketing/campaigns/:id/logs — the holiday send log. `email` is a
 * case-insensitive substring of the customer's address; `status` is SENT,
 * FAILED or SKIPPED. The answer carries `pagination` beside the old
 * `total`/`page`/`limit` fields.
 */
export function campaignLogsRaw(
  adminToken: string,
  campaignId: string,
  query: {
    email?: string;
    status?: "SENT" | "FAILED" | "SKIPPED";
    page?: number;
    limit?: number;
    restaurantId?: string;
  } = {}
): Promise<RawResponse<CampaignLogsResponse>> {
  const params = new URLSearchParams();
  if (query.email !== undefined) params.set("email", query.email);
  if (query.status) params.set("status", query.status);
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.restaurantId) params.set("restaurantId", query.restaurantId);
  const qs = params.toString();
  return apiRequestRaw(
    "GET",
    `/api/marketing/campaigns/${campaignId}/logs${qs ? `?${qs}` : ""}`,
    undefined,
    adminToken
  );
}

/**
 * POST /api/marketing/campaigns/:id/retry — raw. A completed send answers 400
 * with `{ success: false, message }` (translated); an unknown id answers 400
 * with the NOT_FOUND message too, so a test that means "completed" must
 * compare the message, not only the status.
 */
export function retryCampaignRaw(
  adminToken: string,
  campaignId: string
): Promise<RawResponse<{ success: boolean; message?: string }>> {
  return apiRequestRaw(
    "POST",
    `/api/marketing/campaigns/${campaignId}/retry`,
    undefined,
    adminToken
  );
}

/** DELETE the event, then its coupon. Raw results, for cleanup that reports instead of throwing. */
export async function deleteHolidayOfferRaw(
  adminToken: string,
  offer: { eventId?: string; couponId?: string }
): Promise<{ event?: RawResponse; coupon?: RawResponse }> {
  const event = offer.eventId
    ? await apiRequestRaw(
        "DELETE",
        `/api/marketing/events/${offer.eventId}`,
        undefined,
        adminToken
      )
    : undefined;
  const coupon = offer.couponId
    ? await apiRequestRaw(
        "DELETE",
        `/api/coupons/organization/${offer.couponId}`,
        undefined,
        adminToken
      )
    : undefined;
  return { event, coupon };
}

// ── HQ settings ─────────────────────────────────────────────────────────────

export interface AutomationConfigWire {
  frequencyCapDays: number;
  dailySendCapPerRestaurant: number;
  /** Days between promotional emails to one customer (1–30). */
  promoSpacingDays: number;
  /** Single texts a restaurant can send per local day (0–1000; 0 = off). */
  singleSmsDailyCap: number;
}

/**
 * PATCH /api/marketing/automations/config, raw (a refusal is the assertion).
 * These are GLOBAL QA settings: restore what you change in a `finally`, and
 * keep the time `promoSpacingDays` differs from its original as short as you
 * can — every promotional send on QA reads it.
 */
export function patchAutomationConfigRaw(
  adminToken: string,
  patch: Partial<Record<keyof AutomationConfigWire, unknown>>
): Promise<
  RawResponse<{
    success: boolean;
    config?: AutomationConfigWire;
    message?: string;
  }>
> {
  return apiRequestRaw(
    "PATCH",
    "/api/marketing/automations/config",
    patch,
    adminToken
  );
}

/** GET /api/marketing/automations/config, raw. */
export function automationConfigRaw(
  adminToken: string
): Promise<RawResponse<{ success: boolean; config?: AutomationConfigWire }>> {
  return apiRequestRaw(
    "GET",
    "/api/marketing/automations/config",
    undefined,
    adminToken
  );
}

// ── HQ: Email activity (Marketing → Coupons & Campaigns → Email activity) ───

export type HqSendSource = "OWNER" | "HOLIDAY" | "AUTOMATION" | "HQ";

export interface HqSendRow {
  /** c:<id> owner send · q:<id> HQ send · h:<id> holiday email · a:<automation>:<restaurant>:<day> */
  id: string;
  sentAt: string;
  source: HqSendSource;
  /** Finished text. */
  title: string;
  scope: {
    kind: "RESTAURANT" | "CHAIN" | "PLATFORM";
    id: string | null;
    name: string | null;
    restaurants: number;
  };
  reached: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  /** null = not known for this row. */
  leftOut: number | null;
  unsubscribed: number | null;
  used: number | null;
}

export interface HqSendsPage {
  rows: HqSendRow[];
  total: number;
  summary: {
    sends: number;
    reached: number;
    opened: number;
    clicked: number;
    bounced: number;
    complained: number;
    leftOut: number;
  };
  completeSince: string | null;
  page: number;
  limit: number;
}

/** What every HQ promo-email endpoint answers: `data` on success, a translated `error` on a 400/500. */
export interface HqEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}

const hqQuery = (query: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
};

/**
 * GET /api/marketing/promo-emails/sends — every promotional send. HQ only: the
 * token is a parameter so a test can present an owner's. `from`/`to` are UTC
 * days (YYYY-MM-DD, inclusive); the default is the last 30 days.
 */
export function hqSendsRaw(
  token: string,
  query: {
    from?: string;
    to?: string;
    source?: string;
    restaurantId?: string;
    groupId?: string;
    q?: string;
    page?: number;
    limit?: number;
  } = {}
): Promise<RawResponse<HqEnvelope<HqSendsPage>>> {
  return apiRequestRaw(
    "GET",
    `/api/marketing/promo-emails/sends${hqQuery(query)}`,
    undefined,
    token
  );
}

export interface HqUsageRow {
  /** The restaurant's id, or the chain's. */
  unitKey: string;
  kind: "RESTAURANT" | "CHAIN";
  name: string;
  restaurants: number;
  customers: number;
  emails: number;
  emailsPerCustomer: number;
  sends: number;
  unsubscribes: number;
  unsubscribeRate: number;
}

export interface HqUsagePage {
  rows: HqUsageRow[];
  total: number;
  page: number;
  limit: number;
  /** YYYY-MM, UTC. */
  month: string;
}

/** GET /api/marketing/promo-emails/usage — emails per restaurant or chain for a UTC month, heaviest first. */
export function hqUsageRaw(
  token: string,
  query: { month?: string; page?: number; limit?: number } = {}
): Promise<RawResponse<HqEnvelope<HqUsagePage>>> {
  return apiRequestRaw(
    "GET",
    `/api/marketing/promo-emails/usage${hqQuery(query)}`,
    undefined,
    token
  );
}

/**
 * The usage row of one restaurant, with the page it sits on at `limit` per
 * page (rows are sorted by emails per customer, so a throwaway restaurant is
 * rarely on page 1 of a busy month). Undefined when no page lists it.
 */
export async function findHqUsageRow(
  token: string,
  restaurantId: string,
  month: string,
  limit = 100
): Promise<{ row: HqUsageRow; page: number } | undefined> {
  for (let page = 1; ; page++) {
    const res = await hqUsageRaw(token, { month, page, limit });
    if (!res.ok || !res.data.data) {
      throw new Error(
        `promo-emails/usage → ${res.status}: ${JSON.stringify(res.data)}`
      );
    }
    const found = res.data.data.rows.find((r) => r.unitKey === restaurantId);
    if (found) return { row: found, page };
    if (page * limit >= res.data.data.total) return undefined;
  }
}

export interface HqRecipientEmail {
  id: string;
  sentAt: string;
  restaurantName: string | null;
  chainName: string | null;
  /** SINGLE: an email sent before tagging began. */
  source: HqSendSource | "SINGLE";
  subject: string;
  status: string;
  openedAt: string | null;
  clickedAt: string | null;
  complainedAt: string | null;
}

/**
 * GET /api/marketing/promo-emails/recipient — the promotional emails one
 * address got (default the last 90 days). The match is exact on the address as
 * typed and on its lowercase form. 400 when `email` is missing or not an address.
 */
export function hqRecipientRaw(
  token: string,
  query: { email?: string; from?: string; to?: string }
): Promise<
  RawResponse<HqEnvelope<{ rows: HqRecipientEmail[]; truncated: boolean }>>
> {
  return apiRequestRaw(
    "GET",
    `/api/marketing/promo-emails/recipient${hqQuery(query)}`,
    undefined,
    token
  );
}
