/**
 * api-ordering-pause.spec.ts — pausing orders, and pausing Uber Eats on its
 * own, over the owner's API (TC-2401 → TC-2403, TC-2405; RestauNax
 * feat/marketplace-menu-stage, the Uber Eats orders-only launch; spec
 * docs/superpowers/specs/2026-12-15-pause-orders-and-uber-eats-design.md).
 *
 * Two pauses, each with the same four choices from the server: the main one
 * stops the ONLINE channels (website, app, phone, and Uber Eats while
 * its orders come here; the register and kiosk keep selling) and closes the Uber Eats store; the Uber Eats one
 * stops only that store. Each store is told what it should be
 * (pushStoreStatus: OFFLINE with the later of the two ends, or ONLINE); the
 * fake marketplace records it, read back through the e2e action
 * `marketplace-calls`.
 *
 * Own throwaway tenant (fresh owner, one published restaurant, Los Angeles
 * time) with the fake Uber Eats store (`POST /api/e2e/marketplace-order`
 * makes it, with an order). Removed in afterAll after the connections are
 * let go. Serial: one restaurant's switches.
 *
 * TC-2401 The four choices (30 minutes, 1 hour, Rest of today, Until I turn
 *         it back on), only the last asking first; Rest of today ends at the
 *         next opening of the seeded hours (6:00 AM tomorrow, restaurant
 *         time) and the pause stores exactly that end; the old `{ minutes:
 *         30 }` body still pauses for 30 minutes; an unknown choice is a 400
 *         in words and pauses nothing.
 * TC-2402 The Uber Eats pause goes on and off by itself, and the two pauses
 *         are independent (the main pause never changes the Uber Eats end;
 *         resuming either leaves the other); the fake store is told OFFLINE
 *         with the Uber Eats end, then the main end while that is later,
 *         and ONLINE with no end at the last resume.
 * TC-2403 An Uber Eats order that arrives during the Uber Eats pause is
 *         refused (Uber told STORE_CLOSED, no order written); after resume
 *         one is taken.
 * TC-2405 Handing Uber Eats orders to the Uber tablet is owner-level: a
 *         manager (who may pause and resume Uber Eats orders) is refused
 *         with 404 (the connection lookup excludes managers) and nothing
 *         changes; the owner may, on the fake Uber Eats store (its
 *         provisioning calls are faked too, RestauNax 81e66ceeb), and doing
 *         so ends the Uber Eats pause; taking them back brings them here.
 *         Needs Mailpit (the manager is invited by email).
 *
 * Deploy gate: `RELEASED_ON_QA.pauseAndUberEats` (probePauseAndUberEats:
 * `pauseChoices` with REST_OF_TODAY on the status view), and
 * `marketplaceOrders` for the fake store. `@pause-and-uber-eats`.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { e2e, setRestaurantTimeZone } from "../../../utils/e2eSupport";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  createSecondOwner,
  deleteTestRestaurant,
  ensureTaxRate,
  getOrderByIdRaw,
  listOrders,
  setBusinessHoursApi,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import {
  localDateKey,
  normalizeSpaces,
  zonedInstant,
} from "../../../utils/dealSchedule";
import {
  fakeStoreCalls,
  handOverToTabletRaw,
  injectMarketplaceOrderRaw,
  lastStorePush,
  localWhenEn,
  orderingStatusView,
  pauseMarketplaceOrdersRaw,
  pauseOrderingRaw,
  PAUSE_CHOICE_KEYS,
  resumeMarketplaceOrdersRaw,
  resumeOrderingRaw,
  takeBackFromTabletRaw,
  type MarketplaceOrdersRow,
  type OrderingStatusView,
  type StatusAnswer,
} from "../../../utils/orderingPauseApi";
import { connectionsRaw } from "../../../utils/marketplaceMenuApi";
import { createRestaurantManager } from "../../../utils/managerApi";
import {
  probeMarketplaceOrders,
  probePauseAndUberEats,
  requireRelease,
} from "../../../utils/releaseGate";
import type { RawResponse } from "../../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const MAILPIT = !!process.env.MAILPIT_BASE_URL;
const EMAIL_DOMAIN = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
const TZ = "America/Los_Angeles";
const DAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];
const CHOICE_INVALID =
  "Choose how long to pause: 30 minutes, 1 hour, the rest of today, or until you turn it back on.";

/** The view a pause or resume answered with, or a failure naming it. */
const viewOf = (res: RawResponse<StatusAnswer>): OrderingStatusView => {
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(res.data.data, JSON.stringify(res.data)).toBeTruthy();
  return res.data.data as OrderingStatusView;
};

