/**
 * printBuildersApi.ts — the Print Shop's builders (RestauNax print builders:
 * docs/features/TABLE_QR_CARD_DESIGNS.md "Photo and follow code" + "No free
 * print files", PROMO_CARD_DESIGNS.md).
 *
 * - Table QR card PDFs and previews: binary answers, so they go through a
 *   plain fetch here (apiRequestRaw reads every body as text).
 * - Photos and follow links shared by the builders:
 *   `/restaurant/:id/print-assets/{photos,social,social-link}`.
 * - The promo card builder's setup read: `/restaurant/:id/promo-card`.
 * - The public follow-us redirectors `/q/follow/:restaurantId/:platform` and
 *   `/q/:token/follow` — always a 302, never a 4xx/5xx.
 *
 * Bare `/restaurant/:id/…` prefixes (no X-Restaurant-Id header).
 */
import { BACKEND_URL, apiRequestRaw, type RawResponse } from "./apiHelper";

export type FollowPlatform = "INSTAGRAM" | "FACEBOOK" | "TIKTOK";

export interface PrintPhoto {
  id: string;
  url: string;
  label: string | null;
}

export interface PrintSocialLink {
  platform: FollowPlatform;
  url: string;
  /** "@joespizza" for Instagram/TikTok, the page name for Facebook; null when not one account. */
  handle: string | null;
  scope: "chain" | "restaurant";
}

/** Success and refusal share one shape; refusals carry `errorCode` + resolved `message`. */
export type PrintEnvelope<T> = {
  success: boolean;
  data: T;
  message?: string;
  errorCode?: string;
  error?: string;
};

export function listPrintPhotosRaw(
  token: string,
  restaurantId: string,
  source: string,
  search?: string
): Promise<RawResponse<PrintEnvelope<{ photos: PrintPhoto[] }>>> {
  const query = new URLSearchParams({ source });
  if (search) query.set("search", search);
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/print-assets/photos?${query.toString()}`,
    undefined,
    token
  );
}

export function getPrintSocialRaw(
  token: string,
  restaurantId: string
): Promise<RawResponse<PrintEnvelope<{ social: PrintSocialLink[] }>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/print-assets/social`,
    undefined,
    token
  );
}

/** Saves the link on the restaurant itself (also shown on its website). */
export function putPrintSocialLinkRaw(
  token: string,
  restaurantId: string,
  platform: string,
  url: string
): Promise<RawResponse<PrintEnvelope<{ social: PrintSocialLink[] }>>> {
  return apiRequestRaw(
    "PUT",
    `/restaurant/${restaurantId}/print-assets/social-link`,
    { platform, url },
    token
  );
}

/** The promo card builder's setup: saved follow links + brand warnings. */
export function getPromoCardSetupRaw(
  token: string,
  restaurantId: string
): Promise<
  RawResponse<
    PrintEnvelope<{ social: PrintSocialLink[]; brandWarnings: unknown }>
  >
> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/promo-card`,
    undefined,
    token
  );
}

/** The offer a promo card carries when it gives money toward an order. */
export interface PromoCardMoneyOffer {
  kind: "PROMO_CARD";
  amount: number;
  maxRedemptions: number | null;
  newCustomersOnly?: boolean;
  /** "YYYY-MM-DD" on the restaurant's clock; null = no end date. */
  endDate?: string | null;
}

/** "Use one of my coupons": the card prints a coupon the restaurant has. */
export interface CardExistingCouponOffer {
  kind: "COUPON";
  couponId: string;
}

/** "Create a new coupon": made when the card goes into the cart. */
export interface CardNewCouponOffer {
  kind: "NEW_COUPON";
  code: string;
  type: "PERCENTAGE" | "FIXED_AMOUNT";
  value: number;
  /** "YYYY-MM-DD" on the restaurant's clock. A printed coupon needs one. */
  endDate: string;
}

/** Any of the three offers a promo card or a business card can carry. */
export type CardOffer =
  | PromoCardMoneyOffer
  | CardExistingCouponOffer
  | CardNewCouponOffer;

/**
 * POST /restaurant/:id/promo-card/cart — the builder's Add to cart. With a
 * money offer it creates the card's code at once (nothing is charged until
 * the cart is checked out).
 */
export function addPromoCardToCartRaw(
  token: string,
  restaurantId: string,
  body: {
    variantId: string;
    quantity: number;
    design?: string;
    codes?: string;
    offer?: CardOffer | null;
  }
): Promise<
  RawResponse<
    PrintEnvelope<{ orderId: string }> & {
      errorCode?: string;
      message?: string;
    }
  >
> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/promo-card/cart`,
    body,
    token
  );
}

export interface PromoCardListItem {
  id: string;
  code: string;
  amount: number;
  state: "ACTIVE" | "OFF" | "ENDED" | "USED_UP";
  claimedCount: number;
  maxRedemptions: number | null;
  newCustomersOnly: boolean;
  endsAt: string | null;
  createdAt: string;
  chainWide: boolean;
}

