# Restaunax Automation — Test Suite Reference

This repo contains Playwright E2E tests for the Restaunax platform. Tests target the **QA/Staging** environment. Credentials live in `.env`.

---

<!-- ecosystem:begin -->

## RestauNax ecosystem

This is one of several **independent** repositories (github.com/Restaunax) that make
up the RestauNax restaurant platform. They share **no code** — every frontend talks
to the central backend over REST.

- **restaunax** — owner/admin dashboard (`restaunax-frontend`: React + Vite + MUI) + the central API (`restaunax-backend`: Node/Express/Prisma/Postgres) + docs. The backend is the single source every app calls.
- **Restaunax-Owner** — owner mobile app (React Native + Expo Router): run a restaurant (or a chain) from a phone — the mobile counterpart of the dashboard's `restaurant/restaurantManagement` and chain shells, not the full admin app. Built out, not a skeleton: orders, menu, customers, analytics, billing/payouts, store operations, staff, jobs, marketing, menu TVs and owner settings, in both restaurant and chain scope. Screens gate on the backend entitlement set (`useHasFeature` / `FeatureGate`) — never on locally-derived rules. EN+ES.
- **Restaunax-Staff** — employee mobile app "Restaunax Staff" (React Native + Expo Router): each employee's own shifts across every restaurant they work at, hours and tips per pay period; availability, time off, shift changes and pay stubs next. Signed in with the person's RestauNax user account (the staff invite links it to their staff record). EN+ES.
- **restaunax-ordering-app** — customer mobile ordering app (React Native + Expo).
- **device-in-store** — in-store POS / kiosk (React Native + Expo; Stripe Terminal + receipt printers).
- **restaunax-web** — public marketing & SEO site (Next.js). Distinct from `restaunax-frontend` (the authed app).
- **template-wind** — restaurant website template (Next.js + Tailwind; chain-aware, typed block system, branding config).
- **template-lima** — the **embedded ordering surface** (React + Vite + MUI): menu → cart → checkout → rewards for restaurants that keep their own website and embed an "Order Now" button. No landing-page block system; branding colours/fonts are applied.
- **restaunax-tv-display** — in-store menu TV (Vite web app; the player is a Linux + Chromium kiosk). The old Android/Fire TV WebView shell, `restaunax-tv-shell`, is **archived** (2026-08-06, superseded) — reference only.
- **Automation** ← _this repo_ — Playwright E2E suite for the whole platform (targets QA; the roles/routes reference lives in its CLAUDE.md).
- **Mobile release path** (OTA vs store build, feature gates, app check-in): each mobile app's `docs/RELEASING.md`; the backend and dashboard side is documented in the main `restaunax` repo.

<!-- ecosystem:end -->

## Platform Overview

Restaunax is a SaaS platform that provides software for restaurants. It has five distinct applications:

| App                    | Location                           | Who uses it                                            |
| ---------------------- | ---------------------------------- | ------------------------------------------------------ |
| **Restaunax Backend**  | `../RestauNax/restaunax-backend/`  | API server (Node/Express/Prisma)                       |
| **Restaunax Frontend** | `../RestauNax/restaunax-frontend/` | Owner + Admin dashboard (React 19 + Vite)              |
| **Template Wind**      | `../template-wind/`                | Customer-facing ordering site (Next.js 15)             |
| **Ordering App**       | `../restaunax-ordering-app/`       | Customer mobile app (React Native + Expo)              |
| **Device In Store**    | `../device-in-store/`              | Restaurant POS / kitchen display (React Native + Expo) |

---

## Roles & What They Can Do

| Role                | Login method                          | Primary UI                                                                                                                                                                                                                                                                                               | Backend prefix                                             |
| ------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `ADMIN`             | Email + password at `/sign-in`        | `/admin` dashboard                                                                                                                                                                                                                                                                                       | `/api/admin/*`                                             |
| `OWNER`             | Email + password at `/sign-in`        | `/restaurant/*` pages                                                                                                                                                                                                                                                                                    | `/restaurant`, `/menu`, `/api/order`, `/api/coupons`, etc. |
| `EMPLOYEE`          | Email + password                      | **Company-side** setup staff: can create restaurants, **publish menus**, edit **tax**, manage register devices, **invite a restaurant's POS staff** (`/restaurant/:id/staff/invite`); company-user invites (`/api/admin/users/invite`) stay ADMIN-only. Not "owner with fewer perms" — see TEST_PLAN.md. | `/restaurant/*` + `/publish`, `/tax`                       |
| `AFFILIATE`         | Email + password at `/sign-in`        | `/affiliate/signup`, `/affiliate/dashboard` — an ordinary `USER` with an `Affiliate` row (not a role). Actor = the persistent `auto-attribution` affiliate (`AFFILIATE_EMAIL`/`AFFILIATE_PASSWORD`).                                                                                                     | `/api/affiliates/*`                                        |
| `RESTAURANT_STAFF`  | Tablet name + code at Device In Store | `TabletLoginScreen` → `OrdersScreen`                                                                                                                                                                                                                                                                     | `/api/tablet/*`                                            |
| `Customer (guest)`  | No login                              | Template Wind `/menu` → `/checkout`                                                                                                                                                                                                                                                                      | `/api/order/new/restaurantId/*`                            |
| `Customer (member)` | OTP phone login                       | Template Wind `/menu` → `/checkout`                                                                                                                                                                                                                                                                      | Same + `/login/send-otp`, `/api/rewards/*`                 |

---

## Key Backend Routes by Role

### Owner

