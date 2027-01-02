/**
 * releaseGate.ts — deploy gates for specs that land before the RestauNax
 * change they exercise reaches QA (same contract as dealScheduleGate.ts).
 *
 * While a part's flag is false its tests SKIP with a reason when the
 * capability is missing — deploy lag is not a product failure, and the
 * nightly run on QA stays green. Run against a stack that has the change
 * (a local BACKEND_URL / FRONTEND_URL, or QA after the merge) and the same
 * tests run for real. Once the change is confirmed on QA, flip its flag to
 * true: the same call then FAILS when the capability is missing, so a
 * regression can't hide as a skip.
 *
 * Select a part's tests with its tag: `--grep @training`, `--grep @closeout`,
 * `--grep @bugfix-1036`, `--grep @settings-safety`, `--grep @switch-click`,
 \* `--grep @labor-engines`, `--grep @tax-depth`, `--grep @print-builders`,
 \* `--grep @team-comms`, `--grep @staff-setup`, `--grep @daily-views`,
 \* `--grep @growth-a`, `--grep @reservations-audit`,
 \* `--grep @reservations-phase4`,
 * `--grep @attribution`, `--grep @affiliate-commission`,
 * `--grep @affiliate-lifecycle`,
 * `--grep @books-offboarding`, `--grep @hq-notices`, `--grep @split-hours`,
 * `--grep @owner-gift-cards`, `--grep @send-receipt`,
 * `--grep @receipt-storefront`, `--grep @deal-copies`, `--grep @how-to-links`,
 * `--grep @customer-account`, `--grep @menu-tv-pricing`, `--grep @card-photos`, `--grep @card-logo`,
 * `--grep @reservations-final-pass`,
 * `--grep @addon-trials`, `--grep @demo-copy-contact`,
 * `--grep @big-party-tables`, `--grep @card-offers`,
 * `--grep @marketplace-orders`, `--grep @marketplace-menu`,
 * `--grep @pause-and-uber-eats`, `--grep @language-policy`,
 * `--grep @sms-consent`, `--grep @saved-cards`, `--grep @one-charge`,
 * `--grep @sold-out-everywhere`, `--grep @app-problems`,
 * `--grep @expense-import`.
 */
import { test, expect } from "../fixtures/base";
import { BACKEND_URL, apiRequestRaw } from "./apiHelper";
import { offeredGate } from "./offeredGate";
import { FRONTEND_URL, TEMPLATE_WIND_URL } from "./testData";

