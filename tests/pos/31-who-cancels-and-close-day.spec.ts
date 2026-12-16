/**
 * 31-who-cancels-and-close-day.spec.ts — who cancels decides the deposit,
 * closing a whole day, the Reservations add-on guard, and the register during
 * an online pause (all decided 2026-12-15). Real HTTP + real Stripe TEST mode.
 * Spec: restaunax/docs/features/TABLE_RESERVATIONS.md → Who cancels decides
 * the deposit.
 *
 * The basic cases (guest link early/late, restaurant cancel refunds) are
 * TC-1279/1280/1282/2333 in 22-reservation-deposits.spec.ts.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import { generateGuestPhone, generateRunId } from "../../utils/testData";
import { localDateKey } from "../../utils/dealSchedule";
import {
  apiLogin,
  apiRequestRaw,
  closeDayWebRaw,
  closeRegisterSessionPosRaw,
  createPublicReservationRaw,
  createReservationOwnerRaw,
  createTabletOrderRaw,
  deactivateTabletDevice,
  deleteTestRestaurant,
  getPublicAvailabilityRaw,
  patchReservationOwnerRaw,
  putReservationSettingsOwnerRaw,
  openRegisterSessionPos,
  setRestaurantPublishedApi,
} from "../../utils/apiHelper";
import {
  acceptDepositPolicyRaw,
  createDepositRuleRaw,
  errorCode,
  mintPhase4Tenant,
  msg,
  openCheckBody,
  unwrap,
  type Phase4Tenant,
} from "../../utils/reservationPhase4Api";
import {
  closeTenant,
  hqAttachRaw,
  hqReservationsRow,
  liveSubscriptionTenant,
  type LiveTenant,
} from "../../utils/addonTrialsApi";
import {
  createChargeableTestAccount,
  intentIdFromClientSecret,
  listRefunds,
  payIntentAndFireWebhook,
} from "../../utils/stripeTestMode";
import {
  e2eSupportPresent,
  linkStripeAccount,
  readReservation,
  setReservationTime,
  smsTextsTo,
} from "../../utils/e2eSupport";
import { requireRelease } from "../../utils/releaseGate";

const CREDS_OK = !!process.env.ADMIN_EMAIL && !!process.env.ADMIN_PASSWORD;
const HOUR = 3_600_000;
const DEPOSIT = 4000; // $20 a guest, party of 2

interface Booked {
  id: string;
  intentId: string;
  phone: string;
  at: string;
}

test.describe("POS — Who cancels, close a day, online pause", () => {
  test.skip(!CREDS_OK, "ADMIN creds needed (the file mints its own tenants)");

  const runId = generateRunId();
  let support = false;
  let t: Phase4Tenant;
  let live: LiveTenant | undefined;
  let adminToken = "";
  let seq = 600;
  let slot = 0;

  const book = async (daysAhead: number): Promise<Booked> => {
    const date = localDateKey(t.timeZone, daysAhead);
    const slots = unwrap(
      await getPublicAvailabilityRaw(t.restaurantId, date, 2)
    ).slots as { scheduledAt: string }[];
    const at = slots[slot++ % slots.length]!.scheduledAt;
    const phone = generateGuestPhone(runId, ++seq);
    const res = await createPublicReservationRaw(t.restaurantId, {
      partySize: 2,
      scheduledAt: at,
      guestName: `Guest ${seq} ${runId}`,
      guestPhone: phone,
      policyAccepted: true,
      clientRequestId: `who-${runId}-${seq}`,
    });
    expect(res.status, msg(res.data)).toBe(201);
    const d = unwrap(res);
    const intentId = intentIdFromClientSecret(d.deposit.clientSecret);
    await payIntentAndFireWebhook(intentId);
    return { id: d.id ?? d.reservationId, intentId, phone, at };
  };

  /** A paid booking that is now 3 hours away: past the 24-hour deadline. */
  const bookLate = async (): Promise<Booked> => {
    const b = await book(6);
    await setReservationTime(b.id, new Date(Date.now() + 3 * HOUR));
    return b;
  };

  const refunded = async (intentId: string) =>
    (await listRefunds(intentId)).reduce((s, r) => s + Number(r.amount), 0);

  const cancelOwner = (id: string, body: Record<string, unknown> = {}) =>
    patchReservationOwnerRaw(t.token, t.restaurantId, id, {
      status: "CANCELLED",
      ...body,
    });

  const cancelPos = (id: string, body: Record<string, unknown> = {}) =>
    apiRequestRaw<any>(
      "POST",
      `/api/tablet/reservations/${id}/status`,
      { action: "cancel", ...body },
      t.tabletToken,
      { "x-staff-session": t.managerSession }
    );

  /** The one text about the cancel (sent after the deposit settles). */
  const cancelText = async (phone: string, since: number): Promise<string> => {
    let found: string[] = [];
    await expect
      .poll(
        async () =>
          (found = (await smsTextsTo(phone, since)).filter((m) =>
            /cancelled/i.test(m)
          )).length,
        { timeout: 20_000 }
      )
      .toBe(1);
    return found[0]!;
  };

  test.beforeAll(async () => {
    test.setTimeout(5 * 60_000);
    if (!CREDS_OK) return;
    support = await e2eSupportPresent();
    if (!support) return;
    adminToken = (
      await apiLogin(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!)
    ).accessToken;
    t = await mintPhase4Tenant(runId, {
      label: "who",
      stripe: true,
      maxPartiesPerSlot: 20,
      tableCapacity: 4,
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
    await openRegisterSessionPos(t.tabletToken, t.managerSession, 100);
  });

  test.afterAll(async () => {
    test.setTimeout(3 * 60_000);
    if (t) {
      await deactivateTabletDevice(
        t.adminToken,
        t.restaurantId,
        t.deviceId
      ).catch(() => {});
      await deleteTestRestaurant(t.adminToken, t.restaurantId).catch(() => {});
    }
    if (live) await closeTenant(adminToken, live);
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Reservations — who cancels");
    await allure.label("severity", "critical");
    requireRelease("e2eSupport", support);
  });

  test("TC-2367: the restaurant cancels late — always a full refund, even asked to keep it, and the text says so", async () => {
    const since = Date.now();
    const b = await bookLate();
    const res = await cancelOwner(b.id, {
      cancelledBy: "RESTAURANT",
      keepDeposit: true,
    });
    expect(res.status, msg(res.data)).toBe(200);
    expect(unwrap(res).deposit.status).toBe("REFUNDED");
    expect(await refunded(b.intentId)).toBe(DEPOSIT);
    const text = await cancelText(b.phone, since);
    expect(text).toContain("was cancelled by the restaurant");
    expect(text).toContain("Your $40.00 deposit is going back to your card");
  });

  test("TC-2368: a guest asks in time — refunded, whatever the old keep flag says; the text says they asked", async () => {
    const since = Date.now();
    const b = await book(4);
    const res = await cancelOwner(b.id, {
      cancelledBy: "GUEST",
      keepDeposit: true,
    });
    expect(res.status, msg(res.data)).toBe(200);
    expect(unwrap(res).deposit.status).toBe("REFUNDED");
    expect(await refunded(b.intentId)).toBe(DEPOSIT);
    const text = await cancelText(b.phone, since);
    expect(text).toContain("is cancelled, as you asked");
    expect(text).toContain("going back to your card");
  });

  test("TC-2369: on the POS, a guest asks late — kept; asked late with Refund anyway — refunded", async () => {
    const since = Date.now();
    const keep = await bookLate();
    const kept = await cancelPos(keep.id, { cancelledBy: "GUEST" });
    expect(kept.status, msg(kept.data)).toBe(200);
    expect(unwrap(kept).deposit.status).toBe("FORFEITED");
    expect(await refunded(keep.intentId)).toBe(0);
    expect(await cancelText(keep.phone, since)).toContain(
      "your $40.00 deposit is not refunded"
    );

    const give = await bookLate();
    const given = await cancelPos(give.id, {
      cancelledBy: "GUEST",
      refundDeposit: true,
    });
    expect(given.status, msg(given.data)).toBe(200);
    expect(unwrap(given).deposit.status).toBe("REFUNDED");
    expect(await refunded(give.intentId)).toBe(DEPOSIT);
  });

  test("TC-2370: an unknown canceller is refused and the booking stays", async () => {
    const b = await book(4);
    for (const res of [
      await cancelOwner(b.id, { cancelledBy: "NOBODY" }),
      await cancelPos(b.id, { cancelledBy: "NOBODY" }),
    ]) {
      expect(res.status, msg(res.data)).toBe(400);
    }
    expect((await readReservation(b.id)).status).not.toBe("CANCELLED");
    expect(await refunded(b.intentId)).toBe(0);
  });

  test("TC-2371: close a day — the preview counts it, closing cancels every booking and refunds every deposit; other days stay", async () => {
    const since = Date.now();
    const date = localDateKey(t.timeZone, 10);
    const a = await book(10);
    const b = await book(10);
    const other = await book(11);
    const path = `/restaurant/${t.restaurantId}/reservations/close-day`;

    const preview = await apiRequestRaw<any>(
      "GET",
      `${path}?date=${date}`,
      undefined,
      t.token
    );
    expect(preview.status, msg(preview.data)).toBe(200);
    expect(unwrap(preview)).toMatchObject({
      date,
      bookings: 2,
      deposits: 2,
      depositCents: 2 * DEPOSIT,
    });
    expect(await refunded(a.intentId), "a preview changes nothing").toBe(0);

    const closed = await apiRequestRaw<any>("POST", path, { date }, t.token);
    expect(closed.status, msg(closed.data)).toBe(200);
    expect(unwrap(closed)).toMatchObject({
      cancelled: 2,
      refunded: 2,
      refundedCents: 2 * DEPOSIT,
      refundsPending: 0,
    });
    for (const x of [a, b]) {
      expect((await readReservation(x.id)).status).toBe("CANCELLED");
      expect(await refunded(x.intentId)).toBe(DEPOSIT);
      expect(await cancelText(x.phone, since)).toContain(
        "was cancelled by the restaurant"
      );
    }
    expect((await readReservation(other.id)).status).not.toBe("CANCELLED");
    expect(await refunded(other.intentId)).toBe(0);

    const again = await apiRequestRaw<any>("POST", path, { date }, t.token);
    expect(again.status, msg(again.data)).toBe(200);
    expect(unwrap(again).cancelled).toBe(0);
    expect(await refunded(a.intentId), "never refunded twice").toBe(DEPOSIT);

    const past = await apiRequestRaw(
      "POST",
      path,
      { date: localDateKey(t.timeZone, -1) },
      t.token
    );
    expect(past.status).toBe(400);
  });

  test("TC-2372: online ordering paused — the website is refused, the register keeps selling; a closed day stops both", async () => {
    const online = () =>
      apiRequestRaw<any>(
        "POST",
        `/api/order/new/restaurantId/${t.restaurantId}`,
        {
          ...openCheckBody(t, ""),
          openCheck: undefined,
          tableId: undefined,
          customerEmail: `auto-guest-${runId}@restaunax-test.com`,
          customerPhone: "5555550123",
          firstName: "Gia",
          lastName: "Guest",
        }
      );
    const register = () =>
      createTabletOrderRaw(t.tabletToken, t.managerSession, {
        ...openCheckBody(t, ""),
        openCheck: undefined,
        tableId: undefined,
        paymentMethod: "CASH",
      });
    const ordering = (path: string) =>
      apiRequestRaw(
        "POST",
        `/api/restaurantId/${t.restaurantId}/ordering/${path}`,
        path === "pause" ? { minutes: 30 } : {},
        t.token
      );

    expect((await ordering("pause")).status).toBe(200);
    const web = await online();
    expect(web.status).toBe(400);
    expect(msg(web.data)).toMatch(/paused online orders/i);
    const pos = await register();
    expect(pos.status, msg(pos.data)).toBe(201);
    expect((await ordering("resume")).status).toBe(200);

    // The day only closes with every drawer counted.
    const drawer = await closeRegisterSessionPosRaw(
      t.tabletToken,
      t.managerSession,
      { countedCash: 100 }
    );
    expect(drawer.status, msg(drawer.data)).toBeLessThan(300);
    const day = await closeDayWebRaw(t.token, t.restaurantId);
    expect(day.status, msg(day.data)).toBe(201);
    const night = await register();
    expect(night.status).toBe(400);
    expect(msg(night.data)).toMatch(/closed/i);
    expect((await ordering("resume")).status).toBe(200);
  });

  test("TC-2373: the Reservations add-on can't be removed while a later booking holds a deposit; settled, it can", async () => {
    test.setTimeout(6 * 60_000);
    live = await liveSubscriptionTenant(adminToken, `${runId}live`);
    const { ownerToken, restaurantId } = live;
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    const addonId = String(
      (await hqReservationsRow(adminToken, restaurantId)).addon.id
    );
    const attached = await hqAttachRaw(adminToken, restaurantId, addonId);
    expect(attached.status, JSON.stringify(attached.data)).toBe(201);
    await linkStripeAccount(restaurantId, await createChargeableTestAccount());
    const on = await putReservationSettingsOwnerRaw(ownerToken, restaurantId, {
      depositsEnabled: true,
    });
    expect(on.status, msg(on.data)).toBe(200);
    const rule = await createDepositRuleRaw(ownerToken, restaurantId, {
      amountCents: 2000,
      amountType: "PER_GUEST",
    });
    expect(rule.status, msg(rule.data)).toBe(201);

    const row = unwrap(
      await createReservationOwnerRaw(ownerToken, restaurantId, {
        partySize: 2,
        scheduledAt: new Date(
          Math.floor((Date.now() + 45 * 24 * HOUR) / 900_000) * 900_000
        ).toISOString(),
        guestName: `Held ${runId}`,
        guestPhone: generateGuestPhone(runId, ++seq),
      })
    );
    const token = (await readReservation(row.id)).manageToken;
    const accepted = await acceptDepositPolicyRaw(token, {
      policyAccepted: true,
    });
    expect(accepted.status, msg(accepted.data)).toBe(200);
    const intentId = intentIdFromClientSecret(
      unwrap(accepted).depositDue.clientSecret
    );
    await payIntentAndFireWebhook(intentId);
    expect((await readReservation(row.id)).deposit?.status).toBe("PAID");

    const remove = () =>
      apiRequestRaw<any>(
        "DELETE",
        `/api/admin/addons/restaurants/instances/${attached.data.id}`,
        { cancelAtPeriodEnd: false },
        adminToken
      );
    const refused = await remove();
    expect(refused.status, msg(refused.data)).toBe(409);
    expect(errorCode(refused.data)).toBe("RESERVATION_DEPOSITS_HELD");
    expect(msg(refused.data)).toContain("$40.00");

    const cancelled = await patchReservationOwnerRaw(
      ownerToken,
      restaurantId,
      row.id,
      { status: "CANCELLED", cancelledBy: "RESTAURANT" }
    );
    expect(cancelled.status, msg(cancelled.data)).toBe(200);
    expect(await refunded(intentId)).toBe(DEPOSIT);
    const removed = await remove();
    expect(removed.status, msg(removed.data)).toBeLessThan(300);
  });
});