/** GET /restaurant/:id/promo-card/cards — the owner's Promo cards list. */
export function listPromoCardsRaw(
  token: string,
  restaurantId: string
): Promise<RawResponse<PrintEnvelope<{ cards: PromoCardListItem[] }>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/promo-card/cards`,
    undefined,
    token
  );
}

/** POST /restaurant/:id/promo-card/cards/:cardId/turn-off — one-way. */
export function turnOffPromoCardRaw(
  token: string,
  restaurantId: string,
  cardId: string
): Promise<RawResponse<PrintEnvelope<{ card: PromoCardListItem }>>> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/promo-card/cards/${cardId}/turn-off`,
    {},
    token
  );
}

/** POST /api/promo/validate/:code — the public check a customer's scan makes. */
export function validatePromoCodePublicRaw(
  code: string,
  restaurantId: string
): Promise<
  RawResponse<{
    success?: boolean;
    valid?: boolean;
    message?: string;
    data?: { amount?: number; requiresNewCustomer?: boolean };
  }>
> {
  return apiRequestRaw("POST", `/api/promo/validate/${code}`, {
    restaurantId,
  });
}

export interface BinaryResponse {
  status: number;
  contentType: string | null;
  headers: Headers;
  body: Buffer;
  /** The parsed body when it was JSON (a refusal), else null. */
  json: PrintEnvelope<unknown> | null;
}

/** PDFs render in a headless browser server-side: give them room. */
const RENDER_TIMEOUT_MS = 120_000;

async function postBinary(
  token: string,
  path: string,
  body: unknown
): Promise<BinaryResponse> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(RENDER_TIMEOUT_MS),
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get("content-type");
  let json: PrintEnvelope<unknown> | null = null;
  if (contentType?.includes("application/json")) {
    try {
      json = JSON.parse(buffer.toString("utf8")) as PrintEnvelope<unknown>;
    } catch {
      /* not JSON after all */
    }
  }
  return {
    status: res.status,
    contentType,
    headers: res.headers,
    body: buffer,
    json,
  };
}

export interface TableCardsPdfBody {
  cardIds?: string[];
  sameForAll?: { count: number };
  format?: string;
  design?: string;
  proof?: boolean;
  /** Legacy (pre-format) clients: SELF_PRINT / PRINT_READY. */
  layout?: string;
  photo?: { source: string; id: string; focus?: { x: number; y: number } };
  follow?: string;
}

/** POST /restaurant/:id/table-qr-cards/pdf — the proof (`proof: true`) or the clean file. */
export function postTableCardsPdfRaw(
  token: string,
  restaurantId: string,
  body: TableCardsPdfBody
): Promise<BinaryResponse> {
  return postBinary(
    token,
    `/restaurant/${restaurantId}/table-qr-cards/pdf`,
    body
  );
}

export interface TableCardPreviewBody {
  format: string;
  design: string;
  label: string | null;
  sameForAll?: boolean;
  photo?: { source: string; id: string; focus?: { x: number; y: number } };
  follow?: string;
}

/** POST /restaurant/:id/table-qr-cards/preview — one face as a PNG (X-Photo-Quality with a photo). */
export function postTableCardPreviewRaw(
  token: string,
  restaurantId: string,
  body: TableCardPreviewBody
): Promise<BinaryResponse> {
  return postBinary(
    token,
    `/restaurant/${restaurantId}/table-qr-cards/preview`,
    body
  );
}

export const isPdf = (body: Buffer): boolean =>
  body.subarray(0, 5).toString("latin1") === "%PDF-";

export const isPng = (body: Buffer): boolean =>
  body
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

/**
 * A public redirector, unauthenticated and NOT followed: the status and the
 * Location the printed code would send a customer to.
 */
export async function getRedirectRaw(
  path: string
): Promise<{ status: number; location: string | null }> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  // Drain the body so the connection is released.
  await res.arrayBuffer().catch(() => undefined);
  return { status: res.status, location: res.headers.get("location") };
}

export interface GalleryImage {
  id: string;
  url: string;
  title: string | null;
}

/**
 * POST /upload/restaurant/images/:restaurantId — a restaurant gallery photo
 * (multer field `item`). The bytes are stored as sent, without decoding —
 * which is how a photo the print pipeline can't decode reaches a gallery.
 */
export async function uploadGalleryImageRaw(
  token: string,
  restaurantId: string,
  file: { buffer: Buffer; filename: string; mimeType: string },
  title: string
): Promise<RawResponse<{ success?: boolean; image?: GalleryImage }>> {
  const form = new FormData();
  form.append(
    "item",
    new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }),
    file.filename
  );
  form.append("title", title);
  const res = await fetch(
    `${BACKEND_URL}/upload/restaurant/images/${restaurantId}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    }
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* leave as text */
  }
  return {
    status: res.status,
    ok: res.ok,
    data: data as { success?: boolean; image?: GalleryImage },
  };
}

/** DELETE /upload/restaurant/images/:restaurantId/:imageId — cleanup. */
export function deleteGalleryImageRaw(
  token: string,
  restaurantId: string,
  imageId: string
): Promise<RawResponse<unknown>> {
  return apiRequestRaw(
    "DELETE",
    `/upload/restaurant/images/${restaurantId}/${imageId}`,
    undefined,
    token
  );
}

/** What happened to the logo on the cards (RestauNax: brandWarnings.logoIssue). */
export interface CardLogoIssue {
  reason: "UNREADABLE" | "TOO_SMALL" | "SMALL";
  widthPx: number | null;
  recommendedWidthPx: number;
}

export interface CardBrandWarnings {
  fallbackPalette: boolean;
  lowResolutionLogo: boolean;
  /** Absent from a backend before the exact logo warning. */
  logoIssue?: CardLogoIssue | null;
}

/** GET /restaurant/:id/table-qr-cards — the builder's setup (brandWarnings). */
export function getTableCardSetupRaw(
  token: string,
  restaurantId: string
): Promise<RawResponse<PrintEnvelope<{ brandWarnings: CardBrandWarnings }>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/table-qr-cards`,
    undefined,
    token
  );
}

