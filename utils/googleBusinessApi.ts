/**
 * googleBusinessApi.ts — typed wrappers over /api/google-business/* (Google
 * review replies, RestauNax feat/google-review-replies).
 *
 * With GOOGLE_BUSINESS_PROVIDER=fake the backend runs a FAKE Google client
 * (local; QA until 2026-11-13): the consent screen is a backend page that
 * redirects straight back with code=fake, and every user sees the same two
 * locations (FAKE_PLACE_1 / FAKE_PLACE_2). A location can be linked to ONE
 * restaurant at a time, so specs must disconnect/unlink in their teardown.
 *
 * QA now runs the REAL Google client, where a disconnect or a deleted reply
 * is a real one: a suite written for the fake asks isFakeGoogleClient() first
 * and skips (REAL_GOOGLE_CLIENT_SKIP) before any cleanup call.
 *
 * Replies are throttled to 10 writes (PUT/DELETE) per rolling minute per
 * restaurant (429 GOOGLE_BUSINESS_REPLY_THROTTLED); putReply/deleteReply wait
 * out the window and retry so a long serial spec does not flake.
 */
import { apiRequestRaw, BACKEND_URL, type RawResponse } from "./apiHelper";

export const FAKE_LOCATION_1 = "locations/fake-loc-1";
export const FAKE_PLACE_1 = "FAKE_PLACE_1";
/** The second fake listing: the review alert test links it to its own restaurant. */
export const FAKE_LOCATION_2 = "locations/fake-loc-2";

export interface GbStatus {
  available: boolean;
  canManage: boolean;
  connection: {
    /** Null when Google didn't share the account's email. */
    googleEmail: string | null;
    /** The person's name on the Google account (connects since RestauNax #1217 carry no email). */
    googleAccountName?: string | null;
    connectedByName: string | null;
    needsReconnect: boolean;
  } | null;
  link: {
    title: string;
    address: string | null;
    lastSyncedAt: string | null;
    lastSyncError: string | null;
    lastSyncErrorCode: "RECONNECT" | "FAILED" | null;
  } | null;
  counts: { total: number; unreplied: number; averageRating: number | null };
}

export interface GbReply {
  comment: string;
  updateTime: string;
  state: "PENDING" | "APPROVED" | "REJECTED" | null;
  policyViolation: string | null;
  source: "TYPED" | "AI_ASSISTED" | "EXTERNAL" | null;
}

export interface GbReview {
  id: string;
  reviewerName: string;
  starRating: number;
  comment: string | null;
  createTime: string;
  reply: GbReply | null;
}

export interface GbLocation {
  accountName: string;
  locationName: string;
  title: string;
  address: string | null;
  placeId: string | null;
  linkedRestaurantId: string | null;
  linkedElsewhere: boolean;
}

export interface GbReplySettings {
  tone: "WARM" | "PROFESSIONAL" | "CASUAL";
  signOff: string | null;
  contactLine: string | null;
  guidance: string | null;
  /** 1–3 star reviews alert (push, or email without the owner app; default true). */
  alertLowRatings: boolean;
  /** 4–5 star reviews alert (push, or email without the owner app; default false). */
  alertHighRatings: boolean;
  /** One email 9–12 restaurant time on days with new reviews (default false). */
  dailyDigest: boolean;
}

/** Standard success / error envelope. */
export interface GbEnvelope<T = unknown> {
  success?: boolean;
  message?: string;
  errorCode?: string;
  details?: { code?: string; field?: string };
  data?: T;
}

type Res<T> = Promise<RawResponse<GbEnvelope<T>>>;

const base = (rid: string) => `/api/google-business/${rid}`;
const call = <T>(
  method: string,
  path: string,
  token: string,
  body?: unknown
): Res<T> => apiRequestRaw<GbEnvelope<T>>(method, path, body, token);

/** The skip reason of a fake-only suite on a backend with the real client. */
export const REAL_GOOGLE_CLIENT_SKIP =
  "QA runs the real Google client; this suite needs GOOGLE_BUSINESS_PROVIDER=fake";

/**
 * Is the backend on the FAKE Google client? The fake consent page needs no
 * sign-in: with no state it answers 400 on the fake and 404 on the real
 * client (getFakeConsent). Read-only. Anything but that 400 (a rate limit, an
 * outage) counts as "not the fake", so a fake-only suite never cleans up
 * against real Google on a guess.
 */
export async function isFakeGoogleClient(): Promise<boolean> {
  const res = await fetch(
    `${BACKEND_URL}/api/google-business-oauth/fake-consent`,
    { redirect: "manual" }
  );
  return res.status === 400;
}

export const getStatus = (token: string, rid: string) =>
  call<GbStatus>("GET", base(rid), token);

export const startConnect = (token: string, rid: string) =>
  call<{ url: string }>("POST", `${base(rid)}/connect`, token);

/**
 * The fake consent screen: GET the URL WITHOUT following the redirect and
 * read code + state off the Location header. The URL's host is whatever the
 * backend believes its own address is, so only its path + query are used.
 */
export async function followFakeConsent(
  consentUrl: string
): Promise<{ status: number; code: string | null; state: string | null }> {
  const u = new URL(consentUrl);
  const res = await fetch(`${BACKEND_URL}${u.pathname}${u.search}`, {
    redirect: "manual",
  });
  const location = res.headers.get("location");
  if (!location) return { status: res.status, code: null, state: null };
  const back = new URL(location);
  return {
    status: res.status,
    code: back.searchParams.get("code"),
    state: back.searchParams.get("state"),
  };
}