| Route prefix        | What it covers                 |
| ------------------- | ------------------------------ |
| `/restaurant`       | Create, edit, list restaurants |
| `/menu`             | Menu categories and items      |
| `/api/order`        | Orders, order statistics       |
| `/api/coupons`      | Coupon CRUD + campaigns        |
| `/api/deals`        | Deals + AI generation          |
| `/api/rewards`      | Loyalty reward programs        |
| `/api/gift-cards`   | Gift cards                     |
| `/api/analytics`    | Analytics & reports            |
| `/api/employees`    | Employee management            |
| `/api/tablet`       | POS tablet devices             |
| `/api/delivery`     | Delivery service integration   |
| `/api/social-media` | Social media accounts + posts  |
| `/api/marketing`    | Marketing campaigns            |
| `/api/voice`        | Voice ordering config          |
| `/api/media`        | AI video/image generation      |

### Admin

| Route prefix                  | What it covers                                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------- |
| `/api/admin/restaurants`      | Restaurant management                                                                           |
| `/api/admin/chains`           | Chain administration                                                                            |
| `/api/admin/subscriptions`    | Subscription management                                                                         |
| `/api/admin/leads`            | Lead onboarding                                                                                 |
| `/api/admin/finance`          | Finance reports                                                                                 |
| `/api/admin/equipment`        | Equipment tracking                                                                              |
| `/api/admin/expenses`         | Business expense tracking                                                                       |
| `/api/admin/gift-cards`       | Gift card admin                                                                                 |
| `/api/admin/social-media`     | Social media admin                                                                              |
| `/api/admin/print-orders`     | Print order management                                                                          |
| `/api/admin/system-logs`      | System error logs                                                                               |
| `/api/admin/demo`             | Demo request management                                                                         |
| `/api/marketing/promo-emails` | HQ's view of every promotional email: sends, usage per restaurant, customer lookup (ADMIN only) |

### Public / Customer

| Route prefix                           | What it covers                     |
| -------------------------------------- | ---------------------------------- |
| `/register`, `/login`                  | Auth                               |
| `/api/public/chains/*`                 | Chain info + locations             |
| `/api/order/restaurantId/*`            | Menu + restaurant data             |
| `/api/order/new/restaurantId/*`        | Create order                       |
| `/api/stripe/*`                        | Payment processing                 |
| `/login/send-otp`, `/login/verify-otp` | Customer OTP login (Template Wind) |
| `/login/mobile/*`                      | Customer OTP login (mobile app)    |
| `POST /api/app/check-in`               | App check-in (204; bad UUID 400)   |
| `GET /api/app/features`                | Feature gates for an app version   |

---

## Key Frontend Routes (Restaunax Dashboard)

| Who                    | Path                                                | Screen              |
| ---------------------- | --------------------------------------------------- | ------------------- |
| Owner                  | `/restaurant/stores`                                | My restaurants list |
| Owner                  | `/restaurant/restaurantId/:id/restaurantManagement` | Restaurant editor   |
| Owner                  | `/restaurant/restaurantId/:id/subscription`         | Billing & plan      |
| Employee, Admin        | `/restaurant/restaurantId/:id/publish`              | Menu publishing     |
| Employee, Admin        | `/restaurant/restaurantId/:id/tax`                  | Tax settings        |
| Owner, Employee, Admin | `/restaurant/restaurantId/:id/uber`                 | Uber Direct config  |
| Employee, Admin        | `/restaurant/loyalty`                               | Loyalty program     |
| Admin                  | `/admin`                                            | Admin dashboard     |
| Staff                  | `/staff`                                            | Staff portal        |
| Public                 | `/sign-in`, `/sign-up`                              | Auth pages          |
| Public                 | `/demo`                                             | Demo booking form   |
| Public                 | `/affiliate`                                        | Affiliate signup    |
| Affiliate              | `/affiliate/dashboard`                              | Affiliate portal    |

---

## Template Wind — Customer Ordering Site

**Base URL:** `TEMPLATE_WIND_URL` env var (e.g. `https://qa.restaunax.com`)

**Deployment:** Each restaurant gets its own deployment. QA override: append `?restaurantId=<id>` to skip the location picker.

### Key Pages

| Path                            | Purpose                                |
| ------------------------------- | -------------------------------------- |
| `/menu`                         | Browse menu, add items to cart         |
| `/checkout`                     | Service type → customer info → payment |
| `/order-confirmation/[orderId]` | Post-payment confirmation              |
| `/deals/[dealId]`               | Deal detail                            |
| `/gift-cards`                   | Gift card purchase                     |
| `/loyalty`                      | Loyalty program info                   |

### Customer Ordering Flow

1. `/menu` → browse → tap item → select modifiers → Add to Cart
2. `/checkout` → fill name/email/phone → pick Pickup or Delivery + time → tip → optional coupon/points → Stripe payment
3. `/order-confirmation/[orderId]` → verify order number, items, totals

### Cart

- Stored in **SessionStorage**, keyed by `restaurantId`
- Reward member token stored in **localStorage** (`rewardToken`)

---

## Device In Store — POS

**Auth:** `POST /api/tablet/login` (tablet name + alphanumeric code) → JWT

### Order Lifecycle

```
PENDING → CONFIRMED → PREPARING → READY → PICKED_UP / DELIVERED
```

- Accept order: `PUT /api/order/orderId/{orderId}/status`
- Cancel order: `POST /api/tablet/cancel-order/{orderId}`

### Real-Time

- Socket.IO events: `newOrder`, `orderStatusUpdated`, `deliveryStatusUpdated`
- Fallback poll: `GET /api/order/restaurants/{restaurantId}/orders/current`

---

## Ordering App — Mobile

**Auth:** OTP phone login — `POST /login/mobile/send-otp` → `POST /login/mobile/verify-otp` → token in expo-secure-store

**Order flow:** Same backend as Template Wind — `POST /api/order/new/restaurantId/{id}` → Stripe → confirmation

**Mobile tests:** Use API-level calls via `apiHelper.ts`; no UI automation for the native app.

---

## Complete Scenario Map

