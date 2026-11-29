/**
 * publish-results.ts
 *
 * Runs AFTER the Playwright suite in CI (step is `if: always()`). Reads the JSON
 * reporter output and says what happened, in two places:
 *
 *   - the run's Summary tab (GITHUB_STEP_SUMMARY): counts per project, every
 *     failed and flaky test, and "did not finish" when the suite was stopped
 *     before it wrote results.json (a timeout);
 *   - Slack, when SLACK_WEBHOOK_URL is set: the nightly posts every day (pass
 *     or fail, so a missing message is itself a signal); every other run posts
 *     only when it failed or did not finish. A run superseded by a mid-run
 *     deploy never alerts (those failures aren't real).
 *
 * Best-effort: it never fails the CI job. The test step already reflects
 * pass/fail.
 *
 * (Until 2026-11 this also POSTed rows to a backend ingest endpoint for a
 * Grafana dashboard. The endpoint was removed in 2026-07, and the script
 * returned early when its secrets were unset, so the Slack alert never ran
 * either. Trend history is the Allure report on GitHub Pages.)
 *
 * Env:
 *   SLACK_WEBHOOK_URL  optional Slack incoming webhook
 *   E2E_TRIGGER        qa-deploy | wind-deploy | nightly | manual (default "manual")
 *   LANE               full | smoke | targeted (default "full")
 *   REPORT_URL         hosted Allure report for this run, when one was published
 *   GITHUB_* (Actions-provided): RUN_ID, REPOSITORY, SERVER_URL, STEP_SUMMARY
 */

import * as fs from "fs";
import * as path from "path";

import { BACKEND_URL } from "../utils/apiHelper";
import { readProcessStartedAt, wasSuperseded } from "../utils/deployGuard";
import { STATE_FILE } from "../utils/testData";

const RESULTS_PATH = path.resolve(__dirname, "..", "results.json");

// ── Playwright JSON reporter shape (only the fields we read) ─────────────────
interface PwResult {
  status?: string; // passed | failed | skipped | timedOut | interrupted
  duration?: number;
  retry?: number;
  errors?: { message?: string }[];
}
interface PwTest {
  projectName?: string;
  status?: string; // expected | unexpected | flaky | skipped
  results?: PwResult[];
  annotations?: { type?: string; description?: string }[];
}
interface PwSpec {
  title?: string;
  file?: string;
  tests?: PwTest[];
}
interface PwSuite {
  specs?: PwSpec[];
  suites?: PwSuite[];
}
interface PwReport {
  stats?: {
    startTime?: string;
    duration?: number;
    expected?: number;
    unexpected?: number;
    flaky?: number;
    skipped?: number;
  };
  suites?: PwSuite[];
}

const ANSI = new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g");
const stripAnsi = (s: string): string => s.replace(ANSI, "");

type RunStatus = "passed" | "failed" | "superseded" | "did-not-finish";

/** Post to Slack. The caller decides whether this run should post at all. */
async function postSlack(text: string): Promise<void> {
  const webhook = process.env.SLACK_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.warn("[publish-results] Slack notify failed (ignoring):", e);
  }
}

/**
 * The nightly posts every day; any other run only when it needs attention.
 * A superseded run never posts.
 */
export function shouldPostToSlack(trigger: string, status: RunStatus): boolean {
  if (status === "superseded") return false;
  if (trigger === "nightly") return true;
  return status === "failed" || status === "did-not-finish";
}

function writeStepSummary(markdown: string): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  try {
    fs.appendFileSync(file, markdown + "\n");
  } catch (e) {
    console.warn("[publish-results] step summary write failed (ignoring):", e);
  }
}

/** Recursively collect every spec across the suite tree. */
function collectSpecs(suites: PwSuite[]): PwSpec[] {
  const out: PwSpec[] = [];
  for (const s of suites) {
    if (s.specs) out.push(...s.specs);
    if (s.suites) out.push(...collectSpecs(s.suites));
  }
  return out;
}

/**
 * Why a test was skipped, in words. Three kinds reach here:
 *  - a skip with a reason (test.skip(condition, "why")): the reason;
 *  - test.fixme with no reason: a known gap, parked on purpose;
 *  - no annotation at all: the test never started, because an earlier test
 *    in its serial file failed (Playwright's "did not run").
 */
