# `tests/pos/` — Device In Store (POS) — API-level

API-level tests for the POS order lifecycle. The POS itself lives in
**device-in-store** (React Native / Expo), so these drive the **backend** the
device talks to rather than a browser UI (per the project CLAUDE.md).

Registered as the **`pos` Playwright project** in `playwright.config.ts`
(`baseURL` is the dashboard host only so a stray `page.goto` resolves somewhere
sane; the tests use the API helpers, not the page).

Run with: `npx playwright test --project=pos`.

## Separate authorization layer

The POS uses a different auth model from the dashboard:

| Layer                                                                                           | Where           | What it gates        |
| ----------------------------------------------------------------------------------------------- | --------------- | -------------------- |
| Platform role (`User.role` + `Permission`)                                                      | dashboard       | `tests/dashboard/**` |
| **POS role (`RestaurantStaffMember.staffRole` = STAFF/SHIFT_LEAD/MANAGER + `StaffCapability`)** | device-in-store | this folder          |

## Implemented

- **`01-order-lifecycle.spec.ts` (TC-100)** — a customer order (seeded via the
  public order API at its real menu price and bumped to `PENDING` — no Stripe;
  the backend's pricing guard rejects `total:0`) is received in the
  restaurant's live current-orders feed and driven
  `PENDING → CONFIRMED → PREPARING → READY → PICKED_UP`, each transition
  confirmed at the API. Provisions + logs in a tablet device to mirror a real
  POS session; deactivates it in `afterAll` (no device-delete API exists).

- **`03-open-checks.spec.ts` (TC-372..383)** — table-service OPEN CHECKS
  (contract: `restaunax/docs/features/TABLE_SERVICE_OPEN_CHECKS.md`). Runs on
  a per-run throwaway tenant (`createSecondOwner`) because the feature is
  flag-gated (`RestaurantSettings.tableServiceEnabled`) and cash legs need a
  register session. Setup chain — the first full POS auth harness in this
  repo: ADMIN-created device (defaults to REGISTER mode; owners may only
  create SERVER/KITCHEN_DISPLAY) → `tabletLogin` → owner POS PIN
  (`setOwnerPosPin`, creates their MANAGER membership) → staff sign-in
  (`tabletStaffSignIn` → `X-Staff-Session` header) → `openRegisterSessionPos`
  (drawer for cash legs). Covers: flag gate 403, open → DINE_IN / CONFIRMED /
  unpaid + table fields, no-tender-at-open 400s, `/api/tablet/tables` summary
  (daily `orderNumber` + permanent `receiptNumber`), table transfer, mid-meal
  modify (no balance-due machinery on an unpaid tab), 2-leg cash close
  (`@smoke`), even 3-split with idempotencyKey replay + post-close refusal,
  per-leg tips, gift-leg negatives, card-leg intent create/cancel, and the
  settled-leg cancel guard.

- **`04-floor-tables.spec.ts` (TC-384..395)** — the table/section/combination
  registry (owner portal + tablet host stand) and the derived floor payload
  (`GET /api/tablet/floor`). Own throwaway tenant (`createSecondOwner`):
  section/table/combination CRUD, the owner OR-gate (`tableServiceEnabled` OR
  the `TABLE_RESERVATIONS` entitlement) vs. every tablet host-stand write
  gating on the entitlement ALONE, layout batch-save, merge (repoints the
  open check, cleans up the source table), unreferenced hard-delete vs.
  referenced soft-deactivate + the ghost-table regression, and POS table
  CRUD / table-state capability splits.

- **`05-reservations-config.spec.ts` (TC-396..405)** — reservation
  CONFIGURATION (owner portal, pure owner-JWT — no tablet/device pairing).
  Own throwaway tenant: `ReservationSettings` / `ServicePeriod` / `TurnTime` /
  `DateOverride` CRUD + validation, the pacing guard (`onlineBookingEnabled`
  needs ≥1 paced period), duplicate-period 409, turn-time overlap refusal,
  date-override upsert-by-date, and the owner phone-booking create path
  (confirmed ADVISORY — never enforces min-notice/advance-window the way the
  public STRICT path does).

- **`06-reservations-lifecycle.spec.ts` (TC-406..417)** — reservation
  LIFECYCLE (tablet host stand). Own throwaway tenant + REGISTER device +
  staff session (a cash settlement needs a register): the full book → arrive
  → seat → link → settle-in-cash arc `@smoke` (TC-406), the seat-conflict
  capability split (STAFF sees 409; MANAGER's `OVERRIDE_RESERVATION_CONFLICT`
  bypasses it entirely and re-assigns the table), double-link 409,
  not-linkable 400, no no-show before the booked time (TC-410 tablet, TC-2058
  owner PATCH: 409 `RESERVATION_NO_SHOW_TOO_EARLY`), the grace-window
  early-no-show split (TC-2059: it ages the booking through the backend's test
  support, `utils/e2eSupport.ts`), `clientRequestId` replay, advisory
  overbook past the paced cap, host list shape, transfer on a seated check,
  and cancelling a linked order unlinking the reservation WITHOUT reverting
  its status (confirmed: stays SEATED). TC-417 covers the manual table hold
  (2026-10-12, replaces the retired `RESERVED_SOON` state): too-early 409,
  `reservedSoon` annotation, `TABLE_HELD` for every other party, keep,
  release. TC-406 also pins "paid is not free": PAID until a host CLEAR.

- **`07-waitlist-public.spec.ts` (TC-418..425)** — waitlist (tablet host
  stand) + PUBLIC self-service booking. Own throwaway tenant + REGISTER
  device + staff session, no register session opened (this file never
  settles money): waitlist add/notify, public STRICT-mode availability +
  create + a public-safe manage view, manage-cancel 409 on repeat DELETE and
  on cancel-after-seated (not the owner surface's 400), per-phone cap, and
  the `onlineBookingEnabled` gate flip.

- **`08-register-cash.spec.ts` (TC-426..433)** — register / cash-drawer: the
  open/close lifecycle, the drawer-exclusive lock, cash-leg math, and the
  capability/ownership splits that decide whose PIN moves whose money. Own
  throwaway tenant + a deliberate SECOND device (the file's one exception to
  one `tabletLogin` per file, for the drawer-exclusivity test): open/close,
  cash-tendered change math, idempotency replay, `STAFF_TERMINAL_LOCKED`
  refusing a second PIN staff's sign-in while the register is open elsewhere,
  split tenders, and blind-count close (`overShort` sign convention).

- **`09-table-hold.spec.ts` (TC-713..726, TC-738, TC-745)** — the manual
  table HOLD (2026-10-12): host-list hold fields, `TABLE_HELD` refusals for
  walk-in seat / joined party / another booking / create-order on an empty
  table / moving a check there (no manager override), the held booking's
  own check and the seated party's second check let through, join
  suggestions skipping held tables, overlap / waitlist / undersized-table
  refusals, keep + re-hold; editing a booking from the host stand (PATCH,
  past-move refusal, a time move releasing the hold, not-editable states);
  host-list contact details only for hosts; Owner-app push-token
  registration (throwaway owner only).
- **`10-table-turns.spec.ts` (TC-727..737)** — "paid is not free" (2026-10-07):
  each afterPaymentPolicy (PAID until Clear / DIRTY / PAID with
  `autoClearAt`), turn-setting validation, check-presented stamped once,
  walk-in seating before an order (seat time + guest count carried onto the
  first check; refusals; unseat; seating over a PAID table), the floor's
  server strip, the waitlist quote, and the owner's turn insights. Opens a
  register for the whole file (cash pays create the turns).
- **`13-app-release-gating.spec.ts` (TC-972..977)** — mobile release gating
  (restaunax `docs/features/MOBILE_RELEASE_GATING.md`), API level, no token:
  the public app check-in (`POST /api/app/check-in` → 204; a non-UUID
  installation id → 400) and the feature-gate lookup
  (`GET /api/app/features` → a `features` array; `platform=web` → 400). Its
  only write is one check-in row under a fresh random installation id with
  `deviceModel: "automation"`, so QA dashboard rows from this suite are
  recognizable.

Every file 04–10 runs on its own per-run throwaway tenant
(`createSecondOwner`), mirroring 03's pattern — none of this mutates the
shared seed restaurant. Real-browser coverage of the same two owner-portal
tabs (Tables & Floor, Reservations) lives in
`tests/dashboard/owner/18-tables-floor.spec.ts` (TC-434..439) and
`19-reservations.spec.ts` (TC-440..445) — see `TEST_PLAN.md`'s "Implemented
Today" table for what those cover; they're browser-level, not API-level, so
they live under `dashboard/owner/`, not here.

For what none of this — nor any browser automation — can reach (physical
readers, printers, gestures, real SMS delivery, and the two behaviors this
arc newly surfaced: the RESERVED_SOON floor state and the owner-portal
canvas drag gesture), see `docs/PHYSICAL_TEST_LEDGER.md`, this repo's
release-gate companion to the specs in this folder.

Helpers live in `utils/apiHelper.ts`: `createSeededOrder`,
`getCurrentOrders`, `updateOrderStatus`, `createTabletDevice`, `tabletLogin`,
`deactivateTabletDevice`; open-checks family: `updateRestaurantSettingsApi`,
`setOwnerPosPin`, `tabletStaffSignIn`, `openRegisterSessionPos`,
`createTabletOrderRaw`, `getTabletTablesRaw`, `transferTabTableRaw`,
`modifyTabletOrderRaw`, `settleTabCashRaw`, `settleTabGiftCardRaw`,
`createTabTerminalIntentRaw`, `cancelTabTerminalIntentRaw`,
`cancelTabletOrderRaw`, `getOrderFullRaw`; register/reservations family (task
3): `updateDeviceModeOwnerRaw`, `tabletStaffSignInRaw`,
`getOrderStatisticsDetailRaw`.

- **`10-deals.spec.ts` (TC-524..527, TC-712)** — deals at the POS on a per-run throwaway tenant: the
  in-store list is the public `/active?channel=in_person` (in-store + everywhere deals, never
  online-only), a deal rings up on an open check (`orderDeals` on the order), an online-only deal
  is refused at the counter, and — once deal scheduling (restaunax Plan 1) is on QA — a deal
  outside its schedule is refused with `DEAL_NOT_AVAILABLE_AT_TIME` on the restaurant's clock.
  TC-712: a ticket whose deal pick isn't one of the deal's items
  (or leaves a slot empty) is refused by the pricing floor with the web checkout's sentence.

- **`19-shift-checkout.spec.ts` (TC-1500..1506)** — shift checkout at clock-out (restaunax
  W0:MF-1) on a per-run tenant with TIP_MANAGEMENT: clock-out still answers what an older POS
  reads plus a 15-minute `checkoutToken`; `GET /api/tablet/staff/shift-checkout` with
  `X-Shift-Checkout` returns sales, tips, tip-outs, net tips and cash owed to the house with
  labels in the request language and the estimate note; no/forged/other-device tokens are 401;
  a signed-in `X-Staff-Session` reads the latest shift; Restaunax Staff's
  `/restaurants/:id/shift-checkout` returns the same figures. Fails (never skips) without admin
  credentials.

## Gotchas worth knowing before adding more coverage here

- **Device-pairing budget: a full run is already at 7 of the 10 `tabletLogin`
  pairings QA allows per 15-minute window** (01:1, 03:1, 04:1, 06:1, 07:1,
  08:2), with three files pairing near t=0 under `workers:3`. Before adding a
  file that calls `tabletLogin`/`createTabletDevice`, check this budget —
  there isn't much headroom left before a run (or a single retry of an
  already-paired file) starts tripping the cap.
- **Nullable `RestaurantTable.capacity` breaks availability feasibility.**
  `availabilityService.ts`'s feasibility step does
  `staticTables.length === 0 && combos.length === 0 → return {slots: [],
closed: false}` before it even generates candidate slots from the period —
  and a `null` `capacity` never satisfies the `gte` filter that step runs.
  A table created without an explicit `capacity` is invisible to
  availability regardless of how correctly the period/settings are
  configured. File 07's setup creates its table with `capacity: 4`
  specifically to satisfy this; don't drop that if you touch its setup.
- **KNOWN BEHAVIOR, not a bug: cancelling a linked order leaves the
  reservation SEATED.** `unlinkReservationForCancelledOrder` sets
  `Reservation.orderId = null` and does nothing else — the reservation is
  the party's real state, the order is just an attempt at collecting money
  for it, per `tabletOrderController.ts`'s own design comment. TC-415
  documents this; don't "fix" it into a bug report without checking that
  comment first.

## Not yet covered (tracked)

- **Gift-card leg happy path** — needs an ACTIVE gift card, and QA has no mint
  path without real money: `POST /api/gift-cards/purchase` verifies a
  SUCCEEDED Stripe PaymentIntent before minting, and the admin gift-card
  routes only freeze/adjust EXISTING cards. Coverable the day an admin/demo
  mint endpoint ships; until then TC-381 pins the contract negatives only.
- **Card-leg capture** — `…/tab/capture-terminal-intent` needs a physical
  reader to take a `card_present` PaymentIntent to `requires_capture`;
  create-intent validations + cancel are covered (TC-382), capture is
  device-lane coverage — see `docs/PHYSICAL_TEST_LEDGER.md`.
- Register cash-drop, peer-to-peer handover, and manager-approval gates
  (void / refund / comp / discount), capability-gated by `staffRole`. (Register
  OPEN **and CLOSE**, staff sessions, and the drawer-exclusivity lock are now
  covered by the 03 + 08 harnesses; tablet-initiated cancel is covered by
  TC-383 — https://github.com/Restaunax/Automation/issues/15 can close.)

- **`20-courier-contact.spec.ts` (TC-1804..1806)** — no courier PIN, contact number
  or Uber help block on any customer view of an order, and `replace-courier` refused
  across tenants and on a kiosk. The customer check is only real against a LOCAL
  backend with `COURIER_SEED_DATABASE_URL` set; see the file header.

- **`24-app-version-force-update.spec.ts` (TC-1951..1953)** — the public app-version
  lookup: the owner, staff and customer apps never get `forceUpdate` true (it would
  block people already up to date); an enabled POS row always does (the POS enforces
  its minimum only then). Read-only.

- **`25-gift-card-care.spec.ts` (TC-2024..2033, TC-2050)** — the register finds a
  gift card and cashes a balance out (RestauNax `feat/owner-gift-cards`; gated by
  `RELEASED_ON_QA.ownerGiftCards`, so it skips with the gate's reason until the
  backend is on QA). Own throwaway tenant (`createSecondOwner`, Stripe TEST, gift
  cards on with cash + physical activation) + a REGISTER device
  (`tabletStaffSignIn` → `X-Staff-Session`) + four people: the owner (MANAGER), a
  cashier, a cashier without `SELL_GIFT_CARDS`, and a shift lead granted
  `MANAGE_GIFT_CARDS`; a $25 cash-sold, a $40 web and a $15 imported card, plus a
  stranger tenant's card. Proves: any staff finds a card, unknown and foreign
  codes answer the same 404; the old lookup still answers; a cashier who may not
  sell is stopped before money moves; freeze needs MANAGE_GIFT_CARDS; resend
  needs selling rights; which balances can be cashed out; cash-out pays the whole
  balance once and a retry replays the original (checked before the drawer and
  eligibility); the drawer expects the cash that left; the day close lists gift
  cards sold and cashed out apart from sales; cash-out needs an open drawer.
  Cleanup in `afterAll`: the device is deactivated, seeded cards recorded for
  cleanup, the tenants deleted. Not yet run against a live backend.

- **`26-send-receipt.spec.ts` (TC-2068..2075)** — staff, owners and a kiosk send the
  receipt of any paid order (RestauNax `feat/send-receipt`,
  `docs/features/RECEIPTS.md`). Own throwaway tenant + a stranger tenant, a REGISTER
  device (owner PIN session, open drawer) and a KIOSK device. Orders are paid in cash
  through an open check and `settle-cash`. Covers: a 30-day-old order emails (POS door),
  the kiosk's 24h limit and a register's missing staff session (401 `sessionRequired`),
  the kiosk's email being the receipt email with View receipt + Download PDF (Mailpit,
  gated by `RELEASED_ON_QA.kioskReceiptEmail`),
  a refunded order and its `/r/` page, an open check refused, the 4th send in an hour
  (429), another restaurant's owner (403 on send, history, PDF), the PDF (content type,
  `%PDF-`, no Stripe fee or "Net to you", text checked with `pdftotext` when on PATH), the PDF
  of an open check refused (400, TC-2077), and owner search by card last 4 and by amount. The
  hourly per-restaurant and per-recipient caps (`RATE_LIMITED`) are backend unit tests only. Runs on QA and locally (gated by
  `RELEASED_ON_QA.sendReceipt`). The backdated order, the refund row (TC-2070)
  and `cardLast4` go through the backend's test support (`utils/e2eSupport.ts`,
  gated by `RELEASED_ON_QA.e2eSupport`); the rest needs no Stripe. The email is checked
  in Mailpit when `MAILPIT_BASE_URL` is set. SMS is asserted only on refusal. The
  portal half is
  `dashboard/owner/order-receipt-download.spec.ts` (TC-2076). Run with
  `playwright.local.config.ts` (no global setup).