| Test scenario                              | Where it happens                                | Key endpoints                                    |
| ------------------------------------------ | ----------------------------------------------- | ------------------------------------------------ |
| Customer places an order                   | Template Wind `/menu` → `/checkout`             | `POST /api/order/new/restaurantId/{id}` → Stripe |
| Restaurant sees new order                  | Device In Store (Socket.IO)                     | `GET /api/order/restaurants/{id}/orders/current` |
| Staff accepts / prepares / completes order | Device In Store (API)                           | `PUT /api/order/orderId/{id}/status`             |
| Owner creates a restaurant                 | Frontend `/restaurant/new`                      | `POST /restaurant/new`                           |
| Owner edits menu                           | Frontend `/restaurant/.../restaurantManagement` | `/menu` routes                                   |
| Owner views orders                         | Frontend order management                       | `GET /api/order/*`                               |
| Owner sets up coupons                      | Frontend coupon section                         | `/api/coupons`                                   |
| Admin views demo requests                  | Frontend `/admin` → demo tab                    | `GET /api/admin/demo`                            |
| Admin manages restaurants                  | Frontend `/admin`                               | `/api/admin/restaurants`                         |

---

## Test Structure

Organized **app → role → feature**. See `TEST_PLAN.md` for the canonical
reference (conventions, role model, how to add a test).

```
tests/
  dashboard/        — Restaunax dashboard (project: dashboard, baseURL FRONTEND_URL)
    public/         — Unauthenticated (demo form, sign-in/up)
    admin/          — Company admin manages everything
    owner/          — Restaurant client manages their own restaurant(s)
    employee/       — Company-side setup staff (publish/tax/create restaurant)
    affiliate/      — The affiliate portal (a USER with an Affiliate row)
    staff/          — Thin /staff PIN-card stub (web)
  customer/         — Customer ordering on template-wind (project: customer, baseURL TEMPLATE_WIND_URL)
  customer-lima/    — Embedded ordering on template-lima (project: customer-lima, baseURL LIMA_ORDERING_URL)
  pos/              — Device In Store / POS, API level (project: pos — tablet device token, no browser UI)

pages/
  dashboard/
    auth/  public/  admin/  owner/   — POMs mirror the test axis
    restaurant/                      — role-agnostic POMs shared by owner/employee/admin (e.g. MenuManagementPage)
  customer/                          — Template Wind POMs (CustomerMenuPage, CustomerCheckoutPage, CustomerOrderConfirmationPage)
```

### Toggling a switch

Click the **switch itself**: `getByRole("switch", { name })`, an `#id` (MUI puts it on the input), or `getByTestId(...).locator("input")` (a `data-testid` lands on the root span). Never click a switch's label text, description or row to flip it. Since RestauNax `fix/switch-click-target`, the dashboard theme makes that a no-op on every switch, so such a test fails silently on "nothing changed". TC-1098 guards the rule. Checkbox and radio labels still toggle on a text click.

---

### Files that share one QA resource

