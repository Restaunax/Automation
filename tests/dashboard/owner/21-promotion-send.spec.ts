/**
 * 21-promotion-send.spec.ts — Owner → Promotions → "Send to customers" (spec:
 * restaunax docs/features/PROMOTIONS.md → "Sending any promotion").
 *
 * A restaurant can send one of its promotions to one person by typing their
 * email: the list row's "Send to customers" opens the "Send a promotion"
 * dialog on that promotion, and the backend emails the code
 * (POST /api/coupons/:id/send-to-contact).
 *
 * Where the owner sees it afterwards (RestauNax #1222, 2026-12): nowhere on
 * the send screen. The per-promotion "Send history" panel left the owner
 * portal (HQ keeps it) and its replacement, "Emails to your customers" on
 * Promotions > Results, lists group emails only (product call 2026-12-01:
 * "One-customer sends are not in the list"). A send to a typed-in email has
 * no customer row to open either, so TC-852 pins what the product does show:
 * the send screen opens on the promotion with no Send history panel, its
 * "See emails to your customers" list has no row for this send, and the
 * per-promotion sends API (still read by HQ and by owner app builds in the
 * field) records it as one direct send.
 *
 * Own data on the seed restaurant: one AUTO code promotion (a coupon — no
 * deal slot), deleted in the test's `finally`; globalTeardown's AUTO coupon
 * sweep backstops an interrupted run. The recipient is a unique Mailpit
 * address (generateUserEmail). When MAILPIT_BASE_URL isn't set (local runs
 * without the shared inbox's credentials) the email step is skipped and
 * annotated — locally only: in CI (process.env.CI) a missing MAILPIT_BASE_URL
 * fails TC-852, so the email check can never silently drop out of the nightly.
 */

import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createOwnerPromotionsPage } from "../../../pages/dashboard/owner/OwnerPromotionsPage";
import { createOwnerSendToCustomersPage } from "../../../pages/dashboard/owner/OwnerSendToCustomersPage";
import { apiLogin, apiRequestRaw } from "../../../utils/apiHelper";
import { createCouponPromotion } from "../../../utils/promotionsApi";
import {
  couponSendsRaw,
  type CouponSendEvent,
} from "../../../utils/promoSpacingApi";
import { waitForEmail } from "../../../utils/emailHelper";
import {
  generateCouponCode,
  generateRunId,
  generateUserEmail,
  readSharedState,
} from "../../../utils/testData";

const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";
const MAILPIT_BASE_URL = process.env.MAILPIT_BASE_URL ?? "";

