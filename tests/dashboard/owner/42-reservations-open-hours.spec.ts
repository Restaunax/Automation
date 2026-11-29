/**
 * 42-reservations-open-hours.spec.ts — guests can only book while the
 * restaurant is open (RestauNax docs/features/TABLE_RESERVATIONS.md →
 * "Booking hours vs business hours", Neaj 2026-11-22; SPLIT_HOURS.md).
 *
 * The tenant's booking window runs all day (00:00–23:45, mintPhase4Tenant),
 * which is exactly the case that used to leak: its business hours are split
 * into lunch 11:00–15:00 and dinner 17:00–22:00.
 *
 *   TC-2061 A split day offers lunch and dinner online, nothing in the break
 *           and nothing while closed.
 *   TC-2062 A guest booking in the break is refused; at dinner it books.
 *   TC-2063 Store Settings > Holiday & special hours reach reservations: a
 *           closed date answers closed (date strip too); a lunch-only date
 *           offers no dinner.
 *   TC-2064 Staff may book in the break: created, flagged outsideHours.
 *   TC-2066 Staff may MOVE a booking into the break (portal and host stand):
 *           saved, flagged outsideHours; a move to dinner is not flagged.
 *   TC-2065 The online waitlist is closed in the break and open inside a
 *           window (already true before this change; ungated).
 *
 * TC-2061..2064 are gated on the backend that ships them (same branch as the
 * staff alerts: reservation settings carry `newBookingPush`).
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { generateGuestPhone, generateRunId } from "../../../utils/testData";
import {
  addDaysToKey as addDays,
  atLocal,
  localDateKey,
  splitDayAroundNow,
} from "../../../utils/dealSchedule";
import {
  apiRequestRaw,
  createPublicReservationRaw,
  createReservationOwnerRaw,
  deleteTestRestaurant,
  getPublicAvailabilityDaysRaw,
  getPublicAvailabilityRaw,
  getReservationSettingsOwnerRaw,
  patchReservationOwnerRaw,
  putReservationSettingsOwnerRaw,
  setBusinessHoursApi,
  updateReservationTabletRaw,
  type BusinessHoursRow,
} from "../../../utils/apiHelper";
import {
  getPublicWaitlistRaw,
  joinPublicWaitlistRaw,
  mintPhase4Tenant,
  msg,
  unwrap,
  type Phase4Tenant,
} from "../../../utils/reservationPhase4Api";

const READY = !!process.env.ADMIN_EMAIL && !!process.env.ADMIN_PASSWORD;
const DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];
const LUNCH = { openingTime: "11:00:00", closingTime: "15:00:00" };
const DINNER = { openingTime: "17:00:00", closingTime: "22:00:00" };

const splitDay = (
  day: string,
  windows = [LUNCH, DINNER]
): BusinessHoursRow => ({
  day,
  openingTime: windows[0]!.openingTime,
  closingTime: windows[windows.length - 1]!.closingTime,
  isClosed: false,
  is24Hours: false,
  windows: windows.length > 1 ? windows : null,
});

const slotTimes = (data: unknown): string[] =>
  ((unwrap({ data } as never)?.slots ?? []) as { time: string }[]).map(
    (s) => s.time
  );

test.describe("Owner — Reservations only while open @reservations-open-hours", () => {
  test.skip(!READY, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

  const runId = generateRunId();
  let t: Phase4Tenant;
  let supported = false;
  let seq = 400;
  const phone = () => generateGuestPhone(runId, ++seq);
  /** A date a week out, so min notice and today's clock never interfere. */
  let date: string;
  const special = (method: "POST" | "DELETE", body?: unknown, id?: string) =>
    apiRequestRaw<Record<string, unknown>>(
      method,
      `/api/restaurantId/${t.restaurantId}/special-hours${id ? `/${id}` : ""}`,
      body,
      t.token
    );

  test.beforeAll(async () => {
    t = await mintPhase4Tenant(runId, { label: "OpenHours", tableCapacity: 6 });
    await setBusinessHoursApi(
      t.token,
      t.restaurantId,
      DAYS.map((d) => splitDay(d))
    );
    date = addDays(localDateKey(t.timeZone), 7);
    const s = await getReservationSettingsOwnerRaw(t.token, t.restaurantId);
    supported = typeof unwrap(s)?.newBookingPush === "string";
  });

  test.afterAll(async () => {
    if (t?.restaurantId)
      await deleteTestRestaurant(t.adminToken, t.restaurantId).catch(() => {});
  });

  const gated = () =>
    test.skip(
      !supported,
      "Backend predates the open-hours rule for online bookings"
    );

  test("TC-2061 a split day offers lunch and dinner online, nothing in the break", async () => {
    gated();
    await allure.feature("Reservations");
    await allure.story("Online bookings only while open");
    const res = await getPublicAvailabilityRaw(t.restaurantId, date, 2);
    expect(res.status, msg(res.data)).toBe(200);
    const times = slotTimes(res.data);
    expect(times).toContain("11:00");
    expect(times).toContain("17:00");
    expect(times.filter((x) => x >= "15:00" && x < "17:00")).toEqual([]);
    expect(times.filter((x) => x < "11:00" || x >= "22:00")).toEqual([]);
  });

  test("TC-2062 a guest booking in the break is refused; at dinner it books", async () => {
    gated();
    await allure.feature("Reservations");
    await allure.story("Online bookings only while open");
    const inBreak = await createPublicReservationRaw(t.restaurantId, {
      guestName: "Break Guest",
      guestPhone: phone(),
      partySize: 2,
      scheduledAt: atLocal(t.timeZone, date, "16:00"),
    });
    expect(inBreak.status, msg(inBreak.data)).toBe(409);
    expect((inBreak.data as { errorCode?: string }).errorCode).toBe(
      "RESERVATION_SLOT_UNAVAILABLE"
    );
    const atDinner = await createPublicReservationRaw(t.restaurantId, {
      guestName: "Dinner Guest",
      guestPhone: phone(),
      partySize: 2,
      scheduledAt: atLocal(t.timeZone, date, "18:00"),
    });
    expect(atDinner.status, msg(atDinner.data)).toBe(201);
  });

  test("TC-2063 Store Settings holiday hours reach reservations", async () => {
    gated();
    await allure.feature("Reservations");
    await allure.story("Online bookings only while open");
    const holiday = addDays(date, 1);
    const closed = await special("POST", {
      date: holiday,
      isClosed: true,
      note: `Auto closed ${runId}`,
    });
    expect(closed.status, msg(closed.data)).toBe(201);
    const closedId = String(unwrap(closed).id);
    try {
      const day = await getPublicAvailabilityRaw(t.restaurantId, holiday, 2);
      expect(unwrap(day)).toMatchObject({
        slots: [],
        closed: true,
        reason: "closed_override",
      });
      const strip = await getPublicAvailabilityDaysRaw(t.restaurantId, {
        from: holiday,
        to: holiday,
        partySize: 2,
      });
      expect(unwrap(strip).days).toEqual([{ date: holiday, status: "closed" }]);
    } finally {
      await special("DELETE", undefined, closedId);
    }

    const lunchOnly = await special("POST", {
      date: holiday,
      isClosed: false,
      openingTime: "11:00:00",
      closingTime: "15:00:00",
      note: `Auto lunch only ${runId}`,
    });
    expect(lunchOnly.status, msg(lunchOnly.data)).toBe(201);
    try {
      const times = slotTimes(
        (await getPublicAvailabilityRaw(t.restaurantId, holiday, 2)).data
      );
      expect(times.length).toBeGreaterThan(0);
      expect(times.filter((x) => x >= "15:00")).toEqual([]);
    } finally {
      await special("DELETE", undefined, String(unwrap(lunchOnly).id));
    }
  });

  test("TC-2064 staff can book in the break, and are told the restaurant is closed", async () => {
    gated();
    await allure.feature("Reservations");
    await allure.story("Online bookings only while open");
    const inBreak = await createReservationOwnerRaw(t.token, t.restaurantId, {
      guestName: "Private Party",
      guestPhone: phone(),
      partySize: 4,
      scheduledAt: atLocal(t.timeZone, date, "15:30"),
    });
    expect(inBreak.status, msg(inBreak.data)).toBe(201);
    expect(unwrap(inBreak).outsideHours).toBe(true);
    const atLunch = await createReservationOwnerRaw(t.token, t.restaurantId, {
      guestName: "Lunch Regular",
      guestPhone: phone(),
      partySize: 2,
      scheduledAt: atLocal(t.timeZone, date, "12:00"),
    });
    expect(atLunch.status, msg(atLunch.data)).toBe(201);
    expect(unwrap(atLunch)).not.toHaveProperty("outsideHours");
  });

  test("TC-2066 staff can move a booking into the break, and are told the restaurant is closed", async () => {
    gated();
    await allure.feature("Reservations");
    await allure.story("Online bookings only while open");
    const created = await createReservationOwnerRaw(t.token, t.restaurantId, {
      guestName: "Moving Party",
      guestPhone: phone(),
      partySize: 2,
      scheduledAt: atLocal(t.timeZone, date, "12:30"),
    });
    expect(created.status, msg(created.data)).toBe(201);
    const id = String(unwrap(created).id);

    // Owner portal: into the break → saved, flagged.
    const toBreak = await patchReservationOwnerRaw(
      t.token,
      t.restaurantId,
      id,
      {
        scheduledAt: atLocal(t.timeZone, date, "15:30"),
      }
    );
    expect(toBreak.status, msg(toBreak.data)).toBe(200);
    expect(unwrap(toBreak).outsideHours).toBe(true);

    // Host stand: back to dinner → saved, no flag.
    const toDinner = await updateReservationTabletRaw(
      t.tabletToken,
      t.managerSession,
      id,
      { scheduledAt: atLocal(t.timeZone, date, "18:30") }
    );
    expect(toDinner.status, msg(toDinner.data)).toBe(200);
    expect(unwrap(toDinner)).not.toHaveProperty("outsideHours");

    // Host stand: into the break again → flagged.
    const again = await updateReservationTabletRaw(
      t.tabletToken,
      t.managerSession,
      id,
      { scheduledAt: atLocal(t.timeZone, date, "16:15") }
    );
    expect(again.status, msg(again.data)).toBe(200);
    expect(unwrap(again).outsideHours).toBe(true);
  });

  test("TC-2065 the online waitlist is closed in the break, open inside a window", async () => {
    await allure.feature("Reservations");
    await allure.story("Online bookings only while open");
    const brk = splitDayAroundNow(t.timeZone, "break");
    const first = splitDayAroundNow(t.timeZone, "first");
    test.skip(
      !brk || !first,
      "No room for a split day around the current time"
    );
    const on = await putReservationSettingsOwnerRaw(t.token, t.restaurantId, {
      onlineWaitlistEnabled: true,
    });
    expect(on.ok, msg(on.data)).toBe(true);
    try {
      await setBusinessHoursApi(
        t.token,
        t.restaurantId,
        DAYS.map((d) =>
          d === brk!.dayName ? splitDay(d, brk!.windows) : splitDay(d)
        )
      );
      const status = unwrap(await getPublicWaitlistRaw(t.restaurantId, 2));
      expect(status.status).toBe("closed");
      const join = await joinPublicWaitlistRaw(t.restaurantId, {
        partySize: 2,
        guestName: "Break Walker",
        guestPhone: phone(),
      });
      expect(join.status, msg(join.data)).toBe(409);
      expect((join.data as { errorCode?: string }).errorCode).toBe(
        "WAITLIST_CLOSED"
      );

      await setBusinessHoursApi(
        t.token,
        t.restaurantId,
        DAYS.map((d) =>
          d === first!.dayName ? splitDay(d, first!.windows) : splitDay(d)
        )
      );
      expect(unwrap(await getPublicWaitlistRaw(t.restaurantId, 2)).status).toBe(
        "open"
      );
    } finally {
      await setBusinessHoursApi(
        t.token,
        t.restaurantId,
        DAYS.map((d) => splitDay(d))
      );
    }
  });
});
