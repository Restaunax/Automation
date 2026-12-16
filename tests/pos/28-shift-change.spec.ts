/**
 * 28-shift-change.spec.ts — shift change: the cash drawer, open checks and
 * clocking out (POS, API level; TC-2150..2159).
 *
 * Plan: device-in-store `docs/superpowers/specs/2026-12-04-shift-change-and-drawer-design.md`
 * (RestauNax #1239, device-in-store #329). The one rule: whoever holds cash
 * or tables hands them over before they leave.
 *
 * No browser. A per-run throwaway restaurant with table service on, one
 * REGISTER device, the owner as the manager, and two plain STAFF members
 * minted on the tablet: Casey (cashier) and Riley (server). Neither holds
 * "Open a register" or "Close a register"; both hold "Use a cash drawer",
 * which every role gets by default.
 *
 *   - A cashier starts, counts and closes their OWN drawer with no manager.
 *   - Clock-out is refused (409 STAFF_DRAWER_OPEN) while a drawer is in the
 *     person's name; a manager (a second person) can approve leaving it.
 *   - Register status says what the last count left; the open compares the
 *     starting cash with it; "count required" hides the amount until then.
 *   - Close now, count later: off by default; on, the person leaving pulls
 *     the tray, clocks out, and a manager counts it afterwards.
 *   - Clock-out is refused (409 STAFF_OPEN_CHECKS) with open checks in the
 *     person's name; they give them to another server, or a manager approves.
 *     Checks are asked about before the drawer, and one PIN is never read as
 *     two approvals.
 *
 * The file is serial: each case leaves the drawer closed and both people
 * clocked out unless it says otherwise.
 *
 * Gating: needs admin credentials to mint the tenant. FAILS (never skips)
 * without them.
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

const body = (res: { data: unknown }) => JSON.stringify(res.data);

test.describe.configure({ mode: "serial" });

test.describe("Shift change: drawer, open checks and clock-out (POS API)", () => {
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
  /** The check Riley opens in TC-2157 and gives to Casey in TC-2158. */
  let checkId = "";

  // ── Small wrappers over the tablet API ────────────────────────────────────
  const post = (path: string, payload?: unknown, session?: string) =>
    tabletRaw<Rec>(tabletToken, "POST", path, payload, session);
  const status = async (session: string) => {
    const res = await tabletRaw<Rec>(
      tabletToken,
      "GET",
      "/register/status",
      undefined,
      session
    );
    expect(res.status, body(res)).toBe(200);
    return res.data.data as Rec;
  };
  const clockIn = async (staffMemberId: string, pin: string) => {
    const res = await post("/staff/clock-in", { staffMemberId, pin });
    expect(res.status, body(res)).toBeLessThan(300);
  };
  const clockOut = (staffMemberId: string, pin: string, extra: Rec = {}) =>
    post("/staff/clock-out", { staffMemberId, pin, ...extra });
  const clockOutCheck = (staffMemberId: string, pin: string) =>
    post("/staff/clock-out-check", { staffMemberId, pin });
  const signIn = (staffMemberId: string, pin: string) =>
    tabletStaffSignIn(tabletToken, staffMemberId, pin);
  /** The owner's register choices, saved through the restaurant update. */
  const saveRegisterSettings = async (patch: Rec) => {
    const res = await apiRequestRaw(
      "POST",
      `/restaurant/restaurantId/${restaurantId}`,
      { payload: patch },
      ownerToken
    );
    expect(res.status, body(res)).toBeLessThan(300);
  };
  const managerApproval = (extra: Rec) => ({
    managerPin: MANAGER_PIN,
    approverStaffMemberId: managerId,
    ...extra,
  });

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
      throw new Error(
        "[28-shift-change] ADMIN_EMAIL / ADMIN_PASSWORD must be set: this file mints its own tenant"
      );
    }
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId) throw new Error("[28-shift-change] no tenant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;

    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      tableServiceEnabled: true,
      acceptingOrders: true,
    });
    groupId = (
      await createMenuGroupNamed(ownerToken, `Automation Shift ${runId}`, {
        restaurantId,
      })
    ).id;
    item = await createMenuItemFull(
      ownerToken,
      groupId,
      `Shift Burger ${runId}`,
      ITEM_PRICE
    );

    device = await createTabletDevice(
      adminToken,
      restaurantId,
      `auto-shift-${runId}`
    );
    tabletToken = await tabletLogin(device.name, device.code);

    managerId = await setOwnerPosPin(ownerToken, restaurantId, MANAGER_PIN);
    managerSession = await signIn(managerId, MANAGER_PIN);

    const mint = async (firstName: string, pin: string) => {
      const res = await createPinStaffTabletRaw(tabletToken, managerSession, {
        firstName,
        lastName: `Shift${runId}`,
        pin,
        staffRole: "STAFF",
      });
      if (res.status !== 201)
        throw new Error(`[28-shift-change] staff ${firstName}: ${body(res)}`);
      return String((res.data as Rec).data.id);
    };
    caseyId = await mint("Casey", CASEY_PIN);
    rileyId = await mint("Riley", RILEY_PIN);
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

  test("TC-2150: a cashier starts their own drawer with no manager's PIN @smoke", async () => {
    await allure.description(
      'Casey is a plain STAFF member: no "Open a register". "Use a cash ' +
        'drawer" is enough to start a drawer in their own name.'
    );
    await clockIn(caseyId, CASEY_PIN);
    const session = await signIn(caseyId, CASEY_PIN);
    const open = await post("/register/open", { openingFloat: 100 }, session);
    expect(open.status, body(open)).toBe(201);

    const s = await status(session);
    expect(s.open).toBe(true);
    expect(s.session.assignedStaffMember.id).toBe(caseyId);
    // An open drawer never says what the last count left.
    expect(s.lastCount).toBeNull();
  });

  test("TC-2151: no clock-out while a drawer is in your name", async () => {
    const check = await clockOutCheck(caseyId, CASEY_PIN);
    expect(check.status, body(check)).toBe(409);
    expect(check.data.errorCode).toBe("STAFF_DRAWER_OPEN");

    const out = await clockOut(caseyId, CASEY_PIN);
    expect(out.status, body(out)).toBe(409);
    expect(out.data.errorCode).toBe("STAFF_DRAWER_OPEN");
    expect(out.data.details.deviceName).toBe(device!.name);
    expect(out.data.details.tabletDeviceId).toBe(device!.id);
    expect(out.data.details.onThisDevice).toBe(true);
    expect(out.data.details.requiredCapability).toBe("CLOSE_REGISTER");
    // The sentence is written by the server and names the register.
    expect(String(out.data.message)).toContain(device!.name);
    expect(String(out.data.message)).not.toMatch(/^error:/);
  });

  test("TC-2152: a manager can approve leaving the drawer open, but nobody approves their own", async () => {
    // Casey's own PIN is not a second person.
    const self = await clockOut(caseyId, CASEY_PIN, {
      managerPin: CASEY_PIN,
      approverStaffMemberId: caseyId,
      leaveOpenDrawer: true,
    });
    expect(self.status, body(self)).toBe(403);

    const out = await clockOut(
      caseyId,
      CASEY_PIN,
      managerApproval({ leaveOpenDrawer: true })
    );
    expect(out.status, body(out)).toBe(200);

    // The drawer is still open, still in Casey's name: the money is still
    // theirs to count.
    const s = await status(managerSession);
    expect(s.open).toBe(true);
    expect(s.session.assignedStaffMember.id).toBe(caseyId);

    // Clocked out, the question is not asked again.
    const again = await clockOutCheck(caseyId, CASEY_PIN);
    expect(again.status, body(again)).toBe(200);
    expect(again.data.data.clear).toBe(true);
  });

  test("TC-2153: a cashier counts and closes their own drawer, then clocks out", async () => {
    await clockIn(caseyId, CASEY_PIN);
    const session = await signIn(caseyId, CASEY_PIN);
    const close = await post("/register/close", { countedCash: 100 }, session);
    expect(close.status, body(close)).toBe(200);
    expect(close.data.data.overShort).toBe(0);

    const check = await clockOutCheck(caseyId, CASEY_PIN);
    expect(check.status, body(check)).toBe(200);
    expect(check.data.data.clear).toBe(true);
    const out = await clockOut(caseyId, CASEY_PIN);
    expect(out.status, body(out)).toBe(200);
  });

  test("TC-2154: starting a drawer shows what the last count left, and records a difference", async () => {
    const s = await status(managerSession);
    expect(s.open).toBe(false);
    expect(s.openingCountMode).toBe("OFF");
    expect(s.lastCount.leftInDrawer).toBe(100);
    expect(s.lastCount.staffMember.id).toBe(caseyId);
    expect(s.lastCount.closedAt).toBeTruthy();

    // The manager confirms the drawer but finds $95 in it.
    const open = await post(
      "/register/open",
      { openingFloat: 95, startingCashCheck: "CONFIRMED" },
      managerSession
    );
    expect(open.status, body(open)).toBe(201);
    const check = open.data.data.openingCheck as Rec;
    expect(check.leftInDrawer).toBe(100);
    expect(check.startedWith).toBe(95);
    expect(check.difference).toBe(-5);
    expect(check.leftBy.id).toBe(caseyId);

    const close = await post(
      "/register/close",
      { countedCash: 95 },
      managerSession
    );
    expect(close.status, body(close)).toBe(200);
  });

  test("TC-2155: an older POS that sends no starting-cash check books no difference", async () => {
    const open = await post(
      "/register/open",
      { openingFloat: 50 },
      managerSession
    );
    expect(open.status, body(open)).toBe(201);
    expect(open.data.data.openingCheck).toBeNull();
    const close = await post(
      "/register/close",
      { countedCash: 50 },
      managerSession
    );
    expect(close.status, body(close)).toBe(200);
  });

  test('TC-2156: "count required" hides what was left until the count is in', async () => {
    await saveRegisterSettings({ openingCountMode: "REQUIRED" });
    try {
      const s = await status(managerSession);
      expect(s.openingCountMode).toBe("REQUIRED");
      // Who and when, but not how much.
      expect(s.lastCount.leftInDrawer).toBeNull();
      expect(s.lastCount.staffMember.id).toBe(managerId);

      const open = await post(
        "/register/open",
        { openingFloat: 50, startingCashCheck: "COUNTED" },
        managerSession
      );
      expect(open.status, body(open)).toBe(201);
      const check = open.data.data.openingCheck as Rec;
      expect(check.leftInDrawer).toBe(50);
      expect(check.difference).toBe(0);
      const close = await post(
        "/register/close",
        { countedCash: 50 },
        managerSession
      );
      expect(close.status, body(close)).toBe(200);
    } finally {
      await saveRegisterSettings({ openingCountMode: "OFF" });
    }

    // A value that is not one of the three is refused.
    const bad = await apiRequestRaw(
      "POST",
      `/restaurant/restaurantId/${restaurantId}`,
      { payload: { openingCountMode: "SOMETIMES" } },
      ownerToken
    );
    expect(bad.status, body(bad)).toBe(400);
  });

  test("TC-2157: close now, count later: off by default; on, the tray is pulled, the cashier leaves, a manager counts it", async () => {
    await clockIn(caseyId, CASEY_PIN);
    const session = await signIn(caseyId, CASEY_PIN);
    const open = await post("/register/open", { openingFloat: 100 }, session);
    expect(open.status, body(open)).toBe(201);

    // Off: refused, and the drawer stays open.
    expect((await status(session)).countLaterEnabled).toBe(false);
    const off = await post("/register/close-count-later", {}, session);
    expect(off.status, body(off)).toBe(400);
    expect(off.data.details.reason).toBe("COUNT_LATER_OFF");
    expect((await status(session)).open).toBe(true);

    await saveRegisterSettings({ countLaterEnabled: true });
    expect((await status(session)).countLaterEnabled).toBe(true);

    // On: Casey pulls their own tray with no manager.
    const pull = await post("/register/close-count-later", {}, session);
    expect(pull.status, body(pull)).toBe(200);
    const trayId = String(pull.data.data.pendingCountSessionId);
    expect(trayId).not.toBe("");
    expect(pull.data.data.pulled.ownerStaffMemberId).toBe(caseyId);
    expect(pull.data.data.open).toBe(false);

    // A tray waiting to be counted does not hold Casey at the clock.
    const out = await clockOut(caseyId, CASEY_PIN);
    expect(out.status, body(out)).toBe(200);

    // The manager sees the tray and counts it: $2 short.
    const pending = await tabletRaw<Rec>(
      tabletToken,
      "GET",
      "/register/pending-counts",
      undefined,
      managerSession
    );
    expect(pending.status, body(pending)).toBe(200);
    const tray = (pending.data.data as Rec[]).find((p) => p.id === trayId);
    expect(tray, body(pending)).toBeTruthy();
    expect(tray!.ownerStaffMemberId).toBe(caseyId);
    expect(tray!.pulledAt).toBeTruthy();

    const count = await post(
      `/register/pending-counts/${trayId}`,
      { countedCash: 98 },
      managerSession
    );
    expect(count.status, body(count)).toBe(200);
    expect(count.data.data.expectedCash).toBe(100);
    expect(count.data.data.overShort).toBe(-2);

    const after = await tabletRaw<Rec>(
      tabletToken,
      "GET",
      "/register/pending-counts",
      undefined,
      managerSession
    );
    expect((after.data.data as Rec[]).some((p) => p.id === trayId)).toBe(false);
  });

  // Not @smoke: the post-deploy run takes only @smoke tests, and this one
  // needs the tests above it.
  test("TC-2158: no clock-out with open checks; giving them to another server clears it", async () => {
    await clockIn(rileyId, RILEY_PIN);
    await clockIn(caseyId, CASEY_PIN);
    const rileySession = await signIn(rileyId, RILEY_PIN);
    const tableName = `Shift T${runId}`.slice(0, 20);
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

    for (const res of [
      await clockOutCheck(rileyId, RILEY_PIN),
      await clockOut(rileyId, RILEY_PIN),
    ]) {
      expect(res.status, body(res)).toBe(409);
      expect(res.data.errorCode).toBe("STAFF_OPEN_CHECKS");
      expect(res.data.details.requiredCapability).toBe("APPROVE_CLOCK_IN");
      const checks = res.data.details.checks as Rec[];
      expect(checks).toHaveLength(1);
      expect(checks[0]!.orderId).toBe(checkId);
      expect(checks[0]!.tableName).toBe(tableName);
      expect(checks[0]!.guestCount).toBe(2);
      expect(String(res.data.message)).not.toMatch(/^error:/);
    }

    // Nobody gives checks to themselves, and the PIN is the giver's own.
    const toSelf = await post("/staff/give-checks", {
      staffMemberId: rileyId,
      pin: RILEY_PIN,
      toStaffMemberId: rileyId,
    });
    expect(toSelf.status, body(toSelf)).toBe(400);
    const wrongPin = await post("/staff/give-checks", {
      staffMemberId: rileyId,
      pin: "9731",
      toStaffMemberId: caseyId,
    });
    expect(wrongPin.ok, body(wrongPin)).toBe(false);

    const give = await post("/staff/give-checks", {
      staffMemberId: rileyId,
      pin: RILEY_PIN,
      toStaffMemberId: caseyId,
    });
    expect(give.status, body(give)).toBe(200);
    const moved = give.data.data.moved as Rec[];
    expect(moved).toHaveLength(1);
    expect(moved[0]!.orderId).toBe(checkId);
    expect(give.data.data.receiver.id).toBe(caseyId);

    // Riley is free to go; the table is now Casey's.
    const out = await clockOut(rileyId, RILEY_PIN);
    expect(out.status, body(out)).toBe(200);
    const caseyCheck = await clockOutCheck(caseyId, CASEY_PIN);
    expect(caseyCheck.status, body(caseyCheck)).toBe(409);
    expect(caseyCheck.data.errorCode).toBe("STAFF_OPEN_CHECKS");
    expect((caseyCheck.data.details.checks as Rec[])[0]!.orderId).toBe(checkId);
  });

  test("TC-2159: checks are asked about before the drawer, and one PIN is never two approvals", async () => {
    // Casey holds Riley's old table (TC-2158) and now a drawer as well.
    const session = await signIn(caseyId, CASEY_PIN);
    const open = await post("/register/open", { openingFloat: 100 }, session);
    expect(open.status, body(open)).toBe(201);

    const first = await clockOut(caseyId, CASEY_PIN);
    expect(first.status, body(first)).toBe(409);
    expect(first.data.errorCode).toBe("STAFF_OPEN_CHECKS");

    // Casey cannot approve their own leaving.
    const self = await clockOut(caseyId, CASEY_PIN, {
      managerPin: CASEY_PIN,
      approverStaffMemberId: caseyId,
      leaveOpenChecks: true,
    });
    expect(self.status, body(self)).toBe(403);

    // A manager approves the checks only: the drawer is still asked about.
    const checksOnly = await clockOut(
      caseyId,
      CASEY_PIN,
      managerApproval({ leaveOpenChecks: true })
    );
    expect(checksOnly.status, body(checksOnly)).toBe(409);
    expect(checksOnly.data.errorCode).toBe("STAFF_DRAWER_OPEN");

    // Both, said separately: Casey leaves.
    const both = await clockOut(
      caseyId,
      CASEY_PIN,
      managerApproval({ leaveOpenChecks: true, leaveOpenDrawer: true })
    );
    expect(both.status, body(both)).toBe(200);

    // The check stays in Casey's name and the drawer stays open; the owner's
    // approval log has every override and the handover.
    const log = await apiRequestRaw(
      "GET",
      `/restaurant/${restaurantId}/approval-logs`,
      undefined,
      ownerToken
    );
    expect(log.status, body(log)).toBe(200);
    const logged = body(log);
    for (const action of [
      "CLOCK_OUT_WITH_DRAWER",
      "CLOCK_OUT_WITH_CHECKS",
      "CHECKS_GIVEN",
    ])
      expect(logged, action).toContain(action);

    // Leave the tenant tidy: the manager settles the drawer.
    const close = await post(
      "/register/close",
      { countedCash: 100 },
      managerSession
    );
    expect(close.status, body(close)).toBe(200);
  });
});