A spec file normally isolates itself with its own data, so files run in
parallel. When two files cannot (the two Google review suites share the owner,
the restaurant and the backend's one fake Google listing), each takes a named
lock in `beforeAll` and releases it in `afterAll`: `acquireSuiteLock(name)` in
`utils/suiteLock.ts`. The Google review suites link on Automation Chain
location A, never the seed restaurant (its real Google place is on file, so the
fake listing is refused there).

---

## Test Utilities

| File                         | Exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `utils/apiHelper.ts`         | `apiLogin()`, `createTestRestaurant()`, `deleteTestRestaurant()`, `createSeededOrder()` (real-price order, no Stripe — create then bump past INITIALIZED; the backend pricing guard rejects `total:0`; opts for `firstName/lastName/customerPhone/deliveryAddress/guest/status:null/emailMarketingOptIn` (true = the customer can get the restaurant's promotional emails); returns the SERVER-recorded `SeededOrder` — assert money against it, never a hand-computed sum), `updateOrderStatus()`, order-contract raw wrappers (`listOrdersRaw`, `getOrderStats`, `updateOrderStatusRaw`, `cancelOrderRaw`, `refundOrderRaw`, `exportOrdersRaw`), `getDailyReportKpis()`; menu helpers (`createMenuGroupNamed` — pass `{groupId}` for a chain-shared category, `createMenuItemFull` w/ modifierGroups + `ownerRestaurantId`, `getMenuItemApi`, `getRestaurantMenusApi` (owner read, keeps uncarried) vs `getPublicMenuItems` (customer read), `applyMenuItemChangesRaw`, `reorderModifiersRaw`, `setAvailabilityRaw`, `resetGroupAvailabilityRaw`, `setFeaturedRaw`, `setPriceOverrideRaw`, `setLocationPricingRaw`, `setCarriedRaw`, `uploadMenuItemImageRaw`, `quoteOrderRaw`), deal helpers (`createDealApi` / `createDealApiCapSafe` (retries the 10-active cap on the shared seed restaurant) / `createDealRaw`, `getDealApi`, `updateDealRaw`, `setDealStatusRaw`, `deleteDealRaw`, `getRestaurantDealsRaw`, `getActiveDealsCountRaw`, `getDealStatsRaw`, `getDealMenuItemsRaw`, `bulkCreateDealsRaw`, public `getActiveDealsPublic` / `validateDealPublic` / `getAiDealQuestionsPublic`, chain `createChainDealRaw` / `getChainDealsRaw`, `getOrderByIdRaw`; `quoteOrderRaw` accepts `orderDeals` + `couponId` and returns `quote.deals[]`), deal scheduling (`getActiveDealsPublic(rid, {channel, at, lang, includeUnavailable})`, `getBrandingAdminRaw` / `putBrandingAdminRaw` (restaurantPages only), `getRestaurantTimeZonePublic`, `getMealPeriodsPublic`, `getDealScheduleCheckRaw` / `getChainDealScheduleCheckRaw`, `bulkCreateChainDealsRaw`, `placeOrderRaw`, `getBusinessHoursRaw` / `setBusinessHoursApi`), chain fixture (`ensureAutomationChain` — persistent 2-location "Automation Chain" owned by the seed OWNER, ids in shared state as `chainGroupId` / `chainLocationAId` / `chainLocationBId`; `adminCreateChain`, `adminLinkRestaurantToChainRaw`, `adminUnlinkRestaurantFromChainRaw`, `ensureBusinessHours`, `ensureTaxRate`), `createSecondOwner()` (per-run OWNER for tenant-isolation pins) |
| `utils/dealSchedule.ts`      | Restaurant-local time math for deal-scheduling specs (`localParts`, `localDateKey`, `atLocal`/`zonedInstant`, `laterTodayWindow`, `liveNowWindow`, `openSpanOn`, EN formatters). Never use the runner clock for a schedule expectation. Self-check: `TZ=UTC npx tsx scripts/check-deal-schedule.ts`. Deploy gates: `utils/dealScheduleGate.ts` (`requireScheduling`). Split hours (`@split-hours`, TEST_PLAN → "Split hours"): `splitDayAroundNow(timeZone, "break" \| "first")` builds today's two open windows AROUND the restaurant's current local time (a test can't move the clock), null near local midnight (`NO_ROOM_FOR_SPLIT_DAY` is the skip reason); with `putBusinessHoursRaw` / `placeGuestPickupOrderRaw` (`apiHelper.ts`), `hoursPreviewRaw` (`backOfficeApi.ts`) and the gates `splitHours` / `splitHoursDashboard` / `splitHoursLima`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `utils/comboFoodSurfaces.ts` | `placePaidOnlineOrder(pk, rid, body)` — a PAID online order with no browser: placeOrder → `/api/stripe/payment-intent` → Stripe test card via the publishable key → `/api/stripe/confirm-payment` → Stripe's real `payment_intent.succeeded` delivered through e2e support (`fireStripeEvent`; on QA Stripe also delivers it, harmlessly), so the order leaves INITIALIZED on a local backend too. Needs a published, open, Stripe-TEST-onboarded restaurant (`stripeTestOnboardingRaw`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `utils/e2eSupport.ts`        | The backend's named test-support actions (`POST /api/e2e/:action`, RestauNax `docs/features/E2E_TEST_SUPPORT.md`; QA and local only, ADMIN, 404 in production): reach what no screen does without a database. `setReservationTime`, `expireDeposits`, `ageOpenCheck`, `ageOrder`, `markOrderRefunded`, `receiptTokensOf`, `smsTypesOf`, `smsTextsTo` (the exact text while SMS is off), `setRestaurantTimeZone`, `runTonight` / `runMorningSummary` / `runReservationReminders`, `endAddonTrial` / `addonTrialEndsIn` (add-on trials: the real end / reminder sweep for one trial); `e2e(action, body)` for the rest. `utils/stripeTestMode.ts` makes its Stripe test calls and webhook deliveries through it, so the suite holds no Stripe key. Gate: `RELEASED_ON_QA.e2eSupport` with `e2eSupportPresent()` / `e2eSupportOn()`. Need a new state? Add a named action in the backend, never a database reach. Marketplace menus (the fake store's menu, the menus it was sent, takeover and send-now calls, `freshMarketplaceMenu` that starts clean): `utils/marketplaceMenuApi.ts`. Pausing orders and a delivery app's own pause (owner and POS doors, the "Also pause Uber Eats orders" box's `alsoPauseMarketplaces` and the Close Day previews that offer it, the hand-over to the delivery app's tablet, what the fake store was told, `localWhenEn` for the server's time words): `utils/orderingPauseApi.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `utils/addonTrialsApi.ts`    | Add-on trials HQ starts (RestauNax docs/addon-trials-design, gated `addonTrials` / `addonTrialsDashboard`): `liveSubscriptionTenant(adminToken, runId)` — a throwaway owner + restaurant on a LIVE Stripe test-mode plan (owner self-serve subscribe, first invoice paid with 4242 through e2e support, webhook delivered; a trial is once per feature per restaurant, so each trial needs its own), `closeTenant` (cancel now + remove), `hqReservationsRow`, `hqAttachRaw` (with `trial`), `hqTrials` / `hqTrialOf`, `extendTrialRaw`, `trialDecisionRaw`, `featuresOf`, `openOnlineBooking`, `publicAvailabilityRaw`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `utils/googleGraderApi.ts`   | Google Profile Grader (RestauNax `docs/features/GOOGLE_GRADER.md`): public `/api/public/grader/*` wrappers (status, search, `googleGradeRaw`, `graderRequestRaw`, `graderReportRaw`), HQ `graderSettingsRaw` + `previewKeyOf` (the private link key, so specs run while the grader is closed), `findGoogleLeads` / `deleteGraderLeadRaw` for cleanup, `expectedOverall` (weighted letter). QA runs the REAL Google: grade one place and rely on the one-hour reuse. TEST_PLAN → "Google Profile Grader".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `utils/giftCardOwnerApi.ts`  | Owner gift cards (RestauNax `feat/owner-gift-cards`, gated `ownerGiftCards`): `ownerGiftCardRaw(token, { restaurantId } \| { groupId }, method, path, body?, lang?)` for the `/api/gift-cards/restaurants/:id` and `/groups/:id` routes, `tabletGiftCardRaw` (register routes), `ownerGiftCardCsvRaw`, `buyGiftCardOnline`; pure helpers unit-tested in `tests/unit/giftCardOwnerApi.helper.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `utils/managerApi.ts`        | `createRestaurantManager({ adminToken, ownerToken, restaurantId, email, password, firstName, lastName, promote?, tag? })` — a real restaurant manager: turns on RestauNax Team, invites by email (Mailpit, needs `MAILPIT_BASE_URL`), registers the account from the invite and (unless `promote: false`) makes it a manager; used by `access/manager-role.spec.ts` and the gift cards UI spec                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `utils/backOfficeApi.ts`     | Back office "next level" (RestauNax #1074): raw readers for the setup checklist, Payday, Needs you today (`/restaurant/:rid` + `/mine`), special hours, ordering status, settings change history, report settings (`morningSummaryEnabled`), compliance rules (`complianceRulesRaw`, `GET /api/compliance/:rid/rules`); Stage 5 labor rules (`laborRulesRaw`, `confirmLaborRuleRaw`: `GET /api/compliance/:rid/labor-rules`, `POST …/labor-rules/:ruleKey/confirm`); Stage 6 `setupInterviewRaw` (`GET                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | POST /restaurant/:rid/back-office/setup-interview`) and `staffCapabilitiesRaw`; `seedPeriodAwaitingApproval`(weekly periods + the owner's PIN membership on a job + one shift in the last finished period);`looksLikeKey`(a resolved-text field that leaked an i18n key);`localToday`/`addDays`. |
| `utils/employerApi.ts`       | Employer group + sick/PTO (back-office audit Stage 5): `employerRaw` (`/api/employers…`, no token = signed out), `codeOf` (`details.code` of a refusal), `accrualRaw` (`/api/staff/payroll/:rid/accrual…`), `timeOffBalancesRaw` (Staff app), `ownerWithRestaurants` (fresh owner controlling N throwaway restaurants with PAYROLL), `strangerRestaurant` (one nobody controls), `lastFinishedPeriod`. A group that ever had a sick/PTO policy can never be deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `utils/releaseGate.ts`       | Deploy gates for specs that land before their RestauNax change is on QA: `RELEASED_ON_QA` flags (`training`, `bugBatch` = #1036, `closeOut` = #1038, `ownerGiftCards` = RestauNax `feat/owner-gift-cards`, `giftCardsOwnerUx` / `giftCardsOwnerUxDashboard` = its owner UX follow-up `feat/gift-cards-owner-ux`, backend vs dashboard, `settingsSafety` = #1074, `laborEngines` = audit Stage 5 `bo1031/engines`, `staffSetupStage6` = audit Stage 6 `bo1031/uxsetup`, `printBuilders` = the Print Shop builders, `hqNotices` / `hqNoticesDashboard` = RestauNax #1174 HQ notices, API vs dashboard, `dealCopies` / `dealCopiesDashboard` / `dealCopiesWind` = feat/deal-copies-late-promotions backend / dashboard / template-wind), `requireRelease(part, present)` (skip while the flag is off, fail once it is on), read-only probes `probeTraining` / `probeCloseOut` / `probeOwnerGiftCards` / `probeGiftCardsOwnerUx` / `probeGiftCardsOwnerUxDashboard` / `probeLaborEngines` / `probePrintBuilders` / `probeHqNotices` / `probeHqNoticesDashboard` / `probeDealCopies` / `probeDealCopiesDashboard`. Deal copies + POS late-promotion helpers (quote `dealSuggestions`, `applicable-deals`, `apply-deal`, `apply-coupon`): `utils/dealCopiesApi.ts`. HQ notices API helpers (CHOSEN-scope audiences only, permission grant/revoke, unsubscribe token): `utils/hqNoticesApi.ts`. Print builders API helpers (binary PDF/PNG, `/q` redirects not followed): `utils/printBuildersApi.ts`. See TEST_PLAN → "Deploy gates for unreleased features".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `utils/backOfficeApi.ts`     | Back office "next level" (RestauNax #1074): raw readers for the setup checklist, Payday, Needs you today (`/restaurant/:rid` + `/mine`), special hours, ordering status, settings change history, report settings (`morningSummaryEnabled`); `seedPeriodAwaitingApproval` (weekly periods + the owner's PIN membership on a job + one shift in the last finished period); `looksLikeKey` (a resolved-text field that leaked an i18n key); `localToday`/`addDays`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `utils/trainingApi.ts`       | Training Academy API (HQ `/api/admin/training/*`, learner `/api/training/*`); `pickTrainingModule` discovers a module with a quick check + quiz pool at runtime (content is code, never hardcode ids); `ensureJobTitle` reuses one persistent "AUTO …" title (titles can't be deleted).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `utils/closeOutApi.ts`       | Restaurant close-out (#1038): persistent equipment fixture (`ensureCloseOutDevice`, `assignFreeDevice`, `releaseCloseOutDevice` — FREE, no Stripe), Returns due / Closing balance lists, `waiveChargeRaw`, and the removed owner cancel endpoints (never call them unless `probeCloseOut` is true).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `utils/csvHelper.ts`         | `parseCsv()` — for asserting on downloaded CSV exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `utils/testData.ts`          | `generateDemoFormData()`, `generateRestaurantData()`, `generateSeedPhone()` (NANP-valid — the backend NULLs `555000…`), `generateSeedSurname()`, `readSharedState()`, `writeSharedState()`, `TEMPLATE_WIND_URL` (single storefront constant)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `utils/emailHelper.ts`       | Mailpit API polling for email verification (`waitForEmail`, `listEmailIds`, `extractInviteToken`, `getEmailHeaders` + `emailHeader` for List-Unsubscribe checks)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `utils/orderBreakdown.ts`    | Money-breakdown readers + invariants (ORDER_MONEY_BREAKDOWN.md): `readWindCheckoutLines`, `readWindConfirmationLines`, `readDashboardLines`, `readEmailLines` / `readEmailItemNames`, `apiBreakdownLines` (backend `breakdown` → lines, the oracle), `assertSameLines(expected, actual, surfaceName)` (ordered label+amount, empty list fails), `assertSums(lines, surfaceName, {items})` (lines before TOTAL = TOTAL; TOTAL + tenders = CHARGED; items = SUBTOTAL). Unit-tested in `tests/unit/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `utils/rewardsApi.ts`        | `seedRewardMember(adminToken, rid, phone, points, email, name)` — reward member with points via the admin bulk import (no grant endpoint); fails unless exactly one row was created/updated with no errors/skips. Pass a fresh `generateSeedPhone()` (points import once per member). Page object: `pages/customer/CustomerRewardSection.ts` (wind OTP sign-in + redeem)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `utils/promoSpacingApi.ts`   | Customer email spacing (RestauNax #1210 / #1214 / #1222; TEST_PLAN → "Customer email spacing"). **Every send made with these must go to a throwaway restaurant with its own customers: a group send holds the customers it reaches for 3 days and nothing releases it.** Fixture: `createSpacingTenant(adminToken, runId)` (fresh owner + published restaurant + one menu item), `addOptedInCustomer` (a confirmed order with the email box ticked), `spacingOwnerToken`. Owner sends, raw: `groupSendRaw` (coupon or deal to a segment; 409 `PROMO_SPACING_ALL_RECENT` + `nextSendDate`, 200 carries `totalSkippedRecent`), `oneTimeGroupSendRaw`, `sendToContactRaw` (one typed email, exempt), `audiencePreviewRaw`. What the owner sees: `customerEmailsRaw` (recent + coming up), `customerEmailHistoryRaw` / `findEmailHistoryRow` ("Emails to your customers"), `couponSendsRaw` (per-promotion sends, where a single send is recorded), `ownerHolidayOffersRaw` (`emailDays`). HQ: `createHolidayOfferRaw` (an event + inline coupon offered ONLY at the given restaurants; send now or scheduled), `holidayCampaignRaw`, `deleteHolidayOfferRaw` (no teardown sweep exists for these), `anyMarketingTemplateId`, `automationConfigRaw` / `patchAutomationConfigRaw` (global QA settings: restore in `finally`). HQ's view (`GET /api/marketing/promo-emails/{sends,usage,recipient}`, ADMIN only; the token is a parameter so an owner's can be presented): `hqSendsRaw`, `hqUsageRaw` / `findHqUsageRow` (a restaurant's row across pages), `hqRecipientRaw`; the holiday send log `campaignLogsRaw` (`email`, `status`, `pagination`) and `retryCampaignRaw`. Page objects: `pages/dashboard/owner/OwnerSendToCustomersPage.ts`, `pages/dashboard/admin/AdminEmailActivityPage.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `utils/stripeCards.ts`       | Stripe test card constants                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `utils/stripe3ds.ts`         | 3D Secure on the storefronts: `answerStripe3ds(page, outcome)` presses Complete or Fail on Stripe's test bank page (in-page or hosted); `forceStripeRedirect` flips `use_stripe_sdk` on the storefront's own confirm so Stripe does a full-page redirect to the storefront's `return_url` (Stripe.js otherwise runs the check in a modal and `/checkout/return` is never visited); `capturePaymentIntent`, `countConfirmPaymentCalls`, `paymentIntentStatus` (publishable key), `cleanUpOrders` (refund paid, cancel INITIALIZED). `orderBreakdown.ts` also has `readLimaConfirmationLines`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `fixtures/base.ts`           | `ownerPage`, `adminPage`, `demoBookingPage` — auto-restores auth sessions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

---

## Auth & Session Management

- **Owner/Admin/Employee/Affiliate:** JWT from `POST /login`; sessions saved as `owner-auth.tmp.json` / `admin-auth.tmp.json` / `employee-auth.tmp.json` / `affiliate-auth.tmp.json` (fixtures `ownerPage` / `adminPage` / `employeePage` / `affiliatePage`)
- **Tablet/Staff:** JWT from `POST /api/tablet/login`; use directly in API calls
- **Customer (web):** No auth for guest; OTP for reward member (`POST /login/send-otp`)
- **Customer (mobile):** OTP via `POST /login/mobile/send-otp`

`globalSetup.ts` creates owner + admin + employee (+ affiliate, when `AFFILIATE_EMAIL`/`AFFILIATE_PASSWORD` are set) sessions before tests run. `globalTeardown.ts` cleans up test data: seed menu item/group, automation-created categories (`Test Starters *`/`TC45 Delete *`), `AUTO*` coupons, recorded test users, and this run's demo request.

**Teardown sweeps only take old leftovers.** The name-based sweeps (menu
categories, `AUTO*` coupons and deals on the seed restaurant) delete rows older
than 4 hours (`utils/sweepAge.ts`), never younger ones: a younger row may belong
to another run that is still going (CI and a local run can overlap on QA). On
2026-11-29 a local run's teardown deleted the seed menu item under a full CI run
and 57 tests failed on "item no longer available". So a spec deletes what it
creates (by id, or by its own run id in `afterAll`); the sweep is only the net
for interrupted runs.

---

## Environment Variables

```bash
# Restaunax dashboard + backend
FRONTEND_URL=https://app.qa.restaunax.com
BACKEND_URL=https://api.qa.restaunax.com

# Credentials (accounts already exist in QA)
OWNER_EMAIL=...
OWNER_PASSWORD=...
ADMIN_EMAIL=...
ADMIN_PASSWORD=...
# Optional actors: EMPLOYEE_EMAIL/PASSWORD, and AFFILIATE_EMAIL/PASSWORD = the
# persistent "auto-attribution" affiliate (portal specs skip without it)
AFFILIATE_EMAIL=...
AFFILIATE_PASSWORD=...

# QA marketing site (restaunax-web; /grader/google). Optional.
MARKETING_URL=https://qa.restaunax.com

# Customer storefront
TEMPLATE_WIND_URL=https://qa.restaunax.com
# Pin the customer-site restaurant / the seed restaurant. SEED_RESTAURANT_ID is
# effectively REQUIRED now: the seed OWNER also owns the persistent "Automation
# Chain" fixture locations, so restaurants[0] is no longer stable.
TEMPLATE_WIND_RESTAURANT_ID=...
SEED_RESTAURANT_ID=...

# Email testing — QA's self-hosted Mailpit sandbox (also browsable at this URL)
MAILPIT_BASE_URL=https://mail.qa.restaunax.com
MAILPIT_UI_USER=qa
MAILPIT_UI_PASSWORD=...
TEST_EMAIL_DOMAIN=demomailtrap.co

# Mail-sending tests are tagged @email (@demo subset) and RUN IN THE DEFAULT
# SUITE — Mailpit is self-hosted and unmetered, so there is no quota to protect.
# The tags just select them: `npm run test:email` / `test:demo`. They skip if
# MAILPIT_BASE_URL is unset. The inbox is SHARED — never bulk-delete it. See
# TEST_PLAN → "Test execution strategy". (No SEND_*/INCLUDE_EMAIL_TESTS toggles.)
```

---

## Run Commands

See `RUNNING_TESTS.md` for the full how-to (setup, individual tests, reports).

```bash
npm run test          # All tests, headless
npm run test:headed   # Visible browser
npm run test:ui       # Interactive Playwright UI
npm run test:debug    # Step-through debugger
npm run test:ci       # CI mode (config reporters: list + html + json + Allure)
npm run report        # Generate + open Allure HTML report (needs Java)
npm run report:html   # Open Playwright's built-in HTML report (no Java)
npm run clean         # Delete test artifacts
npm run test:unit     # Pure helper unit tests (tests/unit, playwright.unit.config.ts): no browser, no QA, no globalSetup; runs in the static CI job
```

---

## CI, reporting & triggers

**Three workflows, and only three:**

| Workflow        | Answers                                 | When                                                  | Secrets     | Time    |
| --------------- | --------------------------------------- | ----------------------------------------------------- | ----------- | ------- |
| `static.yml`    | "does the code compile & look right"    | every PR + push to qa/main                            | none        | ~1 min  |
| `e2e.yml`       | "does the product actually work"        | nightly · after a QA deploy · wind deploy · manual    | QA creds    | 60+ min |
| `sim-daily.yml` | "did the QA simulator's days run clean" | daily 13:00 UTC (after the 12:00 self-check) · manual | admin creds | <1 min  |

`sim-daily.yml` runs no Playwright: `scripts/sim-daily-summary.ts` reads the
simulator's self-check through the admin API, posts the summary to Slack every
day and goes red when a check went WRONG since yesterday, a day's run is
missing or failed, or the self-check didn't run.

`e2e.yml` is the ONLY workflow that runs Playwright — every mode lives there.
Its `concurrency: qa-e2e` group never cancels a running suite (a killed run
skips `globalTeardown` and leaves QA residue) — GitHub still collapses a queue
storm to one running + one pending, so five deploys in an hour never queue five
suites; and with the smoke lane each queued deploy run costs ~2 min, not ~10.
They stay separate on purpose: `static.yml` runs on fork PRs with zero secrets,
while `e2e.yml` carries QA credentials, an `environment:`, and a repo guard.
Splitting fast per-PR checks from a long credentialed suite is the standard
shape; don't merge them.

**Where to SEE results:** every CI run publishes a hosted Allure report to GitHub
Pages (latest run + a Trend widget of history):

- **https://restaunax.github.io/Automation/nightly/** — the full suite
  (`e2e.yml`; the site root redirects here).
- **https://restaunax.github.io/Automation/wind-deploy/** — customer-project runs
  fired by template-wind deploys (`e2e.yml`, `template-deploy` dispatch).

(`…/email/` is FROZEN — `e2e-email-weekly.yml` was folded into `e2e.yml` on
2026-07-19 and `@email` now runs in the full suite. The old reports stay
reachable by URL but nothing publishes there; the site root no longer links it.)

Each run's graph also shows a `report` job with the URL chip (an `allure-report`
environment — the same mechanism `pages-build-deployment` uses), and the Summary
tab links the report.

`e2e.yml` pushes the built report to `gh-pages` via `peaceiris/actions-gh-pages`;
that push is what triggers GitHub's auto-generated `pages-build-deployment` workflow
(we never wrote it — it deploys the branch to the URL). The per-run artifact zip is
just a 14-day raw backup, not the primary viewing path. Two gotchas: **don't remove
the `sudo rm -rf allure-history/.git` step** (`simple-elf` copies a root-owned
`.git` into the report dir that breaks the deploy without it), and **each suite must
keep its own `subfolder`** (simple-elf's keep_reports cleanup deletes non-numeric
siblings of the run folders first — a report parked at another suite's level gets
wiped). All Pages steps are `if: always()` so a failing run still publishes its
report.

**Keep `gh-pages` small.** Two settings stop the repo from bloating, so don't
remove either one: `force_orphan: true` on the peaceiris step makes every deploy a
single commit with no history, and the step that strips Playwright trace zips leaves
traces out of the hosted report. Before these, every report stayed in git history,
and by 2026-10 `gh-pages` had reached 12 GiB over 243 deploys (about 80% trace
zips), even though the current tree was under 1 GB. Traces are still in the 14-day
`test-results-<run>` artifact. Clone with `--single-branch --branch qa` so you
never fetch `gh-pages`. **Older local clones still hold the old ~14 GiB
`gh-pages` history in `.git`** — if asked to fix storage / repo size, follow
`docs/LOCAL_CLONE_STORAGE.md` (`bash scripts/slim-clone.sh --check`, then
without `--check`).

**When the suite runs (four triggers):**

- **Nightly** 06:00 UTC (`e2e.yml` schedule) — the daily safety net for QA
  drift / expiring data. **Keep this even though the deploy-triggers exist**
  (deploy-triggers fire only on deploys; weekends/quiet days and env drift
  still need the schedule).
- **After each healthy QA backend deploy** — the backend repo's
  `post-deploy-smoke.yml` fires `repository_dispatch: qa-deploy`, which
  `e2e.yml` listens for. **Since 2026-08-17 this runs the `@smoke` lane only**
  (~12 tests, ~2 min, no Pages publish; `client_payload.lane: "full"` forces
  the whole suite) — the full suite is the nightly's job. Why: Actions minutes.
  In Aug 2026 the org burned ~3,400 min in 17 days; the full suite on every
  deploy was ~500 of that and mostly red on QA drift, so it bought no signal.
  Needs the `AUTOMATION_DISPATCH_TOKEN` secret on the backend repo (RestauNax
  PR #499).
- **After each template-wind QA deploy** — wind's `notify-e2e.yml` waits out the
  Dokploy deploy window on a push to its `qa` branch, then fires
  `repository_dispatch: template-deploy` (payload `repo`/`sha`/`ref`/`marker`).
  `e2e.yml` runs **only `--project=customer`** for it (one storefront changed —
  no need for the full suite) and publishes to the `wind-deploy/` report. Needs
  the same `AUTOMATION_DISPATCH_TOKEN` secret on the template-wind repo.
  template-lima has no deploy dispatch yet: its specs (`--project=customer-lima`)
  run in the nightly full suite and on demand.
- **Manual** `workflow_dispatch` (Actions tab → e2e → Run workflow;
  optional `grep` / `project` inputs; `project` is one of all, dashboard,
  customer, customer-lima, table-qr, pos). A run with a `grep` or a single
  project is a targeted run: results on the run's Summary tab, nothing
  published to `nightly/`. To run new tests from a branch before merge, pick
  the branch under "Use workflow from" and set the `grep`.

**How a run reports.** `scripts/publish-results.ts` writes every run's result to
the run's Summary tab: counts per project, each failed and flaky test, and "did
not finish" when the suite was stopped before it wrote `results.json`. With the
`SLACK_WEBHOOK_URL` secret set (it is NOT set as of 2026-11-29, so nothing
reaches Slack from `e2e.yml` or `sim-daily.yml`), the nightly posts to Slack
every day and other runs post on failure. A project showing 0 tests in a full
run is a hole, not a pass.

**The job limit is a hang detector, not a budget.** The full suite is ~1,600
tests and takes over an hour at 2 CI workers. The old 45-minute job limit killed
every nightly from 2026-11-05 to 2026-11-29: the POS and table-QR projects never
ran and the partial report looked normal. When the suite grows, check the
nightly's duration against the limit on the "Run Playwright tests" step.

**Do NOT rebuild the Grafana pipeline.** The backend ingest endpoint was removed
(backend migration `remove_qa_test_results`) and the script no longer POSTs to
it. Trend history comes from the Allure Pages report.

<!-- push-gate:begin -->

## Before you push (people and AI agents)

- Run `npm run verify` before every `git push` and `gh pr create`, and fix what it reports. The pre-push hook runs it anyway; running it first just saves a failed push. It runs the same checks CI runs, scoped to what this branch changed.
- Run `npm run verify:full` (everything CI runs) for changes to payments, auth, migrations, or wide refactors. `VERIFY_FULL=1 git push` does the same through the hook.
- In a fresh clone or worktree, run `npm ci` first: the install is what turns the hooks on for that clone. In a worktree without `node_modules` the hooks stop the commit or push.
- The pre-push check fails while files are uncommitted (a push carries only commits, and verify checks the files on disk). Commit, or `git stash push -u` first.
- Never use `git push --no-verify` or `HELP_OK=1` unless the human said so for that push. CI still runs everything, but a red PR is what this gate exists to prevent.
- It can take several minutes: give the command a 10-minute timeout, or run it in the background.
- Docker must be running when a push changes `package.json` or `package-lock.json`: the lockfile is checked with a Linux `npm ci`, the way CI installs.
- Push only the checked-out branch (the hook stops a push of any other branch, since it can't check it).
- Adding or changing a CI step means changing `scripts/verify.sh` in the same PR, so the local check and CI stay the same. `scripts/verify/lib.sh` and `.github/workflows/help-gate.yml` are synced from the ecosystem tools; don't edit them in one repo.

### Help articles: why a push can ask about them

Restaurant owners ask the in-app assistant (Ask RestauNax / Sizzle) how to do things. It answers from help articles in the `restaunax` repo (`restaunax-backend/src/data/help/`), loaded into the database on every deploy. Each article lists the code it describes in `sources`, including files in this and other repos. So when a branch changes one of those files, or renames or removes a label an article quotes in bold, the push stops: otherwise the assistant would keep telling owners to tap a button that has moved.

- **In `restaunax`:** update the article in the same PR (Claude Code: `/update-help`). If owners see no difference, a help code owner adds the `help-ok` label.
- **In the app repos (POS, Owner app, Staff app, websites, customer app, menu TV):** the articles live in `restaunax`, so the update is a small second PR there. That's why working on the POS or an app can open a `restaunax` PR. In Claude Code in the `restaunax` checkout, run `/update-help --from <this repo's path>`. Then record it on this branch with a commit whose message has the line `Help: Restaunax/restaunax#<number>`. If owners see no difference, the line is `Help: none - <why>` instead. Never write `Help: none` to get past the check when the change is visible to owners.
- Full explanation, commands and the coverage report: `docs/features/HELP_ARTICLES_STAY_CURRENT.md` in `restaunax` (https://github.com/Restaunax/restaunax/blob/qa/docs/features/HELP_ARTICLES_STAY_CURRENT.md).

<!-- push-gate:end -->

<!-- graphify:begin -->

## graphify

This project has a graphify knowledge graph at graphify-out/ (AST-built).

- Before answering architecture or codebase questions, read graphify-out/GRAPH_REPORT.md for god nodes and community structure.
- If graphify-out/wiki/index.md exists, navigate it instead of reading raw files.
- For cross-module "how does X relate to Y" questions, prefer `graphify query "<question>"`, `graphify path "<A>" "<B>"`, or `graphify explain "<concept>"` over grep — these traverse the graph's EXTRACTED + INFERRED edges instead of scanning files.
- After modifying code files in this session, run `graphify update .` to keep the graph current (AST-only, no API cost).

<!-- graphify:end -->