- **`27-receipt-storefront.spec.ts` (TC-2078..2081)** — the receipt link opens on the
  restaurant's own storefront (RestauNax `feat/send-receipt` addendum). API: `GET
/api/public/receipts/:token` (200 shape without customer contact; unknown and malformed
  tokens answer the same 404), the emailed View receipt link host (storefront
  `/receipt/<token>` vs the API host's `/r/<token>`, PDF always on the API host), and the
  template-wind and template-lima receipt pages (Receipt # once, total, Download PDF;
  unknown token "couldn't find"). Gated by `RELEASED_ON_QA.receiptStorefront`, `@receipt-storefront`.
  Token from the backend's test support or the Mailpit email. Lima's slug path needs the
  built `server.ts` locally (see TEST_CASES.md). Run with `playwright.local.config.ts`.

- **`28-shift-change.spec.ts` (TC-2150..2159)** — shift change: the cash drawer, open
  checks and clocking out (RestauNax #1239, device-in-store #329). Own throwaway tenant
  with table service on, one REGISTER device, the owner as manager and two plain STAFF
  members minted on the tablet. A cashier starts, counts and closes their own drawer with
  no manager (`@smoke`); clock-out and `POST /staff/clock-out-check` answer 409
  `STAFF_DRAWER_OPEN` while a drawer is in the person's name, and a manager (never the
  person themselves) approves leaving it; register status says what the last count left,
  the open compares the starting cash with it, and "count required" hides the amount;
  Close now, count later (off by default, then pull the tray, clock out, a manager counts
  it); 409 `STAFF_OPEN_CHECKS` with the list of checks, `POST /staff/give-checks`
  (`@smoke`), checks asked about before the drawer, and one PIN never read as two
  approvals. No Stripe and no entitlement needed.

- **`29-shift-change-follow-ups.spec.ts` (TC-2160..2166)** — the two shift-change
  follow-ups (RestauNax #1243, device-in-store #333). Own throwaway tenant with table
  service and "Close now, count later" on. Give ONE open check to another server with
  `PATCH /api/tablet/orders/:orderId/tab/server`: your own check needs no PIN (`@smoke`),
  someone else's answers 400 `STAFF_PIN_REQUIRED` (`APPROVE_CLOCK_IN`) until a manager's
  PIN is sent or a manager is signed in, and "already theirs" is said before any PIN.
  Count a waiting tray from the dashboard (`GET` and `POST
