/**
 * 45-who-cancels-and-close-day-ui.spec.ts — Owner → Reservations: the "Who is
 * cancelling?" question and "Close this day" (decided 2026-12-15), clicked in
 * a real browser with real Stripe test-mode deposits.
 * The rules behind the screens: tests/pos/31-who-cancels-and-close-day.spec.ts.
 * E2E_SHOT_DIR saves a screenshot of each step.
 */
import path from "path";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import {
  createOwnerReservationsPage,
  type OwnerReservationsPage,
} from "../../../pages/dashboard/owner/OwnerReservationsPage";
import { generateGuestPhone, generateRunId } from "../../../utils/testData";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { localDateKey } from "../../../utils/dealSchedule";
import {
  createPublicReservationRaw,
  createTableOwnerRaw,
  deactivateTabletDevice,
  deleteTestRestaurant,
  getPublicAvailabilityRaw,
  putReservationSettingsOwnerRaw,
} from "../../../utils/apiHelper";
import {
  createDepositRuleRaw,
  mintPhase4Tenant,
  msg,
  unwrap,
  type Phase4Tenant,
} from "../../../utils/reservationPhase4Api";
import {
  intentIdFromClientSecret,
  listRefunds,
  payIntentAndFireWebhook,
} from "../../../utils/stripeTestMode";
import { e2eSupportPresent, readReservation } from "../../../utils/e2eSupport";
import { requireRelease } from "../../../utils/releaseGate";

const READY = !!process.env.ADMIN_EMAIL && !!process.env.ADMIN_PASSWORD;
const DEPOSIT = 4000; // $20 a guest, party of 2
const ASK = "Cancel this booking?";

