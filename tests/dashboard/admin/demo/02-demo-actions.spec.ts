import * as allure from "allure-js-commons";
import { test, expect } from "../../../../fixtures/base";
import { createAdminDemoManagementPage } from "../../../../pages/dashboard/admin/AdminDemoManagementPage";
import { generateDemoFormData } from "../../../../utils/testData";
import {
  apiLogin,
  submitDemoRequestRaw,
  deleteDemoRequestByEmail,
} from "../../../../utils/apiHelper";
import {
  probeDemoCopyContact,
  requireRelease,
} from "../../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A schedule date must always be in the future — compute it per run instead of
// hardcoding one that silently becomes "in the past" and breaks the test.
// Format matches the masked MM/DD/YYYY picker input (digits only).
const futureScheduleDate = (daysFromNow = 7): string => {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}${dd}${d.getFullYear()}`;
};

// @demo @email: beforeAll seeds a demo request, which emails the requester into
// QA's Mailpit inbox. (TC-08's follow-up no longer sends mail — reps copy the
// draft and send it from their own inbox.) The tags are
// selectors for targeted runs (`npm run test:demo` / `test:email`), not an
// exclusion: these run in the default suite and the nightly.
test.describe(
  "Admin — Demo Request Actions",
  { tag: ["@demo", "@email"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env"
    );

    // This file MUTATES its demo request (status, notes, schedule, assignment),
    // so it seeds a private one instead of using the shared globalSetup request
    // that 01-demo-management asserts against — files run in parallel now, and
    // sharing a mutable row across files is a race. Deleted in afterAll.
    let demoEmail = "";
    let demoFirstName = "";
    let demoLastName = "";

    test.beforeAll(async () => {
      // Don't seed a demo we can't clean up: the afterAll delete needs admin creds
      // (the describe is skipped without them, but beforeAll still runs).
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      const formData = generateDemoFormData();
      const res = await submitDemoRequestRaw({
        ...formData,
        planType: "restaurant",
      });
      if (!res.ok) {
        throw new Error(
          `Failed to seed demo request for demo-actions: ${res.status} ${JSON.stringify(res.data)}`
        );
      }
      demoEmail = formData.email;
      demoFirstName = formData.firstName;
      demoLastName = formData.lastName;
    });

    test.afterAll(async () => {
      if (!demoEmail || !ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      try {
        const { accessToken } = await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD);
        await deleteDemoRequestByEmail(accessToken, demoEmail);
      } catch (err) {
        console.warn(
          `[demo-actions] Failed to delete seeded demo request (${demoEmail}):`,
          err
        );
      }
    });

    test.beforeEach(async ({ adminPage }) => {
      await allure.label("feature", "Demo Request Flow");
      await allure.label("severity", "critical");

      const demoPage = createAdminDemoManagementPage(adminPage);
      await demoPage.goto();
      await demoPage.searchByEmail(demoEmail);
      await demoPage.assertRowExists(demoEmail);
    });

    test("TC-05: admin can open the action menu on a demo row", async ({
      adminPage,
    }) => {
      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);

      await demoPage.openActionMenu(email);

      for (const label of [
        "View/Edit Details",
        "Assign Request",
        "Schedule Demo",
        "Send Follow-up Email",
        "Proceed to Onboarding",
        "Delete demo",
      ]) {
        await expect(demoPage.menuActionItem(label)).toBeVisible();
      }

      await adminPage.keyboard.press("Escape");
    });

    test("TC-06: admin can change demo status via inline dropdown", async ({
      adminPage,
    }) => {
      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);

      try {
        await demoPage.changeStatusInline(email, "Contacted");

        await expect(demoPage.statusChip(email)).toContainText("Contacted", {
          timeout: 10_000,
        });
      } finally {
        // Reset to "New" so later tests in this file start from a known state —
        // in a finally so a mid-test failure can't leave the row wrong.
        // Best-effort: never mask the original failure.
        await demoPage.changeStatusInline(email, "New").catch(() => {});
      }
    });

    test("TC-07: admin can edit and save notes in the View/Edit Details side sheet", async ({
      adminPage,
    }) => {
      await allure.description(
        "Filling the Notes field and clicking Save Changes PUTs /api/demo-requests/:id and the side " +
          "sheet auto-closes on success (no toast). Reopening confirms the note persisted server-side."
      );

      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);
      const note = `Automation note ${Date.now()}`;

      await allure.step("Open View/Edit Details and save a note", async () => {
        await demoPage.openActionMenu(email);
        await demoPage.clickMenuAction("View/Edit Details");
        await demoPage.assertSideSheetOpen("Request Details");
        await demoPage.fillNotesAndSave(note);
      });

      await allure.step("Reopen and verify the note persisted", async () => {
        await demoPage.openActionMenu(email);
        await demoPage.clickMenuAction("View/Edit Details");
        await expect(demoPage.notesInput()).toHaveValue(note, {
          timeout: 10_000,
        });
        await demoPage.closeSideSheet();
      });
    });

    test("TC-08: admin can record a follow-up as contacted", async ({
      adminPage,
    }) => {
      await allure.description(
        "Follow-ups are copy-to-clipboard now — the rep sends from their own inbox and the " +
          "platform sends no prospect email (restaunax cf531313a / 984573dcc; " +
          "docs/features/DEMO_LEAD_PIPELINE.md → Manual follow-up). 'Send Follow-up Email' opens " +
          "the 'Follow-up email' composer pre-filled for this lead; the explicit 'Mark as contacted' " +
          "records the outbound touch (POST record-followup-outreach) and flips status NEW -> CONTACTED."
      );

      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);

      try {
        await allure.step(
          "Open Send Follow-up Email — a composer pre-filled for this lead",
          async () => {
            await demoPage.openActionMenu(email);
            await demoPage.clickMenuAction("Send Follow-up Email");
            const dialog = demoPage.followupDialog();
            await expect(dialog).toBeVisible({ timeout: 10_000 });
            await expect(dialog).toContainText(
              `${demoFirstName} ${demoLastName} <${email}>`
            );
            await expect(demoPage.followupSubjectInput()).not.toHaveValue("");
            await expect(demoPage.followupBodyInput()).not.toHaveValue("");
            // Opening the composer records nothing.
            await expect(demoPage.statusChip(email)).toContainText("New");
          }
        );

        await allure.step(
          "Mark as contacted — the touch is recorded",
          async () => {
            const response = await demoPage.markFollowupContacted();
            expect(response.status()).toBe(200);
            await demoPage.closeFollowupDialog();
          }
        );

        await allure.step("Verify status flips to Contacted", async () => {
          await expect(demoPage.statusChip(email)).toContainText("Contacted", {
            timeout: 10_000,
          });
        });
      } finally {
        // Reset to "New" so later tests in this file start from a known state —
        // in a finally so a mid-test failure can't leave the row wrong.
        await demoPage.changeStatusInline(email, "New").catch(() => {});
      }
    });

    test(
      "TC-2349: admin copies a lead's contact details and opens the follow-up in Gmail",
      { tag: "@demo-copy-contact" },
      async ({ adminPage }) => {
        await allure.description(
          "Reps paste a lead's details into the inbox they send from. The Request Details sheet " +
            "has a copy button beside the email (and name, phone, restaurant name), and the email " +
            "is a mailto: link. The follow-up composer's 'Open in Gmail' opens a Gmail draft " +
            "addressed to the lead; like copying, opening it records nothing (status stays New)."
        );

        requireRelease("demoCopyContact", await probeDemoCopyContact());

        const email = demoEmail;
        const demoPage = createAdminDemoManagementPage(adminPage);
        await adminPage
          .context()
          .grantPermissions(["clipboard-read", "clipboard-write"]);

        await allure.step(
          "Copy the email from Request Details — it lands on the clipboard",
          async () => {
            await demoPage.openActionMenu(email);
            await demoPage.clickMenuAction("View/Edit Details");
            await demoPage.assertSideSheetOpen("Request Details");
            const sheet = adminPage.locator(".MuiDrawer-paper");
            await expect(
              sheet.getByRole("link", { name: email })
            ).toHaveAttribute("href", `mailto:${email}`);
            await sheet.getByRole("button", { name: "Copy Email" }).click();
            await expect(
              sheet.getByRole("button", { name: "Copied" })
            ).toBeVisible();
            const clipboard = await adminPage.evaluate(() =>
              navigator.clipboard.readText()
            );
            expect(clipboard).toBe(email);
            await demoPage.closeSideSheet();
          }
        );

        await allure.step(
          "Open in Gmail — a draft addressed to the lead, nothing recorded",
          async () => {
            await demoPage.openActionMenu(email);
            await demoPage.clickMenuAction("Send Follow-up Email");
            const dialog = demoPage.followupDialog();
            await expect(dialog).toBeVisible({ timeout: 10_000 });
            const subject = await demoPage.followupSubjectInput().inputValue();
            // Never load real Gmail: a signed-out test browser would redirect to
            // Google sign-in and drop the draft parameters this test reads.
            await adminPage
              .context()
              .route("https://mail.google.com/**", (route) =>
                route.fulfill({ status: 200, body: "" })
              );
            const [popup] = await Promise.all([
              adminPage.waitForEvent("popup"),
              dialog.getByRole("button", { name: "Open in Gmail" }).click(),
            ]);
            await popup.waitForURL(/mail\.google\.com/);
            const url = new URL(popup.url());
            await popup.close();
            expect(url.host).toBe("mail.google.com");
            expect(url.searchParams.get("to")).toBe(email);
            expect(url.searchParams.get("su")).toBe(subject.trim());
            expect(url.searchParams.get("body")).toBeTruthy();
            await expect(
              dialog.getByRole("alert").filter({ hasText: "Did you send it?" })
            ).toBeVisible();
            await demoPage.closeFollowupDialog();
            await expect(demoPage.statusChip(email)).toContainText("New");
          }
        );
      }
    );

    test("TC-09: admin sees delete confirmation and can cancel", async ({
      adminPage,
    }) => {
      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);

      await demoPage.openActionMenu(email);
      await demoPage.clickMenuAction("Delete demo");

      const dialog = demoPage.confirmDialog();
      await expect(dialog).toBeVisible({ timeout: 5_000 });
      await expect(dialog).toContainText(`${demoFirstName} ${demoLastName}`);

      await dialog.getByRole("button", { name: /cancel/i }).click();
      await demoPage.assertRowExists(email);
    });

    test("TC-98: admin can permanently delete a demo request", async ({
      adminPage,
    }) => {
      await allure.description(
        "Confirming the delete dialog actually removes the row, verified via the DELETE response and " +
          "a re-search. Uses its own throwaway seeded demo request (separate even from this file's " +
          "main seeded row) so the delete doesn't disrupt the other tests."
      );

      const formData = generateDemoFormData();
      const demoPage = createAdminDemoManagementPage(adminPage);

      await allure.step("Seed a throwaway demo request", async () => {
        const res = await submitDemoRequestRaw({
          ...formData,
          planType: "restaurant",
        });
        expect(res.ok).toBe(true);
        await allure.parameter("email", formData.email);
      });

      await allure.step("Search for it and open Delete", async () => {
        await demoPage.searchByEmail(formData.email);
        await demoPage.assertRowExists(formData.email);
        await demoPage.openActionMenu(formData.email);
        await demoPage.clickMenuAction("Delete demo");
      });

      await allure.step("Confirm delete", async () => {
        await demoPage.confirmDelete();
      });

      await allure.step("Verify the row is gone", async () => {
        await demoPage.searchByEmail(formData.email);
        await expect(demoPage.findRowByEmail(formData.email)).toHaveCount(0);
      });
    });

    test("TC-10: admin can assign a demo request to a team member", async ({
      adminPage,
    }) => {
      await allure.description(
        "Searching the Assign autocomplete for the known ADMIN_EMAIL account, selecting it, and " +
          "clicking Assign PUTs assignedToId — verified via the response body (the UI doesn't surface " +
          "the assignee anywhere else)."
      );

      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);

      await demoPage.openActionMenu(email);
      await demoPage.clickMenuAction("Assign Request");
      await demoPage.assertDialogOpen("Assign Demo Request");

      const respPromise = adminPage.waitForResponse(
        (r) =>
          r.request().method() === "PUT" &&
          r.url().includes("/api/demo-requests/"),
        { timeout: 10_000 }
      );
      await demoPage.assignToUser(
        ADMIN_EMAIL,
        new RegExp(`<${escapeRegex(ADMIN_EMAIL)}>`)
      );
      const resp = await respPromise;
      const body = await resp.json();
      expect(body.data.assignedToId).toBeTruthy();
    });

    test("TC-11: admin can schedule a demo", async ({ adminPage }) => {
      await allure.description(
        "Typing a date/time into the masked MM/DD/YYYY hh:mm aa field and clicking Schedule Demo " +
          "flips status to Scheduled and sets scheduledDemoAt."
      );

      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);

      try {
        await demoPage.openActionMenu(email);
        await demoPage.clickMenuAction("Schedule Demo");
        await demoPage.assertDialogOpen("Schedule Demo");
        await demoPage.scheduleDemo(futureScheduleDate(), "1000AM");

        await expect(demoPage.statusChip(email)).toContainText("Scheduled", {
          timeout: 10_000,
        });
      } finally {
        // Reset to "New" so later tests in this file start from a known state —
        // in a finally so a mid-test failure can't leave the row wrong.
        await demoPage.changeStatusInline(email, "New").catch(() => {});
      }
    });

    test("TC-12: Proceed to Onboarding navigates to restaurant setup", async ({
      adminPage,
    }) => {
      const email = demoEmail;
      const demoPage = createAdminDemoManagementPage(adminPage);

      await demoPage.openActionMenu(email);
      await demoPage.clickMenuAction("Proceed to Onboarding");
      await expect(adminPage).toHaveURL(/\/restaurant\/new\/demoId\//, {
        timeout: 10_000,
      });
    });
  }
);