test.describe("Owner — Promotions send", () => {
  test.skip(
    !OWNER_EMAIL || !OWNER_PASSWORD,
    "OWNER_EMAIL / OWNER_PASSWORD not set in .env"
  );

  test.beforeEach(async () => {
    await allure.label("feature", "Promotions");
    await allure.label("severity", "critical");
  });

  test("TC-852: @email send a code promotion to one email — the code arrives, it is recorded as one direct send and stays off Emails to your customers", async ({
    ownerPage,
  }) => {
    await allure.description(
      "Row action Send to customers → Send a promotion dialog (starts on that promotion) → Email to a unique Mailpit address. The email's subject names the restaurant and its body carries the code. Afterwards the per-promotion sends API records one direct send to 1 person; Send to customers opened on the promotion has no Send history panel any more, and its Emails to your customers list (group emails only) has no row for this send."
    );
    // CI must prove the email arrives; only a local run may skip that step.
    // Checked first, so a misconfigured CI run sends nothing.
    if (process.env.CI) {
      expect(
        MAILPIT_BASE_URL,
        "MAILPIT_BASE_URL must be set in CI — TC-852's email step can't be skipped there"
      ).toBeTruthy();
    }
    const { restaurantId, restaurantName } = readSharedState();
    const { accessToken: token } = await apiLogin(OWNER_EMAIL, OWNER_PASSWORD);
    const name = `AUTO Send ${generateRunId()}`;
    const code = generateCouponCode();
    const recipient = generateUserEmail("promo_send");
    const coupon = await createCouponPromotion(token, restaurantId, {
      name,
      code,
      type: "FIXED_AMOUNT",
      value: 3,
    });
    const list = createOwnerPromotionsPage(ownerPage);
    try {
      const sentAt = new Date();
      await allure.step("Send it from the list row", async () => {
        await list.goto(restaurantId);
        const res = await list.sendToEmail(name, recipient);
        expect(res.status).toBe(200);
      });

      if (MAILPIT_BASE_URL) {
        await allure.step(
          "The recipient gets the code from the restaurant",
          async () => {
            const email = await waitForEmail(recipient, {
              notBefore: sentAt,
              timeoutMs: 60_000,
            });
            // Trimmed: the seed name ends in a space, which mail headers and
            // HTML rendering don't keep reliably.
            const shownName = restaurantName.trim();
            expect(email.subject).toContain(shownName);
            const body = `${email.html_body}\n${email.text_body}`;
            expect(body).toContain(code);
            expect(body).toContain(shownName);
          }
        );
      } else {
        test.info().annotations.push({
          type: "skipped-step",
          description: "MAILPIT_BASE_URL not set — email step skipped.",
        });
      }

      await allure.step(
        "The sends API records one direct send to 1 person",
        async () => {
          let direct: CouponSendEvent[] = [];
          await expect
            .poll(
              async () => {
                const sends = await couponSendsRaw(token, coupon.id);
                direct = (sends.data.events ?? []).filter(
                  (e) => e.type === "direct"
                );
                return { status: sends.status, direct: direct.length };
              },
              { timeout: 20_000 }
            )
            .toEqual({ status: 200, direct: 1 });
          expect(direct[0]?.label).toBe("Direct sends (1)");
          expect(direct[0]?.totalCustomers).toBe(1);
        }
      );

      await allure.step(
        "Send to customers opens on the promotion; a send to one person is not in Emails to your customers",
        async () => {
          const send = createOwnerSendToCustomersPage(ownerPage);
          await send.goto(restaurantId, coupon.id);
          await expect(send.promotionOption(name)).toHaveClass(/Mui-selected/);
          await expect(
            ownerPage.getByRole("heading", { name: "Send history" })
          ).toHaveCount(0);
          await send.openEmailsToCustomers();
          // Group emails only: this promotion went to one person, so no row
          // carries its code.
          await expect(send.emailRow(code)).toHaveCount(0);
        }
      );
    } finally {
      const res = await apiRequestRaw(
        "DELETE",
        `/api/coupons/${coupon.id}`,
        undefined,
        token
      );
      // Never fail the test on cleanup; the AUTO sweep in globalTeardown
      // removes anything left behind.
      if (!res.ok) {
        console.warn(
          `[21-promotion-send] cleanup: deleting coupon ${coupon.id} → ${res.status}`
        );
      }
    }
  });
  test('TC-857: the list\'s Send confirms with "Promotion sent."', async ({
    ownerPage,
  }) => {
    await allure.description(
      "After Send in the row's Send a promotion dialog, the owner sees the success toast."
    );
    const { restaurantId } = readSharedState();
    const { accessToken: token } = await apiLogin(OWNER_EMAIL, OWNER_PASSWORD);
    const name = `AUTO Send Toast ${generateRunId()}`;
    const coupon = await createCouponPromotion(token, restaurantId, {
      name,
      code: generateCouponCode(),
      type: "FIXED_AMOUNT",
      value: 3,
    });
    const list = createOwnerPromotionsPage(ownerPage);
    try {
      await list.goto(restaurantId);
      const res = await list.sendToEmail(
        name,
        generateUserEmail("promo_send_toast")
      );
      expect(res.status).toBe(200);
      await expect(list.sentToast()).toBeVisible();
    } finally {
      // Never fail on cleanup; globalTeardown's AUTO sweep backstops it.
      await apiRequestRaw(
        "DELETE",
        `/api/coupons/${coupon.id}`,
        undefined,
        token
      ).catch(() => undefined);
    }
  });
});
