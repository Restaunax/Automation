/**
 * 53-owner-app-email-links.spec.ts — a button in an owner's email opens the
 * Restaunax Owner app, or the same dashboard page without it (TC-2550..2552).
 *
 * RestauNax #1360 / #1361 (docs/features/OWNER_APP_LINKS.md): the link is
 * `<dashboard>/open/owner<dashboard path>?…&appRoute=<app screen>`. A phone
 * opens the app only if the two association files on the dashboard host claim
 * that address, so those are checked as a phone reads them: 200, JSON, no
 * redirect. The hand-over to a real installed app can't run here.
 *
 * The email is the real morning summary, sent by the backend's test support
 * for a throwaway restaurant. A quiet day sends nothing, so it has one
 * booking tonight.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import {
  FRONTEND_URL,
  generateGuestPhone,
  generateRunId,
} from "../../../utils/testData";
import { loginViaUi } from "../../../utils/auth";
import {
  createReservationOwnerRaw,
  deactivateTabletDevice,
  deleteTestRestaurant,
} from "../../../utils/apiHelper";
import { localDateKey, zoneAtLocalHour } from "../../../utils/dealSchedule";
import { waitForEmail } from "../../../utils/emailHelper";
import {
  e2eSupportPresent,
  runMorningSummary,
  setRestaurantTimeZone,
} from "../../../utils/e2eSupport";
import { requireRelease } from "../../../utils/releaseGate";
import {
  mintPhase4Tenant,
  msg,
  type Phase4Tenant,
} from "../../../utils/reservationPhase4Api";

const DASHBOARD = FRONTEND_URL.replace(/\/+$/, "");
const READY = !!process.env.ADMIN_EMAIL && !!process.env.ADMIN_PASSWORD;

/** Fetched the way a phone does: a redirect is a failure (Apple refuses it). */
const association = async (file: string) => {
  const res = await fetch(`${DASHBOARD}/.well-known/${file}`, {
    redirect: "manual",
  });
  expect(res.status, file).toBe(200);
  expect(res.headers.get("content-type"), file).toContain("application/json");
  return res.json();
};

