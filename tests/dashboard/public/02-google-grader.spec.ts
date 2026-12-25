/**
 * 02-google-grader.spec.ts: the Google Profile Grader, name only
 * (RestauNax docs/features/GOOGLE_GRADER.md; restaunax.com/grader/google).
 *
 * An owner types their restaurant's name, picks it, ticks "I run this
 * restaurant", and gets three letters (Profile, Reviews, Website; search is
 * shown as a map but not graded since 2026-12-23) with no email asked. An email
 * then sends the full report link, and the grade is an HQ lead.
 *
 * QA runs the REAL Google. A fresh grade costs about 6 cents and one of the
 * day's search tests, so the file grades ONE place (Big Apple's, a RestauNax
 * customer whose website we host) and every later grade of it within the hour
 * reuses the saved grade with no Google call. The private link's key (admin
 * settings) is sent on every call, so the file runs whether or not the Google
 * grader is open to the public. Every lead the file makes is deleted in
 * afterAll, found by this run's name or emails.
 *
 * Letters come from real Google data and move, so the file pins the rules
 * (three subjects, overall = weighted letter, no newest-review reason, no
 * "rank" in owner copy, the saved report matches) and never a letter.
 */

import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { apiLogin } from "../../../utils/apiHelper";
import { waitForEmail } from "../../../utils/emailHelper";
import { generateUserEmail } from "../../../utils/testData";
import {
  allText,
  deleteGraderLeadRaw,
  expectedOverall,
  findGoogleLeads,
  googleGradeRaw,
  graderReportRaw,
  graderRequestRaw,
  graderSettingsRaw,
  graderStatusRaw,
  GOOGLE_SUBJECTS,
  LETTERS,
  previewKeyOf,
  type GoogleGradeOutcome,
  type GoogleOwnerReport,
} from "../../../utils/googleGraderApi";
import { createGoogleGraderPage } from "../../../pages/dashboard/public/GoogleGraderPage";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const MAILPIT_BASE_URL = process.env.MAILPIT_BASE_URL ?? "";

/** Big Apple's Fried & Fresh, Largo FL: what /search answers for its name. */
const PLACE_ID = "ChIJlewLaaf7wogRkE_gSBu6g-o";
const SEARCH_QUERY = "Big Apples Fried and Fresh Largo";
const RESULT_NAME = /Big Apple/;

const RUN_ID = `${Date.now().toString(36)}${Math.random()
  .toString(36)
  .slice(2, 6)}`;
/** The name this run's API grades are saved under, so cleanup finds them. */
const LEAD_NAME = `Automation grader ${RUN_ID}`;

/** "rank" / "ranking" never appears in owner copy (Google names aside). */
const RANK_WORD = /\brank(s|ed|ing)?\b/i;

/** The owner-facing copy of a report, without the Google names in it. */
const ownerCopy = (report: GoogleOwnerReport): string[] =>
  allText({
    ...report,
    restaurantName: "",
    search: { ...report.search, aheadNames: [], aheadText: null },
  });

const letters = (report: GoogleOwnerReport) =>
  Object.fromEntries(report.subjects.map((s) => [s.key, s.grade]));

