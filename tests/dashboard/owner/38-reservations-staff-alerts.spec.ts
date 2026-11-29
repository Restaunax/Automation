/**
 * 38-reservations-staff-alerts.spec.ts — staff alerts for online bookings
 * (RestauNax docs/features/TABLE_RESERVATIONS.md → "Staff alerts for online
 * bookings"):
 *
 *   - the three settings (newBookingPush, bookingAlertEmails,
 *     bookingSummaryEmail): defaults, validation, and the portal's Staff
 *     alerts card saving them;
 *   - a guest's online booking starts New, and /seen clears it for every
 *     device (tablet host feed);
 *   - with booking emails on, the owner gets "New booking" and "Booking
 *     cancelled" emails (Mailpit); a staff phone booking sends none;
 *   - "Reservations is on" reaches the owner when the add-on is granted.
 *
 * The morning summary is time-driven (09:00 local) and is covered by the
 * backend's unit tests, not here. Own throwaway tenant (mintPhase4Tenant).
 * Gated on the backend returning `newBookingPush`. TC-2122 → TC-2127.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createOwnerReservationsPage } from "../../../pages/dashboard/owner/OwnerReservationsPage";
import { generateGuestPhone, generateRunId } from "../../../utils/testData";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { atLocal, localDateKey } from "../../../utils/dealSchedule";
import {
  apiRequestRaw,
  cancelManagedReservationRaw,
  createPublicReservationRaw,
  createReservationOwnerRaw,
  deleteTestRestaurant,
  getHostRaw,
  getReservationSettingsOwnerRaw,
  putReservationSettingsOwnerRaw,
  setBusinessHoursApi,
} from "../../../utils/apiHelper";
import {
  mintPhase4Tenant,
  msg,
  unwrap,
  type Phase4Tenant,
} from "../../../utils/reservationPhase4Api";
import { listEmailIds, waitForEmail } from "../../../utils/emailHelper";

const READY = !!process.env.ADMIN_EMAIL && !!process.env.ADMIN_PASSWORD;
const MAIL = !!process.env.MAILPIT_BASE_URL;

/** The row with this id anywhere in a host-feed payload. */
const findRow = (
  node: unknown,
  id: string
): Record<string, unknown> | undefined => {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findRow(n, id);
      if (hit) return hit;
    }
    return undefined;
  }
  const obj = node as Record<string, unknown>;
  if (obj.id === id && "guestName" in obj) return obj;
  for (const v of Object.values(obj)) {
    const hit = findRow(v, id);
    if (hit) return hit;
  }
  return undefined;
};