export const RELEASED_ON_QA = {
  /** RestauNax branch feat/training-academy — /training + HQ → People → Training. */
  // On QA: GET /api/training/catalogue answers 200 and HQ lists the modules
  // (checked 2026-12-01), so a miss now fails.
  training: true,
  /** RestauNax PR #1036 (fix/app-bug-batch-2026-10). */
  bugBatch: true,
  /** RestauNax PR #1038 (feat/restaurant-closeout). */
  closeOut: true,
  /** Settings safety (RestauNax-only setup fields, the change history, the
   *  POS staff-capability rule — docs/features/back-office/SETTINGS_SAFETY.md).
   *  Built on feat/ux-round3a, shipped in RestauNax PR #1074 ("back office:
   *  the next level"); on QA since 2026-10-27. */
  settingsSafety: true,
  /** RestauNax PR #1102 — removing table cards from the Print Shop cart
   *  removes the stands that came with them (before it, they stayed). On QA
   *  since 2026-10-29. */
  cartRemoveStands: true,
  /** RestauNax branch fix/switch-click-target — a click on a switch's label
   *  text or row no longer toggles it; only the switch does (theme-level). */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  switchClickTarget: true,
  /** RestauNax branch feat/sales-attribution — who brought a restaurant in
   *  (HQ "Brought in by", card leaderboard, affiliate Sales tab). */
  attribution: true,
  /** RestauNax branch feat/sales-attribution (Plan 2) — affiliate commission
   *  plan, program defaults, termination outcome. */
  affiliateCommission: true,
  /** RestauNax branch fix/affiliate-lifecycle — the rebuilt affiliate portal
   *  (Overview / Your restaurants / Payments, one `money` summary) and HQ
   *  affiliate details (that affiliate's payouts, Forfeited card). The
   *  affiliate details API carries `money`. On QA since 2026-11-23 (#1197). */
  affiliateLifecycle: true,
  /** RestauNax back-office audit, Stage 1 paywall (branch bo1031/paywall,
   *  docs/features/back-office/audit-2026-10/W5_PAYWALL_TASKS.md): Menu TVs,
   *  Social Media and Voice AI gated; 404 before the add-on check (L2);
   *  company staff read-only on payroll (L4); Partner API labor needs
   *  Timecards (M1). On QA since 2026-11-01. */
  paywallStage1: true,
  /** RestauNax back-office audit, Stage 6 request flow (branch
   *  bo1031/reqflow, W5:P1–P4): a request made before the subscription is
   *  active waits (WAITING) and opens on activation; HQ lists waiting ones
   *  (?status=WAITING, waitingCount) and can decline (DECLINED); products
   *  carry accountLive / pendingRequestStatus. Flip once it is on QA. */
  requestFlowStage6: true,
  /** RestauNax back-office audit, Stage 6 simulator (W0:SIM-10..12): the
   *  QA sim's daily report carries the volume, labour and scenario checks
   *  (close.volume, time.laborPercent, tips.cashDeclared, …). Flip once the
   *  simulator with them runs on QA. Still false on 2026-11-01 although the
   *  code is merged: flip it only after the QA sim restaurants are
   *  re-enrolled AND the first live day has run on the new code (TC-1535
   *  reads that day's report). */
  simScenariosStage6: false,
  /** RestauNax back-office audit, Stage 5 labor-law engines (branch
   *  bo1031/engines, W3:M1 / H2 / M5): "Use my state's rules" overtime
   *  (default STATE), break packs + break decisions, premium pay, the
   *  owner's labor-rule confirmation (`/api/compliance/:rid/labor-rules`) and
   *  predictive scheduling. On QA since 2026-11-01. */
  laborEngines: true,
  /** RestauNax back-office audit, Stage 7 tax depth (branch
   *  bo1031/taxdepth, W4:H2 / M3 / H3 / M5 / M4 / M9 / L5): scheduled rate
   *  changes, the rate check + HQ rate review, filing classes, calendar
   *  periods, exemption certificates, the DAVO feed (salesTax:read) and the
   *  year-end fees / gift-card sections. Flip once it is on QA. */
  taxDepthStage7: true,
  /** RestauNax PR #1125, feat/supply-shop-table-card-extras (print builders):
   *  no free table-card print file (owner self-print 403 ORDER_TO_PRINT),
   *  the table card photo + follow code, /q/follow redirects, print-assets
   *  endpoints, the promo card builder, HQ shopping in the owner's own shop,
   *  and the reworked Finalise dialog (markup, packages, Finalise later).
   *  Kept false (2026-11-01): not part of the back-office QA run, and
   *  TC-1120 answers 400 instead of 403 TABLE_QR_ORDER_TO_PRINT on QA — not
   *  investigated yet. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  printBuilders: true,
  /** RestauNax branch fix/reservations-audit (2026-10-31 audit fixes):
   *  allergyAlert / createdAt on staff rows, public timeZone + party bounds,
   *  checked waitlist/ARRIVED edits, partial seating, CONFIRMED linkable,
   *  RESERVATION_TABLES_REQUIRED, public input caps, pacing suggestion, and
   *  the dashboard's reworked Bookings/Settings screens. */
  reservationsAudit: true,
  /** RestauNax branch feat/reservations-phase4: online waitlist, server
   *  rotation and reservation deposits (all add-on only, off by default). */
  reservationsPhase4: true,
  /** RestauNax back-office audit, growth track B (branch bo1031/growthb,
   *  W0:MF-6 / MF-10): mobile clock-in from the staff app (owner settings,
   *  geofenced punches) and one-way staff announcements with read receipts.
   *  Flip once it is on QA. */
  teamCommsGrowthB: true,
  /** RestauNax back-office audit, Stage 6 setup & staff simplification
   *  (branch bo1031/uxsetup, W0:J1-a / J1-b / OB-1 / OB-3 / OB-4 / OB-5):
   *  the five-question setup interview
   *  (`/restaurant/:rid/back-office/setup-interview`), the Staff page as
   *  People · Schedule · Payday · Tips · Settings, one Permissions screen,
   *  one payroll mode shown, tip policy presets first + Advanced, and the
   *  RestauNax setup values on one line. Flip once it is on QA. */
  staffSetupStage6: true,
  /** RestauNax back-office audit, Stage 7 growth A (branch bo1031/growtha,
   *  W0:MF-5 / MF-7 / MF-9): prime cost (`/api/staff/prime-cost/:rid`),
   *  staff/jobs/wages import (`/api/staff/import/:rid`) and the nightly cash
   *  tip-out sheet (`/api/staff/tip-sheet/:rid`). On QA since
   *  2026-11-01; the prime cost card before the first sale needs RestauNax
   *  #1130. */
  growthAStage7: true,
  /** RestauNax back-office audit, Stage 6 daily views (branch bo1031/uxdaily,
   *  W0:J5 / J6 / J2 / MF-4 / J8): the approve preview, "Send to my
   *  accountant" (accountant-bundle + ZIP), the schedule forecast override and
   *  target labor %, GET /api/today/:id, and every discount type in the
   *  exceptions summary. Flip once it is on QA. */
  dailyViewsStage6: true,
  /** RestauNax branch feat/google-review-replies — /api/google-business/*
   *  (connect a Google Business Profile, list reviews, post/edit/delete
   *  replies, AI drafts, reply settings). */
  // On QA since 2026-11-29: QA runs the fake Google client
  // (GOOGLE_BUSINESS_PROVIDER=fake) and both suites pass there.
  googleReviews: true,
  /** RestauNax branch feat/books-offboarding — books and Avalara Disconnect
   *  is RestauNax staff only; past entries stay downloadable without the
   *  add-on (GET /api/accounting/:id/past). Flip once it is on QA. */
  booksOffboarding: true,
  /** RestauNax feat/owner-gift-cards (plans A + B + web) — owner gift card
   *  reports, cards, batches, cash-out, disputes and the POS sell/reload
   *  routes. Flip once it is on QA. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  ownerGiftCards: true,
  /** RestauNax feat/send-receipt (backend): POST /api/tablet/orders/:id/send-receipt,
   *  the owner send-receipt / receipt-sends / receipt.pdf routes and the
   *  order search by card last 4 or amount. Flip once it is on QA. */
  /** RestauNax feat/e2e-test-support (PR #1226): POST /api/e2e/:action, the
   *  named test-support actions the reservation and receipt specs use instead
   *  of a local database (utils/e2eSupport.ts). Flip once it is on QA. */
  e2eSupport: true,
  /** RestauNax feat/e2e-gift-card-dispute: the test action
   *  `gift-card-disputed-payment`, which TC-2047..2049 buy their card with.
   *  Flip once it is on QA. */
  e2eGiftCardDispute: false,
  sendReceipt: true,
  /** RestauNax feat/send-receipt (dashboard): Order details offers
   *  "Download receipt" and "Send receipt". Flip once it is on QA. */
  sendReceiptDashboard: true,
  /** RestauNax feat/send-receipt (GET /api/public/receipts/:token, receipt
   *  links on the restaurant's storefront) plus template-wind and
   *  template-lima `/receipt/:token` pages. Gates the storefront PAGE tests
   *  and the link-host test; flip once the backend and BOTH storefronts are
   *  on QA. */
  receiptStorefront: true,
  /** RestauNax feat/google-review-requests (PR #1327) + template-wind #184 +
   *  template-lima #161: the "Leave a Google review" button in customer
   *  emails and on every receipt page, the "How was your order?" email and its
   *  unsubscribe (GET/POST /api/review-requests/unsubscribe, the dashboard's
   *  /review-requests/unsubscribe page). On QA since 2026-12-24. */
  googleReviewAsk: true,
  /** RestauNax test/review-request-e2e-support: the e2e actions
   *  `job-review-requests` (the sweep for one restaurant) and
   *  `review-request-read`. Flip once it is on QA. */
  // On QA: every test behind this gate ran and passed in the nightly of
  // 2026-12-28 (Automation run 52236851348), so a miss now fails.
  reviewRequestJob: true,
  /** RestauNax feat/gift-cards-owner-ux (backend): GET config carries
   *  `canEditPlatformFields`; an owner PUT silently drops `isEnabled`,
   *  `allowCashFunding` and `allowPhysicalActivation` (RestauNax staff still
   *  write them through the owner route); the stock report is paged
   *  (`?page&limit` → `total`, `page`, `limit`, `totalPages`, `totals` over
   *  every batch). Flip once it is on QA. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  giftCardsOwnerUx: true,
  /** The dashboard half of feat/gift-cards-owner-ux: "Set up by RestauNax"
   *  read-only rows for owners, the stock report's pagination, Chain
   *  settlement only on a chain or chain member page, no "Money held by" /
   *  "Sold at" in the drawer and finder (chain-only captions). Deployed
   *  separately from the backend. Flip after 41-gift-cards-ui.spec.ts is
   *  green on QA. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  giftCardsOwnerUxDashboard: true,
  /** RestauNax PR #1174, feat/hq-notices — HQ → Operations → Notices
   *  (`/api/admin/notices/*`, permission HQ_OPERATIONS_NOTICES), the public
   *  unsubscribe/resubscribe page and `/api/notices/*`. RestauNax PR #1174 —
   *  API on QA since 2026-11-14; the API/email cases of TC-1980..1989 ran
   *  7/7 (the 3 browser cases are gated by hqNoticesDashboard below). */
  hqNotices: true,
  /** The dashboard half of RestauNax PR #1174: HQ → Operations → Notices,
   *  the restaurant list's "Send a notice" and the public unsubscribe page.
   *  Deployed separately from the backend (on 2026-11-14 the QA backend had
   *  the API while the QA dashboard bundle had no Notices yet); on the QA
   *  dashboard since RestauNax PR #1175 + #1180 deployed, 2026-11-14. */
  hqNoticesDashboard: true,
  /** RestauNax branch feat/split-hours (docs/features/SPLIT_HOURS.md) — a
   *  day, weekly or a holiday date, can have several open windows; hours rows
   *  carry `windows`, and the order gate, ordering status and the save
   *  preview read them. Flip once the backend is on QA and
   *  api-split-hours.spec.ts is green there. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  splitHours: true,
  /** The dashboard half of feat/split-hours: "Add hours" in the business
   *  hours editor and the holiday dialog. Deployed separately from the
   *  backend. Flip after 41-split-hours-ui.spec.ts is green on QA. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  splitHoursDashboard: true,
  /** Template-lima feat/split-hours: the break of a split day on the
   *  ordering site ("We reopen at 5:00 PM", today's hours with every window,
   *  slots only inside a window). Deployed separately from the backend. Flip
   *  after customer-lima/20-split-hours.spec.ts is green on QA. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  splitHoursLima: true,
  /** Template-wind feat/split-hours: the break of a split day on the
   *  restaurant website (hero "Closed · Opens 5:00 PM", every window in the
   *  hours table, checkout offers only times inside a window and leaves ASAP
   *  when the restaurant closes). Deployed separately from the backend. Flip
   *  after customer/15-split-hours.spec.ts is green on QA. */
  // On QA: every test behind this gate ran and passed in the full run of
  // 2026-11-29 (Automation run 46274678361), so a miss now fails.
  splitHoursWind: true,
  /** RestauNax feat/split-hours (b09705706): the public waitlist status read
   *  (`GET /api/public/restaurants/:id/waitlist`) answers 200 `disabled` for a
   *  restaurant without the reservations add-on instead of 403
   *  RESERVATIONS_NOT_ENABLED (apps call it on launch). While this is false
   *  TC-1236 accepts the old 403 too; flip it once the backend is on QA and
   *  the 403 becomes a failure. */
  // On QA: every test behind this gate ran and passed in the nightly of
  // 2026-12-28 (Automation run 52236851348), so a miss now fails.
  waitlistStatusWithoutAddon: true,
  /** RestauNax feat/deal-copies-late-promotions (backend,
   *  docs/features/DEAL_COPIES_AND_LATE_PROMOTIONS.md): `Deal.maxPerOrder`
   *  (owner CRUD, public /active, the deal_max_per_order refusal), the
   *  quote's `dealSuggestions`, the POS late-promotion window (apply-coupon
   *  on READY / picked-up orders of the open business day,
   *  LATE_PROMOTION_* refusals) and `applicable-deals` / `apply-deal`.
   *  Flip once the backend is on QA and api-deal-copies.spec.ts +
   *  pos/26-late-promotions.spec.ts are green there. */
  dealCopies: true,
  /** The dashboard half of feat/deal-copies-late-promotions: "Limit per
   *  order (optional)" in the promotion form's Limits card (deal-backed
   *  promotions). Deployed separately from the backend. Flip after
   *  42-deal-limit-per-order-ui.spec.ts is green on QA. */
  dealCopiesDashboard: true,
  /** Template-wind feat/deal-copies-late-promotions: every Add is a new
   *  cart entry, "Add another" (deal-add-another), Edit opens THAT entry
   *  (?entry=), the per-order limit (deal-limit-per-order /
   *  deal-limit-reached) and the checkout's "Your cart qualifies for …"
   *  (deal-suggestion). Deployed separately from the backend. Flip after
   *  customer/16-deal-copies.spec.ts is green on QA. */
  dealCopiesWind: true,
  /** RestauNax fix/reservations-howto-pass (#1209): the portal's "Watch
   *  how" links to the public /help guides, and the Reservations preview's
   *  "See how it works" link. On QA since 2026-11-29 (TC-2120/2121 green
   *  there). */
  howToLinks: true,
  /** RestauNax feat/confirmation-and-receipts (backend): a kiosk's emailed
   *  receipt is the receipt email (View receipt + Download PDF), not the
   *  order confirmation. On QA since 2026-11-30 (#1213; TC-2069 green
   *  there). */
  kioskReceiptEmail: true,
  /** Template-wind + template-lima fix/order-confirmation-details with the
   *  backend's feat/confirmation-and-receipts: the confirmation page shows
   *  "Receipt #", the pickup address and the card. On QA since 2026-11-30
   *  (RestauNax #1213, wind #168, lima #146; TC-26 and TC-L40 green there). */
  orderConfirmationDetails: true,
  /** RestauNax feat/one-customer-account (backend): one customer account
   *  through the app and the websites — web sign-in for every customer
   *  (isMember / hasRewardProgram), scoped + paged history with
   *  reorderCoupon, either token on every customer endpoint, and the
   *  modifier_unavailable pricing refusal. On QA since 2026-12-06
   *  (RestauNax #1242, app #83, wind #170, lima #148; customer/16 API 25/26,
   *  customer/17 wind 23/24, customer-lima/16 + 12-rewards-otp 28/29 green
   *  there, the skips need CUSTOMER_TOKEN_SECRET). */
  oneCustomerAccount: true,
  /** RestauNax feat/promo-cards-supply-shop-only: promo cards are made only
   *  in the supply shop, the owner's Promo cards list
   *  (`/restaurant/:id/promo-card/cards`) and Turn off, and the HQ Promo
   *  Cards endpoints are gone. Flip once it is on QA and green there. */
  promoCardsShopOnly: true,
  /** RestauNax feat/promo-card-limit-follows-quantity: the builder has no
   *  limit box; as many customers can claim a card as cards are ordered, and
   *  a `maxRedemptions` sent by an older page is ignored. Until it is on QA
   *  the card keeps the limit the request sent. Flip once green there. */
  promoCardLimitIsQuantity: true,
  /** RestauNax feat/business-card-builder (PR #1272): the business card
   *  builder, and the card-offer fixes that came with it (money claimed at
   *  a chain location is spendable, the app's claim adds the money and
   *  needs a sign-in, limits re-checked when the code is entered, a card
   *  removed from the cart is turned off). On QA since 2026-12-12; flipped
   *  once TC-2359..2366 were green there. */
  cardOffersCheckout: true,
  /** RestauNax feat/menu-tv-pricing-terms: HQ chooses how one restaurant is
   *  charged for Menu TVs (per screen, a package, or flat), can change it,
   *  and the pairing dialog says what one more TV adds to the bill
   *  (`GET /api/menu-tv/restaurants/:id/pair-billing`). */
  // On QA: RestauNax #1247 merged 2026-12-07 and TC-2327..2329 ran and
  // passed there the same day, so a miss now fails.
  menuTvPricingTerms: true,
  /** RestauNax fix/supply-shop-card-photos (PR #1254): a card photo whose
   *  size reads but whose pixels can't be decoded (production's 10/12-bit
   *  AVIFs) is left off the card with a BLOCK verdict instead of failing
   *  the whole preview with a 500. */
  // On QA: #1254 merged 2026-12-07 and TC-2330 ran and passed there the
  // same day, so a miss now fails.
  cardPhotoUnreadable: true,
  /** RestauNax fix/supply-shop-card-photos (PR #1254), dashboard half: the
   *  photo picker (a side sheet) opens ABOVE HQ's full-screen "Place order
   *  for a restaurant" shop instead of invisibly behind it. Probed by the
   *  same PR's reworded supplyShop.json photo warning. */
  // On QA: TC-2331 ran and passed there on 2026-12-07 (and fails with the
  // old Drawer layer forced back), so a miss now fails.
  cardPhotoPickerInHq: true,
  /** RestauNax fix/card-logo-warning-says-why: the card builders' setup
   *  carries `brandWarnings.logoIssue` (UNREADABLE / TOO_SMALL / SMALL, the
   *  logo's width and the 300 px to aim for), so the page says exactly what
   *  happened to the logo. */
  // On QA: RestauNax #1255 merged 2026-12-07 and TC-2332 ran and passed
  // there the same day, so a miss now fails.
  cardLogoIssue: true,
  /** RestauNax fix/reservations-final-pass: the last pass before the first
   *  production restaurant. A limit of 0 is refused, a no-show brought back
   *  gets its deposit back, staff can keep a deposit on a cancel
   *  (`keepDeposit`), a refund carries `clientRequestId` and refunds once,
   *  and the guest's own link can't move a booking past its deposit rules. */
  // On QA: RestauNax #1260 merged 2026-12-09 and TC-1283, TC-1292 and
  // TC-2333..2336 ran and passed there the same day, so a miss now fails.
  reservationsFinalPass: true,
  /** RestauNax docs/addon-trials-design (add-on trials HQ starts): HQ's
   *  attach / fulfil take `trial { lengthDays | lengthMonths, endMode }`,
   *  `GET /api/admin/addons/trials` + extend, the owner row's `trial` block
   *  and `trial-decision` (Keep it / Don't keep it), the owner offer's trial
   *  fields gone, and the e2e actions `addon-trial-end` /
   *  `addon-trial-ends-in`. Flip once that PR is merged and deployed to QA
   *  and api-addon-trials.spec.ts (TC-2340..2346) is green there. */
  // On QA: RestauNax #1261 merged 2026-12-10 and TC-2340..2346 ran and passed
  // there the same day, so a miss now fails.
  addonTrials: true,
  /** The dashboard half of docs/addon-trials-design: the owner's trial card
   *  (Keep it / Don't keep it, the email link's confirm dialog) and HQ →
   *  Add-ons → Trials. Deployed separately from the backend. Flip after
   *  TC-2347 and TC-2348 are green on QA. */
  // On QA: RestauNax #1261 merged 2026-12-10 and TC-2347 and TC-2348 ran and passed
  // there the same day, so a miss now fails.
  addonTrialsDashboard: true,
  /** RestauNax feat/demo-copy-contact: copy buttons and mailto:/tel: links
   *  on the demo Request Details sheet, and "Open in Gmail" in the
   *  follow-up composer. */
  // On QA: RestauNax #1264 merged 2026-12-10 and TC-2349 passed there the
  // same day, so a miss now fails.
  demoCopyContact: true,
  /** RestauNax feat/big-party-tables: tables a host pushes together for a big
   *  party. The owner's suggestions from the floor plan
   *  (`GET /restaurant/:id/table-combinations/suggestions`), and on the POS
   *  "Add a table" for a seated party (`PUT /api/tablet/reservations/:id/
   *  party-tables`), joining tables to a walk-in or check
   *  (`POST /api/tablet/tables/:tableId/join-tables`) and the warning before
   *  seating at a table an upcoming booking needs
   *  (`POST /api/tablet/tables/seat-check`). Flip once it is on QA and
   *  TC-2350..2356 are green there. */
  bigPartyTables: true,
  /** The dashboard half of feat/big-party-tables: Tables & Floor's "Tables
   *  you push together" panel with "Suggested from your floor plan" and its
   *  Add button. Deployed separately from the backend. Flip once it is on QA
   *  and TC-2357 is green there. */
  bigPartyTablesDashboard: true,
  /** RestauNax feat/marketplace-stage-1 (PR number goes here once it is
   *  opened): a restaurant's Uber Eats orders arrive in RestauNax and are
   *  accepted or refused there. The backend half: the Connections card's
   *  `uberEats.available`, the publish checklist's `marketplaceOrders` step,
   *  `POST /api/marketplace/orders/:id/accept|deny`, and the e2e actions
   *  `marketplace-order` / `marketplace-calls` that make an order without
   *  Uber. Flip once it is merged and deployed to QA and TC-2394..2397 are
   *  green there. */
  marketplaceOrders: true,
  /** The dashboard half of feat/marketplace-stage-1: the "Receive
   *  marketplace orders" checklist row and the Accept / Refuse bar on an
   *  Uber Eats order. Deployed separately from the backend. Flip with
   *  `marketplaceOrders`. */
  marketplaceOrdersDashboard: true,
  /** RestauNax feat/marketplace-menu-stage: RestauNax runs a restaurant's
   *  Uber Eats menu. The backend half: matching (`POST …/menu/read`,
   *  `…/menu/matches`), the takeover (`…/menu/takeover` and its send), "send
   *  now", where an item is sold (`/api/marketplace/menu-settings`), and the
   *  e2e actions `marketplace-menu-fixture` / `marketplace-menu-sent`; and
   *  the follow-up of 2026-12-15 (owner-level `canConnect`, no Change store,
   *  the editor's `matched`). Flip once it is merged and deployed to QA and
   *  TC-2398..2402 and TC-2407..2410 are green there. QA offers the menu tools
   *  by itself (one release check, live everywhere but production; no env
   *  switch); where a server does not, the specs skip on its own
   *  `menu.offered`. */
  marketplaceMenu: true,
  /** The dashboard half of feat/marketplace-menu-stage: the matching panel,
   *  "Manage my Uber Eats menu from RestauNax", the managed card and the item
   *  editor's "Where it's sold", its line about where an edit goes, and the
   *  greyed owner-level buttons. Deployed separately from the backend. Flip
   *  with `marketplaceMenu`, once TC-2403..2406 and TC-2411..2413 are green on
   *  QA. */
  marketplaceMenuDashboard: true,
  /** RestauNax feat/marketplace-menu-stage, the Uber Eats orders-only launch
   *  (plan 2026-12-15-uber-orders-only-launch). The backend half: the four
   *  pause choices (`pauseChoices`, Rest of today, `{ choice }`), the Uber
   *  Eats pause (`POST …/marketplace-orders/:connectionId/pause|resume`, the
   *  status view's `marketplaces[]` rows, `bannerLine`), the POS doors
   *  (`/api/tablet/ordering-status`, `/api/tablet/ordering/*`,
   *  `/api/tablet/marketplace-orders/*`), the owner-level hand-over to the
   *  Uber tablet, the status lines that name everything a pause stops, and
   *  Task 26's "Also pause Uber Eats orders" (`alsoPauseMarketplaces` on the
   *  pause and close-day requests, the box's offer on the status view and the
   *  close preview; the main pause alone never closes the store). Flip once
   *  it is on QA and TC-2417..2421 and TC-2426..2431 are green there. */
  pauseAndUberEats: true,
  /** The dashboard half: Store status's four choices and the Uber Eats row,
   *  the renamed Uber Eats card ("Delivery apps", "Take Uber Eats orders on
   *  the Uber tablet instead", Details), the order sheet's Uber Eats code
   *  and Ready question, the sold-out dialog's Uber Eats line, and the Close
   *  Day wizard's Uber Eats box. Deployed separately from the backend. Flip
   *  with `pauseAndUberEats`, once TC-2422..2425, TC-2432, TC-2433 and the
   *  reworded TC-2394..2396 are green on QA. */
  pauseAndUberEatsDashboard: true,
  /** RestauNax feat/marketplace-menu-stage, Task 29 (the Uber Eats orders-only
   *  launch): a scheduled Uber Eats order keeps the customer's delivery
   *  window (`externalScheduledStart/End`, the server's `externalScheduledLine`
   *  and `externalScheduleChangeNote`), the fake store takes `scheduledStart` /
   *  `scheduledEnd`, and the dashboard shows the line. Backend and dashboard
   *  deploy together. Flip once it is on QA and TC-2434..2437 are green. */
  uberScheduledWindow: true,
  /** The dashboard half of Tasks 29 and 30: the Orders list's "Placed" /
   *  "Wanted" lines and "Scheduled" chip, and the sheet's "Scheduled order"
   *  block with the change note. Deployed separately from the backend. Flip
   *  with `uberScheduledWindow`. */
  uberScheduledWindowDashboard: true,
  /** RestauNax feat/marketplace-menu-stage, Task 30: the backend writes the
   *  window as separate pieces (`externalScheduledWanted`, `…Summary`,
   *  `…ReleaseNote`) and keeps the window a change replaced
   *  (`externalScheduledPrevStart/End`), so the change note says "(was …)".
   *  Ships with Task 29. Flip with `uberScheduledWindow`, once TC-2434..2437
   *  are green on QA. */
  uberScheduledWindowTimes: true,
  /** RestauNax feat/language-known-else-english (backend): the API answers in
   *  the language a client declares with `X-App-Language: en|es` and ignores
   *  `Accept-Language`; `PATCH /api/users/me/locale` takes
   *  `{ locale, source: "choice" | "device" | "clear" }` and answers
   *  `localeChosen`. Flip once it is merged and deployed to QA and
   *  api-language.spec.ts (TC-2378..2382) is green there. */
  // On QA: every test behind this gate ran and passed in the nightly of
  // 2026-12-28 (Automation run 52236851348), so a miss now fails.
  languagePolicy: true,
  /** RestauNax fix/sms-marketing-consent (backend): an app sign-up opts in to
   *  SMS marketing only when send-otp carries `smsMarketingOptIn: true`
   *  (before it, every sign-up was opted in); a promo card claim adds SMS
   *  only when ticked. Flip once it is on QA and TC-2439..2440 are green. */
  smsConsentBackend: true,
  /** Template-wind fix/sms-marketing-consent: the checkout's SMS marketing box
   *  (`sms-marketing-optin`) starts unticked with the full consent wording,
   *  and the /promo claim form has its own unticked box (`promo-sms-optin`).
   *  Flip once it is on the QA website and TC-2441..2443 are green. */
  smsConsentWind: true,
  /** Template-lima fix/sms-marketing-consent: the checkout's SMS marketing box
   *  (`sms-marketing-optin`) starts unticked with the full consent wording.
   *  Flip once it is on QA and TC-L91..L92 are green. */
  smsConsentLima: true,
  /** RestauNax feat/sold-out-everywhere (backend): GET/POST
   *  /menu/restaurants/:id/sold-out and GET …/options. Flip once it is on QA
   *  and TC-2468..2478 are green. */
  soldOutEverywhere: true,
  /** The dashboard half: the sheet that lists every place, the Options view
   *  and the switches in View Details. Flip with `soldOutEverywhere`. */
  soldOutEverywhereDashboard: true,
  /** RestauNax fix/sold-out-clearer (dashboard): the sheet explains itself,
   *  the option switches have a heading, and the item editor has no Sold Out
   *  tick. Flip once it is on QA and TC-2467 is green. */
  soldOutClearer: true,
  /** RestauNax feat/saved-cards-checkout (backend): saved cards at checkout
   *  behind HQ's website switch (`/api/admin/saved-cards`), and the endpoint
   *  that cancels an unsettled payment
   *  (`POST /api/stripe/payment-intent/release`). The same branch pays an
   *  order once at the counter, on a pay link and on a repeated request. Flip
   *  once it is on QA and TC-2493..2500 and TC-2506..2510 are green there. */
  savedCardsBackend: true,
  /** Template-wind feat/saved-cards-checkout: saved cards in the payment
   *  form, the "We keep the card used for this order" line, and no second
   *  charge after a lost connection or a reload. Flip once it is on the QA
   *  website and TC-2487..2492, TC-2501..2505, TC-2511 and TC-2512 are green. (TC-2505 and
   *  TC-L103 also need the backend's "a declined try stays FAILED", which is
   *  on the savedCardsBackend branch.) */
  savedCardsWind: true,
  /** RestauNax feat/found-on-google (docs/features/FOUND_ON_GOOGLE.md):
   *  `?listing=1` on the public deals. Flip once TC-2559 is green on QA. */
  foundOnGoogle: true,
  /** Template-wind feat/found-on-google: a title and address per page,
   *  `/deals`, readable deal addresses. Flip once TC-2557, TC-2558 and
   *  TC-2560 are green on QA. */
  foundOnGoogleWind: true,
  /** RestauNax feat/search-console: HQ > Domains > On Google. Needs
   *  SEARCH_CONSOLE_PROVIDER=fake on the QA backend. On since TC-2562 to
   *  TC-2564 passed on QA (2026-12-31). */
  searchConsole: true,
  /** RestauNax feat/google-hq-screen: HQ > Marketing > Google. Needs
   *  RestauNax fix/pretend-listings-on-qa too. On since TC-2565 to TC-2568
   *  passed on QA (2026-12-31). */
  googleScreen: true,
  /** Template-lima feat/saved-cards-checkout: the same on the ordering site.
   *  Flip once it is on QA and TC-L93..L105 are green. */
  savedCardsLima: true,
  /** RestauNax feat/app-problems (backend): `POST /api/public/app-problems`
   *  (always 204) and HQ's `/api/admin/app-problems` list, detail and status.
   *  Flip once it is on QA and TC-2513..2519 are green. */
  appProblems: true,
  /** The dashboard half: HQ > Errors > App errors. Deployed separately
   *  from the backend. Flip with `appProblems`, once TC-2518 is green. */
  appProblemsDashboard: true,
  /** Template-wind feat/app-problems: the website reports a failed order
   *  and a stuck card step. Flip once it is on the QA website and
   *  TC-2513..2517 are green. */
  appProblemsWind: true,
  /** Template-lima feat/app-problems: the same on the ordering site. Flip
   *  once it is on QA and TC-L106..L109 are green. */
  appProblemsLima: true,
  /** RestauNax feat/business-card-previews: a business card made by our
   *  designer (`POST /restaurant/:id/business-card/custom`), its own price
   *  after the design is approved, and colours for one card. Flip once it is
   *  on QA and TC-2544..2547 are green. */
  businessCardCustom: true,
  /** RestauNax fix/expense-edit-show-files: expenses, print orders and
   *  itemized bills added from a file, and the one Add Expense menu. On since
   *  TC-2570 to TC-2577 passed on QA (2027-01-01). */
  expenseImport: true,
};