export function skipReasonOf(t: {
  annotations?: { type?: string; description?: string }[];
}): string {
  const marks = (t.annotations ?? []).filter(
    (a) => a.type === "skip" || a.type === "fixme"
  );
  const said = marks.map((a) => a.description).find((d) => d && d.length > 0);
  if (said) return said;
  if (marks.some((a) => a.type === "fixme"))
    return "marked fixme: a known gap (see the comment in the spec)";
  if (marks.length === 0)
    return "did not run: an earlier test in this file failed";
  return "(no reason recorded)";
}

/** Map Playwright's per-test outcome to our row status. */
function rowStatus(test: PwTest): "passed" | "failed" | "skipped" | "flaky" {
  switch (test.status) {
    case "expected":
      return "passed";
    case "flaky":
      return "flaky";
    case "skipped":
      return "skipped";
    default:
      return "failed"; // unexpected / interrupted / anything else
  }
}

async function main(): Promise<void> {
  const trigger = process.env.E2E_TRIGGER ?? "manual";
  const lane = process.env.LANE ?? "full";
  const reportUrl = process.env.REPORT_URL || null;
  const runId = process.env.GITHUB_RUN_ID;
  const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
  const repo = process.env.GITHUB_REPOSITORY ?? "Restaunax/Automation";
  const ghRunUrl = runId ? `${server}/${repo}/actions/runs/${runId}` : null;
  const label = `QA E2E (${trigger}, ${lane})`;
  const links =
    (ghRunUrl ? `\nRun: ${ghRunUrl}` : "") +
    (reportUrl ? `\nReport: ${reportUrl}` : "");

  // Playwright writes results.json when the run ENDS. No file means the suite
  // was stopped first (the step timeout, a cancelled job) or never started
  // (install failure). Either way nothing below can be trusted as complete,
  // so say so loudly instead of staying silent.
  if (!fs.existsSync(RESULTS_PATH)) {
    const text =
      `${label} did not finish: the suite was stopped before it wrote its ` +
      `results, so some tests never ran. Any report for this run is partial.`;
    console.warn(`[publish-results] ${text}`);
    writeStepSummary(`### :warning: ${text}\n`);
    if (shouldPostToSlack(trigger, "did-not-finish"))
      await postSlack(`:warning: ${text}${links}`);
    return;
  }

  const report = JSON.parse(fs.readFileSync(RESULTS_PATH, "utf-8")) as PwReport;
  const stats = report.stats ?? {};

  // Per-test rows.
  const specs = collectSpecs(report.suites ?? []);
  const results = specs.flatMap((spec) =>
    (spec.tests ?? []).map((test) => {
      const status = rowStatus(test);
      const attempts = test.results ?? [];
      const durationMs = Math.round(
        attempts.reduce((sum, r) => sum + (r.duration ?? 0), 0)
      );
      const retries = attempts.length > 0 ? attempts.length - 1 : 0;
      const errorMessage =
        attempts
          .flatMap((r) => r.errors ?? [])
          .map((e) => (e.message ? stripAnsi(e.message) : ""))
          .find((m) => m.length > 0) ?? null;
      const tcId = spec.title?.match(/\bTC-\d+\b/)?.[0] ?? null;
      return {
        project: test.projectName ?? "unknown",
        specFile: spec.file ?? "unknown",
        testTitle: spec.title ?? "unknown",
        tcId,
        status,
        durationMs,
        retries,
        errorMessage: errorMessage ? errorMessage.slice(0, 4000) : null,
      };
    })
  );

  // Skip visibility: several tests self-skip at RUNTIME on live external state
  // (delivery availability, Google Places, gift-card balance) or missing env.
  // A permanently-skipping test looks like coverage on a green board, so list
  // every skipped test + its annotation reason in the CI log where it's
  // reviewable, not just a bare count.
  const skippedRows = specs.flatMap((spec) =>
    (spec.tests ?? [])
      .filter((t) => rowStatus(t) === "skipped")
      .map((t) => {
        const reason = skipReasonOf(t);
        return `  - ${spec.title ?? "unknown"} [${spec.file ?? "?"}] — ${reason}`;
      })
  );
  if (skippedRows.length) {
    console.log(
      `[publish-results] ${skippedRows.length} skipped test(s) this run:\n` +
        skippedRows.join("\n")
    );
  }

  const passed = stats.expected ?? 0;
  const failed = stats.unexpected ?? 0;
  const flaky = stats.flaky ?? 0;
  const skipped = stats.skipped ?? 0;
  const total = passed + failed + flaky + skipped;

  // Superseded? Compare the process start recorded at setup with now. A deploy
  // that restarted the backend mid-run invalidates the failures.
  let supersededByDeploy = false;
  try {
    if (fs.existsSync(STATE_FILE)) {
      const state = JSON.parse(fs.readFileSync(STATE_FILE, "utf-8")) as {
        processStartedAt?: number | null;
      };
      const before = state.processStartedAt ?? null;
      const after = await readProcessStartedAt(BACKEND_URL);
      supersededByDeploy = wasSuperseded(before, after);
    }
  } catch (e) {
    console.warn("[publish-results] supersede check failed (ignoring):", e);
  }

  const runStatus: RunStatus = supersededByDeploy
    ? "superseded"
    : failed > 0
      ? "failed"
      : "passed";

  const durationMin = Math.round((stats.duration ?? 0) / 60_000);

  // Per-project counts: a project with 0 tests in a full run is a hole, and
  // this table is where it shows.
  const byProject = new Map<string, Record<string, number>>();
  for (const r of results) {
    const row = byProject.get(r.project) ?? {
      passed: 0,
      failed: 0,
      flaky: 0,
      skipped: 0,
    };
    row[r.status] = (row[r.status] ?? 0) + 1;
    byProject.set(r.project, row);
  }
  const failedRows = results.filter((r) => r.status === "failed");
  const flakyRows = results.filter((r) => r.status === "flaky");
  const line = (r: (typeof results)[number]): string =>
    `- [${r.project}] ${r.testTitle} (${r.specFile})`;

  const icon =
    runStatus === "passed" ? ":white_check_mark:" : ":rotating_light:";
  const headline =
    `${label} ${runStatus}: ${passed} passed, ${failed} failed, ` +
    `${flaky} flaky, ${skipped} skipped of ${total} in ${durationMin} min`;

  writeStepSummary(
    [
      `### ${icon} ${headline}`,
      "",
      "| Project | Passed | Failed | Flaky | Skipped |",
      "| --- | ---: | ---: | ---: | ---: |",
      ...[...byProject.entries()].map(
        ([name, c]) =>
          `| ${name} | ${c.passed} | ${c.failed} | ${c.flaky} | ${c.skipped} |`
      ),
      "",
      ...(failedRows.length
        ? [`**Failed (${failedRows.length})**`, "", ...failedRows.map(line), ""]
        : []),
      ...(flakyRows.length
        ? [
            `<details><summary>Flaky: passed on retry (${flakyRows.length})</summary>`,
            "",
            ...flakyRows.map(line),
            "",
            "</details>",
            "",
          ]
        : []),
      ...(skippedRows.length
        ? [
            `<details><summary>Skipped (${skippedRows.length})</summary>`,
            "",
            ...skippedRows.map((s) => s.trim()),
            "",
            "</details>",
            "",
          ]
        : []),
    ].join("\n")
  );
  console.log(`[publish-results] ${headline}`);

  if (shouldPostToSlack(trigger, runStatus)) {
    const shown = failedRows.slice(0, 15).map(line);
    const more =
      failedRows.length > shown.length
        ? [`…and ${failedRows.length - shown.length} more`]
        : [];
    await postSlack(
      [`${icon} ${headline}`, ...shown, ...more].join("\n") + links
    );
  }
}

// Never fail the CI job on a telemetry error. (Guarded so the unit test can
// import shouldPostToSlack without running the script.)
if (require.main === module)
  main().catch((e) => {
    console.warn("[publish-results] unexpected error (ignoring):", e);
  });
