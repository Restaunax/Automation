/**
 * app-problems.spec.ts — HQ > Errors > App errors (RestauNax
 * docs/superpowers/specs/2026-12-26-app-problem-reporting-design.md, Task 12;
 * the page itself: 2026-12-26-hq-errors-page-design.md).
 * TC-2518 → TC-2519. Tag `@app-problems`. The websites' side is
 * tests/customer/24-app-problems-wind.spec.ts and
 * tests/customer-lima/24-app-problems.spec.ts.
 *
 *   TC-2518  three people hit the same problem (three sessions, sent through
 *            the public endpoint the way the ordering app sends them): HQ
 *            shows ONE row with 3 people; opening it and marking it Fixed
 *            with a note saves, and the problem reads Fixed with that note
 *   TC-2519  a non-admin is refused: an owner gets 403 on the list, the
 *            detail and the status change; no token gets 401
 *
 * Data: the reports name no restaurant and use a run-unique screen
 * (`e2e_<run>`) and code, so the row is this run's alone. Reports have no
 * delete endpoint (they are kept 90 days, the problem 180 after its last
 * report), so this run's problem stays in HQ's list, marked Fixed.
 * NOTE: three sessions of a customer app in 30 minutes is exactly the
 * alert threshold, so the backend writes one `app_problem_alert` log line
 * for this problem per run (at most once per 6 hours per problem; each run's
 * screen is new). Its name starts with `e2e_`.
 *
 * Gated: `RELEASED_ON_QA.appProblems` (backend) and `appProblemsDashboard`
 * (the screen). Until they are on QA these cases SKIP.
 */
import * as allure from "allure-js-commons";
import { test, expect, type Browser } from "@playwright/test";

import {
  adminCreateUser,
  apiLogin,
  apiRequestRaw,
} from "../../../utils/apiHelper";
import {
  getAppProblemRaw,
  listAppProblemsRaw,
  patchAppProblemRaw,
  problemBatch,
  sendProblemBatchRaw,
  waitForHqProblem,
} from "../../../utils/appProblems";
import { loginViaUi } from "../../../utils/auth";
import {
  probeAppProblems,
  probeAppProblemsDashboard,
  requireRelease,
} from "../../../utils/releaseGate";
import {
  generateRunId,
  generateUserEmail,
  recordUserForCleanup,
} from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const APP_PROBLEMS_URL = "/admin?tab=system&section=errors";

// admin.json → errorsPage.* and appProblems.* (EN)
const TXT = {
  title: "Errors",
  tab: "App errors",
  fixed: "Fixed",
  open: "Open",
  noteFixed: "What was fixed",
  save: "Save",
  saved: "Saved.",
};