export type ReleasePart = keyof typeof RELEASED_ON_QA;

const REASON: Record<ReleasePart, string> = {
  soldOutEverywhere:
    "Sold out in every place (RestauNax feat/sold-out-everywhere) is not on this environment yet: GET /menu/restaurants/:id/options does not answer 200",
  soldOutEverywhereDashboard:
    "The sold-out sheet with every place (RestauNax feat/sold-out-everywhere) is not on this dashboard yet: locales/en/restaurant.json has no soldOut block",
  soldOutClearer:
    "The clearer sold-out sheet (RestauNax fix/sold-out-clearer) is not on this dashboard yet: locales/en/restaurant.json has no soldOut.similarHint",
  savedCardsBackend:
    "Saved cards at checkout (RestauNax feat/saved-cards-checkout) are not on this environment yet: GET /api/admin/saved-cards has no webEnabled, or POST /api/stripe/payment-intent/release does not exist",
  foundOnGoogle:
    "Found on Google (RestauNax feat/found-on-google) is not on this environment yet: GET /api/deals/restaurant/:id/active?listing=1 does not say `listing: true`",
  foundOnGoogleWind:
    "Found on Google (Template-wind feat/found-on-google) is not on this website yet: /deals does not answer 200",
  searchConsole:
    "Search Console (RestauNax feat/search-console) is not on this environment yet: GET /api/admin/site-search does not answer, or the backend has no SEARCH_CONSOLE_PROVIDER=fake",
  expenseImport:
    "Adding expenses from a file (RestauNax fix/expense-edit-show-files) is not on this environment yet: POST /api/admin/vendor-invoices/import/check does not answer 400 to an empty file, or locales/en/admin.json has no expenses.add block",
  googleScreen:
    'The Google screen (RestauNax feat/google-hq-screen) is not on this environment yet: GET /api/admin/google-screen does not answer, or a search for "Fake ..." does not find the pretend listings',
  savedCardsWind:
    "Saved cards at checkout (Template-wind feat/saved-cards-checkout) are not on this website yet: the payment step has no card-kept-notice",
  savedCardsLima:
    "Saved cards at checkout (Template-lima feat/saved-cards-checkout) are not on this ordering site yet: the payment step has no card-kept-notice",
  businessCardCustom:
    "Custom business cards and card colours (RestauNax feat/business-card-previews) are not on this environment yet: the business card setup has no brandColors",
  smsConsentBackend:
    "SMS marketing consent (RestauNax fix/sms-marketing-consent) is not on this environment yet: an app sign-up without smsMarketingOptIn is still opted in to SMS marketing",
  smsConsentWind:
    "The unticked SMS marketing box (Template-wind fix/sms-marketing-consent) is not on this website yet: there is no sms-marketing-optin / promo-sms-optin",
  smsConsentLima:
    "The unticked SMS marketing box (Template-lima fix/sms-marketing-consent) is not on this ordering site yet: checkout has no sms-marketing-optin",
  languagePolicy:
    "The language rule (RestauNax feat/language-known-else-english) is not on this environment yet: PATCH /api/users/me/locale answers no localeChosen",
  reservationsFinalPass:
    "The reservations final pass (RestauNax fix/reservations-final-pass) is not on this environment yet: an impossible date on public availability does not answer 400",
  addonTrials:
    "Add-on trials HQ starts (RestauNax docs/addon-trials-design) are not on this environment yet: GET /api/admin/addons/trials answers 404",
  addonTrialsDashboard:
    "The add-on trial screens (RestauNax docs/addon-trials-design) are not on this dashboard yet: locales/en/subscription.json has no addonTrial block",
  cardLogoIssue:
    "The exact logo warning (RestauNax fix/card-logo-warning-says-why) is not on this environment yet: the table card setup's brandWarnings carry no logoIssue",
  cardPhotoUnreadable:
    "An undecodable card photo is left off instead of failing the preview (RestauNax PR #1254, fix/supply-shop-card-photos) is not on this environment yet: the preview answers 500",
  cardPhotoPickerInHq:
    "The photo picker above HQ's shop (RestauNax PR #1254, fix/supply-shop-card-photos) is not on this dashboard yet: locales/en/supplyShop.json still has the old photoWarning.tooSmall",
  menuTvPricingTerms:
    "Menu TVs pricing per restaurant (RestauNax feat/menu-tv-pricing-terms) is not on this environment yet: HQ's add-on rows carry no supportsTerms",
  promoCardLimitIsQuantity:
    "A promo card's limit follows the quantity ordered (RestauNax feat/promo-card-limit-follows-quantity) is not on this environment yet",
  cardOffersCheckout:
    "The business card builder and the card-offer fixes (RestauNax PR #1272, feat/business-card-builder) are not on this environment yet: POST /api/promo/redeem/:code still answers without a customer sign-in",
  promoCardsShopOnly:
    "Promo cards in the supply shop only (RestauNax feat/promo-cards-supply-shop-only) are not on this environment yet — /restaurant/:id/promo-card/cards does not answer",
  training:
    "Training Academy (RestauNax feat/training-academy) is not on this environment yet — /api/training answers 404",
  bugBatch: "RestauNax PR #1036 (app bug batch) is not on this environment yet",
  closeOut:
    "Restaurant close-out (RestauNax PR #1038) is not on this environment yet — /api/admin/close-out answers 404",
  settingsSafety:
    "Settings safety (RestauNax PR #1074) is not on this environment yet — /api/restaurantId/:id/settings/setup answers 404",
  cartRemoveStands:
    "Removing cards also removes their stands (RestauNax PR #1102) is not on this environment yet",
  switchClickTarget:
    "Switches toggle only from the switch (RestauNax fix/switch-click-target) is not on this environment yet",
  attribution:
    "Restaurant attribution (RestauNax feat/sales-attribution) is not on this environment yet — /api/admin/attribution answers 404",
  affiliateCommission:
    "Affiliate commission (RestauNax feat/sales-attribution) is not on this environment yet — /api/affiliates/admin/program-defaults answers 404",
  affiliateLifecycle:
    "The affiliate lifecycle rebuild (RestauNax fix/affiliate-lifecycle) is not on this environment yet — the affiliate details carry no money summary",
  reservationsAudit:
    "The reservations audit fixes (RestauNax fix/reservations-audit) are not on this environment yet — the booking-hours suggestion carries no suggestedMaxPartiesPerSlot",
  reservationsPhase4:
    "Reservations phase 4 (online waitlist, server rotation, deposits — RestauNax feat/reservations-phase4) is not on this environment yet — reservation settings carry no onlineWaitlistEnabled",
  paywallStage1:
    "The Stage 1 paywall fixes (RestauNax bo1031/paywall) are not on this environment yet",
  simScenariosStage6:
    "The Stage 6 simulator checks (W0:SIM-10..12) are not in QA's daily report yet",
  requestFlowStage6:
    "Waiting / declined add-on requests (RestauNax bo1031/reqflow, Stage 6) are not on this environment yet — HQ's request list has no waitingCount",
  laborEngines:
    "The Stage 5 labor-law engines (RestauNax bo1031/engines) are not on this environment yet — /api/compliance/:id/labor-rules answers 404",
  staffSetupStage6:
    "The Stage 6 setup interview and Staff page simplification (RestauNax bo1031/uxsetup) are not on this environment yet — /restaurant/:id/back-office/setup-interview answers 404",
  taxDepthStage7:
    "The Stage 7 tax depth (RestauNax bo1031/taxdepth) is not on this environment yet — /api/tax/:id/rate-check answers 404",
  printBuilders:
    "Print builders (no free table-card print file, photo + follow code, promo card builder, HQ shops in the owner's shop) are not on this environment yet — /restaurant/:id/print-assets/social does not answer",
  teamCommsGrowthB:
    "Mobile clock-in + staff announcements (RestauNax bo1031/growthb, W0:MF-6 / MF-10) are not on this environment yet — /api/staff/announcements/:id answers 404",
  growthAStage7:
    "The Stage 7 growth A track (RestauNax bo1031/growtha: prime cost, staff import, cash tip-out sheet) is not on this environment yet — /api/staff/tip-sheet/:id/settings answers 404",
  dailyViewsStage6:
    "The Stage 6 daily views (RestauNax bo1031/uxdaily) are not on this environment yet — /api/today/:id answers 404",
  googleReviews:
    "Google review replies (RestauNax feat/google-review-replies) is not on this environment yet — /api/google-business/:id answers 404",
  booksOffboarding:
    "Books offboarding (RestauNax feat/books-offboarding) is not on this environment yet — /api/accounting/:id/past answers 404",
  e2eSupport:
    "E2E test support (RestauNax feat/e2e-test-support, PR #1226) is not on this environment yet: POST /api/e2e/sms-texts answers 404",
  e2eGiftCardDispute:
    "The gift card dispute test action (RestauNax feat/e2e-gift-card-dispute) is not on this environment yet: POST /api/e2e/gift-card-disputed-payment answers 404",
  sendReceipt:
    "Send any receipt (RestauNax feat/send-receipt) is not on this environment yet: /api/order/statistics/:id/receipt-sends answers 404",
  sendReceiptDashboard:
    "The send-receipt dialog (RestauNax feat/send-receipt) is not on this dashboard yet: locales/en/orders.json has no sendReceipt block",
  googleReviewAsk:
    "Google review requests (RestauNax feat/google-review-requests, PR #1327) are not on this environment yet: GET /api/review-requests/unsubscribe answers no JSON 400",
  reviewRequestJob:
    "The review request test actions (RestauNax test/review-request-e2e-support) are not on this environment yet: POST /api/e2e/review-request-read answers 404",
  receiptStorefront:
    "The receipt page on the storefront (RestauNax feat/send-receipt, template-wind and template-lima /receipt/:token) is not on this environment yet: GET /api/public/receipts/:token answers no JSON 404 or a storefront has no receipt page",
  ownerGiftCards:
    "Owner gift cards (RestauNax feat/owner-gift-cards) are not on this environment yet — /api/gift-cards/restaurants/:id/reports/summary answers 404",
  giftCardsOwnerUx:
    "The gift cards owner UX follow-up (RestauNax feat/gift-cards-owner-ux) is not on this environment yet — GET /api/gift-cards/restaurants/:id/config carries no canEditPlatformFields",
  giftCardsOwnerUxDashboard:
    "The gift cards owner UX screens (RestauNax feat/gift-cards-owner-ux) are not on this dashboard yet — locales/en/giftCards.json has no settings.platformGroup",
  hqNotices:
    "HQ notices (RestauNax PR #1174, feat/hq-notices) are not on this environment yet — /api/admin/notices answers 404",
  hqNoticesDashboard:
    "The HQ notices dashboard screens (RestauNax PR #1174) are not on this dashboard yet — locales/en/admin.json has no `notices` block",
  splitHours:
    "Split hours (RestauNax feat/split-hours) are not on this environment yet — saved hours rows carry no `windows`",
  splitHoursDashboard:
    "The split hours editor (RestauNax feat/split-hours) is not on this dashboard yet — locales/en/common.json has no businessHours.addHours",
  splitHoursLima:
    "Split hours (Template-lima feat/split-hours) are not on this ordering site yet — the order-time notice has no order-time-notice test id",
  waitlistStatusWithoutAddon:
    "The public waitlist status still answers 403 without the reservations add-on (RestauNax feat/split-hours b09705706 is not on this environment yet)",
  splitHoursWind:
    "Split hours (Template-wind feat/split-hours) are not on this website yet — checkout has no order-time-notice in the break",
  dealCopies:
    "Deal copies and late promotions (RestauNax feat/deal-copies-late-promotions) are not on this environment yet — the owner's deal read carries no maxPerOrder",
  dealCopiesDashboard:
    "The deal 'Limit per order' field (RestauNax feat/deal-copies-late-promotions) is not on this dashboard yet — locales/en/promotions.json has no rules.card.limits.perOrder",
  dealCopiesWind:
    "Deal copies (Template-wind feat/deal-copies-late-promotions) are not on this website yet — the deal builder has no deal-add-another after an Add",
  kioskReceiptEmail:
    "The kiosk receipt email (RestauNax feat/confirmation-and-receipts) is not on this environment yet: the kiosk's email has no Download PDF link",
  orderConfirmationDetails:
    "The order confirmation details (fix/order-confirmation-details on template-wind/template-lima + RestauNax feat/confirmation-and-receipts) are not on this environment yet: the confirmation page shows no Receipt #",
  oneCustomerAccount:
    "One customer account (RestauNax feat/one-customer-account) is not on this environment yet: a non-member's website sign-in is refused or carries no isMember",
  howToLinks:
    "The portal's Watch how links (RestauNax fix/reservations-howto-pass) are not on this dashboard yet — locales/en/common.json has no help.watchHow",
  bigPartyTables:
    "Big parties across joined tables (RestauNax feat/big-party-tables) are not on this environment yet: GET /restaurant/:id/table-combinations/suggestions answers 404",
  bigPartyTablesDashboard:
    "The tables you push together panel (RestauNax feat/big-party-tables) is not on this dashboard yet: locales/en/tables.json has no combinations.suggestions block",
  marketplaceOrders:
    "Marketplace orders (RestauNax feat/marketplace-stage-1) are not on this environment yet: POST /api/e2e/marketplace-calls answers 404",
  marketplaceOrdersDashboard:
    "The marketplace order screens (RestauNax feat/marketplace-stage-1) are not on this dashboard yet: locales/en/orders.json has no marketplace.decision.accept",
  marketplaceMenu:
    "Marketplace menus run from RestauNax (RestauNax feat/marketplace-menu-stage) are not on this environment yet: POST /api/e2e/marketplace-menu-sent answers 404",
  marketplaceMenuDashboard:
    "The marketplace menu screens (RestauNax feat/marketplace-menu-stage) are not on this dashboard yet: locales/en/restaurant.json has no settings.marketplaces.matching.headline_one",
  pauseAndUberEats:
    "Pausing orders for the rest of today and pausing Uber Eats on its own (RestauNax feat/marketplace-menu-stage, Uber Eats orders-only launch) are not on this environment yet: GET …/ordering-status has no pauseChoices with REST_OF_TODAY",
  pauseAndUberEatsDashboard:
    "The pause choices, the Uber Eats pause row and the renamed Uber Eats card (RestauNax feat/marketplace-menu-stage, Uber Eats orders-only launch) are not on this dashboard yet: locales/en/restaurant.json has no settings.marketplaces.handOver",
  uberScheduledWindow:
    "Uber Eats scheduled orders' delivery window (RestauNax feat/marketplace-menu-stage, Task 29) is not on this environment yet: POST /api/e2e/marketplace-order-window answers 404",
  uberScheduledWindowDashboard:
    "The Uber Eats order-for-later times on the Orders list and sheet (RestauNax feat/marketplace-menu-stage, Tasks 29-30) are not on this dashboard yet: locales/en/orders.json has no details.marketplaceWindow.wanted",
  uberScheduledWindowTimes:
    "The Uber Eats window pieces and the change note's \"(was …)\" (RestauNax feat/marketplace-menu-stage, Task 30) are not on this backend yet: the fake store's answer has no externalScheduledWanted",
  appProblems:
    "App problem reporting (RestauNax feat/app-problems) is not on this environment yet: POST /api/public/app-problems does not answer 204",
  appProblemsDashboard:
    "The App problems screen (RestauNax feat/app-problems) is not on this dashboard yet: locales/en/admin.json has no appProblems block",
  appProblemsWind:
    "App problem reporting (Template-wind feat/app-problems) is not on this website yet: a failed order sent no problem report",
  appProblemsLima:
    "App problem reporting (Template-lima feat/app-problems) is not on this ordering site yet: a failed order sent no problem report",
  demoCopyContact:
    "Demo lead copy buttons and Open in Gmail (RestauNax feat/demo-copy-contact) are not on this dashboard yet — locales/en/admin.json has no demoManagement.dialogs.email.openInGmail",
};

