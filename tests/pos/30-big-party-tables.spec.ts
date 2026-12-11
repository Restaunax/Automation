/**
 * 30-big-party-tables.spec.ts — big parties across joined tables, tablet API
 * level (RestauNax feat/big-party-tables; docs/features/TABLE_RESERVATIONS.md).
 * TC-2353..2356 and TC-2358. The owner's suggestions are
 * dashboard/owner/api-table-combination-suggestions.spec.ts.
 *
 * The rules under test:
 *   - POST /api/tablet/tables/:tableId/join-tables {addTableIds}: "Add a
 *     table" for whoever sits at a table — a seated walk-in or an open check
 *     with nobody seated. It becomes one seated walk-in party across the
 *     tables (the check, its guests and seat time carried over). 409
 *     TABLE_NOT_SEATED when nobody sits there; 409 RESERVATION_CONFLICT when
 *     an added table is taken. A table already in a party adds to that party.
 *   - PUT /api/tablet/reservations/:id/party-tables {tableIds}: set a seated
 *     party's tables to exactly these. Added tables must be free (409
 *     RESERVATION_CONFLICT); the open check's table can't go (409
 *     PARTY_CHECK_TABLE_REQUIRED).
 *   - POST /api/tablet/tables/seat-check {tableIds, partySize,
 *     reservationId?} → `data.atRisk[]`: bookings in the next 4 hours, not
 *     seated and holding no table, that fit the floor before this seating
 *     (one table, a saved group, or touching tables on the floor plan) and
 *     would not after. Advisory, read-only.
 *   - All three answer 403 RESERVATIONS_NOT_ENABLED without the add-on.
 *
 * Own throwaway tenant (always fresh) with table service and Reservations, a
 * REGISTER device and the owner's MANAGER PIN session. Tables: W1..W3 and
 * C1..C3 (4-tops, not placed) for joins; P1..P4 (not placed) for the
 * permission check; A1..A3 (4-tops in a row on the
 * floor plan, 10 units apart) for the seat check. Every check is cancelled
 * and every party and booking closed before the add-on goes away; the
 * restaurant is deleted at the end.
 *
 * Deploy gate: `RELEASED_ON_QA.bigPartyTables` (probe: the owner's
 * suggestions route answers 200 or 403, not 404). Serial.
 * `@big-party-tables`.
 */

import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import { requireEnv } from "../../utils/envGate";
import { generateRunId, generateGuestPhone } from "../../utils/testData";
import { probeBigPartyTables, requireRelease } from "../../utils/releaseGate";
import {
  apiLogin,
  createSecondOwner,
  deleteTestRestaurant,
  createMenuGroupNamed,
  createMenuItemFull,
  permanentlyDeleteMenuItemApi,
  deleteTestMenuGroup,
  createTabletDevice,
  tabletLogin,
  deactivateTabletDevice,
  updateRestaurantSettingsApi,
  setOwnerPosPin,
  tabletStaffSignIn,
  tabletRaw,
  createTabletOrderRaw,
  cancelTabletOrderRaw,
  setFeatureOverrideAdminRaw,
  deleteFeatureOverrideAdminRaw,
  createTableOwnerRaw,
  createTableSectionOwnerRaw,
  saveTableLayoutOwnerRaw,
  getFloorRaw,
  putReservationSettingsOwnerRaw,
  createReservationServicePeriodOwnerRaw,
  createReservationOwnerRaw,
  reservationStatusTabletRaw,
  seatReservationTabletRaw,
  seatWalkInTabletRaw,
  seatPartyTabletRaw,
  createPinStaffTabletRaw,
  type TabletDevice,
  type ApiMenuItem,
} from "../../utils/apiHelper";

const RESERVATIONS = "TABLE_RESERVATIONS";
const ITEM_PRICE = 10;
const MINUTE = 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = Record<string, any>;
interface Table {
  id: string;
  name: string;
}

const msg = (body: unknown): string =>
  body && typeof body === "object" && "message" in body
    ? String((body as { message: unknown }).message)
    : JSON.stringify(body);