test.describe("HQ — App errors @app-problems", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set"
  );

  const runId = generateRunId();
  const screen = `e2e_${runId}`.toLowerCase();
  const code = `E2E_HQ_${runId}`.toUpperCase();
  let adminToken = "";
  let backendHasIt = false;
  let dashboardHasIt = false;

  test.beforeAll(async () => {
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    backendHasIt = await probeAppProblems();
    dashboardHasIt = await probeAppProblemsDashboard();
  });

  test.beforeEach(async () => {
    await allure.label("feature", "App problem reporting");
    await allure.label("severity", "normal");
    requireRelease("appProblems", backendHasIt);
  });

  test("TC-2518: three people's reports show as one problem with 3 people, and HQ marks it Fixed", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    requireRelease("appProblemsDashboard", dashboardHasIt);

    let problemId = "";
    await allure.step("Three sessions report the same problem", async () => {
      for (let i = 0; i < 3; i++) {
        const status = await sendProblemBatchRaw(
          problemBatch({ screen, action: "place_order", code })
        );
        expect(status, "the endpoint always answers 204").toBe(204);
      }
      const row = await waitForHqProblem(
        adminToken,
        (r) => r.screen === screen,
        {
          app: "ordering-app",
          until: (r) => r.people === 3,
        }
      );
      expect(row).toMatchObject({
        app: "ordering-app",
        kind: "ERROR_SHOWN",
        action: "place_order",
        code,
        people: 3,
        times: 3,
        status: "OPEN",
      });
      problemId = row.id;
    });

    const session = await loginViaUi(
      browser as Browser,
      ADMIN_EMAIL,
      ADMIN_PASSWORD
    );
    const page = session.page;
    try {
      await allure.step("HQ lists ONE row for it, with 3 people", async () => {
        await page.goto(APP_PROBLEMS_URL, { waitUntil: "domcontentloaded" });
        await expect(
          page.getByRole("heading", { name: TXT.title, exact: true }).first()
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          page.getByRole("tab", { name: TXT.tab, selected: true })
        ).toBeVisible();
        const rows = page
          .getByTestId("app-problem-row")
          .filter({ hasText: screen });
        await expect(rows).toHaveCount(1, { timeout: 30_000 });
        // What failed · App · People affected · Restaurants · Times …
        await expect(rows.locator("td").nth(2)).toHaveText("3");
        await expect(rows.locator("td").nth(4)).toHaveText("3");
        await expect(rows).toContainText(TXT.open);
        await rows.click();
      });

      await allure.step("Open it and mark it Fixed with a note", async () => {
        await expect(page).toHaveURL(new RegExp(`problem=${problemId}`));
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(screen);
        await dialog.getByRole("radio", { name: TXT.fixed }).check();
        await expect(dialog.getByText(TXT.noteFixed)).toBeVisible();
        await dialog
          .locator("#app-problem-note")
          .fill(`Fixed in the e2e run ${runId}`);
        await dialog.getByRole("button", { name: TXT.save }).click();
        await expect(dialog.getByText(TXT.saved)).toBeVisible({
          timeout: 15_000,
        });
      });

      await allure.step("The problem reads Fixed, with the note", async () => {
        const detail = await getAppProblemRaw(adminToken, problemId);
        expect(detail.status).toBe(200);
        expect(detail.data.data?.problem).toMatchObject({
          status: "FIXED",
          statusNote: `Fixed in the e2e run ${runId}`,
        });
        expect(detail.data.data?.problem.fixedAt).toBeTruthy();
        // Gone from the default (Open) list, listed under Fixed.
        const open = await listAppProblemsRaw(adminToken, {
          status: "OPEN",
          app: "ordering-app",
          days: 1,
          pageSize: 100,
        });
        expect(
          (open.data.data?.problems ?? []).some((r) => r.id === problemId)
        ).toBe(false);
        await page.goto(`${APP_PROBLEMS_URL}&status=FIXED`, {
          waitUntil: "domcontentloaded",
        });
        const row = page
          .getByTestId("app-problem-row")
          .filter({ hasText: screen });
        await expect(row).toHaveCount(1, { timeout: 30_000 });
        await expect(row).toContainText(TXT.fixed);
      });
    } finally {
      await session.context.close();
    }
  });

  test("TC-2519: a non-admin is refused the App problems routes", async () => {
    const email = generateUserEmail("appprobowner");
    const password = `Automation!AppProb-${runId}`;
    recordUserForCleanup(email);
    await adminCreateUser(adminToken, {
      firstName: "Auto",
      lastName: "AppProblems",
      email,
      password,
      role: "OWNER",
    });
    const ownerToken = (await apiLogin(email, password)).accessToken;

    // Any id: the role check comes before the lookup.
    const anyId = "00000000-0000-4000-8000-000000000000";
    const list = await listAppProblemsRaw(ownerToken, { days: 1 });
    expect(list.status, "owner: list").toBe(403);
    const detail = await getAppProblemRaw(ownerToken, anyId);
    expect(detail.status, "owner: detail").toBe(403);
    const patch = await patchAppProblemRaw(ownerToken, anyId, {
      status: "IGNORED",
    });
    expect(patch.status, "owner: status change").toBe(403);

    const anonymous = await apiRequestRaw(
      "GET",
      "/api/admin/app-problems?days=1"
    );
    expect(anonymous.status, "no token").toBe(401);
  });
});