/** Skip (flag off) or fail (flag on) when `present` is false. */
export function requireRelease(
  part: ReleasePart,
  present: boolean,
  detail?: string
): void {
  const reason = detail ? `${REASON[part]} (${detail})` : REASON[part];
  if (RELEASED_ON_QA[part]) {
    expect(present, reason).toBe(true);
    return;
  }
  test.skip(!present, reason);
}

/**
 * For a switch the environment must turn on beside the deploy (the
 * marketplace menu tools): skip while the part is not released, fail with
 * `reason` once it is (offeredGate).
 */
export function requireOffered(
  part: ReleasePart,
  offered: boolean,
  reason: string
): void {
  const gate = offeredGate(RELEASED_ON_QA[part], offered);
  if (gate === "FAIL") expect(offered, reason).toBe(true);
  test.skip(gate === "SKIP", reason);
}

/**
 * Like requireRelease, for a test whose OLD half still runs on a stack
 * without the change: returns whether the change is present (so the caller
 * runs the new assertions only then), and fails once the part's flag is on
 * and the change is missing.
 */
export function releasePresent(part: ReleasePart, present: boolean): boolean {
  if (RELEASED_ON_QA[part]) expect(present, REASON[part]).toBe(true);
  return present;
}

/**
 * Are the reservations audit fixes deployed? The booking-hours suggestion
 * (`GET /restaurant/:id/reservation-service-periods/suggested`, an owner read
 * on an entitled restaurant) carries `suggestedMaxPartiesPerSlot` only with
 * the change. Read-only.
 */