export const oauthCallback = (token: string, code: string, state: string) =>
  call<{ restaurantId: string; startingLinked: boolean; linkedCount: number }>(
    "POST",
    "/api/google-business-oauth/callback",
    token,
    { code, state }
  );

export const listLocations = (token: string, rid: string) =>
  call<{ locations: GbLocation[] }>("GET", `${base(rid)}/locations`, token);

/**
 * Link a listing to the restaurant. Since RestauNax e90f9365f (2026-11-13) a
 * listing whose place and address don't look like the restaurant is refused
 * with 409 GOOGLE_BUSINESS_LISTING_MISMATCH unless `confirmMismatch` is sent
 * (the owner saw the warning and went on). The fake listings never match a QA
 * restaurant's address, so use linkLocationConfirmed for them.
 */
export const linkLocation = (
  token: string,
  rid: string,
  locationName: string,
  opts: { confirmMismatch?: boolean } = {}
) =>
  call("POST", `${base(rid)}/link`, token, {
    locationName,
    ...(opts.confirmMismatch ? { confirmMismatch: true } : {}),
  });

/** Link, going on past the "doesn't match this restaurant" warning. */
export async function linkLocationConfirmed(
  token: string,
  rid: string,
  locationName: string
) {
  const first = await linkLocation(token, rid, locationName);
  if (
    first.status === 409 &&
    first.data.errorCode === "GOOGLE_BUSINESS_LISTING_MISMATCH"
  )
    return linkLocation(token, rid, locationName, { confirmMismatch: true });
  return first;
}

export const unlinkLocation = (token: string, rid: string) =>
  call("DELETE", `${base(rid)}/link`, token);

export const disconnect = (token: string, rid: string) =>
  call<{ unlinkedRestaurantIds: string[] }>(
    "POST",
    `${base(rid)}/disconnect`,
    token
  );

export interface ReviewQuery {
  filter?: "all" | "unreplied" | "replied";
  rating?: number;
  cursor?: string;
  limit?: number;
}

export const listReviews = (
  token: string,
  rid: string,
  q: ReviewQuery = {}
) => {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(q))
    if (v !== undefined) qs.set(k, String(v));
  const suffix = qs.toString() ? `?${qs}` : "";
  return call<{ reviews: GbReview[]; nextCursor: string | null }>(
    "GET",
    `${base(rid)}/reviews${suffix}`,
    token
  );
};

/** What POST /api/google-business-oauth/fake-add-review answers. */
export interface GbFakeAddedReview {
  /** The new review's Google name (accounts/…/locations/…/reviews/…). */
  reviewName: string;
  /** 21:00–08:00 restaurant time: the alert is held until 08:00. */
  quietHours: boolean;
  /** False before the link's first sync: the review would import as history
   *  and never alert. */
  firstSyncDone: boolean;
}

/**
 * FAKE provider only (404 otherwise, e.g. with the real Google client): a
 * guest leaves a new review on the restaurant's linked fake listing, so the
 * next POST /sync sees it and new-review alerts can be tried. The review lives
 * in the backend process's memory (gone on restart). The route also opens the
 * 2-minute sync window, so the very next syncReviews really syncs.
 */
export const fakeAddReview = (
  token: string,
  rid: string,
  rating: number,
  comment?: string
) =>
  call<GbFakeAddedReview>(
    "POST",
    "/api/google-business-oauth/fake-add-review",
    token,
    { restaurantId: rid, rating, ...(comment ? { comment } : {}) }
  );

export const syncReviews = (token: string, rid: string) =>
  call<{ lastSyncedAt: string | null }>("POST", `${base(rid)}/sync`, token);

export const suggestReply = (
  token: string,
  rid: string,
  reviewId: string,
  previous?: string
) =>
  call<{ text: string; suggestionId: string }>(
    "POST",
    `${base(rid)}/reviews/${reviewId}/suggest-reply`,
    token,
    previous ? { previous } : {}
  );

/** Retry a throttled (429) write once the rolling minute has cleared. */
async function throttled<T>(send: () => Res<T>): Res<T> {
  let res = await send();
  for (let i = 0; i < 6 && res.status === 429; i++) {
    if (
      res.data?.errorCode &&
      res.data.errorCode !== "GOOGLE_BUSINESS_REPLY_THROTTLED"
    )
      break;
    await new Promise((r) => setTimeout(r, 11_000));
    res = await send();
  }
  return res;
}

export const putReply = (
  token: string,
  rid: string,
  reviewId: string,
  body: {
    comment: string;
    source: "TYPED" | "AI_ASSISTED";
    suggestionId?: string;
  }
) =>
  throttled(() =>
    call<{ review: GbReview }>(
      "PUT",
      `${base(rid)}/reviews/${reviewId}/reply`,
      token,
      body
    )
  );

export const deleteReply = (token: string, rid: string, reviewId: string) =>
  throttled(() =>
    call<{ review: GbReview }>(
      "DELETE",
      `${base(rid)}/reviews/${reviewId}/reply`,
      token
    )
  );

export const getReplySettings = (token: string, rid: string) =>
  call<{ settings: GbReplySettings }>(
    "GET",
    `${base(rid)}/reply-settings`,
    token
  );

export const putReplySettings = (
  token: string,
  rid: string,
  body: Partial<GbReplySettings>
) =>
  call<{ settings: GbReplySettings }>(
    "PUT",
    `${base(rid)}/reply-settings`,
    token,
    body
  );