test.describe("Google Profile Grader (public, name only)", () => {
  test.describe.configure({ mode: "serial" });

  let adminToken = "";
  let key = "";
  let graded: Extract<GoogleGradeOutcome, { status: "GRADED" }> | null = null;
  const emails: string[] = [];

  test.beforeAll(async () => {
    test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, "ADMIN_EMAIL/PASSWORD not set");
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const settings = await graderSettingsRaw(adminToken);
    expect(settings.status, JSON.stringify(settings.data)).toBe(200);
    key = previewKeyOf(settings.data.data!.previewUrl);
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Google Profile Grader");
    await allure.label("severity", "critical");
  });

  test.afterAll(async () => {
    if (!adminToken) return;
    const ours = await findGoogleLeads(
      adminToken,
      (row) =>
        row.restaurantName.includes(RUN_ID) ||
        (row.email !== null && emails.includes(row.email.toLowerCase()))
    );
    for (const row of ours) {
      // Best-effort cleanup: a failed delete must not hide the test result,
      // and the HQ list only holds it as a lead.
      await deleteGraderLeadRaw(adminToken, row.id).catch(() => undefined);
    }
  });

  test(
    "TC-2460: status answers for the Google grader, and the private link opens it",
    { tag: ["@grader"] },
    async () => {
      const publicStatus = await graderStatusRaw();
      expect(publicStatus.status).toBe(200);
      expect(typeof publicStatus.data.data?.graders.google.open).toBe(
        "boolean"
      );

      const withKey = await graderStatusRaw(key);
      expect(withKey.status).toBe(200);
      expect(withKey.data.data?.graders.google.open).toBe(true);
    }
  );

  test(
    "TC-2461: a grade is refused before any Google call without the tick, a valid place id or a real phrase",
    { tag: ["@grader"] },
    async () => {
      const base = { placeId: PLACE_ID, restaurantName: LEAD_NAME, key };

      const cases: [string, Record<string, unknown>, string][] = [
        ["no tick", base, "invalidRequest"],
        ["tick false", { ...base, mayCheck: false }, "invalidRequest"],
        [
          "short place id",
          { ...base, placeId: "short", mayCheck: true },
          "invalidRequest",
        ],
        [
          "phrase with no words",
          { ...base, mayCheck: true, phrase: "!!!" },
          "phraseInvalid",
        ],
      ];
      for (const [name, body, code] of cases) {
        await allure.step(name, async () => {
          const res = await googleGradeRaw(body);
          expect(res.status, JSON.stringify(res.data)).toBe(400);
          expect(res.data.success).toBe(false);
          expect(res.data.code).toBe(code);
          expect(res.data.error).toBeTruthy();
        });
      }

      const missing = await graderReportRaw("not-a-real-report-token");
      expect(missing.status).toBe(404);
      expect(missing.data.code).toBe("reportNotFound");
    }
  );

  test(
    "TC-2462: name only grades three subjects, with the overall from their weighted letters",
    { tag: ["@grader"] },
    async () => {
      test.setTimeout(150_000);
      const res = await googleGradeRaw({
        placeId: PLACE_ID,
        restaurantName: LEAD_NAME,
        mayCheck: true,
        key,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const outcome = res.data.data!;
      // UNAVAILABLE here means Google failed or QA used up today's search
      // tests: both need a person, so it fails rather than skips.
      expect(outcome.status).toBe("GRADED");
      if (outcome.status !== "GRADED") return;
      graded = outcome;
      const { report, live, token } = outcome;

      expect(token).toBeTruthy();
      expect(report.kind).toBe("GOOGLE");
      expect(report.automatic).toBe(true);
      expect(report.restaurantName).toBe(LEAD_NAME);

      await allure.step("three subjects, search not graded", async () => {
        expect(report.subjects.map((s) => s.key).sort()).toEqual(
          [...GOOGLE_SUBJECTS].sort()
        );
        for (const subject of report.subjects) {
          expect(subject.name).toBeTruthy();
          expect(subject.summary).toBeTruthy();
          if (subject.grade !== null) expect(LETTERS).toContain(subject.grade);
        }
        expect(report.overall).toBe(expectedOverall(report.subjects));
        expect(report.headline).toBeTruthy();
      });

      await allure.step("the newest review is never graded", async () => {
        const keys = report.improvements.map((i) => i.key);
        expect(keys).not.toContain("freshReviews");
        expect(keys).not.toContain("oldReviews");
      });

      await allure.step("every fix says what, how and who", async () => {
        for (const fix of report.improvements) {
          expect(fix.title).toBeTruthy();
          expect(fix.text).toBeTruthy();
          expect(fix.whoLabel).toBeTruthy();
        }
      });

      await allure.step(
        "the search map: 25 spots, shown, not graded",
        async () => {
          expect(report.search.size).toBe(5);
          expect(report.search.positions).toHaveLength(25);
          expect(report.search.phrase).toBeTruthy();
          expect(report.search.summary).toBeTruthy();
          expect(report.search.disclaimer).toBeTruthy();
          // Name only: we chose the searches, and the report says how.
          expect(report.searched?.text).toBeTruthy();
          expect(report.dishes.length).toBeLessThanOrEqual(3);
          for (const dish of report.dishes) {
            expect(dish.positions).toHaveLength(5);
          }
        }
      );

      await allure.step("owner copy never says rank", async () => {
        const offending = ownerCopy(report).filter((t) => RANK_WORD.test(t));
        expect(offending).toEqual([]);
      });

      expect(report.demoCta).toBeTruthy();
      expect(report.gradedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // A fresh grade shows Google's live facts once; a reused one has none.
      if (live.rating !== null) {
        expect(live.rating).toBeGreaterThanOrEqual(1);
        expect(live.rating).toBeLessThanOrEqual(5);
      }
    }
  );

  test(
    "TC-2463: the report link shows the same letters and no live Google facts",
    { tag: ["@grader"] },
    async () => {
      test.skip(!graded, "TC-2462 did not grade");
      const res = await graderReportRaw(graded!.token);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const saved = res.data.data!;
      expect(saved.kind).toBe("GOOGLE");
      expect(saved.overall).toBe(graded!.report.overall);
      expect(letters(saved)).toEqual(letters(graded!.report));
      expect(saved.search.positions).toEqual(graded!.report.search.positions);
      expect(saved.improvements.map((i) => i.key)).toEqual(
        graded!.report.improvements.map((i) => i.key)
      );
      // Rating and review count are never saved, so the link can't show them.
      expect(saved).not.toHaveProperty("live");
    }
  );

  test(
    "TC-2464: the same place within the hour reuses the grade with no new Google read",
    { tag: ["@grader"] },
    async () => {
      test.skip(!graded, "TC-2462 did not grade");
      const res = await googleGradeRaw({
        placeId: PLACE_ID,
        restaurantName: `${LEAD_NAME} again`,
        mayCheck: true,
        key,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const again = res.data.data!;
      expect(again.status).toBe("GRADED");
      if (again.status !== "GRADED") return;
      expect(again.token).not.toBe(graded!.token);
      expect(again.live).toEqual({
        rating: null,
        reviewCount: null,
        suggestedPhrase: null,
      });
      expect(letters(again.report)).toEqual(letters(graded!.report));
      expect(again.report.search.positions).toEqual(
        graded!.report.search.positions
      );
    }
  );

  test(
    "TC-2465: an email sends the report link and makes the grade an HQ lead",
    { tag: ["@grader", "@email"] },
    async () => {
      test.skip(!graded, "TC-2462 did not grade");
      const { token, report } = graded!;

      await allure.step("a bad email is refused", async () => {
        const res = await graderRequestRaw({
          token,
          restaurantName: LEAD_NAME,
          email: "not-an-email",
          key,
        });
        expect(res.status).toBe(400);
        expect(res.data.code).toBe("emailInvalid");
      });

      await allure.step("a bot's hidden field gets no report", async () => {
        const res = await graderRequestRaw({
          token,
          restaurantName: LEAD_NAME,
          email: generateUserEmail("grader-bot"),
          company: "Acme",
          key,
        });
        expect(res.status).toBe(200);
        expect(res.data.data?.token).toBeNull();
      });

      const email = generateUserEmail("grader");
      emails.push(email.toLowerCase());
      const res = await graderRequestRaw({
        token,
        restaurantName: LEAD_NAME,
        email,
        key,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);

      if (MAILPIT_BASE_URL) {
        await allure.step(
          "the report email arrives with the link",
          async () => {
            const mail = await waitForEmail(email, {
              subjectPattern: /Google profile grade/,
              timeoutMs: 60_000,
            });
            expect(mail.subject).toContain(LEAD_NAME);
            expect(mail.html_body + mail.text_body).toContain(
              `/grader/report/${token}`
            );
          }
        );
      }

      await allure.step(
        "HQ lists it as a Google lead with the grade",
        async () => {
          const [lead] = await findGoogleLeads(
            adminToken,
            (row) => row.email?.toLowerCase() === email.toLowerCase()
          );
          expect(lead, "no HQ lead for the email").toBeTruthy();
          if (!lead) return;
          expect(lead.kind).toBe("GOOGLE");
          expect(lead.restaurantName).toBe(LEAD_NAME);
          expect(lead.grade).toBe(report.overall);
          expect(lead.sentAt).toBeTruthy();
        }
      );
    }
  );

  test(
    "TC-2466: an owner searches by name, grades, sees the letters and gets the report by email",
    { tag: ["@grader", "@email"] },
    async ({ page }) => {
      test.setTimeout(180_000);
      const grader = createGoogleGraderPage(page);
      const email = generateUserEmail("grader-ui");
      emails.push(email.toLowerCase());

      await grader.goto(key);
      await grader.search(SEARCH_QUERY);
      await grader.pickResult(RESULT_NAME);
      await expect(grader.gradeButton).toBeVisible();

      await allure.step("no tick, no grade", async () => {
        await grader.gradeButton.click();
        await expect(grader.alert).toContainText("Tick the box");
      });

      await grader.mayCheckBox.check();
      const response = await grader.grade();
      expect(response.status()).toBe(200);
      const body = (await response.json()) as {
        data: GoogleGradeOutcome;
      };
      expect(body.data.status).toBe("GRADED");
      if (body.data.status !== "GRADED") return;
      const { report, token } = body.data;

      await allure.step("the letters land, then the result", async () => {
        // The letter machine plays before the result shows.
        await expect(grader.emailField).toBeVisible({ timeout: 60_000 });
        await expect(page.getByText(report.headline)).toBeVisible();
        for (const subject of report.subjects) {
          await expect(
            page.getByText(subject.summary, { exact: true }).first()
          ).toBeVisible();
        }
        const fixes = report.improvements.length;
        await expect(
          page.getByText(
            fixes === 1
              ? "There's 1 fix in your full report"
              : `There are ${fixes} fixes in your full report`
          )
        ).toBeVisible();
      });

      await grader.sendReport(email);
      await expect(page.getByRole("status").last()).toContainText(
        `Your full report is on its way to ${email}`
      );

      if (MAILPIT_BASE_URL) {
        const mail = await waitForEmail(email, {
          subjectPattern: /Google profile grade/,
          timeoutMs: 60_000,
        });
        expect(mail.html_body + mail.text_body).toContain(
          `/grader/report/${token}`
        );
      }

      await allure.step("Open it now shows the saved report", async () => {
        await page.getByRole("link", { name: "Open it now" }).click();
        await expect(page).toHaveURL(new RegExp(`/grader/report/${token}`));
        await expect(page.getByText(report.headline).first()).toBeVisible();
      });
    }
  );
});