export async function probeReservationsAudit(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{
    data?: { suggestedMaxPartiesPerSlot?: unknown };
  }>(
    "GET",
    `/restaurant/${restaurantId}/reservation-service-periods/suggested`,
    undefined,
    ownerToken
  );
  return (
    res.status === 200 &&
    typeof res.data?.data?.suggestedMaxPartiesPerSlot === "number"
  );
}

/**
 * Is reservations phase 4 deployed? `GET /restaurant/:id/reservation-settings`
 * (an owner read on any restaurant) carries `onlineWaitlistEnabled` only with
 * the change. Read-only.
 */
export async function probeReservationsPhase4(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{
    data?: { onlineWaitlistEnabled?: unknown };
  }>(
    "GET",
    `/restaurant/${restaurantId}/reservation-settings`,
    undefined,
    ownerToken
  );
  return (
    res.status === 200 &&
    typeof res.data?.data?.onlineWaitlistEnabled === "boolean"
  );
}

/**
 * Is the reservations final pass deployed? Public availability for a date
 * that does not exist (February 31) answers 400 only with the change (500
 * before). Needs a restaurant with online booking on. Read-only.
 */
export async function probeReservationsFinalPass(
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<unknown>(
    "GET",
    `/api/public/restaurants/${restaurantId}/reservation-availability?date=2027-02-31&partySize=2`,
    undefined
  );
  return res.status === 400;
}

