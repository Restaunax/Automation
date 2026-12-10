import * as allure from "allure-js-commons";
import { test, expect } from "../../../../fixtures/base";
import { apiLogin, BACKEND_URL } from "../../../../utils/apiHelper";
import { requireRelease } from "../../../../utils/releaseGate";

/**
 * QA "Run a day" (back-office audit W0:SIM-1..6): the simulator's daily check,
 * read through the HQ API, proves the realistic, lawful week every day.
 *
 * - Every run says how it was played: LIVE (the automatic day, across the
 *   opening hours) or MANUAL (a compressed button press).
 * - The checks added with the live day are never red for a day played after
 *   the fix shipped: lawful wages after tips, POS punches with no sweeps, no
 *   minutes-long shifts, no tips to the manager, sales spread over the day,
 *   tip-outs with receivers.
 * - The reference tax-rate check is at worst amber: the simulator never
 *   changes an owner's rate, it only shows the difference.
 *
 * - TC-1535 (Stage 6, W0:SIM-10..12): every day the simulator checked with
 *   the Stage 6 rules carries all of them — volume vs plan, labour %, cash
 *   tips declared, the overnight shift, the unclosed day's reminder and
 *   provisional books, the void after payment, the item refund's tax, the
 *   split-check tips and the after-midnight sales — each as text. A rule
 *   that doesn't apply that day still shows (grey, "not checked"). Read-only:
 *   it never runs the simulator.
 *
 * Days before QA_SIM_LIVE_SINCE (default 2026-11-02, the first full live
 * day) are left out: they were played by the old simulator.
 *
 * A day in BROKEN_DAYS is left out too: the simulator itself broke that day,
 * the cause is fixed, and a played day can't be played again, so its red
 * checks never go away. Add a day here only with the fix that ended it.
 */
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const LIVE_SINCE = process.env.QA_SIM_LIVE_SINCE ?? "2026-11-02";

/**
 * Days the simulator broke, with the fix. 2026-12-08: the POS began refusing
 * a clock-out while the person holds the cash drawer; on the cashier day Sam
 * could not clock out, so the day never closed and Sam's old shift ran on
 * (RestauNax #1259 has the manager approve leaving the drawer open).
 */
const BROKEN_DAYS: Record<string, string> = {
  "2026-12-08": "RestauNax #1259",
};

const NEVER_RED = [
  "payroll.minWage",
  "time.ordersSpread",
  "time.punchSource",
  "time.shortShift",
  "tips.managerReceives",
  "tips.noReceiverDays",
];

/** The Stage 6 simulator checks (restaunax qaSim/verify/rules/scenarios.ts). */
const STAGE6_CHECKS = [
  "close.volume",
  "time.laborPercent",
  "tips.cashDeclared",
  "time.openOvernight",
  "close.reminderSent",
  "books.provisionalPosted",
  "close.voidAfterPayment",
  "tax.refundNetted",
  "tips.splitLegs",
  "close.lateSales",
];

interface CheckLine {
  check: string;
  businessDate: string;
  verdict: "OK" | "WAITING" | "WRONG" | "NOT_APPLICABLE";
  code: string;
  text: string;
}
interface ChecksDetail {
  restaurantName: string;
  problems: CheckLine[];
  waiting: CheckLine[];
  ok: CheckLine[];
  notChecked: CheckLine[];
}
interface SimRow {
  restaurantId: string;
  restaurantName: string;
  enabled: boolean;
  lastRun: { status: string; trigger?: string } | null;
}

async function hqGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status, `GET ${path}`).toBe(200);
  const body = (await res.json()) as { data: T };
  return body.data;
}

test.describe(
  "Admin — QA Run a day: the live, lawful week",
  { tag: ["@demo"] },
  () => {
    let token = "";
    let rows: SimRow[] = [];

    test.beforeAll(async () => {
      // A check that can't sign in must fail, never pass silently.
      expect(ADMIN_EMAIL, "ADMIN_EMAIL is required").not.toBe("");
      expect(ADMIN_PASSWORD, "ADMIN_PASSWORD is required").not.toBe("");
      token = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      rows = await hqGet<SimRow[]>(token, "/api/admin/qa-sim/restaurants");
    });

    test("every run says how it was played (live day or compressed button press)", async () => {
      await allure.severity("normal");
      for (const r of rows) {
        if (!r.lastRun) continue;
        expect(["MANUAL", "AUTO", "LIVE"], r.restaurantName).toContain(
          r.lastRun.trigger
        );
      }
    });

    test("the live-day and lawful-wage checks are never red after the fix shipped", async () => {
      await allure.severity("critical");
      const enabled = rows.filter((r) => r.enabled);
      test.skip(
        enabled.length === 0,
        "No enrolled test restaurant on this environment"
      );
      const red: string[] = [];
      for (const r of enabled) {
        const d = await hqGet<ChecksDetail>(
          token,
          `/api/admin/qa-sim/checks/${r.restaurantId}`
        );
        for (const line of d.problems) {
          if (!NEVER_RED.includes(line.check)) continue;
          if (line.businessDate < LIVE_SINCE) continue;
          if (BROKEN_DAYS[line.businessDate]) continue;
          red.push(
            `${d.restaurantName} ${line.businessDate} ${line.check}: ${line.text}`
          );
        }
      }
      expect(red).toEqual([]);
    });

    test("the reference tax-rate check is at worst amber, and every line is text, not a key", async () => {
      await allure.severity("normal");
      for (const r of rows.filter((x) => x.enabled)) {
        const d = await hqGet<ChecksDetail>(
          token,
          `/api/admin/qa-sim/checks/${r.restaurantId}`
        );
        const all = [...d.problems, ...d.waiting, ...d.ok, ...d.notChecked];
        for (const line of all.filter(
          (l) => l.check === "tax.rateMatchesState"
        )) {
          expect(
            line.verdict,
            `${d.restaurantName} ${line.businessDate}`
          ).not.toBe("WRONG");
        }
        for (const line of all) {
          expect(line.text, line.check).not.toMatch(/^api:|qaSim\.checks\./);
        }
      }
    });

    test("TC-1535: each day checked with the Stage 6 rules carries every one of them, as text", async () => {
      await allure.severity("normal");
      const enabled = rows.filter((r) => r.enabled);
      test.skip(
        enabled.length === 0,
        "No enrolled test restaurant on this environment"
      );
      let seen = false;
      const missing: string[] = [];
      for (const r of enabled) {
        const d = await hqGet<ChecksDetail>(
          token,
          `/api/admin/qa-sim/checks/${r.restaurantId}`
        );
        const all = [...d.problems, ...d.waiting, ...d.ok, ...d.notChecked];
        const byDate = new Map<string, Set<string>>();
        for (const line of all) {
          if (!STAGE6_CHECKS.includes(line.check)) continue;
          expect(line.text, line.check).not.toMatch(/^api:|qaSim\.checks\./);
          const set = byDate.get(line.businessDate) ?? new Set<string>();
          set.add(line.check);
          byDate.set(line.businessDate, set);
        }
        for (const [date, checks] of byDate) {
          seen = true;
          const absent = STAGE6_CHECKS.filter((c) => !checks.has(c));
          if (absent.length)
            missing.push(`${d.restaurantName} ${date}: ${absent.join(", ")}`);
        }
      }
      // Before the Stage 6 simulator reaches QA no day has these checks.
      requireRelease("simScenariosStage6", seen);
      expect(missing).toEqual([]);
    });
  }
);