const ms = (iso: string | null | undefined): number =>
  iso ? new Date(iso).getTime() : NaN;

/** An end time as the server words it, in the restaurant's time. */
const when = (iso: string): string => localWhenEn(TZ, new Date(iso));

test.describe.configure({ mode: "serial" });

test.describe(
  "Owner — pausing orders and pausing Uber Eats on its own (API)",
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
    let uberId = "";
    let uberStore = "";
    let marketplacePresent = false;
    let present = false;

    const status = () => orderingStatusView(ownerToken, restaurantId);
    /** Open around the clock, or every day 6:00 AM – 10:00 PM. */
    const setHours = (allDay: boolean) =>
      setBusinessHoursApi(
        ownerToken,
        restaurantId,
        DAYS.map((day) => ({
          day,
          openingTime: allDay ? null : "06:00:00",
          closingTime: allDay ? null : "22:00:00",
          isClosed: false,
          is24Hours: allDay,
        }))
      );
    const uberRow = (view: OrderingStatusView): MarketplaceOrdersRow => {
      const row = view.marketplaces.find((r) => r.connectionId === uberId);
      expect(row, JSON.stringify(view.marketplaces)).toBeTruthy();
      return row as MarketplaceOrdersRow;
    };
    /** Polls the fake store's last instruction (sent within the answer's
     *  2.5 s, or just after it). */
    const expectLastPush = (intent: string, offlineUntil: string | null) =>
      expect
        .poll(async () => lastStorePush(uberStore), { timeout: 15_000 })
        .toMatchObject({
          intent,
          offlineUntil:
            offlineUntil === null ? null : new Date(offlineUntil).toISOString(),
        });

    test.beforeAll(async () => {
      test.setTimeout(180_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      // Probe before minting anything: nothing is created on a stack without it.
      marketplacePresent = await probeMarketplaceOrders(adminToken);
      if (!marketplacePresent) return;

      const tenant = await createSecondOwner(adminToken, runId, {
        alwaysFresh: true,
      });
      if (!tenant.restaurantId)
        throw new Error("[ordering-pause] no throwaway tenant");
      restaurantId = tenant.restaurantId;
      ownerToken = tenant.accessToken;
      present = await probePauseAndUberEats(ownerToken, restaurantId);
      if (!present) return;

      await setRestaurantTimeZone(restaurantId, TZ);
      await updateRestaurantSettingsApi(ownerToken, restaurantId, {
        acceptingOrders: true,
      });
      await setRestaurantPublishedApi(adminToken, restaurantId, true);
      await ensureTaxRate(ownerToken, restaurantId);
      // Open around the clock, so "open" never depends on the hour a run
      // starts; TC-2401 sets real hours for its own check.
      await setHours(true);

      // The fake Uber Eats store, made with its first order.
      await e2e("marketplace-order", { restaurantId, fulfillment: "PICKUP" });
      const list = await connectionsRaw(ownerToken, restaurantId);
      const uber = (list.data.connections ?? []).find(
        (c) => c.platform === "UBER_EATS"
      ) as { id: string; externalStoreId?: string } | undefined;
      if (!uber?.externalStoreId)
        throw new Error(
          `[ordering-pause] no fake Uber Eats store: ${JSON.stringify(list.data)}`
        );
      uberId = uber.id;
      uberStore = uber.externalStoreId;
    });

    test.afterAll(async () => {
      if (ownerToken && restaurantId) {
        await resumeOrderingRaw(ownerToken, restaurantId).catch(() => {});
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
      if (adminToken && restaurantId)
        await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
          console.warn(
            `[ordering-pause] cleanup of restaurant ${restaurantId}:`,
            err
          )
        );
    });

    test.beforeEach(async () => {
      requireRelease("marketplaceOrders", marketplacePresent);
      requireRelease("pauseAndUberEats", present);
      await allure.label("feature", "Pause orders and Uber Eats");
      await allure.label("severity", "critical");
    });

    test("TC-2401: the four pause choices; Rest of today ends at the next opening; the old { minutes: 30 } still pauses", async () => {
      await allure.description(
        "The status view offers MINUTES_30, MINUTES_60, REST_OF_TODAY and UNTIL_RESUMED, labelled " +
          "'30 minutes', '1 hour', 'Rest of today (until 6:00 AM tomorrow)' and 'Until I turn it back " +
          "on'; only the last asks first. With the restaurant open 6:00 AM – 10:00 PM (Los Angeles), " +
          "Rest of today ends at 6:00 AM tomorrow, restaurant time, and pausing with it stores exactly " +
          "that end, with the status line naming everything the pause stops. { minutes: 30 } (older " +
          "Owner builds) still pauses for 30 minutes; an unknown choice is refused in words."
      );
      const tomorrowSix = zonedInstant(TZ, localDateKey(TZ, 1), 6 * 60);
      // Open every day 6:00 AM – 10:00 PM: "Rest of today" ends at 6:00 AM
      // tomorrow whatever the time now (pressed before opening, it closes the
      // whole day; after, it runs to the next opening). Whether the
      // restaurant is open by its hours right now depends on the hour, so
      // "not paused" is read from acceptingOrders, not the state.
      await setHours(false);
      test.info().annotations.push({
        type: "cleanup",
        description: "hours set back to around the clock at the end",
      });
      try {
        await allure.step("The four choices, from the server", async () => {
          const view = await status();
          expect(view.pauseChoices.map((c) => c.key)).toEqual([
            ...PAUSE_CHOICE_KEYS,
          ]);
          expect(
            view.pauseChoices.map((c) => normalizeSpaces(c.label))
          ).toEqual([
            "30 minutes",
            "1 hour",
            "Rest of today (until 6:00 AM tomorrow)",
            "Until I turn it back on",
          ]);
          expect(view.pauseChoices.map((c) => c.asksFirst)).toEqual([
            false,
            false,
            false,
            true,
          ]);
          const rest = view.pauseChoices.find((c) => c.key === "REST_OF_TODAY");
          expect(ms(rest?.until)).toBe(tomorrowSix.getTime());
          expect(
            view.pauseChoices.find((c) => c.key === "UNTIL_RESUMED")?.until
          ).toBeNull();
        });

        await allure.step(
          "Rest of today pauses until the next opening",
          async () => {
            const view = viewOf(
              await pauseOrderingRaw(ownerToken, restaurantId, {
                choice: "REST_OF_TODAY",
              })
            );
            expect(view.state).toBe("PAUSED");
            expect(view.acceptingOrders).toBe(false);
            expect(ms(view.pausedUntil)).toBe(tomorrowSix.getTime());
            // The main pause names every channel it stops, Uber Eats too while
            // its orders come here.
            const end = when(tomorrowSix.toISOString());
            expect(normalizeSpaces(view.detail)).toBe(
              `New orders are stopped on your website, app, phone and Uber Eats. They come back by themselves at ${end}. Your registers and kiosks keep taking orders.`
            );
            expect(normalizeSpaces(view.bannerLine ?? "")).toBe(
              `Not taking online orders until ${end}`
            );
            viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
            expect((await status()).acceptingOrders).toBe(true);
          }
        );

        await allure.step(
          "{ minutes: 30 } (an older Owner build) still pauses for 30 minutes",
          async () => {
            const before = Date.now();
            const view = viewOf(
              await pauseOrderingRaw(ownerToken, restaurantId, { minutes: 30 })
            );
            const after = Date.now();
            expect(view.state).toBe("PAUSED");
            const until = ms(view.pausedUntil);
            expect(until).toBeGreaterThanOrEqual(before + 30 * 60_000 - 2_000);
            expect(until).toBeLessThanOrEqual(after + 30 * 60_000 + 2_000);
            viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
          }
        );

        await allure.step(
          "Until I turn it back on has no end, and says so on the POS banner",
          async () => {
            const view = viewOf(
              await pauseOrderingRaw(ownerToken, restaurantId, {
                choice: "UNTIL_RESUMED",
              })
            );
            expect(view.state).toBe("PAUSED");
            expect(view.pausedUntil).toBeNull();
            expect(view.bannerLine).toBe(
              "Not taking online orders until you turn them back on"
            );
            viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
          }
        );

        await allure.step(
          "An unknown choice is refused in words, and pauses nothing",
          async () => {
            const res = await pauseOrderingRaw(ownerToken, restaurantId, {
              choice: "FOREVER",
            });
            expect(res.status, JSON.stringify(res.data)).toBe(400);
            expect(res.data.message).toBe(CHOICE_INVALID);
            const after = await status();
            expect(after.acceptingOrders).toBe(true);
            expect(after.pausedUntil).toBeNull();
          }
        );
      } finally {
        await setHours(true);
      }
    });

    test("TC-2402: the Uber Eats pause goes on and off by itself, the two pauses are independent, and the store is told each time", async () => {
      await allure.description(
        "Pause Uber Eats orders for 30 minutes: its row is PAUSED with its own end, the restaurant still " +
          "takes orders, and the fake store is told OFFLINE until that end. Pause orders for 1 hour: the " +
          "Uber Eats end is unchanged, its headline says when the store really reopens (the later end), the " +
          "resume note says Uber Eats stays paused, and the store is told OFFLINE until the main end. " +
          "Resume orders: Uber Eats stays paused (told OFFLINE until its own end again). Resume Uber Eats: " +
          "taking Uber Eats orders, the restaurant untouched, the store told ONLINE with no end."
      );
      let uberEnd = "";
      let mainEnd = "";

      await allure.step("Uber Eats on its own: 30 minutes", async () => {
        const view = viewOf(
          await pauseMarketplaceOrdersRaw(ownerToken, restaurantId, uberId, {
            choice: "MINUTES_30",
          })
        );
        expect(view.state).toBe("OPEN");
        expect(view.acceptingOrders).toBe(true);
        const row = uberRow(view);
        expect(row.mode).toBe("PAUSED");
        uberEnd = row.pausedUntil ?? "";
        expect(ms(uberEnd)).toBeGreaterThan(Date.now() + 25 * 60_000);
        expect(normalizeSpaces(row.headline)).toBe(
          `Uber Eats orders paused until ${when(uberEnd)}`
        );
        await expectLastPush("OFFLINE", uberEnd);
      });

      await allure.step(
        "The main pause on top: the Uber Eats end is its own; the store waits for the later one",
        async () => {
          const view = viewOf(
            await pauseOrderingRaw(ownerToken, restaurantId, {
              choice: "MINUTES_60",
            })
          );
          expect(view.state).toBe("PAUSED");
          mainEnd = view.pausedUntil ?? "";
          expect(ms(mainEnd)).toBeGreaterThan(ms(uberEnd));
          const row = uberRow(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(uberEnd);
          expect(normalizeSpaces(row.headline)).toBe(
            `Uber Eats orders paused until ${when(mainEnd)}`
          );
          expect(normalizeSpaces(view.resumeNote ?? "")).toBe(
            `Uber Eats orders stay paused until ${when(uberEnd)}, because the Uber Eats pause is still on.`
          );
          await expectLastPush("OFFLINE", mainEnd);
        }
      );

      await allure.step(
        "Resume orders: Uber Eats stays paused until its own end",
        async () => {
          const view = viewOf(
            await resumeOrderingRaw(ownerToken, restaurantId)
          );
          expect(view.state).toBe("OPEN");
          const row = uberRow(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(uberEnd);
          await expectLastPush("OFFLINE", uberEnd);
        }
      );

      await allure.step(
        "Resume Uber Eats: its orders come again, the store is told ONLINE",
        async () => {
          const view = viewOf(
            await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
          );
          expect(view.state).toBe("OPEN");
          const row = uberRow(view);
          expect(row.mode).toBe("TAKING_ORDERS");
          expect(row.pausedUntil).toBeNull();
          expect(row.headline).toBe("Taking Uber Eats orders");
          await expectLastPush("ONLINE", null);
        }
      );
    });

    test("TC-2403: an Uber Eats order during the Uber Eats pause is refused; after resume one is taken", async () => {
      await allure.description(
        "With Uber Eats orders paused until turned back on (the restaurant itself open), an order the " +
          "fake Uber Eats sends is refused at the door: the e2e action answers 409 " +
          "MARKETPLACE_INGEST_STORE_NOT_ACCEPTING, the store got denyOrder STORE_CLOSED, and no order was " +
          "written. After Resume, the next one is taken and is an Uber Eats order."
      );
      const view = viewOf(
        await pauseMarketplaceOrdersRaw(ownerToken, restaurantId, uberId, {
          choice: "UNTIL_RESUMED",
        })
      );
      expect(uberRow(view).mode).toBe("PAUSED");
      expect(view.state).toBe("OPEN");
      const before = (await listOrders(ownerToken, restaurantId)).totalCount;
      const since = new Date().toISOString();

      await allure.step("Refused while Uber Eats is paused", async () => {
        const res = await injectMarketplaceOrderRaw(adminToken, {
          restaurantId,
          fulfillment: "PICKUP",
        });
        expect(res.status, JSON.stringify(res.data)).toBe(409);
        expect(res.data.error).toBe("MARKETPLACE_INGEST_STORE_NOT_ACCEPTING");
        const denials = (await fakeStoreCalls(uberStore)).filter(
          (c) => c.method === "denyOrder" && c.at >= since
        );
        expect(denials, JSON.stringify(denials)).toHaveLength(1);
        expect(denials[0]?.args.reason).toBe("STORE_CLOSED");
        expect((await listOrders(ownerToken, restaurantId)).totalCount).toBe(
          before
        );
      });

      await allure.step("Taken after Resume", async () => {
        viewOf(
          await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
        );
        const res = await injectMarketplaceOrderRaw(adminToken, {
          restaurantId,
          fulfillment: "PICKUP",
        });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const orderId = res.data.data?.orderId ?? "";
        const order = await getOrderByIdRaw(ownerToken, orderId);
        expect(order.status, JSON.stringify(order.data)).toBe(200);
        expect(
          (order.data as { externalPlatform?: string }).externalPlatform
        ).toBe("UBER_EATS");
        expect((await listOrders(ownerToken, restaurantId)).totalCount).toBe(
          before + 1
        );
      });
    });

    test("TC-2405: a manager may not hand Uber Eats orders to the Uber tablet; the owner may, and that ends the Uber Eats pause", async () => {
      test.skip(
        !MAILPIT,
        "MAILPIT_BASE_URL not set: the manager is invited by email"
      );
      test.setTimeout(300_000);
      await allure.description(
        "A real restaurant manager (invite → Mailpit → register → made a manager) may pause and resume " +
          "Uber Eats orders, and reads canConnect false (the card greys the hand-over button for them). " +
          "Handing the orders to the Uber tablet answers them 404: the connection lookup excludes " +
          "managers, so it is refused before the owner check (the answer Disconnect gives a manager, " +
          "TC-2394); the Uber Eats pause and the connection are untouched. The owner, with Uber Eats " +
          "paused, hands them over on the fake Uber Eats store: 200, the store is first told ONLINE with " +
          "no end (our OFFLINE undone), then switched off (`disable`); the connection reads PAUSED with " +
          "the integration off, its row ON_MARKETPLACE_TABLET with no pause and no choices, and a pause " +
          "there is refused in words. Taking them back switches the store on again (`enable`, " +
          "`provision`): CONNECTED, TAKING_ORDERS, no pause."
      );
      const managerEmail = `auto-pausemgr-${runId}@${EMAIL_DOMAIN}`;
      const managerPassword = `Automation!Mgr-${runId}`;
      await createRestaurantManager({
        adminToken,
        ownerToken,
        restaurantId,
        email: managerEmail,
        password: managerPassword,
        firstName: "Mona",
        lastName: "Manager",
        tag: "[ordering-pause]",
      });
      const manager = (await apiLogin(managerEmail, managerPassword))
        .accessToken;

      const rowOf = (view: OrderingStatusView) =>
        view.marketplaces.find((r) => r.connectionId === uberId);
      const connection = async () =>
        (
          (await connectionsRaw(ownerToken, restaurantId)).data.connections ??
          []
        )
          .map((c) => c as typeof c & { integrationEnabled?: boolean })
          .find((c) => c.id === uberId);
      /** The provisioning calls the fake Uber Eats store got since `at`. */
      const provisioningSince = async (at: string) =>
        (await fakeStoreCalls(uberStore))
          .filter(
            (c) =>
              ["disable", "enable", "provision"].includes(c.method) &&
              c.at >= at
          )
          .map((c) => c.method);

      await allure.step(
        "The manager pauses Uber Eats orders, and may not hand them to the Uber tablet",
        async () => {
          const paused = viewOf(
            await pauseMarketplaceOrdersRaw(manager, restaurantId, uberId, {
              choice: "UNTIL_RESUMED",
            })
          );
          expect(rowOf(paused)?.mode).toBe("PAUSED");
          const theirList = await connectionsRaw(manager, restaurantId);
          expect(theirList.status, JSON.stringify(theirList.data)).toBe(200);
          expect(theirList.data.canConnect).toBe(false);

          const since = new Date().toISOString();
          const res = await handOverToTabletRaw(manager, uberId);
          // 404, not 403 NOT_RESTAURANT_OWNER: loadConnectionForUser asks
          // ensureRestaurantAccess, which a manager doesn't pass, so the
          // connection is "not found" for them before the owner check runs.
          expect(res.status, JSON.stringify(res.data)).toBe(404);
          expect(res.data.error).toBe("connection not found");
          expect(rowOf(await status())?.mode).toBe("PAUSED");
          expect(await connection()).toMatchObject({
            status: "CONNECTED",
            integrationEnabled: true,
          });
          expect(await provisioningSince(since)).toEqual([]);

          const resumed = viewOf(
            await resumeMarketplaceOrdersRaw(manager, restaurantId, uberId)
          );
          expect(rowOf(resumed)?.mode).toBe("TAKING_ORDERS");
        }
      );

      await allure.step(
        "The owner hands Uber Eats orders to the Uber tablet: the Uber Eats pause ends",
        async () => {
          const paused = viewOf(
            await pauseMarketplaceOrdersRaw(ownerToken, restaurantId, uberId, {
              choice: "UNTIL_RESUMED",
            })
          );
          expect(rowOf(paused)?.mode).toBe("PAUSED");
          await expectLastPush("OFFLINE", null);

          const since = new Date().toISOString();
          const res = await handOverToTabletRaw(ownerToken, uberId);
          expect(res.status, JSON.stringify(res.data)).toBe(200);
          expect(res.data.connection).toMatchObject({
            status: "PAUSED",
            integrationEnabled: false,
          });
          // The store we had closed is opened before it is let go, then
          // switched off on Uber.
          expect(res.data.storeNote ?? null).toBeNull();
          await expectLastPush("ONLINE", null);
          expect(await provisioningSince(since)).toEqual(["disable"]);
          expect(rowOf(await status())).toMatchObject({
            mode: "ON_MARKETPLACE_TABLET",
            pausedUntil: null,
            headline: "Uber Eats orders go to the Uber tablet",
            pauseChoices: [],
          });
          const refused = await pauseMarketplaceOrdersRaw(
            ownerToken,
            restaurantId,
            uberId,
            { choice: "MINUTES_30" }
          );
          expect(refused.status, JSON.stringify(refused.data)).toBe(409);
          expect(refused.data).toMatchObject({
            code: "NOT_TAKING_ORDERS_HERE",
            message:
              "Uber Eats orders go to the Uber tablet, so they can't be paused here. Pause them on the Uber tablet.",
          });
        }
      );

      await allure.step(
        "Taking them back brings them here, with no pause",
        async () => {
          const since = new Date().toISOString();
          const back = await takeBackFromTabletRaw(ownerToken, uberId);
          expect(back.status, JSON.stringify(back.data)).toBe(200);
          expect(back.data.connection).toMatchObject({
            status: "CONNECTED",
            integrationEnabled: true,
          });
          expect(await provisioningSince(since)).toEqual([
            "enable",
            "provision",
          ]);
          expect(rowOf(await status())).toMatchObject({
            mode: "TAKING_ORDERS",
            pausedUntil: null,
          });
        }
      );
    });
  }
);