/**
 * Is the Training Academy deployed? `GET /api/training/catalogue` is open to
 * every signed-in user (an empty list for anyone not in training), so a 404
 * means the route does not exist. Read-only.
 */
export async function probeTraining(accessToken: string): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    "/api/training/catalogue",
    undefined,
    accessToken
  );
  return res.status !== 404;
}

/**
 * Is the close-out deployed? `GET /api/admin/close-out/returns-due` is a
 * read-only admin list that only exists with PR #1038.
 */
export async function probeCloseOut(adminToken: string): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    "/api/admin/close-out/returns-due",
    undefined,
    adminToken
  );
  return res.status !== 404;
}

/**
 * Is settings safety deployed? `GET /api/restaurantId/:id/settings/setup` is
 * a read every owner may call (never 403) and only exists with the change.
 */
export async function probeSettingsSafety(
  accessToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/restaurantId/${restaurantId}/settings/setup`,
    undefined,
    accessToken
  );
  return res.status !== 404;
}

/**
 * Is restaurant attribution deployed? `GET /api/admin/attribution/funnel` is
 * a read-only admin list that only exists with feat/sales-attribution.
 */
export async function probeAttribution(adminToken: string): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    "/api/admin/attribution/funnel?payee=card",
    undefined,
    adminToken
  );
  return res.status !== 404;
}

/**
 * Is the affiliate commission plan deployed? `GET
 * /api/affiliates/admin/program-defaults` is a read-only admin route that only
 * exists with feat/sales-attribution (Plan 2).
 */
export async function probeAffiliateCommission(
  adminToken: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    "/api/affiliates/admin/program-defaults",
    undefined,
    adminToken
  );
  return res.status !== 404;
}

/**
 * Is the affiliate lifecycle rebuild deployed? The admin affiliate details
 * carry the one `money` summary only once it is. Read-only.
 */
export async function probeAffiliateLifecycle(
  adminToken: string,
  affiliateId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ affiliate?: { money?: unknown } }>(
    "GET",
    `/api/affiliates/admin/affiliates/${affiliateId}`,
    undefined,
    adminToken
  );
  return res.status === 200 && res.data?.affiliate?.money !== undefined;
}

/**
 * Is the Stage 1 paywall deployed? On a restaurant WITHOUT Menu TVs, the TV
 * list answers 403 FEATURE_NOT_ENTITLED once the gate exists (200 before).
 * Read-only.
 */
export async function probePaywallStage1(
  ownerToken: string,
  restaurantIdWithoutMenuTvs: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ error?: string }>(
    "GET",
    `/api/menu-tv/restaurants/${restaurantIdWithoutMenuTvs}/devices`,
    undefined,
    ownerToken
  );
  return res.status === 403 && res.data?.error === "FEATURE_NOT_ENTITLED";
}

/**
 * Is the Stage 6 request flow deployed? HQ's request list answers a numeric
 * `waitingCount` next to `openCount` only with it. Read-only (the countOnly
 * form loads no requests).
 */
export async function probeRequestFlowStage6(
  adminToken: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ waitingCount?: unknown }>(
    "GET",
    "/api/admin/addons/requests?countOnly=1",
    undefined,
    adminToken
  );
  return res.status === 200 && typeof res.data?.waitingCount === "number";
}

/**
 * Are the Stage 5 labor-law engines deployed? `GET /api/compliance/:rid/
 * labor-rules` is a core read (no add-on) for the restaurant's owner that
 * only exists with the change. Read-only.
 */
export async function probeLaborEngines(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/compliance/${restaurantId}/labor-rules`,
    undefined,
    ownerToken
  );
  return res.status !== 404;
}

/**
 * Is the Stage 7 tax depth deployed? `GET /api/tax/:rid/rate-check` is a
 * core read for the restaurant's owner that only exists with the change.
 * Read-only.
 */
export async function probeTaxDepthStage7(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/tax/${restaurantId}/rate-check`,
    undefined,
    ownerToken
  );
  return res.status !== 404;
}

/**
 * Is books offboarding deployed? `GET /api/accounting/:id/past` answers 200
 * once it is (404 before, for a restaurant with the add-on).
 */
export async function probeBooksOffboarding(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/accounting/${restaurantId}/past`,
    undefined,
    ownerToken
  );
  return res.status === 200;
}

/**
 * Are owner gift cards deployed? `GET /api/gift-cards/restaurants/:rid/
 * reports/summary` answers 200 once they are (404 before). Only 404 means
 * "backend missing": a deployed backend answers a tenant without GIFT_CARDS
 * (a home-food seller) 403 FEATURE_NOT_AVAILABLE, which is still "deployed",
 * and any other answer surfaces as a real failure rather than a skip
 * (same rule as probeTaxDepthStage7). Read-only.
 */
export async function probeOwnerGiftCards(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/gift-cards/restaurants/${restaurantId}/reports/summary`,
    undefined,
    ownerToken,
    { "X-Restaurant-Id": restaurantId }
  );
  return res.status !== 404;
}

/**
 * Is the gift cards owner UX follow-up deployed (backend)? `GET
 * /api/gift-cards/restaurants/:rid/config` (an owner read) carries a boolean
 * `canEditPlatformFields` only with it. Read-only.
 */
export async function probeGiftCardsOwnerUx(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{
    data?: { canEditPlatformFields?: unknown };
  }>(
    "GET",
    `/api/gift-cards/restaurants/${restaurantId}/config`,
    undefined,
    ownerToken,
    { "X-Restaurant-Id": restaurantId }
  );
  return (
    res.status === 200 &&
    typeof res.data?.data?.canEditPlatformFields === "boolean"
  );
}

/**
 * Is the gift cards owner UX DASHBOARD deployed? Its
 * `locales/en/giftCards.json` has `settings.platformGroup` ("Set up by
 * RestauNax") only with the change. Read-only, no auth.
 */
export async function probeGiftCardsOwnerUxDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/giftCards.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      settings?: { platformGroup?: unknown };
    };
    return typeof json.settings?.platformGroup === "string";
  } catch {
    return false;
  }
}

/**
 * Are the print builders deployed? `GET /restaurant/:id/print-assets/social`
 * is a read the owner (and HQ) may call and only exists with the change; it
 * answers `{ social: [] }` for a restaurant with no saved links. Read-only.
 */
export async function probePrintBuilders(
  accessToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ data?: { social?: unknown } }>(
    "GET",
    `/restaurant/${restaurantId}/print-assets/social`,
    undefined,
    accessToken
  );
  return res.status === 200 && Array.isArray(res.data?.data?.social);
}

/**
 * Are mobile clock-in + staff announcements deployed? `GET /api/staff/
 * announcements/:rid` is a new router mount (404 before it exists); the
 * owner of a TIMECARDS restaurant gets 200. Read-only.
 */
export async function probeTeamCommsGrowthB(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/staff/announcements/${restaurantId}`,
    undefined,
    ownerToken
  );
  return res.status !== 404;
}

/**
 * Is the Stage 6 setup & staff simplification deployed? `GET
 * /restaurant/:rid/back-office/setup-interview` answers every owner of the
 * restaurant (an unavailable interview says so, never a 403) and only exists
 * with the change; the dashboard's new Staff layout ships with it. Read-only.
 */
export async function probeStaffSetupStage6(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/restaurant/${restaurantId}/back-office/setup-interview`,
    undefined,
    ownerToken
  );
  return res.status !== 404;
}

/**
 * Is the Stage 7 growth A track deployed? `GET /api/staff/tip-sheet/:rid/settings`
 * exists only with it (403 without Tip Management, never 404). Read-only.
 */
export async function probeGrowthAStage7(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/staff/tip-sheet/${restaurantId}/settings`,
    undefined,
    ownerToken
  );
  return res.status !== 404;
}

/**
 * Are the Stage 6 daily views deployed? `GET /api/today/:rid` is a read the
 * restaurant's owner may always make; it only exists with the change.
 * Read-only.
 */
export async function probeDailyViewsStage6(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/today/${restaurantId}`,
    undefined,
    ownerToken
  );
  return res.status !== 404;
}

/**
 * Are Google review replies deployed? `GET /api/google-business/:id` answers
 * every signed-in user who controls the restaurant (never 404 once the route
 * exists), so a 404 means the change is not on this environment.
 */
export async function probeGoogleReviews(
  accessToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/google-business/${restaurantId}`,
    undefined,
    accessToken
  );
  return res.status !== 404;
}

/**
 * Are HQ notices deployed? `GET /api/admin/notices` exists only with RestauNax
 * PR #1174; an admin without HQ_OPERATIONS_NOTICES gets 403 (still "present"),
 * so only a 404 means the route is missing. Read-only.
 */
export async function probeHqNotices(adminToken: string): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    "/api/admin/notices?pageSize=1",
    undefined,
    adminToken
  );
  return res.status !== 404;
}

/**
 * Is the HQ notices DASHBOARD deployed? The dashboard serves its locale files
 * statically; `locales/en/admin.json` carries a `notices` block only with the
 * change. Read-only, no auth.
 */
export async function probeHqNoticesDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/admin.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { notices?: unknown };
    return typeof json.notices === "object" && json.notices !== null;
  } catch {
    return false;
  }
}

/**
 * Is app problem reporting on this backend? `POST /api/public/app-problems`
 * answers 204 (always, with no body) once it is, 404 before. An empty batch
 * writes nothing. Read-only in effect, no auth.
 */
export async function probeAppProblems(): Promise<boolean> {
  try {
    const res = await fetch(
      `${BACKEND_URL.replace(/\/+$/, "")}/api/public/app-problems`,
      {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: "{}",
      }
    );
    await res.text().catch(() => "");
    return res.status === 204;
  } catch {
    return false;
  }
}

/**
 * Is the App problems screen on this dashboard? The served admin locale
 * carries an `appProblems` block only with the change. Read-only, no auth.
 */