/restaurant/:id/registers/pending-counts`): the list never carries the expected amount,
  the count answers it (`@smoke`), a tray is counted once, and the person who held it is
  refused. The last case is a whole shift in numbers: three cash sales, the tray
  pulled at shift change, the next cashier on the same register, and the count from the
  dashboard $2 short. No Stripe and no entitlement needed.

- **`30-big-party-tables.spec.ts` (TC-2353..2356)** — big parties across joined tables
  (RestauNax feat/big-party-tables; gated `bigPartyTables`, `@big-party-tables`). Own
  throwaway tenant with table service and Reservations. `POST /tables/:tableId/join-tables`
  on a seated walk-in and on a check with nobody seated (409 `TABLE_NOT_SEATED`,
  `RESERVATION_CONFLICT`), `PUT /reservations/:id/party-tables` add and remove (409
  `PARTY_CHECK_TABLE_REQUIRED`), `POST /tables/seat-check` warning about a booking only
  touching tables on the floor plan fit and saying nothing once it sits, and 403
  `RESERVATIONS_NOT_ENABLED` for all three without the add-on.

- **`32-one-order-one-payment.spec.ts` (TC-2506..2510)** — an order is paid once and
  gives back only what it took (RestauNax feat/saved-cards-checkout; gated
  `savedCardsBackend`, `@one-charge`). Own throwaway tenant; cash and gift cards only.
  The counter takes a part of a placed order (`tab/settle-cash`) and the pay link
  (`/api/voice/order/:id/:token`) refuses the rest; `mark-paid` records only what is
  left; `modify` below what was taken pays a gift card back before cash and
  `record-cash-refund` works once; `cancel-order` returns only what the card still
  paid; neither status endpoint closes a paid order; a repeated $0 website order is
  one order.

## 09-dual-pricing.spec.ts

Dual pricing v2 (per-item cash tier) at the API level, on its OWN throwaway
tenant — the one-time menu conversion stamps the restaurant, so it can never
run on the shared seed. Backend restaunax #683 is on QA (first green run
2026-08-29; all of TC-484..493 live). Figures come from Bella Cucina's printed menu (13.40 ↔ 12.95, 3.11 ↔ 3.00 at
a 3.5% card markup); see `restaunax/docs/features/DUAL_PRICING.md`.
