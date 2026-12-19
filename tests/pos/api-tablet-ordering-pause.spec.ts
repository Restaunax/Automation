/**
 * api-tablet-ordering-pause.spec.ts — the POS pauses orders and Uber Eats
 * orders through the same server steps as the dashboard (TC-2409; RestauNax
 * feat/marketplace-menu-stage, the Uber Eats orders-only launch, Task 8;
 * restaunax docs/features/HOLIDAY_HOURS.md "Endpoints (POS)").
 *
 *   GET  /api/tablet/ordering-status → the status view + canChange
 *   POST /api/tablet/ordering/pause { choice } · /ordering/resume
 *   POST /api/tablet/marketplace-orders/:connectionId/pause { choice } · …/resume
 *
 * Whoever is signed in may pause and resume (a plain STAFF member, no
 * capability needed), and the history names them and the device. The new
 * doors read `{ choice }` only: an old `{ minutes }` body is a 400 in words.
 * The old plain switch (`PUT /api/tablet/settings { acceptingOrders: false }`,
 * what an older POS sends) compares against what the restaurant is really
 * doing, so sending `false` during a timed pause keeps the timer.
 *
 * Own tenant: an admin-minted throwaway OWNER, one POS device, the owner's
 * MANAGER PIN session, a minted STAFF-role member, and the fake Uber Eats
 * store (`POST /api/e2e/marketplace-order` makes it). Removed afterwards.
 *
 * The main pause stops ONLINE orders only and never closes the Uber Eats
 * store by itself (Task 26): the POS asks "Also pause Uber Eats orders for the
 * same time" and, ticked, sends the store's id in `alsoPauseMarketplaces`.
 * Close the day asks the same, pre-ticked.
 *
 *   TC-2409 Any staff member pauses and resumes both; the plain switch with
 *           false keeps a live timer; the history names them.
 *   TC-2419 The box ticked on the POS pauses the store with the same end
 *           (the history names the staff member for it too); resuming online
 *           orders leaves it paused; without the field it is untouched.
 *   TC-2420 Close the day on the POS: the preview offers the box ticked; a
 *           close that keeps online ordering open ignores it; a close that
 *           pauses with it pauses the store until the next opening, and
 *           Open now leaves that pause on.
 *
 * Deploy gate: `RELEASED_ON_QA.pauseAndUberEats` (probePauseAndUberEats), and
 * `marketplaceOrders` for the fake store. `@pause-and-uber-eats`.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import { e2e } from "../../utils/e2eSupport";
import { generateRunId } from "../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createPinStaffTabletRaw,
  createSecondOwner,
  createTabletDevice,
  deactivateTabletDevice,
  deleteTestRestaurant,
  ensureBusinessHours,
  getTabletSettingsRaw,
  setOpenAllDayHours,
  setOwnerPosPin,
  tabletLogin,
  tabletStaffSignIn,
  type RawResponse,
} from "../../utils/apiHelper";
import {
  looksLikeKey,
  settingChangesRaw,
  type SettingChangeItem,
} from "../../utils/backOfficeApi";
import { normalizeSpaces } from "../../utils/dealSchedule";
import { connectionsRaw } from "../../utils/marketplaceMenuApi";
import {
  lastStorePush,
  PAUSE_CHOICE_KEYS,
  storePushes,
  tabletCloseDayRaw,
  tabletDayClosePreviewRaw,
  tabletOrderingStatusRaw,
  tabletPauseMarketplaceOrdersRaw,
  tabletPauseOrderingRaw,
  tabletResumeMarketplaceOrdersRaw,
  tabletResumeOrderingRaw,
  type OrderingStatusView,
  type StatusAnswer,
} from "../../utils/orderingPauseApi";
import {
  probeMarketplaceOrders,
  probePauseAndUberEats,
  requireRelease,
} from "../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const CHOICE_INVALID =
  "Choose how long to pause: 30 minutes, 1 hour, the rest of today, or until you turn it back on.";

const viewOf = (res: RawResponse<StatusAnswer>): OrderingStatusView => {
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(res.data.data, JSON.stringify(res.data)).toBeTruthy();
  return res.data.data as OrderingStatusView;
};

test.describe.configure({ mode: "serial" });

test.describe(
  "POS — any staff member pauses and resumes orders and Uber Eats orders",
  { tag: ["@pause-and-uber-eats", "@marketplace-orders"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
    );

    const runId = generateRunId();
    let adminToken = "";
    let ownerToken = "";
    let restaurantId = "";
    let deviceId = "";
    let deviceName = "";
    let tabletToken = "";
    let staffSession = "";
    let managerSession = "";
    let uberId = "";
    let uberStore = "";
    let marketplacePresent = false;
    let present = false;
    const staffName = `Pia Pause${runId}`;

    const changes = async (): Promise<SettingChangeItem[]> => {
      const r = await settingChangesRaw(ownerToken, restaurantId, {
        limit: 50,
      });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      return r.data.data?.items ?? [];
    };
    const uberRowOf = (view: OrderingStatusView) => {
      const row = view.marketplaces.find((r) => r.connectionId === uberId);
      expect(row, JSON.stringify(view.marketplaces)).toBeTruthy();
      return row as NonNullable<typeof row>;
    };
    const expectLastPush = (intent: string, offlineUntil: string | null) =>
      expect
        .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
        .toMatchObject({
          intent,
          offlineUntil:
            offlineUntil === null ? null : new Date(offlineUntil).toISOString(),
        });
    const deviceSetting = async (key: string): Promise<unknown> => {
      const r = await getTabletSettingsRaw(tabletToken);
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      return (r.data as { settings?: Record<string, unknown> }).settings?.[key];
    };

    test.beforeAll(async () => {
      test.setTimeout(180_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      marketplacePresent = await probeMarketplaceOrders(adminToken);
      if (!marketplacePresent) return;
      const tenant = await createSecondOwner(adminToken, runId, {
        alwaysFresh: true,
      });
      if (!tenant.restaurantId)
        throw new Error("[pos-pause] could not mint the throwaway tenant");
      restaurantId = tenant.restaurantId;
      ownerToken = tenant.accessToken;
      present = await probePauseAndUberEats(ownerToken, restaurantId);
      if (!present) return;
      await ensureBusinessHours(ownerToken, restaurantId);

      const device = await createTabletDevice(
        ownerToken,
        restaurantId,
        `Automation Pause POS ${runId}`
      );
      deviceId = device.id;
      deviceName = device.name;
      tabletToken = await tabletLogin(device.name, device.code);
      const managerId = await setOwnerPosPin(ownerToken, restaurantId, "8462");
      managerSession = await tabletStaffSignIn(tabletToken, managerId, "8462");
      const minted = await createPinStaffTabletRaw(
        tabletToken,
        managerSession,
        {
          firstName: "Pia",
          lastName: `Pause${runId}`,
          pin: "5931",
          staffRole: "STAFF",
        }
      );
      const staffId = (minted.data as { data?: { id?: string } }).data?.id;
      if (!minted.ok || !staffId)
        throw new Error(
          `[pos-pause] could not mint a STAFF member: ${JSON.stringify(minted.data)}`
        );
      staffSession = await tabletStaffSignIn(tabletToken, staffId, "5931");

      // The fake Uber Eats store, made with its first order.
      await e2e("marketplace-order", { restaurantId, fulfillment: "PICKUP" });
      const list = await connectionsRaw(ownerToken, restaurantId);
      const uber = (list.data.connections ?? []).find(
        (c) => c.platform === "UBER_EATS"
      ) as { id: string; externalStoreId?: string } | undefined;
      if (!uber?.externalStoreId)
        throw new Error(
          `[pos-pause] no fake Uber Eats store: ${JSON.stringify(list.data)}`
        );
      uberId = uber.id;
      uberStore = uber.externalStoreId;
    });

    test.afterAll(async () => {
      if (tabletToken)
        await tabletResumeOrderingRaw(tabletToken).catch(() => {});
      if (ownerToken && restaurantId) {
        const list = await connectionsRaw(ownerToken, restaurantId).catch(
          () => null
        );
        for (const c of list?.data.connections ?? [])
          await apiRequestRaw(
            "DELETE",
            `/api/marketplace/connections/${c.id}`,
            undefined,
            ownerToken
          ).catch(() => {});
      }
      if (adminToken && restaurantId) {
        if (deviceId)
          await deactivateTabletDevice(adminToken, restaurantId, deviceId);
        await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
      }
    });

    test.beforeEach(async () => {
      requireRelease("marketplaceOrders", marketplacePresent);
      requireRelease("pauseAndUberEats", present);
      await allure.label("feature", "Pause orders and Uber Eats (POS)");
      await allure.label("severity", "critical");
    });

    test("TC-2409: any staff member pauses and resumes orders and Uber Eats orders from the POS; the plain switch with false keeps a live timer", async () => {
      await allure.description(
        "A plain STAFF member signed in on the POS reads the status view with canChange true and the " +
          "four choices. They pause online orders for 30 minutes (PAUSED, the POS banner 'Not taking online orders " +
          "until …'); an older POS then sending the plain switch with false keeps that timer (same end, " +
          "still timed); they resume. They pause Uber Eats orders until turned back on (the row reads " +
          "'Uber Eats orders paused until you turn it back on', the store is told OFFLINE with no end) " +
          "and resume them (told ONLINE). An old { minutes: 30 } body is refused on the POS door in " +
          "words. The history names the staff member and the device for every write."
      );

      await allure.step(
        "The POS reads the same view, and may change it",
        async () => {
          const view = viewOf(
            await tabletOrderingStatusRaw(tabletToken, staffSession)
          );
          expect(view.canChange).toBe(true);
          expect(view.state).toBe("OPEN");
          expect(view.pauseChoices.map((c) => c.key)).toEqual([
            ...PAUSE_CHOICE_KEYS,
          ]);
          expect(view.bannerLine).toBeNull();
          const row = view.marketplaces.find((r) => r.connectionId === uberId);
          expect(row?.mode).toBe("TAKING_ORDERS");
          expect(row?.pauseChoices.map((c) => c.key)).toEqual([
            ...PAUSE_CHOICE_KEYS,
          ]);
        }
      );

      let end = "";
      await allure.step(
        "The staff member pauses orders for 30 minutes",
        async () => {
          const view = viewOf(
            await tabletPauseOrderingRaw(
              tabletToken,
              { choice: "MINUTES_30" },
              staffSession
            )
          );
          expect(view.state).toBe("PAUSED");
          end = view.pausedUntil ?? "";
          expect(new Date(end).getTime()).toBeGreaterThan(
            Date.now() + 25 * 60_000
          );
          expect(normalizeSpaces(view.bannerLine ?? "")).toMatch(
            /^Not taking online orders until (?:[A-Z][a-z]{2} )?\d{1,2}:\d{2} [AP]M$/
          );
        }
      );

      await allure.step(
        "An older POS sends the plain switch with false: the timer stays",
        async () => {
          const put = await apiRequestRaw<{ success?: boolean }>(
            "PUT",
            "/api/tablet/settings",
            { acceptingOrders: false },
            tabletToken,
            { "X-Staff-Session": staffSession }
          );
          expect(put.status, JSON.stringify(put.data)).toBe(200);
          const view = viewOf(
            await tabletOrderingStatusRaw(tabletToken, staffSession)
          );
          expect(view.state).toBe("PAUSED");
          expect(view.pausedUntil).toBe(end);
          expect(await deviceSetting("orderingPausedUntil")).toBe(end);
        }
      );

      await allure.step("The staff member resumes orders", async () => {
        const view = viewOf(
          await tabletResumeOrderingRaw(tabletToken, staffSession)
        );
        expect(view.state).toBe("OPEN");
        expect(view.pausedUntil).toBeNull();
        expect(await deviceSetting("acceptingOrders")).toBe(true);
      });

      await allure.step(
        "The staff member pauses Uber Eats orders until turned back on, and resumes them",
        async () => {
          const paused = viewOf(
            await tabletPauseMarketplaceOrdersRaw(
              tabletToken,
              uberId,
              { choice: "UNTIL_RESUMED" },
              staffSession
            )
          );
          expect(paused.state).toBe("OPEN");
          const row = paused.marketplaces.find(
            (r) => r.connectionId === uberId
          );
          expect(row).toMatchObject({
            mode: "PAUSED",
            pausedUntil: null,
            headline: "Uber Eats orders paused until you turn it back on",
          });
          await expect
            .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
            .toMatchObject({ intent: "OFFLINE", offlineUntil: null });

          const resumed = viewOf(
            await tabletResumeMarketplaceOrdersRaw(
              tabletToken,
              uberId,
              staffSession
            )
          );
          expect(
            resumed.marketplaces.find((r) => r.connectionId === uberId)?.mode
          ).toBe("TAKING_ORDERS");
          await expect
            .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
            .toMatchObject({ intent: "ONLINE", offlineUntil: null });
        }
      );

      await allure.step(
        "The POS door reads { choice } only: an old { minutes } body is refused in words",
        async () => {
          for (const res of [
            await tabletPauseOrderingRaw(
              tabletToken,
              { minutes: 30 },
              staffSession
            ),
            await tabletPauseMarketplaceOrdersRaw(
              tabletToken,
              uberId,
              { minutes: 30 },
              staffSession
            ),
          ]) {
            expect(res.status, JSON.stringify(res.data)).toBe(400);
            expect(res.data.message).toBe(CHOICE_INVALID);
          }
          const view = viewOf(
            await tabletOrderingStatusRaw(tabletToken, staffSession)
          );
          expect(view.state).toBe("OPEN");
          expect(
            view.marketplaces.find((r) => r.connectionId === uberId)?.mode
          ).toBe("TAKING_ORDERS");
        }
      );

      await allure.step(
        "The history names the staff member and the device",
        async () => {
          const mine = (await changes()).filter(
            (c) => c.actorName === staffName
          );
          const main = mine.filter((c) => c.field === "acceptingOrders");
          const uber = mine.filter((c) => c.field === "marketplaceOrders");
          // Newest first: the resume, then the pause. The plain switch with
          // false during the timer changed nothing, so it wrote nothing.
          expect(main.map((c) => c.newValue)).toEqual([true, false]);
          expect(uber).toHaveLength(2);
          for (const row of [...main, ...uber]) {
            expect(row).toMatchObject({
              area: "ordering",
              actorType: "STAFF",
              deviceName,
              source: "pos",
            });
            expect(row.sentence).toContain(staffName);
            expect(row.sentence).toContain(deviceName);
            expect(looksLikeKey(row.sentence)).toBe(false);
          }
          expect(uber.map((c) => c.sentence).join(" ")).toContain("Uber Eats");
        }
      );
    });

    test("TC-2419: the POS's 'Also pause Uber Eats orders' box pauses the store with the same end; resuming online orders leaves it paused", async () => {
      await allure.description(
        "The status view the POS reads offers the box ('Also pause Uber Eats orders for the same time', " +
          "naming the store). The staff member pauses online orders for 30 minutes without the field (the " +
          "box unticked): Uber Eats keeps taking orders and the store is told nothing. Then for 1 hour with " +
          "the store's id in alsoPauseMarketplaces: the Uber Eats row is PAUSED with exactly that end and " +
          "the store is told OFFLINE until it; the history records the Uber Eats switch by the staff member " +
          "and the device. Resume online orders: the Uber Eats pause stays on. Resume Uber Eats: told ONLINE."
      );
      await allure.step("The POS reads the box", async () => {
        const view = viewOf(
          await tabletOrderingStatusRaw(tabletToken, staffSession)
        );
        expect(view.alsoPauseMarketplaces).toEqual({
          label: "Also pause Uber Eats orders for the same time",
          stores: [
            { connectionId: uberId, platform: "UBER_EATS", name: "Uber Eats" },
          ],
        });
      });

      await allure.step(
        "Unticked (no field): Uber Eats keeps taking orders",
        async () => {
          const since = new Date().toISOString();
          const view = viewOf(
            await tabletPauseOrderingRaw(
              tabletToken,
              { choice: "MINUTES_30" },
              staffSession
            )
          );
          expect(view.state).toBe("PAUSED");
          expect(uberRowOf(view).mode).toBe("TAKING_ORDERS");
          viewOf(await tabletResumeOrderingRaw(tabletToken, staffSession));
          expect(
            (await storePushes(uberStore)).filter((p) => p.at >= since)
          ).toEqual([]);
        }
      );

      let end = "";
      await allure.step(
        "Ticked: the store is paused with the same end, and the history says who",
        async () => {
          const view = viewOf(
            await tabletPauseOrderingRaw(
              tabletToken,
              { choice: "MINUTES_60", alsoPauseMarketplaces: [uberId] },
              staffSession
            )
          );
          expect(view.state).toBe("PAUSED");
          end = view.pausedUntil ?? "";
          expect(new Date(end).getTime()).toBeGreaterThan(
            Date.now() + 55 * 60_000
          );
          const row = uberRowOf(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(end);
          await expectLastPush("OFFLINE", end);
          const newest = (await changes()).find(
            (c) => c.field === "marketplaceOrders"
          );
          expect(newest).toMatchObject({
            actorName: staffName,
            actorType: "STAFF",
            deviceName,
            source: "pos",
            oldValue: true,
            newValue: false,
          });
        }
      );

      await allure.step(
        "Resume online orders: the Uber Eats pause stays on",
        async () => {
          const view = viewOf(
            await tabletResumeOrderingRaw(tabletToken, staffSession)
          );
          expect(view.state).toBe("OPEN");
          const row = uberRowOf(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(end);
          const back = viewOf(
            await tabletResumeMarketplaceOrdersRaw(
              tabletToken,
              uberId,
              staffSession
            )
          );
          expect(uberRowOf(back).mode).toBe("TAKING_ORDERS");
          await expectLastPush("ONLINE", null);
        }
      );
    });

    test("TC-2420: Close the day on the POS asks about Uber Eats (pre-ticked); ticked, the store is paused until the next opening, and Open now leaves it paused", async () => {
      await allure.description(
        "Open every day 00:00–23:59. The POS Close Day preview carries the box ('Also pause Uber Eats " +
          "orders for the same time', 'Uber Eats customers can't order from you until your next opening " +
          "time.', ticked to start). A close that keeps online ordering open (pauseOrdering false) ignores " +
          "the field: Uber Eats keeps taking orders. Closed again (reclose) with the pause and the box: " +
          "the night closes, the Uber Eats row is PAUSED until the night's own end, and the store is told " +
          "OFFLINE until it. Open now lifts the night but not the Uber Eats pause; Resume Uber Eats ends it."
      );
      await setOpenAllDayHours(ownerToken, restaurantId);

      await allure.step("The preview offers the box, ticked", async () => {
        const res = await tabletDayClosePreviewRaw(tabletToken, managerSession);
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        expect(res.data.data?.alsoPauseMarketplaces).toEqual({
          label: "Also pause Uber Eats orders for the same time",
          hint: "Uber Eats customers can't order from you until your next opening time.",
          default: true,
          stores: [
            { connectionId: uberId, platform: "UBER_EATS", name: "Uber Eats" },
          ],
        });
      });

      await allure.step(
        "A close that keeps online ordering open ignores the box",
        async () => {
          const closed = await tabletCloseDayRaw(
            tabletToken,
            {
              depositAmount: 0,
              pauseOrdering: false,
              alsoPauseMarketplaces: [uberId],
            },
            managerSession
          );
          expect(closed.status, JSON.stringify(closed.data)).toBe(201);
          const view = viewOf(
            await tabletOrderingStatusRaw(tabletToken, managerSession)
          );
          expect(view.state).not.toBe("CLOSED_FOR_NIGHT");
          expect(uberRowOf(view).mode).toBe("TAKING_ORDERS");
        }
      );

      await allure.step(
        "Closed again with the pause and the box: the store is paused until the next opening",
        async () => {
          const closed = await tabletCloseDayRaw(
            tabletToken,
            {
              depositAmount: 0,
              reclose: true,
              alsoPauseMarketplaces: [uberId],
            },
            managerSession
          );
          expect(closed.status, JSON.stringify(closed.data)).toBe(201);
          const view = viewOf(
            await tabletOrderingStatusRaw(tabletToken, managerSession)
          );
          expect(view.state).toBe("CLOSED_FOR_NIGHT");
          const reopens = view.nightResumesAt ?? "";
          expect(new Date(reopens).getTime()).toBeGreaterThan(Date.now());
          const row = uberRowOf(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(reopens);
          await expectLastPush("OFFLINE", reopens);
        }
      );

      await allure.step(
        "Open now lifts the night, not the Uber Eats pause",
        async () => {
          const view = viewOf(
            await tabletResumeOrderingRaw(tabletToken, managerSession)
          );
          expect(view.state).not.toBe("CLOSED_FOR_NIGHT");
          expect(uberRowOf(view).mode).toBe("PAUSED");
          const back = viewOf(
            await tabletResumeMarketplaceOrdersRaw(
              tabletToken,
              uberId,
              managerSession
            )
          );
          expect(uberRowOf(back).mode).toBe("TAKING_ORDERS");
          await expectLastPush("ONLINE", null);
        }
      );
    });
  }
);
