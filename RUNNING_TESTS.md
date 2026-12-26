# Running the Tests

Step-by-step instructions for setting up, running, and reading the results of
the Restaunax E2E suite. For conventions and how to _write_ tests, see
[`TEST_PLAN.md`](./TEST_PLAN.md).

---

## 1. One-time setup

Requires **Node 22+**. No Java needed unless you want Allure reports (see §4).

```bash
# --single-branch keeps the gh-pages report branch out of your clone
git clone --single-branch --branch qa https://github.com/Restaunax/Automation.git
npm install                          # dependencies + husky git hooks
npx playwright install chromium      # the only browser the suite uses
```

Create `.env` in the repo root with the QA credentials and URLs — the full
variable list is in [`TEST_PLAN.md`](./TEST_PLAN.md#environment-variables) and
[`CLAUDE.md`](./CLAUDE.md#environment-variables). Credentials are never
checked in; ask the team for the QA values.

> **Older clone with a ~14 GB `.git`?** Run `bash scripts/slim-clone.sh` — see
> [`docs/LOCAL_CLONE_STORAGE.md`](./docs/LOCAL_CLONE_STORAGE.md).

Sanity check the setup:

```bash
npm run typecheck
```

> **Heads-up:** the suite runs against the **shared QA environment**. Before a
> full run, make sure nobody else (or CI) is mid-run — two runs at once
> interfere with each other's data.

## 2. Run all tests

```bash
npm run test           # everything, headless (3 workers locally) — NO email sent
npm run test:headed    # same, with a visible browser
npm run test:ui        # interactive Playwright UI (pick & watch tests)
```

`globalSetup` logs in the owner/admin/employee sessions once before the run (it
sends **no** email); `globalTeardown` cleans up the data the run created.

> **Mail-sending tests run by default.** Tests tagged `@email` (demo, invite,
> password-reset, sign-up, gift-card purchases) send real mail to QA's
> self-hosted Mailpit sandbox. It's unmetered, so `npm test` and the nightly
> include them — the tags are just selectors:
>
> ```bash
> npm run test:email    # only the @email group
> npm run test:demo     # only the demo flow
> ```
>
> They need `MAILPIT_BASE_URL` (+ `MAILPIT_UI_USER` / `MAILPIT_UI_PASSWORD`) in
> `.env`; without it they skip. To see what a run actually sent, open the same
> inbox in a browser: **https://mail.qa.restaunax.com** (same credentials). It is
> SHARED — read it, never bulk-delete it.
>
> Full rationale + the "which command, when" table: TEST_PLAN → **Test execution
> strategy**.

Run a single project (app) only:

```bash
npx playwright test --project=dashboard   # Restaunax dashboard tests
npx playwright test --project=customer    # Template Wind storefront tests
npx playwright test --project=pos         # POS / order-lifecycle API tests
```

## 3. Run an individual test

By file:

```bash
npx playwright test tests/dashboard/owner/04-menu-management.spec.ts
```

By title or test-case ID (`--grep` matches describe/test titles):

```bash
npx playwright test --grep "TC-26"
npx playwright test --grep "Demo booking"
```

Combine with a visible browser while iterating:

```bash
npx playwright test tests/customer/02-checkout.spec.ts --headed
```

### Against a local stack (a change not on QA yet)

Point the run at your own backend + dashboard and keep the throwaway data:

```bash
BACKEND_URL=http://localhost:9000 FRONTEND_URL=http://localhost:5173 \
ADMIN_EMAIL=… ADMIN_PASSWORD=… OWNER_EMAIL=… OWNER_PASSWORD=… \
OWNER2_EMAIL= KEEP_TEST_DATA=true \
npx playwright test tests/pos/19-reservations-audit.spec.ts
```

`KEEP_TEST_DATA=true` turns the after-run deletes (`deleteTestRestaurant`,
`deleteTestMenuGroup`, `permanentlyDeleteMenuItemApi`) into no-ops — a
developer's local database must never lose rows. The admin/owner accounts
must exist in that database. Deploy-gated specs (`utils/releaseGate.ts`) run
for real here because their probe finds the change. `globalTeardown` still
hard-deletes its sweeps, so run only self-contained files (ones that mint
their own tenant) with a config that leaves `globalSetup`/`globalTeardown`
out.

### Reservation and receipt specs: Stripe test payments, ageing rows, texts

The reservation specs (`@reservations-phase4`: `tests/pos/06-*`, `20-*`, `22-*`,
`23-*`, `tests/dashboard/owner/37-*`) and the receipt specs (`tests/pos/26-*`,
`27-*`) need things no screen does: a deposit hold that expired, a check open
for seven hours, the wording of a text while SMS is off, a real Stripe test
charge and its webhook. They get them from the backend's test support
(`POST /api/e2e/:action`, RestauNax `docs/features/E2E_TEST_SUPPORT.md`) through
`utils/e2eSupport.ts` and `utils/stripeTestMode.ts`.

- It works on QA and on a local stack. The backend answers 404 in production.
- The suite holds no Stripe key and reaches no database. Nothing to set up
  beyond the usual `.env` (ADMIN login, `MAILPIT_BASE_URL`).
- Gate: `RELEASED_ON_QA.e2eSupport`. While it is off the tests skip where the
  route is missing; once on, a missing route fails them.
- A payment is confirmed with `pm_card_visa` / `pm_card_chargeDeclined`, or a
  test card in the real Payment Element. The webhook is the REAL event Stripe
  emitted, delivered to the backend's own `/api/stripe/webhook` and signed with
  the secret it runs with, so signature check, idempotency and routing all run.
  On QA Stripe delivers the same event itself too; the handler is idempotent.
- Each Stripe tenant gets its own real Custom test account
  (`createChargeableTestAccount`): dummy onboarding can't reach "charges
  enabled", because Stripe won't let the platform accept an Express account's
  ToS.
- `--grep-invert @slow` skips TC-1297, which waits up to 5 minutes for the real
  sweep.

**Guest flows** (`tests/customer/14-*`, `tests/customer-lima/19-*`) still need a
template dev server pinned to one tenant, so they run locally only:

```bash
npx tsx scripts/mint-reservation-guest-tenant.ts   # prints its id
# template-wind:  NEXT_PUBLIC_RESTAURANT_ID=<id> NEXT_PUBLIC_API_URL=http://localhost:9000 npx next dev -p 3411
# template-lima:  VITE_REACT_APP_RESTAURANT_ID=<id> VITE_REACT_APP_BACKEND_URL=http://localhost:9000 npx vite --port 5411 --strictPort
TEMPLATE_WIND_URL=http://localhost:3411 LIMA_ORDERING_URL=http://localhost:5411 \
  npx playwright test tests/customer/14-* tests/customer-lima/19-*
```

Set `E2E_SHOT_DIR` to keep screenshots.

**Website account** (`tests/customer/17-customer-account-wind.spec.ts`) pins
wind per page through its own `/api/config`, so the dev server needs NO
restaurant id, only the API URL (in wind's git-ignored `.env.local`):

```bash
# template-wind:  NEXT_PUBLIC_API_URL=http://localhost:9000 npx next dev -p 3411
npx playwright test -c playwright.local.config.ts --project=customer \
  tests/customer/17-customer-account-wind.spec.ts
```

The local config always points `TEMPLATE_WIND_URL` at a local wind (default
`http://localhost:3411`).

**Ordering-site account** (`tests/customer-lima/16-customer-account-lima.spec.ts`)
mints an ordering slug per restaurant and addresses lima by path slug, which
only lima's own server does (a bare `vite` dev server has no slug routing). So
build lima and run its server, with the API URL in lima's git-ignored
`.env.local` (`VITE_REACT_APP_BACKEND_URL=http://localhost:9000`, plus the
public Stripe `pk_test_…`):

```bash
# template-lima:  npm run build && PORT=3412 BACKEND_URL=http://localhost:9000 ORDERING_HOST=localhost node server.js
npx playwright test -c playwright.local.config.ts --project=customer-lima \
  tests/customer-lima/16-customer-account-lima.spec.ts
```

The local config always points `LIMA_ORDERING_URL` at a local lima (default
`http://localhost:3412`).

**Saved cards and one charge per order** (`@saved-cards`, `@one-charge`:
`tests/customer/20-*` to `23-*`, `tests/customer-lima/22-*`, `23-*`) mint their
own restaurants. They need the wind and lima servers above, built from
`feat/saved-cards-checkout`, plus:

- the backend with a Stripe TEST key and its webhook secret, and Redis; the
  test support (`/api/e2e/stripe`) delivers the payment events that Stripe
  can't send to localhost;
- the same account's `pk_test_…` in both websites
  (`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` in wind,
  `VITE_REACT_APP_STRIPE_PUBLISHABLE_KEY` in lima);
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` of an ADMIN in that database.

```bash
npx playwright test -c playwright.local.config.ts --grep "@saved-cards|@one-charge"
```

On a new, empty local database, six things stop these tests before they
start:

- **Role permissions.** The backend writes them to the database each time its
  normal server start runs, just after it begins to listen. If you start it any
  other way, run `initializePermissions()` once, or owners are refused.
- **`ENCRYPTION_KEY` of 64 characters.** The backend encrypts with it as 32
  bytes in hex and throws on any other length; make one with
  `openssl rand -hex 32`. The placeholder in the backend's `.env.example` is too
  short.
- **A mail target.** Giving the new owner their restaurant sends an email, and
  the call answers 500 when that fails. In the backend's environment set
  `EMAIL_SANDBOX_PROVIDER=mailpit`, `MAILPIT_SMTP_HOST=localhost` and
  `MAILPIT_SMTP_PORT=1025`, leave `ENABLE_LIVE_EMAIL` off, and run Mailpit (or
  any SMTP server that throws mail away) on that port.
- **The backend on 127.0.0.1.** The test support posts Stripe's events to
  `http://127.0.0.1:<PORT>` (9000 when `PORT` is not set), from inside the
  backend. A server bound only to `::1` or another address never gets them, and
  the orders stay unpaid.
- **`FRONTEND_URLS` with both websites.** The backend answers a browser only
  from addresses it knows: `http://localhost:3411,http://localhost:3412`, plus
  your dashboard's. Without them the pages load and every call fails.
- **`ORDERING_HOST=localhost` for lima's server**, as in the command above.
  Without it lima doesn't read the restaurant from the path. Leave its
  restaurant and chain ids unset: a pinned lima ignores the path too.

Stripe can't reach a local backend, and both websites say an order is confirmed
only once the backend has Stripe's event. The tests deliver it (`reportCharge` in
`utils/oneCharge.ts`), so call that before waiting for a confirmation. Don't run
`stripe listen` beside them: it hides a test that forgot.

These older checkout specs use QA's seed restaurant, so `globalSetup`, which the
local config leaves out, would normally prepare them:

| Spec                               | Needs                                                                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `customer/12-3ds-bank-check`       | The restaurant, a menu item, its owner's login (`OWNER_EMAIL` / `OWNER_PASSWORD`)                                                       |
| `customer/13-member-points`        | The same, plus a rewards program (100 points = $5) and an admin login                                                                   |
| `customer/18-sms-consent-api`      | The restaurant                                                                                                                          |
| `customer-lima/12-rewards-otp`     | The restaurant, a rewards program and its ordering slug                                                                                 |
| `customer-lima/16-3ds-bank-check`  | The restaurant, a menu item, its owner's login and its ordering slug                                                                    |
| `customer/16-customer-account-api` | Only the promo card part of TC-2270: `SEED_RESTAURANT_ID` with a website and supply shop items. Leave it unset and that part is skipped |

To run one locally, make such a restaurant (`mintCheckoutTenant`,
then `createRewardProgramRaw` and `ensureOrderingSlug` where the table asks)
and write it to the git-ignored `shared-state.tmp.json` (`writeSharedState` in
`utils/testData.ts`).

Wind must also know that this restaurant is its own. Plain `localhost` belongs to
none, and the `?restaurantId=` in the first address is lost on a full reload, so
checkout stays on "Calculating total…" (TC-917). Add the host name (`localhost`,
without the port) to the backend's `SiteDomain` table for that restaurant, or
start wind with `NEXT_PUBLIC_RESTAURANT_ID=<id>`. Add the row before starting
wind: it remembers an unknown host for 15 seconds. The specs that make their own
restaurant don't need this: they answer wind's `/api/config` themselves.

With `SKIP_RATE_LIMIT=true` the backend has no payment or sign-in limits, so
only a QA run shows that the tests stay inside them.

The `@saved-cards` files change HQ's website switch and put it back. Against
QA, don't run them from a laptop while CI runs: the lock works on one machine
only.

## 4. See the report

Two human-readable reports are generated on **every** run:

### Playwright HTML report (recommended — zero dependencies)

```bash
npm run report:html
```

Opens the latest run's report in your browser (local server, usually
`http://localhost:9323`): pass/fail per test, steps, errors, and — for
failures — the trace, screenshot, and video. Regenerated into
`playwright-report/` each run, so it always shows the most recent run.

### Allure report (needs Java)

```bash
npm run report
```

Generates and opens the Allure report from `allure-results/`. Richer history
and grouping features, but requires a Java runtime.

### CI results

- **Hosted report (easiest):** every CI run publishes an Allure report to GitHub
  Pages — **https://restaunax.github.io/Automation/nightly/** for the full suite
  (the site root redirects here) and
  **https://restaunax.github.io/Automation/wind-deploy/** for customer-project
  runs fired by template-wind deploys. One click shows the latest run's
  pass/fail, per-test steps, screenshots/traces on failures, and a Trend widget
  across runs — no download, no local server, no Java. A _failing_ run still
  publishes, and each run's Summary tab links to its report.
- **GitHub Actions artifacts** (the `e2e` workflow): the raw Allure report is
  also uploaded as a run artifact (14-day retention) as a backup; failure
  traces/screenshots on failure.
- **Run Summary tab:** every run lists its counts per project and each failed
  test, and says "did not finish" when the suite was stopped early.
- **Slack:** needs the `SLACK_WEBHOOK_URL` secret (not set as of 2026-11-29).
  With it, the nightly posts every day and other runs post on failure (never
  for a run superseded by a mid-run QA deploy).

> The old Grafana dashboard pipeline (`scripts/publish-results.ts` → backend
> ingest → Postgres → Grafana) was **backed out** (backend migration
> `remove_qa_test_results`) and the script no longer POSTs to it. Trend history now lives in the hosted report above — don't
> rebuild it.

## 5. Clean up artifacts

```bash
npm run clean    # removes allure-*/, playwright-report/, test-results/, results.json
```
