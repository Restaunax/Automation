import { defineConfig, devices } from "@playwright/test";
import * as dotenv from "dotenv";
import * as path from "path";

/**
 * Local-stack runs: your own backend + dashboard, never QA or production.
 *
 *   npx playwright test -c playwright.local.config.ts <spec files>
 *
 * - Secrets and URLs come from the git-ignored `.env.local` (then `.env` for
 *   anything it leaves out). Never commit either.
 * - No globalSetup / globalTeardown: those log the shared QA actors in and
 *   hard-delete their sweeps. Run only self-contained specs here (ones that
 *   mint their own tenant), as RUNNING_TESTS.md → "Local run" lists.
 * - KEEP_TEST_DATA defaults to true: a developer's database never loses rows.
 * - Refuses to start unless BACKEND_URL and FRONTEND_URL are localhost;
 *   TEMPLATE_WIND_URL is forced to a local wind (default :3411) and
 *   LIMA_ORDERING_URL to a local lima server (default :3412).
 */
dotenv.config({ path: path.resolve(__dirname, ".env.local") });
dotenv.config({ path: path.resolve(__dirname, ".env") });

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:9000";
const FRONTEND_URL = process.env.FRONTEND_URL ?? "http://localhost:5173";
process.env.BACKEND_URL = BACKEND_URL;
process.env.FRONTEND_URL = FRONTEND_URL;
process.env.KEEP_TEST_DATA ??= "true";
// Storefront specs (e.g. 17-customer-account-wind) drive a LOCAL
// template-wind dev server only: a QA site in .env would talk to QA's backend.
const windEnv = process.env.TEMPLATE_WIND_URL ?? "";
process.env.TEMPLATE_WIND_URL = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(
  windEnv
)
  ? windEnv
  : "http://localhost:3411";
// Likewise lima (16-customer-account-lima): its built server.js, which does
// the slug addressing a bare `vite` dev server cannot (RUNNING_TESTS.md).
const limaEnv = process.env.LIMA_ORDERING_URL ?? "";
process.env.LIMA_ORDERING_URL = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(
  limaEnv
)
  ? limaEnv
  : "http://localhost:3412";

for (const [name, url] of [
  ["BACKEND_URL", BACKEND_URL],
  ["FRONTEND_URL", FRONTEND_URL],
] as const) {
  const host = new URL(url).hostname;
  if (host !== "localhost" && host !== "127.0.0.1")
    throw new Error(
      `playwright.local.config.ts runs against a local stack only: ${name} is ${url}`
    );
}

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  // Each file mints its own tenant; two at a time keeps a laptop backend calm.
  workers: 2,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL: FRONTEND_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "dashboard",
      testDir: "./tests/dashboard",
      use: { ...devices["Desktop Chrome"], baseURL: FRONTEND_URL },
    },
    {
      name: "pos",
      testDir: "./tests/pos",
      use: { ...devices["Desktop Chrome"], baseURL: FRONTEND_URL },
    },
    {
      // Customer specs that mint their own tenants: API-only (e.g.
      // 16-customer-account-api), or a local template-wind dev server pinned
      // per page through its /api/config (17-customer-account-wind,
      // RUNNING_TESTS.md).
      name: "customer",
      testDir: "./tests/customer",
      use: { ...devices["Desktop Chrome"], baseURL: FRONTEND_URL },
    },
    {
      // Lima specs that mint their own tenant and ordering slug (e.g.
      // 16-customer-account-lima) against a local lima server.
      name: "customer-lima",
      testDir: "./tests/customer-lima",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: process.env.LIMA_ORDERING_URL,
      },
    },
  ],
});