test.describe("Owner emails open the Owner app", () => {
  test.beforeEach(async () => {
    await allure.label("feature", "Owner app links in emails");
  });

  test("TC-2550: the dashboard tells iPhone and Android that only /open/owner links belong to the Owner app", async () => {
    const apple = await association("apple-app-site-association");
    expect(apple.applinks.details).toEqual([
      {
        appIDs: [
          expect.stringMatching(/^[A-Z0-9]{10}\.com\.restaunax\.owner$/),
        ],
        // Anything wider would pull Stripe and Google sign-in returns into
        // the app.
        components: [{ "/": "/open/owner/*" }],
      },
    ]);

    const android = await association("assetlinks.json");
    expect(android).toHaveLength(1);
    expect(android[0].relation).toEqual([
      "delegate_permission/common.handle_all_urls",
    ]);
    expect(android[0].target).toMatchObject({
      namespace: "android_app",
      package_name: "com.restaunax.owner",
    });
    const certs = android[0].target.sha256_cert_fingerprints as string[];
    // The upload key plus the Play signing keys: with only the first, an app
    // installed from the store never opens a link.
    expect(certs.length).toBeGreaterThanOrEqual(2);
    for (const c of certs) expect(c).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });

  test.describe("the link in a real email", { tag: ["@email"] }, () => {
    test.describe.configure({ mode: "serial", timeout: 180_000 });
    test.skip(!READY, "ADMIN creds needed (the file mints its own tenant)");
    test.skip(!process.env.MAILPIT_BASE_URL, "MAILPIT_BASE_URL not set");

    const runId = generateRunId();
    let support = false;
    let t: Phase4Tenant | undefined;
    let link = "";

    test.beforeAll(async () => {
      test.setTimeout(180_000);
      if (!READY || !process.env.MAILPIT_BASE_URL) return;
      support = await e2eSupportPresent();
      if (!support) return;
      t = await mintPhase4Tenant(runId, { label: "applink" });
    });

    test.beforeEach(() => requireRelease("e2eSupport", support));

    test.afterAll(async () => {
      if (!t) return;
      await deactivateTabletDevice(
        t.adminToken,
        t.restaurantId,
        t.deviceId
      ).catch(() => {});
      await deleteTestRestaurant(t.adminToken, t.restaurantId).catch(() => {});
    });

    test("TC-2551: the morning summary's button carries the dashboard page and the app screen, untracked", async () => {
      const { restaurantId, ownerEmail, token } = t!;
      // Morning at the restaurant, whatever the hour here, so a booking ten
      // hours from now is tonight.
      const timeZone = zoneAtLocalHour(8);
      await setRestaurantTimeZone(restaurantId, timeZone);
      const quarter = 15 * 60_000;
      const tonight = Math.ceil(Date.now() / quarter) * quarter + 40 * quarter;
      const booked = await createReservationOwnerRaw(token, restaurantId, {
        partySize: 2,
        scheduledAt: new Date(tonight).toISOString(),
        guestName: `App Link ${runId}`,
        guestPhone: generateGuestPhone(runId, 1),
      });
      expect(booked.status, msg(booked.data)).toBe(201);

      const sent = await runMorningSummary(
        restaurantId,
        localDateKey(timeZone, -1)
      );
      expect(sent.sent, JSON.stringify(sent)).toBeGreaterThan(0);
      const mail = await waitForEmail(ownerEmail, {
        subjectPattern: /yesterday/i,
        timeoutMs: 60_000,
      });

      const anchors = [
        ...mail.html_body.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/gi),
      ].map((m) => ({
        tag: m[0],
        href: m[1]!.replace(/&#x3D;/gi, "=").replace(/&amp;/g, "&"),
      }));
      const open = anchors.filter((a) =>
        a.href.startsWith(`${DASHBOARD}/open/owner/`)
      );
      expect(open.length, "the email has Owner app links").toBeGreaterThan(0);
      for (const a of open) {
        expect(new URL(a.href).searchParams.get("appRoute"), a.href).toMatch(
          new RegExp(`^/restaurant/${restaurantId}(/|\\?|$)`)
        );
        // A tracked link is rewritten to the mail service's own address, and
        // then the phone can't tell it is ours.
        expect(a.tag, a.href).toContain("data-mt-no-track");
      }
      const home = open.find(
        (a) => new URL(a.href).searchParams.get("tab") === "today"
      );
      expect(home, "the main button opens Today").toBeTruthy();
      link = home!.href;
      expect(new URL(link).pathname).toBe(
        `/open/owner/restaurant/restaurantId/${restaurantId}/restaurantManagement`
      );
    });

    test("TC-2552: without the app the link opens that dashboard page, and an odd link never leaves the site", async ({
      browser,
    }) => {
      const { restaurantId, ownerEmail, ownerPassword } = t!;
      const { context, page } = await loginViaUi(
        browser,
        ownerEmail,
        ownerPassword
      );
      try {
        await page.goto(link, { waitUntil: "domcontentloaded" });
        await expect(page).toHaveURL(
          `${DASHBOARD}/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=today`
        );
        await expect(
          page.getByTestId("ordering-status-card").first()
        ).toBeVisible({ timeout: 30_000 });

        for (const odd of [
          "/open/owner//example.com/x",
          "/open/owner/%2Fexample.com",
        ]) {
          await page.goto(`${DASHBOARD}${odd}`, {
            waitUntil: "domcontentloaded",
          });
          await expect(page, odd).not.toHaveURL(/\/open\/owner/);
          expect(new URL(page.url()).origin, odd).toBe(
            new URL(DASHBOARD).origin
          );
        }
      } finally {
        await context.close();
      }
    });
  });
});