export async function probeAppProblemsDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/admin.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { appProblems?: unknown };
    return typeof json.appProblems === "object" && json.appProblems !== null;
  } catch {
    return false;
  }
}

/**
 * Is RestauNax feat/demo-copy-contact on this dashboard? Read-only: the
 * served admin locale carries demoManagement.dialogs.email.openInGmail only
 * with that change.
 */
export async function probeDemoCopyContact(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/admin.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      demoManagement?: { dialogs?: { email?: { openInGmail?: unknown } } };
    };
    return typeof json.demoManagement?.dialogs?.email?.openInGmail === "string";
  } catch {
    return false;
  }
}

/**
 * Is the split-hours BACKEND deployed? A saved hours row carries a `windows`
 * key (null for a one-window day) only with RestauNax feat/split-hours.
 * Read-only. The restaurant needs at least one saved day: with no rows there
 * is nothing to read the key from, and this answers false.
 */
export async function probeSplitHours(
  token: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ businessHours?: unknown }>(
    "GET",
    `/restaurant/${restaurantId}/hours`,
    undefined,
    token
  );
  const rows = Array.isArray(res.data?.businessHours)
    ? (res.data.businessHours as Record<string, unknown>[])
    : [];
  return rows.length > 0 && rows.every((row) => "windows" in row);
}

/**
 * Is the split-hours DASHBOARD deployed? Its `locales/en/common.json` has
 * `businessHours.addHours` ("Add hours") only with the change. Read-only, no
 * auth.
 */
export async function probeSplitHoursDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/common.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      businessHours?: { addHours?: unknown };
    };
    return typeof json.businessHours?.addHours === "string";
  } catch {
    return false;
  }
}

/**
 * Is send-any-receipt deployed (backend)? `GET /api/order/statistics/:id/
 * receipt-sends` on a REAL order of the owner's restaurant answers 200 with it
 * and 404 (no such route) before. Read-only; pass any order the owner has.
 */
export async function probeSendReceipt(
  ownerToken: string,
  orderId: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "GET",
    `/api/order/statistics/${orderId}/receipt-sends`,
    undefined,
    ownerToken
  );
  return res.status !== 404;
}

/**
 * Is the send-receipt DASHBOARD deployed? Its `locales/en/orders.json` has a
 * `sendReceipt` block only with the change. Read-only, no auth.
 */
export async function probeSendReceiptDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/orders.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { sendReceipt?: { send?: unknown } };
    return typeof json.sendReceipt?.send === "string";
  } catch {
    return false;
  }
}

/**
 * Is the public receipt endpoint deployed? A well-formed unknown token answers
 * the endpoint's own JSON 404 `{success:false}`; before the change the route
 * does not exist and the answer is the app's HTML 404. Read-only, no auth.
 */
export async function probeReceiptEndpoint(
  backendUrl: string
): Promise<boolean> {
  try {
    const res = await fetch(
      `${backendUrl.replace(/\/+$/, "")}/api/public/receipts/${"A".repeat(22)}`
    );
    if (res.status !== 404) return false;
    const json = (await res.json()) as { success?: unknown };
    return json.success === false;
  } catch {
    return false;
  }
}

/**
 * Are Google review requests deployed? The unsubscribe route answers a bad
 * token with a JSON 400 `{success:false}`; before the change it is an Express
 * HTML 404. Read-only: a bad token changes nothing.
 */
export async function probeGoogleReviewAsk(
  backendUrl: string
): Promise<boolean> {
  try {
    const res = await fetch(
      `${backendUrl.replace(/\/+$/, "")}/api/review-requests/unsubscribe?token=probe`
    );
    if (res.status !== 400) return false;
    const json = (await res.json()) as { success?: unknown };
    return json.success === false;
  } catch {
    return false;
  }
}

/**
 * Are deal copies / late promotions deployed on the backend? The owner's
 * deal read (`GET /api/deals/:id`, every column of the row) carries
 * `maxPerOrder` (null by default) only once the column exists. Read-only.
 */
export async function probeDealCopies(
  accessToken: string,
  dealId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ deal?: Record<string, unknown> }>(
    "GET",
    `/api/deals/${dealId}`,
    undefined,
    accessToken
  );
  return (
    res.status === 200 && !!res.data?.deal && "maxPerOrder" in res.data.deal
  );
}

/**
 * Is the dashboard's "Limit per order" field deployed? Its
 * `locales/en/promotions.json` has `rules.card.limits.perOrder.label` only
 * with the change. Read-only, no auth.
 */
export async function probeDealCopiesDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/promotions.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      rules?: { card?: { limits?: { perOrder?: { label?: unknown } } } };
    };
    return typeof json.rules?.card?.limits?.perOrder?.label === "string";
  } catch {
    return false;
  }
}

/**
 * Is RestauNax PR #1254's dashboard half deployed? It reworded the table
 * card's photo warning (supplyShop.json `tableQr.extras.photoWarning.tooSmall`
 * now names "a format we can't print"), shipped with the picker fix.
 * Read-only.
 */
export async function probeCardPhotoPickerInHq(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/supplyShop.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      tableQr?: { extras?: { photoWarning?: { tooSmall?: unknown } } };
    };
    const text = json.tableQr?.extras?.photoWarning?.tooSmall;
    return typeof text === "string" && text.includes("format we can't print");
  } catch {
    return false;
  }
}

/**
 * Are the portal's "Watch how" links deployed? Their label ships in the
 * dashboard's common.json (`help.watchHow`). Read-only.
 */
export async function probeHowToLinks(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/common.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { help?: { watchHow?: unknown } };
    return typeof json.help?.watchHow === "string";
  } catch {
    return false;
  }
}

/**
 * Is one customer account deployed on the backend? A website sign-in for a
 * phone that is no rewards member answers 200 with `isMember` only with the
 * change (before it: 403 for a non-member). Sends one code to a fresh 555
 * test phone (no text off production).
 */
export async function probeOneCustomerAccount(
  restaurantId: string,
  phone: string
): Promise<boolean> {
  return (await probeOneCustomerAccountSignIn(restaurantId, phone)).released;
}

/**
 * The same probe, keeping its sign-in: when released, `token` is a fresh
 * non-member's website token at `restaurantId` (one send + one verify spent),
 * so a spec can reuse it instead of signing another phone in.
 */
export async function probeOneCustomerAccountSignIn(
  restaurantId: string,
  phone: string
): Promise<{ released: boolean; phone: string; token: string }> {
  const sent = await apiRequestRaw("POST", "/login/send-otp", {
    phone,
    restaurantId,
  });
  if (!sent.ok) return { released: false, phone, token: "" };
  const res = await apiRequestRaw<Record<string, unknown>>(
    "POST",
    "/login/verify-otp",
    { phone, otp: "123456", restaurantId }
  );
  const released =
    res.status === 200 && typeof res.data?.isMember === "boolean";
  const token =
    released && typeof res.data?.token === "string" ? res.data.token : "";
  return { released, phone, token };
}

/**
 * Is the owner's promo card list deployed? `GET /restaurant/:id/promo-card/
 * cards` is a new route (404 before the change); the owner gets `{ cards }`.
 * Read-only.
 */
export async function probePromoCardsShopOnly(
  accessToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ data?: { cards?: unknown } }>(
    "GET",
    `/restaurant/${restaurantId}/promo-card/cards`,
    undefined,
    accessToken
  );
  return res.status === 200 && Array.isArray(res.data?.data?.cards);
}

/**
 * Are the card-offer fixes deployed? The app's claim
 * (`POST /api/promo/redeem/:code`) needs a customer sign-in only with the
 * change: with none it answers 401 before it looks the code up. Before, it
 * answered 400/404 for a code that does not exist. Read-only: the code below
 * is not a card.
 */
export async function probeCardOffersCheckout(): Promise<boolean> {
  const res = await apiRequestRaw<unknown>(
    "POST",
    "/api/promo/redeem/PROMO-NOSUCHCARD",
    { phone: "5550000000" }
  );
  return res.status === 401;
}

/**
 * Is Menu TVs pricing per restaurant deployed? HQ's add-on rows for a
 * restaurant carry `supportsTerms` only with the change. Read-only.
 */
export async function probeMenuTvPricingTerms(
  adminToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<unknown>(
    "GET",
    `/api/admin/addons/restaurants/${restaurantId}`,
    undefined,
    adminToken
  );
  return (
    res.status === 200 &&
    Array.isArray(res.data) &&
    res.data.some(
      (row) =>
        !!row && typeof row === "object" && "supportsTerms" in (row as object)
    )
  );
}

/**
 * Are add-on trials HQ starts deployed? `GET /api/admin/addons/trials` is a
 * new route (404 before the change); HQ gets `{ data: [] }`. Read-only.
 */
export async function probeAddonTrials(adminToken: string): Promise<boolean> {
  const res = await apiRequestRaw<{ data?: unknown }>(
    "GET",
    "/api/admin/addons/trials?status=running",
    undefined,
    adminToken
  );
  return res.status === 200 && Array.isArray(res.data?.data);
}

/**
 * Is the dashboard's trial card deployed? Its `locales/en/subscription.json`
 * has `addonTrial.keep` only with the change. Read-only, no auth.
 */
export async function probeAddonTrialsDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/subscription.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { addonTrial?: { keep?: unknown } };
    return typeof json.addonTrial?.keep === "string";
  } catch {
    return false;
  }
}

/**
 * Are big parties across joined tables deployed? The owner's
 * `GET /restaurant/:id/table-combinations/suggestions` is a new route: 404
 * before the change; with it, 200 with the add-on or 403
 * RESERVATIONS_NOT_ENABLED without. Needs a restaurant the token may read.
 * Read-only.
 */
export async function probeBigPartyTables(
  token: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<unknown>(
    "GET",
    `/restaurant/${restaurantId}/table-combinations/suggestions`,
    undefined,
    token
  );
  return res.status === 200 || res.status === 403;
}

/**
 * Is the language rule deployed? `PATCH /api/users/me/locale` answers
 * `localeChosen` only with the change. Mutating (`clear` to English), so call it
 * ONLY with a throwaway owner's token, never the shared OWNER_EMAIL account.
 */
export async function probeLanguagePolicy(token: string): Promise<boolean> {
  const res = await apiRequestRaw<{ localeChosen?: unknown }>(
    "PATCH",
    "/api/users/me/locale",
    { locale: "en", source: "clear" },
    token
  );
  return res.status === 200 && typeof res.data?.localeChosen === "boolean";
}

/**
 * Is the dashboard's "Tables you push together" panel deployed? Its
 * `locales/en/tables.json` has `combinations.suggestions.heading` only with
 * the change. Read-only, no auth.
 */
export async function probeBigPartyTablesDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/tables.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      combinations?: { suggestions?: { heading?: unknown } };
    };
    return typeof json.combinations?.suggestions?.heading === "string";
  } catch {
    return false;
  }
}