test.describe("Owner — Reservations staff alerts @reservations-staff-alerts", () => {
  test.skip(!READY, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

  const runId = generateRunId();
  let t: Phase4Tenant;
  let supported = false;
  let session: UiLoginSession | undefined;
  let seq = 700;
  const phone = () => generateGuestPhone(runId, ++seq);
  const tomorrowAt = (hhmm: string) =>
    atLocal(t.timeZone, localDateKey(t.timeZone, 1), hhmm);

  test.beforeAll(async () => {
    // An 8-top: TC-2126 books a party of 6 (a 4-top fits no one that size).
    t = await mintPhase4Tenant(runId, { label: "Alerts", tableCapacity: 8 });
    // Open around the clock: guests may only book while the restaurant is
    // open (RestauNax #1209), and these tests are about alerts, not hours.
    await setBusinessHoursApi(
      t.token,
      t.restaurantId,
      [
        "SUNDAY",
        "MONDAY",
        "TUESDAY",
        "WEDNESDAY",
        "THURSDAY",
        "FRIDAY",
        "SATURDAY",
      ].map((day) => ({
        day,
        openingTime: null,
        closingTime: null,
        isClosed: false,
        is24Hours: true,
      }))
    );
    const res = await getReservationSettingsOwnerRaw(t.token, t.restaurantId);
    supported = typeof unwrap(res)?.newBookingPush === "string";
  });

  test.afterAll(async () => {
    if (session) await session.context.close().catch(() => {});
    if (t?.restaurantId)
      await deleteTestRestaurant(t.adminToken, t.restaurantId).catch(() => {});
  });

  test.beforeEach(() => {
    test.skip(
      !supported,
      "Backend predates staff alerts (no newBookingPush on reservation settings)"
    );
  });

  test("TC-2122 defaults: push on for same-day/large, both emails off; bad value refused", async () => {
    await allure.feature("Reservations");
    await allure.story("Staff alerts for online bookings");
    const s = unwrap(
      await getReservationSettingsOwnerRaw(t.token, t.restaurantId)
    );
    expect(s.newBookingPush).toBe("SAME_DAY_AND_LARGE");
    expect(s.bookingAlertEmails).toBe(false);
    expect(s.bookingSummaryEmail).toBe(false);

    const bad = await putReservationSettingsOwnerRaw(t.token, t.restaurantId, {
      newBookingPush: "SOMETIMES",
    });
    expect(bad.status, msg(bad.data)).toBe(400);
  });

  test("TC-2123 portal: the Staff alerts card saves the push choice and the summary switch", async ({
    browser,
  }) => {
    await allure.feature("Reservations");
    await allure.story("Staff alerts for online bookings");
    session = await loginViaUi(browser, t.ownerEmail, t.ownerPassword);
    const page = session.page;
    const rp = createOwnerReservationsPage(page);
    await rp.gotoSettingsSubTab(t.restaurantId);

    const card = page.getByTestId("staff-alerts-card");
    await expect(card).toBeVisible();
    await expect(card.getByText("Staff alerts", { exact: true })).toBeVisible();
    await expect(
      card.getByLabel(
        "Same-day bookings, parties of 6 or more, and bookings with a note"
      )
    ).toBeChecked();

    await card
      .getByLabel("Every online booking, change and cancellation")
      .check();
    await page
      .getByTestId("staff-alerts-summary-toggle")
      .locator("input")
      .check();
    const res = await rp.saveReservationSettings();
    expect(res.status()).toBe(200);

    const s = unwrap(
      await getReservationSettingsOwnerRaw(t.token, t.restaurantId)
    );
    expect(s.newBookingPush).toBe("ALL");
    expect(s.bookingSummaryEmail).toBe(true);
    expect(s.bookingAlertEmails).toBe(false);
  });

  test("TC-2124 a guest's online booking starts New; /seen clears it for every device", async () => {
    await allure.feature("Reservations");
    await allure.story("Staff alerts for online bookings");
    const guestName = `Online Guest ${runId}`;
    const created = await createPublicReservationRaw(t.restaurantId, {
      partySize: 2,
      scheduledAt: tomorrowAt("18:00"),
      guestName,
      guestPhone: phone(),
    });
    expect(created.status, msg(created.data)).toBe(201);
    const id = String(unwrap(created).reservationId);

    const date = localDateKey(t.timeZone, 1);
    const before = await getHostRaw(t.tabletToken, t.managerSession, date);
    expect(findRow(before.data, id)?.isNew).toBe(true);

    const seen = await apiRequestRaw(
      "POST",
      `/api/tablet/reservations/${id}/seen`,
      {},
      t.tabletToken,
      { "X-Staff-Session": t.managerSession }
    );
    expect(seen.status, msg(seen.data)).toBe(200);
    expect(unwrap(seen).changed).toBe(true);

    const after = await getHostRaw(t.tabletToken, t.managerSession, date);
    expect(findRow(after.data, id)?.isNew).toBe(false);

    // Idempotent: a second open changes nothing.
    const again = await apiRequestRaw(
      "POST",
      `/api/tablet/reservations/${id}/seen`,
      {},
      t.tabletToken,
      { "X-Staff-Session": t.managerSession }
    );
    expect(unwrap(again).changed).toBe(false);
  });

  test("TC-2125 a staff phone booking is never New", async () => {
    await allure.feature("Reservations");
    await allure.story("Staff alerts for online bookings");
    const res = await createReservationOwnerRaw(t.token, t.restaurantId, {
      partySize: 3,
      scheduledAt: tomorrowAt("19:00"),
      guestName: `Phone Guest ${runId}`,
      guestPhone: phone(),
    });
    expect(res.status, msg(res.data)).toBe(201);
    const row = unwrap(res);
    expect(row.isNew).toBe(false);
  });

  test("TC-2126 booking emails: the owner hears about an online booking and its cancellation, not a staff booking", async () => {
    test.skip(!MAIL, "MAILPIT_BASE_URL not set");
    await allure.feature("Reservations");
    await allure.story("Staff alerts for online bookings");
    const on = await putReservationSettingsOwnerRaw(t.token, t.restaurantId, {
      bookingAlertEmails: true,
    });
    expect(on.status, msg(on.data)).toBe(200);

    const guestName = `Mail Guest ${runId}`;
    const notBefore = new Date();
    const created = await createPublicReservationRaw(t.restaurantId, {
      partySize: 6,
      // Away from the other tests' evening bookings: the tenant paces at two
      // parties per slot, and long large-party bookings overlap.
      scheduledAt: tomorrowAt("13:00"),
      guestName,
      guestPhone: phone(),
      guestNotes: "Peanut allergy",
    });
    expect(created.status, msg(created.data)).toBe(201);
    const mail = await waitForEmail(t.ownerEmail, {
      subjectPattern: new RegExp(`New booking: ${guestName}`),
      notBefore,
      timeoutMs: 45_000,
    });
    expect(mail.html_body).toContain("New online booking");
    expect(mail.html_body).toContain("Peanut allergy");

    // A staff booking sends nothing.
    const staffName = `Staff Mail Guest ${runId}`;
    const staffAt = new Date();
    const staff = await createReservationOwnerRaw(t.token, t.restaurantId, {
      partySize: 2,
      scheduledAt: tomorrowAt("17:00"),
      guestName: staffName,
      guestPhone: phone(),
    });
    expect(staff.status, msg(staff.data)).toBe(201);

    // The guest cancels from their manage link.
    const manageUrl = String(unwrap(created).manageUrl ?? "");
    const token = manageUrl.split("/").pop() ?? "";
    expect(token).not.toBe("");
    const cancelAt = new Date();
    const cancelled = await cancelManagedReservationRaw(token);
    expect(cancelled.status, msg(cancelled.data)).toBe(200);
    await waitForEmail(t.ownerEmail, {
      subjectPattern: new RegExp(`Booking cancelled: ${guestName}`),
      notBefore: cancelAt,
      timeoutMs: 45_000,
    });

    const staffMails = await listEmailIds(t.ownerEmail, {
      subjectPattern: new RegExp(staffName),
      notBefore: staffAt,
    });
    expect(staffMails).toHaveLength(0);
  });

  test("TC-2127 'Reservations is on' reached the owner when the add-on was granted", async () => {
    test.skip(!MAIL, "MAILPIT_BASE_URL not set");
    await allure.feature("Reservations");
    await allure.story("Staff alerts for online bookings");
    // mintPhase4Tenant granted TABLE_RESERVATIONS through an HQ override.
    const mail = await waitForEmail(t.ownerEmail, {
      subjectPattern: /Reservations is on/,
      timeoutMs: 30_000,
    });
    expect(mail.html_body).toContain("https://restaunax.com/help/reservations");
  });
});