test.describe("Owner — who cancels a booking, and closing a day", () => {
  test.skip(!READY, "ADMIN creds needed (the file mints its own tenant)");

  const runId = generateRunId();
  let support = false;
  let t: Phase4Tenant;
  let session: UiLoginSession;
  let rp: OwnerReservationsPage;
  let seq = 900;
  let slot = 0;

  const shot = async (name: string) => {
    const dir = process.env.E2E_SHOT_DIR;
    if (!dir) return;
    // Screenshots only: let a dialog finish fading in.
    await session.page.waitForTimeout(500);
    await session.page.screenshot({ path: path.join(dir, `${name}.png`) });
  };
  const dayOf = (daysAhead: number) => {
    const [y, m, d] = localDateKey(t.timeZone, daysAhead)
      .split("-")
      .map(Number);
    return new Date(y!, m! - 1, d!);
  };
  const mmddyyyy = (d: Date) =>
    `${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}${d.getFullYear()}`;

  /** A paid booking; `soon` takes a slot inside the 24-hour deadline. */
  const paid = async (label: string, daysAhead: number, soon = false) => {
    let picked: { at: string; day: number } | undefined;
    for (const day of soon ? [0, 1] : [daysAhead]) {
      const slots = (
        unwrap(
          await getPublicAvailabilityRaw(
            t.restaurantId,
            localDateKey(t.timeZone, day),
            2
          )
        ).slots as { scheduledAt: string }[]
      ).filter(
        (s) =>
          !soon ||
          new Date(s.scheduledAt).getTime() > Date.now() + 2 * 3_600_000
      );
      if (slots.length) {
        picked = { at: slots[slot++ % slots.length]!.scheduledAt, day };
        break;
      }
    }
    const guestName = `${label} ${runId}`;
    const res = await createPublicReservationRaw(t.restaurantId, {
      partySize: 2,
      scheduledAt: picked!.at,
      guestName,
      guestPhone: generateGuestPhone(runId, ++seq),
      policyAccepted: true,
      clientRequestId: `whoui-${runId}-${seq}`,
    });
    expect(res.status, msg(res.data)).toBe(201);
    const d = unwrap(res);
    const intentId = intentIdFromClientSecret(d.deposit.clientSecret);
    await payIntentAndFireWebhook(intentId);
    return {
      id: (d.id ?? d.reservationId) as string,
      guestName,
      intentId,
      day: picked!.day,
    };
  };
  const refunded = async (intentId: string) =>
    (await listRefunds(intentId)).reduce((s, r) => s + Number(r.amount), 0);

  const openCancel = async (b: { guestName: string; day: number }) => {
    await rp.gotoBookingsSubTab(t.restaurantId);
    await rp.pickDayInCalendar(dayOf(b.day));
    await rp.openBookingRowMenu(b.guestName);
    await rp.cancelBookingMenuItem().click();
    const dialog = rp.confirmDialog(ASK);
    await expect(dialog.getByText("Who is cancelling?")).toBeVisible();
    return dialog;
  };
  const confirmCancel = async () => {
    const [res] = await Promise.all([
      session.page.waitForResponse(
        (r) =>
          /\/reservations\/[^/]+$/.test(r.url()) &&
          r.request().method() === "PATCH"
      ),
      rp.confirmDialogButton(ASK, "Cancel booking").click(),
    ]);
    expect(res.status()).toBe(200);
  };

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(5 * 60_000);
    if (!READY) return;
    support = await e2eSupportPresent();
    if (!support) return;
    t = await mintPhase4Tenant(runId, {
      label: "whoui",
      stripe: true,
      maxPartiesPerSlot: 20,
    });
    for (let i = 0; i < 4; i++)
      await createTableOwnerRaw(t.token, t.restaurantId, {
        name: `Extra ${runId}-${i}`,
        capacity: 4,
      });
    const on = await putReservationSettingsOwnerRaw(t.token, t.restaurantId, {
      depositsEnabled: true,
    });
    if (!on.ok) throw new Error(`deposits on: ${msg(on.data)}`);
    const rule = await createDepositRuleRaw(t.token, t.restaurantId, {
      amountCents: 2000,
      amountType: "PER_GUEST",
    });
    if (rule.status !== 201) throw new Error(`rule: ${msg(rule.data)}`);
    session = await loginViaUi(browser, t.ownerEmail, t.ownerPassword);
    rp = createOwnerReservationsPage(session.page);
  });

  test.afterAll(async () => {
    if (t) {
      await deactivateTabletDevice(
        t.adminToken,
        t.restaurantId,
        t.deviceId
      ).catch(() => {});
      await deleteTestRestaurant(t.adminToken, t.restaurantId).catch(() => {});
    }
    if (session) await session.context.close().catch(() => {});
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Owner Reservations");
    requireRelease("e2eSupport", support);
  });

  test("TC-2374: a late booking — the restaurant's cancel promises a refund, the guest's keeps the deposit, Refund anyway gives it back", async () => {
    const b = await paid("Late", 0, true);
    const dialog = await openCancel(b);
    const outcome = dialog.getByTestId("cancel-deposit-outcome");
    await expect(outcome).toContainText("$40");
    const restaurantText = await outcome.innerText();
    await expect(dialog.getByTestId("cancel-refund-anyway")).toHaveCount(0);
    await shot("01-late-restaurant");

    await dialog.getByTestId("cancel-by-guest").click();
    await expect(outcome).not.toHaveText(restaurantText);
    await shot("02-late-guest-kept");
    await dialog.getByTestId("cancel-refund-anyway").click();
    await expect(outcome).toHaveText(restaurantText);
    await shot("03-late-guest-refund-anyway");
    await confirmCancel();
    await expect
      .poll(async () => (await readReservation(b.id)).deposit?.status)
      .toBe("REFUNDED");
    expect(await refunded(b.intentId)).toBe(DEPOSIT);
    await shot("04-after-cancel");
  });

  test("TC-2375: a late guest cancel without Refund anyway keeps the deposit", async () => {
    const b = await paid("Kept", 0, true);
    const dialog = await openCancel(b);
    await dialog.getByTestId("cancel-by-guest").click();
    await confirmCancel();
    await expect
      .poll(async () => (await readReservation(b.id)).deposit?.status)
      .toBe("FORFEITED");
    expect(await refunded(b.intentId)).toBe(0);
  });

  test("TC-2376: Close this day — the dialog counts bookings and money, then cancels and refunds them all", async () => {
    const a = await paid("Close A", 8);
    const b = await paid("Close B", 8);
    await rp.gotoBookingsSubTab(t.restaurantId);
    await rp.pickDayInCalendar(dayOf(8));
    await expect(rp.bookingRow(a.guestName)).toBeVisible();
    await shot("05-day-before-close");
    await session.page.getByTestId("booking-close-day").click();
    const dialog = session.page.getByRole("dialog", { name: /^Close .+\?$/ });
    await expect(dialog.getByText("2 bookings are cancelled.")).toBeVisible();
    await expect(
      dialog.getByText("$80 goes back to 2 guests' cards.")
    ).toBeVisible();
    await shot("06-close-day-dialog");
    await dialog
      .getByRole("button", { name: "Cancel all 2 bookings and return $80" })
      .click();
    await expect(
      session.page.getByText(
        "Day closed. 2 bookings cancelled and $80 returned."
      )
    ).toBeVisible({ timeout: 30_000 });
    for (const x of [a, b])
      await expect(rp.bookingRow(x.guestName)).toContainText("Refunded $40");
    await shot("07-day-closed");
    for (const x of [a, b]) {
      expect((await readReservation(x.id)).status).toBe("CANCELLED");
      expect(await refunded(x.intentId)).toBe(DEPOSIT);
    }
  });

  test("TC-2377: closing a date with bookings on it offers to settle them; saying no leaves them, the row's button does it later", async () => {
    const b = await paid("Holiday", 9);
    await rp.gotoSettingsSubTab(t.restaurantId);
    await rp.openAddDateOverride();
    await rp.setDateOverrideDate(mmddyyyy(dayOf(9)));
    if (!(await rp.dateOverrideClosedSwitch().isChecked()))
      await rp.dateOverrideClosedSwitch().click();
    const saved = await rp.saveDateOverride();
    expect(saved.status()).toBe(201);
    const dialog = session.page.getByRole("dialog", { name: /^Close .+\?$/ });
    await expect(dialog.getByText("1 booking is cancelled.")).toBeVisible();
    await shot("08-closed-date-offer");
    await session.page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect((await readReservation(b.id)).status).not.toBe("CANCELLED");
    await shot("09-closed-date-row");

    await session.page.getByTestId(/^date-override-close-day-/).click();
    await dialog
      .getByRole("button", { name: "Cancel 1 booking and return $40" })
      .click();
    await expect
      .poll(async () => (await readReservation(b.id)).status, {
        timeout: 30_000,
      })
      .toBe("CANCELLED");
    // The booking is cancelled first and its refund follows a moment later.
    await expect
      .poll(() => refunded(b.intentId), { timeout: 20_000 })
      .toBe(DEPOSIT);
  });
});
