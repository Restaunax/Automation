/**
 * 29-shift-change-follow-ups.spec.ts — the two shift-change follow-ups (API
 * level; TC-2160..2166).
 *
 * RestauNax #1243, device-in-store #333. Plan: device-in-store
 * `docs/superpowers/specs/2026-12-04-shift-change-and-drawer-design.md`.
 *
 *   - Give ONE open check to another server, outside clock-out
 *     (`PATCH /api/tablet/orders/:orderId/tab/server`). Your own check needs
 *     no PIN. Someone else's needs "Approve early or unscheduled clock-ins"
 *     or a manager's PIN.
 *   - Count a waiting tray from the dashboard
 *     (`GET  /restaurant/:id/registers/pending-counts`,
 *      `POST /restaurant/:id/registers/pending-counts/:sessionId/count`).
 *     The list never says what is expected; the count answers it. The person
 *     who held the tray never signs its count.
 *   - One whole shift in numbers (TC-2166): three cash sales, the tray pulled
 *     at shift change, the next cashier on the same register, and the count
 *     made from the dashboard afterwards.
 *
 * No browser. A per-run throwaway restaurant with table service and "Close
 * now, count later" on, one REGISTER device, the owner as the manager, and
 * two plain STAFF members minted on the tablet: Casey and Riley.
 *
 * The file is serial. Gating: needs admin credentials to mint the tenant.
 * FAILS (never skips) without them.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import { generateRunId } from "../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createPinStaffTabletRaw,
  createSecondOwner,
  createTabletDevice,
  createTabletOrderRaw,
  deactivateTabletDevice,
  deleteTestMenuGroup,
  deleteTestRestaurant,
  permanentlyDeleteMenuItemApi,
  setOwnerPosPin,
  settleTabCashRaw,
  tabletLogin,
  tabletRaw,
  tabletStaffSignIn,
  updateRestaurantSettingsApi,
  type ApiMenuItem,
  type LooseJson,
  type TabletDevice,
} from "../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

type Rec = Record<string, LooseJson>;
const MANAGER_PIN = "8462";
const CASEY_PIN = "2468";
const RILEY_PIN = "1357";
const ITEM_PRICE = 10;
const NO_SUCH_ID = "00000000-0000-0000-0000-000000000000";

const body = (res: { data: unknown }) => JSON.stringify(res.data);

test.describe.configure({ mode: "serial" });

test.describe("Shift change follow-ups: give one check, count a tray from the dashboard (API)", () => {
  const runId = generateRunId();
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let groupId = "";
  let item: ApiMenuItem | undefined;
  let device: TabletDevice | undefined;
  let tabletToken = "";
  let managerId = "";
  let managerSession = "";
  let caseyId = "";
  let rileyId = "";
  let caseySession = "";
  let rileySession = "";
  /** The check Riley opens in TC-2160; it changes hands through TC-2162. */
  let checkId = "";
  /** Casey's tray, pulled in TC-2163 and counted in TC-2164. */
  let trayId = "";

  // ── Small wrappers ────────────────────────────────────────────────────────
  const post = (path: string, payload?: unknown, session?: string) =>
    tabletRaw<Rec>(tabletToken, "POST", path, payload, session);
  const giveCheck = (
    orderId: string,
    payload: Rec,
    session: string | undefined
  ) =>
    tabletRaw<Rec>(
      tabletToken,
      "PATCH",
      `/orders/${orderId}/tab/server`,
      payload,
      session
    );
  const clockIn = async (staffMemberId: string, pin: string) => {
    const res = await post("/staff/clock-in", { staffMemberId, pin });
    expect(res.status, body(res)).toBeLessThan(300);
  };
  const clockOutCheck = (staffMemberId: string, pin: string) =>
    post("/staff/clock-out-check", { staffMemberId, pin });
  const trays = (token: string) =>
    apiRequestRaw<Rec>(
      "GET",
      `/restaurant/${restaurantId}/registers/pending-counts`,
      undefined,
      token
    );
  const countTray = (sessionId: string, payload: Rec, token: string) =>
    apiRequestRaw<Rec>(
      "POST",
      `/restaurant/${restaurantId}/registers/pending-counts/${sessionId}/count`,
      payload,
      token
    );
  const tabletTrays = async () => {
    const res = await tabletRaw<Rec>(
      tabletToken,
      "GET",
      "/register/pending-counts",
      undefined,
      managerSession
    );
    expect(res.status, body(res)).toBe(200);
    return res.data.data as Rec[];
  };

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
      throw new Error(
        "[29-shift-change-follow-ups] ADMIN_EMAIL / ADMIN_PASSWORD must be set: this file mints its own tenant"
      );
    }
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId)
      throw new Error("[29-shift-change-follow-ups] no tenant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;

    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      tableServiceEnabled: true,
      acceptingOrders: true,
    });
    const settings = await apiRequestRaw(
      "POST",
      `/restaurant/restaurantId/${restaurantId}`,
      { payload: { countLaterEnabled: true } },
      ownerToken
    );
    if (settings.status >= 300)
      throw new Error(
        `[29-shift-change-follow-ups] count later: ${body(settings)}`
      );

    groupId = (
      await createMenuGroupNamed(ownerToken, `Automation Handover ${runId}`, {
        restaurantId,
      })
    ).id;
    item = await createMenuItemFull(
      ownerToken,
      groupId,
      `Handover Burger ${runId}`,
      ITEM_PRICE
    );

    device = await createTabletDevice(
      adminToken,
      restaurantId,
      `auto-handover-${runId}`
    );
    tabletToken = await tabletLogin(device.name, device.code);

    managerId = await setOwnerPosPin(ownerToken, restaurantId, MANAGER_PIN);
    managerSession = await tabletStaffSignIn(
      tabletToken,
      managerId,
      MANAGER_PIN
    );

    const mint = async (firstName: string, pin: string) => {
      const res = await createPinStaffTabletRaw(tabletToken, managerSession, {
        firstName,
        lastName: `Hand${runId}`,
        pin,
        staffRole: "STAFF",
      });
      if (res.status !== 201)
        throw new Error(
          `[29-shift-change-follow-ups] staff ${firstName}: ${body(res)}`
        );
      return String((res.data as Rec).data.id);
    };
    caseyId = await mint("Casey", CASEY_PIN);
    rileyId = await mint("Riley", RILEY_PIN);
    await clockIn(caseyId, CASEY_PIN);
    await clockIn(rileyId, RILEY_PIN);
    caseySession = await tabletStaffSignIn(tabletToken, caseyId, CASEY_PIN);
    rileySession = await tabletStaffSignIn(tabletToken, rileyId, RILEY_PIN);
  });

  test.afterAll(async () => {
    if (!adminToken || !restaurantId) return;
    if (item)
      await permanentlyDeleteMenuItemApi(adminToken, item.id).catch(() => {});
    if (groupId) await deleteTestMenuGroup(ownerToken, groupId).catch(() => {});
    if (device)
      await deactivateTabletDevice(adminToken, restaurantId, device.id).catch(
        () => {}
      );
    await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Shift change and cash drawer");
    await allure.label("severity", "critical");
  });

  test("TC-2160: a server gives their own open check to another server with no PIN @smoke", async () => {
    const tableName = `Hand T${runId}`.slice(0, 20);
    const order = await createTabletOrderRaw(tabletToken, rileySession, {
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
      tableName,
      guestCount: 2,
    });
    expect(order.status, body(order)).toBe(201);
    checkId = String(order.data.id);

    const give = await giveCheck(
      checkId,
      { toStaffMemberId: caseyId },
      rileySession
    );
    expect(give.status, body(give)).toBe(200);
    const moved = give.data.data.moved as Rec[];
    expect(moved).toHaveLength(1);
    expect(moved[0]!.orderId).toBe(checkId);
    expect(moved[0]!.tableName).toBe(tableName);
    expect(give.data.data.receiver.id).toBe(caseyId);
    // The sentence is written by the server and names who has it now.
    expect(String(give.data.message)).toContain("Casey");
    expect(String(give.data.message)).not.toMatch(/^api:/);

    // Riley holds nothing; the table is Casey's.
    const riley = await clockOutCheck(rileyId, RILEY_PIN);
    expect(riley.status, body(riley)).toBe(200);
    expect(riley.data.data.clear).toBe(true);
    const casey = await clockOutCheck(caseyId, CASEY_PIN);
    expect(casey.status, body(casey)).toBe(409);
    expect(casey.data.errorCode).toBe("STAFF_OPEN_CHECKS");
    expect((casey.data.details.checks as Rec[])[0]!.orderId).toBe(checkId);
  });

  test("TC-2161: what is refused, and that it is said before anyone is asked for a PIN", async () => {
    // Already Casey's. Riley has no authority over it, and is still told so
    // rather than asked for a manager.
    const same = await giveCheck(
      checkId,
      { toStaffMemberId: caseyId },
      rileySession
    );
    expect(same.status, body(same)).toBe(400);
    expect(same.data.details.reason).toBe("RECEIVER_SAME_PERSON");
    expect(String(same.data.message)).not.toMatch(/^error:/);

    const nobody = await giveCheck(checkId, {}, managerSession);
    expect(nobody.status, body(nobody)).toBe(400);
    expect(nobody.data.details.reason).toBe("RECEIVER_NOT_FOUND");

    const stranger = await giveCheck(
      checkId,
      { toStaffMemberId: NO_SUCH_ID },
      managerSession
    );
    expect(stranger.status, body(stranger)).toBe(400);
    expect(stranger.data.details.reason).toBe("RECEIVER_NOT_FOUND");

    const noCheck = await giveCheck(
      NO_SUCH_ID,
      { toStaffMemberId: rileyId },
      managerSession
    );
    expect(noCheck.status, body(noCheck)).toBe(400);
    expect(noCheck.data.details.reason).toBe("CHECK_NOT_OPEN");

    // Nobody signed in on the register.
    const anonymous = await giveCheck(
      checkId,
      { toStaffMemberId: rileyId },
      undefined
    );
    expect(anonymous.status, body(anonymous)).toBe(401);
  });

  test("TC-2162: someone else's check needs the permission or a manager's PIN", async () => {
    // Riley wants Casey's table back and holds no authority.
    const refused = await giveCheck(
      checkId,
      { toStaffMemberId: rileyId },
      rileySession
    );
    expect(refused.status, body(refused)).toBe(400);
    expect(refused.data.errorCode).toBe("STAFF_PIN_REQUIRED");
    expect(refused.data.details.requiredCapability).toBe("APPROVE_CLOCK_IN");

    // Riley's own PIN is not a manager's.
    const self = await giveCheck(
      checkId,
      {
        toStaffMemberId: rileyId,
        managerPin: RILEY_PIN,
        approverStaffMemberId: rileyId,
      },
      rileySession
    );
    expect(self.ok, body(self)).toBe(false);

    const approved = await giveCheck(
      checkId,
      {
        toStaffMemberId: rileyId,
        managerPin: MANAGER_PIN,
        approverStaffMemberId: managerId,
      },
      rileySession
    );
    expect(approved.status, body(approved)).toBe(200);
    expect(approved.data.data.receiver.id).toBe(rileyId);

    // A manager signed in on the register moves it with no PIN at all.
    const byManager = await giveCheck(
      checkId,
      { toStaffMemberId: caseyId },
      managerSession
    );
    expect(byManager.status, body(byManager)).toBe(200);
    expect(byManager.data.data.receiver.id).toBe(caseyId);

    // Every handover is in the owner's approval log.
    const log = await apiRequestRaw(
      "GET",
      `/restaurant/${restaurantId}/approval-logs`,
      undefined,
      ownerToken
    );
    expect(log.status, body(log)).toBe(200);
    expect(
      (body(log).match(/CHECKS_GIVEN/g) ?? []).length
    ).toBeGreaterThanOrEqual(3);
  });

  test("TC-2163: the dashboard lists a tray waiting to be counted, without the expected amount", async () => {
    const open = await post(
      "/register/open",
      { openingFloat: 100 },
      caseySession
    );
    expect(open.status, body(open)).toBe(201);
    const pull = await post("/register/close-count-later", {}, caseySession);
    expect(pull.status, body(pull)).toBe(200);
    trayId = String(pull.data.data.pendingCountSessionId);
    expect(trayId).not.toBe("");

    const list = await trays(ownerToken);
    expect(list.status, body(list)).toBe(200);
    const tray = (list.data.data as Rec[]).find((t) => t.id === trayId);
    expect(tray, body(list)).toBeTruthy();
    expect(tray!.registerName).toBe(device!.name);
    expect(tray!.tabletDeviceId).toBe(device!.id);
    expect(tray!.ownerStaffMemberId).toBe(caseyId);
    expect(String(tray!.owner)).toContain("Casey");
    expect(tray!.openingFloat).toBe(100);
    expect(tray!.pulledAt).toBeTruthy();
    // A count made knowing the answer is not a count.
    expect(body(list)).not.toMatch(/expected/i);

    const anonymous = await trays("");
    expect(anonymous.status, body(anonymous)).toBe(401);
  });

  // Not @smoke: the post-deploy run takes only @smoke tests, and this one
  // needs the tests above it.
  test("TC-2164: the owner counts the tray from the dashboard, once", async () => {
    const noAmount = await countTray(trayId, {}, ownerToken);
    expect(noAmount.status, body(noAmount)).toBe(400);
    const negative = await countTray(trayId, { countedCash: -5 }, ownerToken);
    expect(negative.status, body(negative)).toBe(400);
    const unknown = await countTray(
      NO_SUCH_ID,
      { countedCash: 100 },
      ownerToken
    );
    expect(unknown.status, body(unknown)).toBe(404);

    // $3 short. Only now does the answer say what was expected.
    const count = await countTray(
      trayId,
      { countedCash: 97, note: "Counted in the office" },
      ownerToken
    );
    expect(count.status, body(count)).toBe(200);
    expect(count.data.data.sessionId).toBe(trayId);
    expect(count.data.data.expectedCash).toBe(100);
    expect(count.data.data.countedCash).toBe(97);
    expect(count.data.data.overShort).toBe(-3);
    expect(String(count.data.message)).not.toMatch(/^api:/);

    // Gone from the dashboard and from the register's own list.
    const after = await trays(ownerToken);
    expect((after.data.data as Rec[]).some((t) => t.id === trayId)).toBe(false);
    expect((await tabletTrays()).some((t) => t.id === trayId)).toBe(false);

    // A tray is counted once.
    const again = await countTray(trayId, { countedCash: 100 }, ownerToken);
    expect(again.status, body(again)).toBe(400);
    expect(again.data.details.reason).toBe("REGISTER_NOT_AWAITING_COUNT");
  });

  test("TC-2165: the person who held the tray does not count it from the dashboard", async () => {
    // The owner runs a drawer themselves and pulls the tray.
    const open = await post(
      "/register/open",
      { openingFloat: 50 },
      managerSession
    );
    expect(open.status, body(open)).toBe(201);
    const pull = await post("/register/close-count-later", {}, managerSession);
    expect(pull.status, body(pull)).toBe(200);
    const ownTray = String(pull.data.data.pendingCountSessionId);

    const refused = await countTray(ownTray, { countedCash: 50 }, ownerToken);
    expect(refused.status, body(refused)).toBe(403);
    expect(refused.data.details.reason).toBe("TRAY_COUNT_NEEDS_ANOTHER_PERSON");
    expect(String(refused.data.message)).not.toMatch(/^error:/);
    const still = await trays(ownerToken);
    expect((still.data.data as Rec[]).some((t) => t.id === ownTray)).toBe(true);

    // Someone else can: a RestauNax admin counts it.
    const count = await countTray(ownTray, { countedCash: 50 }, adminToken);
    expect(count.status, body(count)).toBe(200);
    expect(count.data.data.overShort).toBe(0);
  });

  test("TC-2166: a whole shift in numbers: three cash sales, shift change, the tray counted from the dashboard", async () => {
    await allure.description(
      "Casey starts with $100 and takes three checks in cash. At shift " +
        "change Casey pulls the tray and clocks out, Riley starts a drawer " +
        "on the same register, and the owner counts Casey's tray from the " +
        "dashboard $2 short. Riley's drawer is not touched by any of it."
    );
    const open = await post(
      "/register/open",
      { openingFloat: 100 },
      caseySession
    );
    expect(open.status, body(open)).toBe(201);

    // The check Casey holds since TC-2162, and two more of 2 and 3 burgers.
    const sales: { id: string; total: number }[] = [
      { id: checkId, total: ITEM_PRICE },
    ];
    for (const qty of [2, 3]) {
      const order = await createTabletOrderRaw(tabletToken, caseySession, {
        restaurantId,
        orderType: "PICKUP",
        subtotal: ITEM_PRICE * qty,
        tax: 0,
        tip: 0,
        total: ITEM_PRICE * qty,
        customerPhone: "",
        orderItems: [
          {
            menuItemId: item!.id,
            menuItemName: item!.name,
            quantity: qty,
            price: ITEM_PRICE,
          },
        ],
        openCheck: true,
        tableName: `Shift ${qty} ${runId}`.slice(0, 20),
        guestCount: qty,
      });
      expect(order.status, body(order)).toBe(201);
      sales.push({
        id: String(order.data.id),
        total: Number(order.data.total),
      });
    }
    let cash = 0;
    for (const sale of sales) {
      const paid = await settleTabCashRaw(tabletToken, caseySession, sale.id, {
        amount: sale.total,
        cashTendered: sale.total,
        idempotencyKey: `tc2166-${sale.id}`,
      });
      expect(paid.status, body(paid)).toBe(200);
      expect(paid.data.remaining).toBe(0);
      cash += sale.total;
    }
    expect(cash).toBe(ITEM_PRICE * 6);

    // Every check is paid, so only the drawer holds Casey at the clock.
    const held = await clockOutCheck(caseyId, CASEY_PIN);
    expect(held.status, body(held)).toBe(409);
    expect(held.data.errorCode).toBe("STAFF_DRAWER_OPEN");

    const pull = await post("/register/close-count-later", {}, caseySession);
    expect(pull.status, body(pull)).toBe(200);
    const shiftTray = String(pull.data.data.pendingCountSessionId);
    const out = await post("/staff/clock-out", {
      staffMemberId: caseyId,
      pin: CASEY_PIN,
    });
    expect(out.status, body(out)).toBe(200);

    // The register is free: Riley starts the next drawer on it.
    const next = await post(
      "/register/open",
      { openingFloat: 100 },
      rileySession
    );
    expect(next.status, body(next)).toBe(201);

    // The owner counts Casey's tray in the office: $158 against $160.
    const count = await countTray(
      shiftTray,
      { countedCash: 100 + cash - 2 },
      ownerToken
    );
    expect(count.status, body(count)).toBe(200);
    expect(count.data.data.expectedCash).toBe(100 + cash);
    expect(count.data.data.overShort).toBe(-2);

    // Riley's drawer is still open, in Riley's name, with its own $100.
    const status = await tabletRaw<Rec>(
      tabletToken,
      "GET",
      "/register/status",
      undefined,
      rileySession
    );
    expect(status.status, body(status)).toBe(200);
    expect(status.data.data.open).toBe(true);
    expect(status.data.data.session.assignedStaffMember.id).toBe(rileyId);
    const close = await post(
      "/register/close",
      { countedCash: 100 },
      rileySession
    );
    expect(close.status, body(close)).toBe(200);
    expect(close.data.data.overShort).toBe(0);
  });
});
