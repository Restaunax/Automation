# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-marketplace-menu.spec.ts >> Owner — RestauNax runs the Uber Eats menu: matching, takeover, send now (API) @marketplace-menu >> TC-2401: a dish brought in is sold on Uber Eats only: not on the storefront, refused on the website, ordered on Uber by our id
- Location: tests/dashboard/owner/api-marketplace-menu.spec.ts:470:7

# Error details

```
Error: e2e marketplace-order answered 401: {"error":"ACCESS_TOKEN_EXPIRED","message":"Your access token has expired. Please log in again."}
```

# Test source

```ts
  1   | /**
  2   |  * e2eSupport.ts — the backend's named test-support actions (RestauNax
  3   |  * docs/features/E2E_TEST_SUPPORT.md, POST /api/e2e/:action).
  4   |  *
  5   |  * Some product rules only show after time passes or after something no screen
  6   |  * does: a deposit hold that expired, a check open for seven hours, a refund
  7   |  * Stripe failed, the wording of a text while SMS is off. The suite reaches
  8   |  * those here. QA and local only (the backend answers 404 in production), ADMIN
  9   |  * sign-in, a fixed list of actions and nothing that deletes.
  10  |  *
  11  |  * These replace the old reaches into a developer's local database
  12  |  * (E2E_LOCAL_DATABASE_URL), which is why the reservation and receipt specs now
  13  |  * run against QA.
  14  |  */
  15  | import { apiLogin, apiRequestRaw } from "./apiHelper";
  16  | import { RELEASED_ON_QA } from "./releaseGate";
  17  | 
  18  | type Json = Record<string, any>;
  19  | 
  20  | let adminToken: Promise<string> | undefined;
  21  | 
  22  | const admin = (): Promise<string> =>
  23  |   (adminToken ??= apiLogin(
  24  |     process.env.ADMIN_EMAIL ?? "",
  25  |     process.env.ADMIN_PASSWORD ?? ""
  26  |   ).then((s) => s.accessToken));
  27  | 
  28  | /** Run one action; throws unless the backend accepted it. */
  29  | export async function e2e<T = Json>(
  30  |   action: string,
  31  |   body: Json = {}
  32  | ): Promise<T> {
  33  |   const res = await apiRequestRaw<{
  34  |     success?: boolean;
  35  |     data?: T;
  36  |     error?: string;
  37  |   }>("POST", `/api/e2e/${action}`, body, await admin());
  38  |   if (res.status !== 200 || !res.data?.success)
> 39  |     throw new Error(
      |           ^ Error: e2e marketplace-order answered 401: {"error":"ACCESS_TOKEN_EXPIRED","message":"Your access token has expired. Please log in again."}
  40  |       `e2e ${action} answered ${res.status}: ${JSON.stringify(res.data)}`
  41  |     );
  42  |   return res.data.data as T;
  43  | }
  44  | 
  45  | /**
  46  |  * Is test support on this backend? A read that changes nothing: 200 when it is
  47  |  * there, 404 before the change is deployed (and always in production).
  48  |  */
  49  | export async function probeE2eSupport(): Promise<boolean> {
  50  |   if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) return false;
  51  |   const res = await apiRequestRaw(
  52  |     "POST",
  53  |     "/api/e2e/sms-texts",
  54  |     { toLast4: "0000", since: Date.now() },
  55  |     await admin()
  56  |   );
  57  |   return res.status === 200;
  58  | }
  59  | 
  60  | let present: Promise<boolean> | undefined;
  61  | 
  62  | /** probeE2eSupport(), asked once per worker. */
  63  | export const e2eSupportPresent = (): Promise<boolean> =>
  64  |   (present ??= probeE2eSupport());
  65  | 
  66  | /**
  67  |  * For an extra check inside a test that runs either way: true once the flag is
  68  |  * on (so a missing route fails the check), otherwise whether it is there.
  69  |  */
  70  | export const e2eSupportOn = async (): Promise<boolean> =>
  71  |   RELEASED_ON_QA.e2eSupport || (await e2eSupportPresent());
  72  | 
  73  | // ── Restaurant ──────────────────────────────────────────────────────────────
  74  | 
  75  | export const setRestaurantTimeZone = (restaurantId: string, timeZone: string) =>
  76  |   e2e("restaurant-timezone", { restaurantId, timeZone });
  77  | 
  78  | /** Sets the website; answers the value it had before. */
  79  | export const setRestaurantWebsite = async (
  80  |   restaurantId: string,
  81  |   website: string | null
  82  | ): Promise<string | null> =>
  83  |   (
  84  |     await e2e<{ before: string | null }>("restaurant-website", {
  85  |       restaurantId,
  86  |       website,
  87  |     })
  88  |   ).before;
  89  | 
  90  | /** Point a tenant at a Stripe test account that can take charges. */
  91  | export const linkStripeAccount = (restaurantId: string, accountId: string) =>
  92  |   e2e("restaurant-stripe-account", { restaurantId, accountId });
  93  | 
  94  | export const turnServicePeriodsOff = (restaurantId: string) =>
  95  |   e2e("service-periods-off", { restaurantId });
  96  | 
  97  | export const ageWaitlistPause = (restaurantId: string, minutes: number) =>
  98  |   e2e("waitlist-pause-age", { restaurantId, minutes });
  99  | 
  100 | export const setUserLocale = (email: string, locale: "en" | "es") =>
  101 |   e2e("user-locale", { email, locale });
  102 | 
  103 | // ── Reservations ────────────────────────────────────────────────────────────
  104 | 
  105 | /**
  106 |  * Move a booking's time. The API refuses a booking in the past, and no booking
  107 |  * can be a no-show before its own time (409 RESERVATION_NO_SHOW_TOO_EARLY), so
  108 |  * a test that needs a booking that is already due books it ahead and then ages
  109 |  * it here instead of waiting.
  110 |  */
  111 | export const setReservationTime = (reservationId: string, at: Date) =>
  112 |   e2e("reservation-time", { reservationId, at: at.toISOString() });
  113 | 
  114 | export const markReservationNoShow = (reservationId: string) =>
  115 |   e2e("reservation-no-show", { reservationId });
  116 | 
  117 | export interface ReservationRow {
  118 |   status: string;
  119 |   manageToken: string;
  120 |   guestLocale: string | null;
  121 |   deposit: { status: string; stripePaymentIntentId: string | null } | null;
  122 | }
  123 | 
  124 | export const readReservation = (reservationId: string) =>
  125 |   e2e<ReservationRow>("reservation-read", { reservationId });
  126 | 
  127 | /** Those deposits' holds ran out a minute ago; the real sweep does the rest. */
  128 | export const expireDeposits = (reservationIds: string[]) =>
  129 |   e2e("deposit-expire", { reservationIds });
  130 | 
  131 | export const setDepositRefundFailed = (
  132 |   reservationId: string,
  133 |   failed: boolean
  134 | ) => e2e("deposit-refund-failed", { reservationId, failed });
  135 | 
  136 | // ── Orders ──────────────────────────────────────────────────────────────────
  137 | 
  138 | export const ageOpenCheck = (orderId: string, minutes: number) =>
  139 |   e2e("order-seated-ago", { orderId, minutes });
```