/**
 * Are marketplace orders deployed? The e2e action `marketplace-calls` is new
 * with the change: 404 before it (and on a stack with no test support); with
 * it, 200 and the calls the fake marketplace has received (a list, possibly
 * empty). A read that changes nothing. Needs an ADMIN token.
 */
export async function probeMarketplaceOrders(
  adminToken: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ success?: boolean }>(
    "POST",
    "/api/e2e/marketplace-calls",
    {},
    adminToken
  );
  return res.status === 200 && res.data?.success === true;
}

/**
 * Is the dashboard's Accept / Refuse bar deployed? `locales/en/orders.json`
 * has `marketplace.decision.accept` only with the change. Read-only, no auth.
 */
export async function probeMarketplaceOrdersDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/orders.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      marketplace?: { decision?: { accept?: unknown } };
    };
    return typeof json.marketplace?.decision?.accept === "string";
  } catch {
    return false;
  }
}

/**
 * Is the Uber Eats scheduled-order window deployed? The e2e action
 * `marketplace-order-window` is new with it: 404 before it, 400 with it (an
 * empty body names no order, so nothing is read or written). Needs ADMIN.
 */
export async function probeUberScheduledWindow(
  adminToken: string
): Promise<boolean> {
  const res = await apiRequestRaw(
    "POST",
    "/api/e2e/marketplace-order-window",
    {},
    adminToken
  );
  return res.status === 400;
}

/**
 * Is the dashboard's Uber Eats order-for-later layout deployed (Tasks 29-30)?
 * `locales/en/orders.json` has `details.marketplaceWindow.wanted` (the list
 * row's "Wanted" label) only with it. Read-only, no auth.
 */
export async function probeUberScheduledWindowDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/orders.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      details?: { marketplaceWindow?: { wanted?: unknown } };
    };
    return typeof json.details?.marketplaceWindow?.wanted === "string";
  } catch {
    return false;
  }
}

/**
 * Does the backend write the window as separate pieces (Task 30)? Read off
 * the fake store's answer for a scheduled order (`marketplace-order` returns
 * the stored window with the server's text): `externalScheduledWanted` is new
 * with the change. No request of its own.
 */
export function hasUberScheduledWindowPieces(answer: {
  externalScheduledWanted?: unknown;
}): boolean {
  return typeof answer.externalScheduledWanted === "string";
}

/**
 * Are marketplace menus deployed? The e2e action `marketplace-menu-sent` is
 * new with the change: 404 before it (and on a stack with no test support);
 * with it, 200 and the menus the fake store of that restaurant was sent (none
 * for a made-up id). A read that changes nothing. Needs an ADMIN token.
 */
export async function probeMarketplaceMenu(
  adminToken: string
): Promise<boolean> {
  const res = await apiRequestRaw<{
    success?: boolean;
    data?: { menus?: unknown };
  }>(
    "POST",
    "/api/e2e/marketplace-menu-sent",
    { restaurantId: "release-gate-probe" },
    adminToken
  );
  return (
    res.status === 200 &&
    res.data?.success === true &&
    Array.isArray(res.data.data?.menus)
  );
}

/**
 * Are the marketplace menu screens deployed? `locales/en/restaurant.json` has
 * `settings.marketplaces.matching.headline_one` (the matching panel's
 * headline; the key is plural-suffixed) only with the change. Read-only, no
 * auth.
 */
export async function probeMarketplaceMenuDashboard(): Promise<boolean> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/restaurant.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as {
      settings?: {
        marketplaces?: { matching?: { headline_one?: unknown } };
      };
    };
    return (
      typeof json.settings?.marketplaces?.matching?.headline_one === "string"
    );
  } catch {
    return false;
  }
}

/**
 * Are the four pause choices and the Uber Eats pause deployed (the Uber Eats
 * orders-only launch)? The owner's `GET /api/restaurantId/:rid/ordering-status`
 * lists `pauseChoices` (with REST_OF_TODAY) and `marketplaces` only with the
 * change. A read that changes nothing. Needs a token that may read the
 * restaurant's status (its owner).
 */
export async function probePauseAndUberEats(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{
    data?: { pauseChoices?: Array<{ key?: string }>; marketplaces?: unknown };
  }>(
    "GET",
    `/api/restaurantId/${restaurantId}/ordering-status`,
    undefined,
    ownerToken
  );
  const view = res.data?.data;
  return (
    res.status === 200 &&
    Array.isArray(view?.marketplaces) &&
    Array.isArray(view?.pauseChoices) &&
    view.pauseChoices.some((c) => c.key === "REST_OF_TODAY")
  );
}

/**
 * Are the dashboard's pause choices, Uber Eats pause row and renamed Uber Eats
 * card deployed? `locales/en/restaurant.json` has `settings.marketplaces.
 * handOver` and `storeStatus.marketplace.pause`, and `locales/en/orders.json`
 * has `readyConfirm.bodyPickup`, only with the change. Read-only, no auth.
 */
export async function probePauseAndUberEatsDashboard(): Promise<boolean> {
  const base = FRONTEND_URL.replace(/\/+$/, "");
  try {
    const [restaurant, orders] = await Promise.all([
      fetch(`${base}/locales/en/restaurant.json`),
      fetch(`${base}/locales/en/orders.json`),
    ]);
    if (!restaurant.ok || !orders.ok) return false;
    const r = (await restaurant.json()) as {
      settings?: { marketplaces?: { handOver?: unknown } };
      storeStatus?: { marketplace?: { pause?: unknown } };
    };
    const o = (await orders.json()) as {
      readyConfirm?: { bodyPickup?: unknown };
    };
    return (
      typeof r.settings?.marketplaces?.handOver === "string" &&
      typeof r.storeStatus?.marketplace?.pause === "string" &&
      typeof o.readyConfirm?.bodyPickup === "string"
    );
  } catch {
    return false;
  }
}

/** Is the backend half of sold-out-everywhere deployed? A read, by the owner. */
export async function probeSoldOutEverywhere(
  ownerToken: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ data?: { options?: unknown } }>(
    "GET",
    `/menu/restaurants/${restaurantId}/options`,
    undefined,
    ownerToken
  );
  return res.status === 200 && Array.isArray(res.data?.data?.options);
}

interface SoldOutTexts {
  views?: { options?: unknown };
  similarHint?: unknown;
}
/** The dashboard's sold-out texts say what is deployed. Read-only, no auth. */
async function soldOutTexts(): Promise<SoldOutTexts | undefined> {
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/restaurant.json`
    );
    if (!res.ok) return undefined;
    return ((await res.json()) as { soldOut?: SoldOutTexts }).soldOut;
  } catch {
    return undefined;
  }
}

export const probeSoldOutEverywhereDashboard = async (): Promise<boolean> =>
  typeof (await soldOutTexts())?.views?.options === "string";

export const probeSoldOutClearer = async (): Promise<boolean> =>
  typeof (await soldOutTexts())?.similarHint === "string";

/**
 * Is the saved-cards backend deployed? A malformed client secret to
 * `POST /api/stripe/payment-intent/release` answers 400
 * PAYMENT_VALIDATION_FAILED only with the change (a backend without the route
 * answers 401 or 404), and HQ's website switch reads as a boolean. Changes
 * nothing.
 */
export async function probeSavedCardsBackend(
  adminToken: string
): Promise<boolean> {
  const [release, config] = await Promise.all([
    apiRequestRaw<{ errorCode?: string }>(
      "POST",
      "/api/stripe/payment-intent/release",
      { clientSecret: "not-a-client-secret" }
    ),
    apiRequestRaw<{ data?: { webEnabled?: unknown } }>(
      "GET",
      "/api/admin/saved-cards",
      undefined,
      adminToken
    ),
  ]);
  return (
    release.status === 400 &&
    release.data?.errorCode === "PAYMENT_VALIDATION_FAILED" &&
    config.status === 200 &&
    typeof config.data?.data?.webEnabled === "boolean"
  );
}

/**
 * Are custom business cards and card colours deployed? The builder's setup
 * carries `brandColors` only with the change. Read-only.
 */
export async function probeBusinessCardCustom(
  token: string,
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ data?: { brandColors?: unknown } }>(
    "GET",
    `/restaurant/${restaurantId}/business-card`,
    undefined,
    token
  );
  return res.status === 200 && res.data?.data?.brandColors !== undefined;
}

/** Does the public deals endpoint know the website's full listing? Read-only. */
export async function probeFoundOnGoogle(
  restaurantId: string
): Promise<boolean> {
  const res = await apiRequestRaw<{ listing?: unknown }>(
    "GET",
    `/api/deals/restaurant/${restaurantId}/active?listing=1`
  );
  return res.status === 200 && res.data?.listing === true;
}

/** Does the restaurant website have the `/deals` page? Read-only. */
export async function probeFoundOnGoogleWind(): Promise<boolean> {
  const res = await fetch(`${TEMPLATE_WIND_URL}/deals`).catch(() => null);
  return res?.status === 200;
}

/** Does HQ have the Google status, with the pretend Google on? Read-only. */
export async function probeSearchConsole(adminToken: string): Promise<boolean> {
  const res = await apiRequestRaw<{ data?: { state?: string } }>(
    "GET",
    "/api/admin/site-search?host=probe.restaunax.com",
    undefined,
    adminToken
  );
  const state = res.data?.data?.state;
  return res.status === 200 && state !== undefined && state !== "OFF";
}

/** Does HQ have the Google screen, with the pretend listings on? Read-only. */
export async function probeGoogleScreen(adminToken: string): Promise<boolean> {
  const screen = await apiRequestRaw(
    "GET",
    "/api/admin/google-screen?pageSize=1",
    undefined,
    adminToken
  );
  if (screen.status !== 200) return false;
  const found = await apiRequestRaw<{ results?: { placeId?: string }[] }>(
    "POST",
    "/api/reviews/find-place",
    { name: "Fake Burger House", latitude: 39.95, longitude: -75.16 }
  );
  return Boolean(found.data?.results?.[0]?.placeId?.startsWith("fake-"));
}

/**
 * Can HQ add expenses from a file here? An empty file answers 400 once the
 * backend has it (404 before), and the dashboard's admin texts carry the Add
 * Expense menu. Saves nothing.
 */
export async function probeExpenseImport(adminToken: string): Promise<boolean> {
  const check = await apiRequestRaw(
    "POST",
    "/api/admin/vendor-invoices/import/check",
    { items: [] },
    adminToken
  );
  if (check.status !== 400) return false;
  try {
    const res = await fetch(
      `${FRONTEND_URL.replace(/\/+$/, "")}/locales/en/admin.json`
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { expenses?: { add?: unknown } };
    return typeof json.expenses?.add === "object";
  } catch {
    return false;
  }
}