const errorCode = (body: unknown): string =>
  body && typeof body === "object" && "errorCode" in body
    ? String((body as { errorCode: unknown }).errorCode)
    : "";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const unwrap = (res: { data: unknown }): any => (res.data as Rec)?.data;

const sorted = (ids: string[]) => [...ids].sort();

test.describe.configure({ mode: "serial" });

test.describe("POS — big parties across joined tables @big-party-tables", () => {
  requireEnv(
    ["ADMIN_EMAIL", "ADMIN_PASSWORD"],
    "the file mints its own throwaway tenant"
  );

  const runId = generateRunId();
  let adminToken = "";
  let token = "";
  let restaurantId = "";
  let present = false;
  let groupId = "";
  let item: ApiMenuItem | undefined;
  let device: TabletDevice | undefined;
  let tabletToken = "";
  let managerSession = "";
  const managerPin = "8462";
  const tables: Record<string, Table> = {};
  /** Checks to cancel, parties to complete, bookings to cancel. */
  const orderIds: string[] = [];
  const partyIds: string[] = [];
  const bookingIds: string[] = [];
  let tidied = false;

  const at = (minutesFromNow: number) =>
    new Date(Date.now() + minutesFromNow * MINUTE).toISOString();

  const floorState = async (tableId: string): Promise<string> => {
    const rows = (unwrap(await getFloorRaw(tabletToken))?.tables ??
      []) as Rec[];
    return String(rows.find((r) => r.table?.id === tableId)?.state ?? "");
  };

  const joinTables = (tableId: string, addTableIds: string[]) =>
    tabletRaw<Rec>(
      tabletToken,
      "POST",
      `/tables/${tableId}/join-tables`,
      { addTableIds },
      managerSession
    );

  const setPartyTables = (reservationId: string, tableIds: string[]) =>
    tabletRaw<Rec>(
      tabletToken,
      "PUT",
      `/reservations/${reservationId}/party-tables`,
      { tableIds },
      managerSession
    );

  const seatCheck = (body: {
    tableIds: string[];
    partySize: number;
    reservationId?: string;
  }) =>
    tabletRaw<Rec>(
      tabletToken,
      "POST",
      "/tables/seat-check",
      body,
      managerSession
    );

  const atRisk = async (body: Parameters<typeof seatCheck>[0]) => {
    const res = await seatCheck(body);
    expect(res.status, msg(res.data)).toBe(200);
    const list = unwrap(res)?.atRisk;
    expect(Array.isArray(list), JSON.stringify(res.data)).toBe(true);
    return list as Rec[];
  };

  const openCheck = async (tableId: string): Promise<string> => {
    const res = await createTabletOrderRaw(tabletToken, managerSession, {
      restaurantId,
      orderType: "PICKUP",
      subtotal: ITEM_PRICE,
      tax: 0,
      tip: 0,
      total: ITEM_PRICE,
      customerPhone: "",
      orderItems: [
        {
          menuItemId: item!.id,
          menuItemName: item!.name,
          quantity: 1,
          price: ITEM_PRICE,
        },
      ],
      openCheck: true,
      tableId,
      guestCount: 5,
    });
    expect(res.status, msg(res.data)).toBe(201);
    orderIds.push(res.data.id!);
    return res.data.id!;
  };

  /** Close everything this file opened while the add-on is still on. */
  const tidy = async () => {
    if (tidied || !tabletToken) return;
    tidied = true;
    for (const id of orderIds)
      await cancelTabletOrderRaw(
        tabletToken,
        managerSession,
        id,
        "Automation cleanup"
      ).catch(() => {});
    for (const id of partyIds)
      await reservationStatusTabletRaw(
        tabletToken,
        managerSession,
        id,
        "complete"
      ).catch(() => {});
    for (const id of bookingIds)
      await reservationStatusTabletRaw(
        tabletToken,
        managerSession,
        id,
        "cancel"
      ).catch(() => {});
  };

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    adminToken = (
      await apiLogin(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!)
    ).accessToken;
    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId)
      throw new Error("[big-party-tables] no throwaway restaurant");
    token = tenant.accessToken;
    restaurantId = tenant.restaurantId;

    present = await probeBigPartyTables(token, restaurantId);
    if (!present) return;

    await updateRestaurantSettingsApi(token, restaurantId, {
      tableServiceEnabled: true,
      acceptingOrders: true,
    });
    const grant = await setFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      RESERVATIONS,
      true
    );
    if (!grant.ok)
      throw new Error(
        `[big-party-tables] could not grant ${RESERVATIONS}: ${msg(grant.data)}`
      );

    const settings = await putReservationSettingsOwnerRaw(token, restaurantId, {
      advanceBookingDays: 30,
      minNoticeMinutes: 0,
    });
    if (!settings.ok)
      throw new Error(
        `[big-party-tables] reservation settings: ${msg(settings.data)}`
      );
    for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek++) {
      const period = await createReservationServicePeriodOwnerRaw(
        token,
        restaurantId,
        {
          name: `Full Day ${dayOfWeek} ${runId}`,
          dayOfWeek,
          startTime: "00:00",
          endTime: "23:45",
          slotIntervalMinutes: 15,
          isActive: true,
        }
      );
      if (!period.ok)
        throw new Error(
          `[big-party-tables] day ${dayOfWeek} period: ${msg(period.data)}`
        );
    }

    const section = await createTableSectionOwnerRaw(token, restaurantId, {
      name: `Main ${runId}`,
    });
    if (section.status !== 201)
      throw new Error(`[big-party-tables] section: ${msg(section.data)}`);
    const sectionId = unwrap(section).id as string;
    for (const key of [
      "W1",
      "W2",
      "W3",
      "C1",
      "C2",
      "C3",
      "A1",
      "A2",
      "A3",
      "P1",
      "P2",
      "P3",
      "P4",
    ]) {
      const name = `${key} ${runId}`;
      const created = await createTableOwnerRaw(token, restaurantId, {
        name,
        sectionId,
        capacity: 4,
      });
      if (created.status !== 201)
        throw new Error(
          `[big-party-tables] table ${key}: ${msg(created.data)}`
        );
      tables[key] = { id: unwrap(created).id, name };
    }
    // A1..A3 touch (10 apart); the others are never placed.
    const layout = await saveTableLayoutOwnerRaw(
      token,
      restaurantId,
      ["A1", "A2", "A3"].map((key, i) => ({
        id: tables[key]!.id,
        posX: 100 + i * 110,
        posY: 100,
        width: 100,
        height: 100,
        rotation: 0,
        shape: "SQUARE",
        sectionId,
      }))
    );
    if (!layout.ok)
      throw new Error(`[big-party-tables] layout: ${msg(layout.data)}`);

    groupId = (
      await createMenuGroupNamed(token, `Automation Big Party ${runId}`, {
        restaurantId,
      })
    ).id;
    item = await createMenuItemFull(
      token,
      groupId,
      `Party Platter ${runId}`,
      ITEM_PRICE
    );

    device = await createTabletDevice(
      adminToken,
      restaurantId,
      `Automation Big Party POS ${runId}`
    );
    tabletToken = await tabletLogin(device.name, device.code);
    const managerId = await setOwnerPosPin(token, restaurantId, managerPin);
    managerSession = await tabletStaffSignIn(
      tabletToken,
      managerId,
      managerPin
    );
  });

  test.afterAll(async () => {
    test.setTimeout(120_000);
    if (!adminToken || !restaurantId) return;
    await tidy();
    await deleteFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      RESERVATIONS
    ).catch(() => {});
    if (item)
      await permanentlyDeleteMenuItemApi(adminToken, item.id).catch(() => {});
    if (groupId) await deleteTestMenuGroup(token, groupId).catch(() => {});
    if (device)
      await deactivateTabletDevice(token, restaurantId, device.id).catch(
        () => {}
      );
    await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
      console.warn(
        `[big-party-tables] cleanup of restaurant ${restaurantId}:`,
        err
      )
    );
  });

  test.beforeEach(async () => {
    requireRelease("bigPartyTables", present);
    await allure.label("feature", "POS big parties");
    await allure.label("severity", "critical");
  });

  test("TC-2353: a walk-in at one table gets another table: one seated party of 6 across both; a table nobody sits at answers TABLE_NOT_SEATED", async () => {
    await allure.description(
      "Seat a walk-in of 6 at W1 (POST /tables/:id/seat), then POST " +
        "/tables/W1/join-tables {addTableIds:[W2]}: a SEATED party of 6 on " +
        "W1 + W2, and the floor reads both SEATED. join-tables from W3, " +
        "where nobody sits, answers 409 TABLE_NOT_SEATED and W3 stays " +
        "AVAILABLE."
    );
    const { W1, W2, W3 } = tables as Record<string, Table>;
    const seated = await seatWalkInTabletRaw(
      tabletToken,
      managerSession,
      W1!.id,
      6
    );
    expect(seated.ok, msg(seated.data)).toBe(true);

    const joined = await joinTables(W1!.id, [W2!.id]);
    expect([200, 201], msg(joined.data)).toContain(joined.status);
    const party = unwrap(joined);
    partyIds.push(party.id);
    expect(party.status).toBe("SEATED");
    expect(party.partySize).toBe(6);
    expect(sorted(party.tableIds)).toEqual(sorted([W1!.id, W2!.id]));
    expect(await floorState(W1!.id)).toBe("SEATED");
    expect(await floorState(W2!.id)).toBe("SEATED");

    const nobody = await joinTables(W3!.id, [W2!.id]);
    expect(nobody.status, msg(nobody.data)).toBe(409);
    expect(errorCode(nobody.data)).toBe("TABLE_NOT_SEATED");
    expect(await floorState(W3!.id)).toBe("AVAILABLE");
  });

  test("TC-2354: an open check with nobody seated gets another table, then the party adds and removes tables; the check's table stays and a taken table is refused", async () => {
    await allure.description(
      "Open a check on C1 (5 guests), join C2: a SEATED party on C1 + C2 " +
        "carrying the check (orderId). PUT /reservations/:id/party-tables: " +
        "[C1, C2, C3] adds C3; [C1, C3] removes C2 (AVAILABLE again); [C3] " +
        "answers 409 PARTY_CHECK_TABLE_REQUIRED; adding W1 (the walk-in " +
        "party's) answers 409 RESERVATION_CONFLICT, and so does joining C3 " +
        "from W1."
    );
    const { C1, C2, C3, W1 } = tables as Record<string, Table>;
    const orderId = await openCheck(C1!.id);

    const joined = await joinTables(C1!.id, [C2!.id]);
    expect([200, 201], msg(joined.data)).toContain(joined.status);
    const party = unwrap(joined);
    partyIds.push(party.id);
    expect(party.status).toBe("SEATED");
    expect(party.orderId).toBe(orderId);
    expect(sorted(party.tableIds)).toEqual(sorted([C1!.id, C2!.id]));

    const added = await setPartyTables(party.id, [C1!.id, C2!.id, C3!.id]);
    expect(added.status, msg(added.data)).toBe(200);
    expect(sorted(unwrap(added).tableIds)).toEqual(
      sorted([C1!.id, C2!.id, C3!.id])
    );
    expect(unwrap(added).status).toBe("SEATED");
    expect(unwrap(added).orderId).toBe(orderId);

    const removed = await setPartyTables(party.id, [C1!.id, C3!.id]);
    expect(removed.status, msg(removed.data)).toBe(200);
    expect(sorted(unwrap(removed).tableIds)).toEqual(sorted([C1!.id, C3!.id]));
    expect(await floorState(C2!.id)).toBe("AVAILABLE");

    const withoutCheck = await setPartyTables(party.id, [C3!.id]);
    expect(withoutCheck.status, msg(withoutCheck.data)).toBe(409);
    expect(errorCode(withoutCheck.data)).toBe("PARTY_CHECK_TABLE_REQUIRED");

    const taken = await setPartyTables(party.id, [C1!.id, C3!.id, W1!.id]);
    expect(taken.status, msg(taken.data)).toBe(409);
    expect(errorCode(taken.data)).toBe("RESERVATION_CONFLICT");

    const takenByJoin = await joinTables(W1!.id, [C3!.id]);
    expect(takenByJoin.status, msg(takenByJoin.data)).toBe(409);
    expect(errorCode(takenByJoin.data)).toBe("RESERVATION_CONFLICT");

    // Nothing moved.
    const unchanged = await setPartyTables(party.id, [C1!.id, C3!.id]);
    expect(unchanged.status, msg(unchanged.data)).toBe(200);
    expect(sorted(unwrap(unchanged).tableIds)).toEqual(
      sorted([C1!.id, C3!.id])
    );
  });

  test("TC-2355: seating at a table an upcoming party of 8 needs warns about that booking; seating the booking itself, or anywhere once it sits, warns about nothing", async () => {
    await allure.description(
      "A phone booking of 8 in 30 minutes, no table held. The only places " +
        "it fits are touching 4-tops A1..A3 on the floor plan. seat-check " +
        "for 2 guests at A2 → atRisk has the booking (id, name, party of 8, " +
        "scheduledAt); at W3 (not on the floor plan) → []. The booking's own " +
        "check (reservationId) at A1 + A2 → []. After the booking is seated " +
        "at A1 + A2, seat-check at A3 → []."
    );
    const { A1, A2, A3, W3 } = tables as Record<string, Table>;
    const guestName = `Smith ${runId}`;
    const created = await createReservationOwnerRaw(token, restaurantId, {
      partySize: 8,
      scheduledAt: at(30),
      guestName,
      guestPhone: generateGuestPhone(runId, 3001),
    });
    expect(created.status, msg(created.data)).toBe(201);
    const booking = unwrap(created) as { id: string; scheduledAt: string };
    bookingIds.push(booking.id);

    const risk = await atRisk({ tableIds: [A2!.id], partySize: 2 });
    const hit = risk.find((r) => r.reservationId === booking.id);
    expect(hit, JSON.stringify(risk)).toBeTruthy();
    expect(hit!.guestName).toBe(guestName);
    expect(hit!.partySize).toBe(8);
    expect(new Date(hit!.scheduledAt).getTime()).toBe(
      new Date(booking.scheduledAt).getTime()
    );

    expect(await atRisk({ tableIds: [W3!.id], partySize: 2 })).toEqual([]);
    expect(
      await atRisk({
        tableIds: [A1!.id, A2!.id],
        partySize: 8,
        reservationId: booking.id,
      })
    ).toEqual([]);

    const seated = await seatReservationTabletRaw(
      tabletToken,
      managerSession,
      booking.id,
      { tableIds: [A1!.id, A2!.id] }
    );
    expect(seated.status, msg(seated.data)).toBe(201);
    // Seated now: tidy completes it as a party instead of a refused cancel.
    bookingIds.splice(bookingIds.indexOf(booking.id), 1);
    partyIds.push(booking.id);
    expect(await atRisk({ tableIds: [A3!.id], partySize: 2 })).toEqual([]);
  });

  test("TC-2358: a staff member without host permission can't change a booking's tables but can add a table to a walk-in party", async () => {
    await allure.description(
      "Mint a STAFF-role member with HOST_MANAGE_RESERVATIONS revoked. A " +
        "phone booking of 6 seated at P1 by the manager: the member's PUT " +
        "/reservations/:id/party-tables [P1, P2] answers 403 AUTH_FORBIDDEN " +
        "and the party keeps P1 only. A walk-in party of 6 the member seats " +
        "at P3 (POST /tables/seat-party): the member's party-tables [P3, P4] " +
        "answers 200 with both tables."
    );
    const { P1, P2, P3, P4 } = tables as Record<string, Table>;
    const nonHostPin = "2468";
    const minted = await createPinStaffTabletRaw(tabletToken, managerSession, {
      firstName: "Auto",
      lastName: `NoHost${runId}`,
      pin: nonHostPin,
      staffRole: "STAFF",
      capabilityRevokes: ["HOST_MANAGE_RESERVATIONS"],
    });
    expect(minted.status, msg(minted.data)).toBe(201);
    const nonHostSession = await tabletStaffSignIn(
      tabletToken,
      unwrap(minted).id,
      nonHostPin
    );
    const nonHostPartyTables = (reservationId: string, tableIds: string[]) =>
      tabletRaw<Rec>(
        tabletToken,
        "PUT",
        `/reservations/${reservationId}/party-tables`,
        { tableIds },
        nonHostSession
      );

    const created = await createReservationOwnerRaw(token, restaurantId, {
      partySize: 6,
      scheduledAt: at(30),
      guestName: `Jones ${runId}`,
      guestPhone: generateGuestPhone(runId, 3002),
    });
    expect(created.status, msg(created.data)).toBe(201);
    const booking = unwrap(created) as { id: string };
    bookingIds.push(booking.id);
    const seated = await seatReservationTabletRaw(
      tabletToken,
      managerSession,
      booking.id,
      { tableIds: [P1!.id] }
    );
    expect(seated.status, msg(seated.data)).toBe(201);
    bookingIds.splice(bookingIds.indexOf(booking.id), 1);
    partyIds.push(booking.id);

    const denied = await nonHostPartyTables(booking.id, [P1!.id, P2!.id]);
    expect(denied.status, msg(denied.data)).toBe(403);
    expect(errorCode(denied.data)).toBe("AUTH_FORBIDDEN");
    expect(await floorState(P2!.id)).toBe("AVAILABLE");

    const walkIn = await seatPartyTabletRaw(tabletToken, nonHostSession, {
      tableIds: [P3!.id],
      guestCount: 6,
    });
    expect([200, 201], msg(walkIn.data)).toContain(walkIn.status);
    const walkInId = unwrap(walkIn).id as string;
    partyIds.push(walkInId);

    const allowed = await nonHostPartyTables(walkInId, [P3!.id, P4!.id]);
    expect(allowed.status, msg(allowed.data)).toBe(200);
    expect(sorted(unwrap(allowed).tableIds)).toEqual(sorted([P3!.id, P4!.id]));
  });

  test("TC-2356: without the Reservations add-on, join-tables, party-tables and seat-check answer 403 RESERVATIONS_NOT_ENABLED", async () => {
    await allure.description(
      "Everything this file opened is closed first, then the add-on " +
        "override is removed (the plan has no Reservations). POST " +
        "/tables/:id/join-tables, PUT /reservations/:id/party-tables and " +
        "POST /tables/seat-check each answer 403 RESERVATIONS_NOT_ENABLED."
    );
    const { W1, W2, W3 } = tables as Record<string, Table>;
    await tidy();
    const off = await deleteFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      RESERVATIONS
    );
    expect(off.ok, msg(off.data)).toBe(true);

    const join = await joinTables(W1!.id, [W2!.id]);
    expect(join.status, msg(join.data)).toBe(403);
    expect(errorCode(join.data)).toBe("RESERVATIONS_NOT_ENABLED");

    const party = await setPartyTables(partyIds[0] ?? "none", [W3!.id]);
    expect(party.status, msg(party.data)).toBe(403);
    expect(errorCode(party.data)).toBe("RESERVATIONS_NOT_ENABLED");

    const check = await seatCheck({ tableIds: [W3!.id], partySize: 2 });
    expect(check.status, msg(check.data)).toBe(403);
    expect(errorCode(check.data)).toBe("RESERVATIONS_NOT_ENABLED");
  });
});