/**
 * POST /upload/restaurant/logo/:restaurantId — the restaurant's logo
 * (multer field `item`), stored as sent.
 */
export async function uploadRestaurantLogoRaw(
  token: string,
  restaurantId: string,
  file: { buffer: Buffer; filename: string; mimeType: string }
): Promise<RawResponse<{ logoUrl?: string }>> {
  const form = new FormData();
  form.append(
    "item",
    new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }),
    file.filename
  );
  const res = await fetch(
    `${BACKEND_URL}/upload/restaurant/logo/${restaurantId}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    }
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* leave as text */
  }
  return { status: res.status, ok: res.ok, data: data as { logoUrl?: string } };
}

/** GET /restaurant/:id/business-card — the business card builder's setup. */
export function getBusinessCardSetupRaw(
  token: string,
  restaurantId: string
): Promise<RawResponse<PrintEnvelope<Record<string, unknown>>>> {
  return apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/business-card`,
    undefined,
    token
  );
}

/**
 * POST /restaurant/:id/business-card/cart — the business card builder's Add
 * to cart. The offer is the promo card's: a money offer creates the card's
 * code at once, a new coupon is created at once.
 */
export function addBusinessCardToCartRaw(
  token: string,
  restaurantId: string,
  body: {
    variantId: string;
    quantity: number;
    design?: string;
    codes?: string;
    who?: "RESTAURANT" | "PERSON";
    person?: { name: string; title?: string; phone?: string; email?: string };
    contact?: {
      phone?: string;
      email?: string;
      address?: string;
      website?: string;
    };
    /** Colours for this card only; left out = the restaurant's own. */
    colors?: { primary: string; secondary?: string | null };
    offer?: CardOffer | null;
  }
): Promise<
  RawResponse<
    PrintEnvelope<{ orderId: string }> & {
      errorCode?: string;
      message?: string;
    }
  >
> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/business-card/cart`,
    body,
    token
  );
}

/**
 * POST /restaurant/:id/business-card/custom — "none of these designs": the
 * owner describes a card and our designer makes it. Goes in the cart like any
 * other card; its design is priced only after the owner approves it.
 */
export function requestCustomBusinessCardRaw(
  token: string,
  restaurantId: string,
  body: { variantId: string; quantity: number; look?: string; text?: string }
): Promise<
  RawResponse<
    PrintEnvelope<{ orderId: string }> & {
      errorCode?: string;
      message?: string;
    }
  >
> {
  return apiRequestRaw(
    "POST",
    `/restaurant/${restaurantId}/business-card/custom`,
    body,
    token
  );
}

export interface PromoClaimBody {
  success?: boolean;
  message?: string;
  data?: {
    creditAdded?: number;
    totalStoreCredit?: number;
    token?: string;
    customer?: { id: string };
  };
}

/** POST /api/promo/otp/send — a customer asks for the code to claim a card. */
export function sendPromoClaimCodeRaw(
  restaurantId: string,
  promoCode: string,
  phone: string
): Promise<RawResponse<{ success?: boolean; message?: string }>> {
  return apiRequestRaw("POST", "/api/promo/otp/send", {
    phone,
    firstName: "AUTO",
    lastName: "Card",
    email: `auto-card-${phone}@restaunax-test.com`,
    promoCode,
    restaurantId,
  });
}

/** POST /api/promo/otp/verify — enters the texted code; the claim itself. */
export function verifyPromoClaimCodeRaw(
  restaurantId: string,
  promoCode: string,
  phone: string,
  otp: string
): Promise<RawResponse<PromoClaimBody>> {
  return apiRequestRaw("POST", "/api/promo/otp/verify", {
    phone,
    otp,
    promoCode,
    restaurantId,
  });
}

/**
 * POST /api/promo/redeem/:code — the mobile ordering app's Claim button, for
 * the signed-in customer (`customerToken`). With no token it is refused.
 */
export function redeemPromoCardInAppRaw(
  code: string,
  restaurantId: string,
  customerToken?: string
): Promise<
  RawResponse<{
    success?: boolean;
    message?: string;
    creditAmount?: number;
    newBalance?: number;
  }>
> {
  return apiRequestRaw(
    "POST",
    `/api/promo/redeem/${code}`,
    { phone: "5550000000", restaurantId },
    customerToken
  );
}
