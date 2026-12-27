/**
 * api-ordering-pause.spec.ts — pausing orders, and pausing Uber Eats on its
 * own, over the owner's API (TC-2417 → TC-2419, TC-2421, TC-2426 → TC-2429;
 * RestauNax feat/marketplace-menu-stage, the Uber Eats orders-only launch;
 * spec docs/superpowers/specs/2026-12-15-pause-orders-and-uber-eats-design.md,
 * Task 26).
 *
 * Two pauses, each with the same four choices from the server. The main one
 * ("Pause online orders") stops the website, app and phone; the register and
 * kiosk keep selling, and it never closes the Uber Eats store by itself. It
 * asks instead ("Also pause Uber Eats orders for the same time", ticked to
 * start for Rest of today and Until I turn it back on): ticked, the request
 * carries `alsoPauseMarketplaces` and the store gets its own pause with the
 * same end. The Uber Eats pause stops only that store, and only it refuses
 * Uber Eats orders. Each store is told what it should be (pushStoreStatus:
 * OFFLINE with its own end, or ONLINE); the fake marketplace records it, read
 * back through the e2e action `marketplace-calls`.
 *
 * Own throwaway tenant (fresh owner, one published restaurant, Los Angeles
 * time) with the fake Uber Eats store (`POST /api/e2e/marketplace-order`
 * makes it, with an order). Removed in afterAll after the connections are
 * let go. Serial: one restaurant's switches.
 *
 * TC-2417 The four choices (30 minutes, 1 hour, Rest of today, Until I turn
 *         it back on), only the last asking first; Rest of today ends at the
 *         next opening of the seeded hours (6:00 AM tomorrow, restaurant
 *         time) and the pause stores exactly that end; the old `{ minutes:
 *         30 }` body still pauses for 30 minutes; an unknown choice is a 400
 *         in words and pauses nothing.
 * TC-2418 The Uber Eats pause goes on and off by itself, and the two pauses
 *         are independent (the main pause never changes the Uber Eats end
 *         or tells the store anything; resuming either leaves the other);
 *         the fake store is told OFFLINE with the Uber Eats end, and ONLINE
 *         with no end at its resume.
 * TC-2419 An Uber Eats order that arrives during the Uber Eats pause is
 *         refused (Uber told OTHER, no order written); after resume
 *         one is taken.
 * TC-2421 Handing Uber Eats orders to the Uber tablet is owner-level: a
 *         manager (who may pause and resume Uber Eats orders) is refused
 *         with 404 (the connection lookup excludes managers) and nothing
 *         changes; the owner may, on the fake Uber Eats store (its
 *         provisioning calls are faked too, RestauNax 81e66ceeb), and doing
 *         so ends the Uber Eats pause; taking them back brings them here.
 *         Needs Mailpit (the manager is invited by email).
 * TC-2426 The status view offers the "Also pause" box: the server's label
 *         and the store it names, ticked to start only for Rest of today and
 *         Until I turn it back on, a line per choice; a store already paused
 *         until turned back on takes it away.
 * TC-2427 The main pause alone leaves Uber Eats taking orders: no field (an
 *         old client, or the box unticked), `false`, `[]` and the old
 *         `{ minutes: 30 }` never pause the store or tell it anything, and an
 *         Uber Eats order that arrives meanwhile is taken.
 * TC-2428 The box ticked: the store is paused with the main pause's end
 *         (ids or `true`; it lengthens a shorter store pause), told OFFLINE
 *         with that end, and refuses Uber Eats orders; resuming the main
 *         pause leaves the store's pause on.
 * TC-2429 Close the day: its preview offers the box (pre-ticked, "until your
 *         next opening time"); a close without the field leaves Uber Eats
 *         taking orders; a close with it pauses the store until the night's
 *         own end; Open now leaves that pause on.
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
  closeDayWebRaw,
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
  dayClosePreviewWebRaw,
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
  storePushes,
  takeBackFromTabletRaw,
  type MainPauseChoice,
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

    /** What the store was told since `at` (ISO), oldest first. */
    const pushesSince = async (at: string) =>
      (await storePushes(uberStore)).filter((p) => p.at >= at);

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
      // starts; TC-2417 sets real hours for its own check.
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

    test("TC-2417: the four pause choices; Rest of today ends at the next opening; the old { minutes: 30 } still pauses", async () => {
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
            // The main pause names the ONLINE channels it stops, never Uber
            // Eats (Task 26: the store keeps taking orders unless asked).
            const end = when(tomorrowSix.toISOString());
            expect(normalizeSpaces(view.detail)).toBe(
              `New orders are stopped on your website, app and phone. They come back by themselves at ${end}. Your registers and kiosks keep taking orders.`
            );
            expect(uberRow(view).mode).toBe("TAKING_ORDERS");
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

    test("TC-2418: the Uber Eats pause goes on and off by itself, the two pauses are independent, and the store is told each time", async () => {
      await allure.description(
        "Pause Uber Eats orders for 30 minutes: its row is PAUSED with its own end, the restaurant still " +
          "takes orders, and the fake store is told OFFLINE until that end. Pause online orders for 1 " +
          "hour (no box ticked): the Uber Eats end and headline are unchanged, the resume note says Uber " +
          "Eats stays paused until its own end, and the store is told nothing new (the main pause never " +
          "closes it, Task 26). Resume online orders: Uber Eats stays paused, still nothing told. Resume " +
          "Uber Eats: taking Uber Eats orders, the restaurant untouched, the store told ONLINE with no end."
      );
      let uberEnd = "";
      let since = "";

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
        "The main pause on top: Uber Eats keeps its own end, and the store is told nothing",
        async () => {
          since = new Date().toISOString();
          const view = viewOf(
            await pauseOrderingRaw(ownerToken, restaurantId, {
              choice: "MINUTES_60",
            })
          );
          expect(view.state).toBe("PAUSED");
          const mainEnd = view.pausedUntil ?? "";
          expect(ms(mainEnd)).toBeGreaterThan(ms(uberEnd));
          const row = uberRow(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(uberEnd);
          // Its own end, not the main pause's: the main pause no longer
          // keeps the store closed.
          expect(normalizeSpaces(row.headline)).toBe(
            `Uber Eats orders paused until ${when(uberEnd)}`
          );
          expect(normalizeSpaces(view.resumeNote ?? "")).toBe(
            `Uber Eats orders stay paused until ${when(uberEnd)}, because the Uber Eats pause is still on.`
          );
          expect(await pushesSince(since)).toEqual([]);
          expect(await lastStorePush(uberStore)).toMatchObject({
            intent: "OFFLINE",
            offlineUntil: new Date(uberEnd).toISOString(),
          });
        }
      );

      await allure.step(
        "Resume online orders: Uber Eats stays paused until its own end",
        async () => {
          const view = viewOf(
            await resumeOrderingRaw(ownerToken, restaurantId)
          );
          expect(view.state).toBe("OPEN");
          const row = uberRow(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(uberEnd);
          expect(await pushesSince(since)).toEqual([]);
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

    test("TC-2426: the main pause offers 'Also pause Uber Eats orders for the same time', ticked to start only for Rest of today and Until I turn it back on", async () => {
      await allure.description(
        "With the fake Uber Eats store taking orders here, the status view carries the box: the server's " +
          "label 'Also pause Uber Eats orders for the same time' and the store it names. Each main choice " +
          "says whether it starts ticked (30 minutes and 1 hour no; Rest of today and Until I turn it back " +
          "on yes) and its line under the box (a timed choice: until your pause ends; the untimed one: " +
          "until you turn Uber Eats orders back on). The main pause's note says the store keeps taking " +
          "orders unless it is paused too. The Uber Eats row's own choices carry no box. A store paused " +
          "for a while is still offered (the main pause may outlast it); one paused until turned back on " +
          "is not, and then no choice has a line and there is no note."
      );
      const label = "Also pause Uber Eats orders for the same time";
      const timedHint =
        "Uber Eats customers can't order from you until your pause ends.";
      const untimedHint =
        "Uber Eats customers can't order from you until you turn Uber Eats orders back on.";
      const offered = {
        label,
        stores: [
          { connectionId: uberId, platform: "UBER_EATS", name: "Uber Eats" },
        ],
      };

      await allure.step("The box, from the server", async () => {
        const view = await status();
        expect(uberRow(view).mode).toBe("TAKING_ORDERS");
        expect(view.alsoPauseMarketplaces).toEqual(offered);
        expect(
          view.pauseChoices.map((c) => [
            c.key,
            c.alsoPauseMarketplacesDefault,
            c.alsoPauseMarketplacesHint,
          ])
        ).toEqual([
          ["MINUTES_30", false, timedHint],
          ["MINUTES_60", false, timedHint],
          ["REST_OF_TODAY", true, timedHint],
          ["UNTIL_RESUMED", true, untimedHint],
        ]);
        expect(view.pauseNote).toBe(
          "Your Uber Eats store keeps taking orders unless you pause Uber Eats orders too."
        );
        for (const choice of uberRow(view).pauseChoices as MainPauseChoice[]) {
          expect(choice.alsoPauseMarketplacesDefault).toBeUndefined();
          expect(choice.alsoPauseMarketplacesHint).toBeUndefined();
        }
      });

      await allure.step(
        "A store paused for a while is still offered",
        async () => {
          const view = viewOf(
            await pauseMarketplaceOrdersRaw(ownerToken, restaurantId, uberId, {
              choice: "MINUTES_30",
            })
          );
          expect(uberRow(view).mode).toBe("PAUSED");
          expect(view.alsoPauseMarketplaces).toEqual(offered);
          viewOf(
            await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
          );
        }
      );

      await allure.step(
        "A store paused until turned back on takes the box away",
        async () => {
          const view = viewOf(
            await pauseMarketplaceOrdersRaw(ownerToken, restaurantId, uberId, {
              choice: "UNTIL_RESUMED",
            })
          );
          expect(uberRow(view).mode).toBe("PAUSED");
          expect(view.alsoPauseMarketplaces ?? null).toBeNull();
          expect(
            view.pauseChoices.map((c) => c.alsoPauseMarketplacesHint ?? null)
          ).toEqual([null, null, null, null]);
          expect(view.pauseNote).toBeNull();
          const back = viewOf(
            await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
          );
          expect(back.alsoPauseMarketplaces).toEqual(offered);
        }
      );
    });

    test("TC-2427: the main pause alone leaves Uber Eats taking orders, whatever an old or unticked request sends", async () => {
      await allure.description(
        "Four requests that do not ask about Uber Eats: { choice } with no field (an old client, or the " +
          "box unticked), alsoPauseMarketplaces false, an empty list, and an older Owner build's " +
          "{ minutes: 30 }. Each pauses online orders; the Uber Eats row stays 'Taking Uber Eats orders', " +
          "nothing is said about it when resuming, and the store is told nothing. An Uber Eats order that " +
          "arrives during the main pause is taken (an UBER_EATS order, count + 1, no denyOrder)."
      );
      const since = new Date().toISOString();
      const bodies: {
        name: string;
        body: Parameters<typeof pauseOrderingRaw>[2];
      }[] = [
        { name: "no field", body: { choice: "MINUTES_30" } },
        {
          name: "false",
          body: { choice: "REST_OF_TODAY", alsoPauseMarketplaces: false },
        },
        {
          name: "an empty list",
          body: { choice: "UNTIL_RESUMED", alsoPauseMarketplaces: [] },
        },
        { name: "an old { minutes: 30 }", body: { minutes: 30 } },
      ];
      for (const { name, body } of bodies) {
        await allure.step(
          `Paused with ${name}: Uber Eats untouched`,
          async () => {
            const view = viewOf(
              await pauseOrderingRaw(ownerToken, restaurantId, body)
            );
            expect(view.state).toBe("PAUSED");
            expect(uberRow(view)).toMatchObject({
              mode: "TAKING_ORDERS",
              pausedUntil: null,
              headline: "Taking Uber Eats orders",
              detail: "Uber Eats customers can order from you.",
            });
            expect(view.resumeNote).toBeNull();
            viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
          }
        );
      }

      await allure.step(
        "An Uber Eats order during the main pause is taken",
        async () => {
          viewOf(
            await pauseOrderingRaw(ownerToken, restaurantId, {
              choice: "UNTIL_RESUMED",
            })
          );
          try {
            const before = (await listOrders(ownerToken, restaurantId))
              .totalCount;
            const res = await injectMarketplaceOrderRaw(adminToken, {
              restaurantId,
              fulfillment: "PICKUP",
            });
            expect(res.status, JSON.stringify(res.data)).toBe(200);
            const order = await getOrderByIdRaw(
              ownerToken,
              res.data.data?.orderId ?? ""
            );
            expect(
              (order.data as { externalPlatform?: string }).externalPlatform
            ).toBe("UBER_EATS");
            expect(
              (await listOrders(ownerToken, restaurantId)).totalCount
            ).toBe(before + 1);
          } finally {
            viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
          }
        }
      );

      await allure.step(
        "The store was told nothing, and refused nothing",
        async () => {
          expect(await pushesSince(since)).toEqual([]);
          const denials = (await fakeStoreCalls(uberStore)).filter(
            (c) => c.method === "denyOrder" && c.at >= since
          );
          expect(denials).toEqual([]);
          expect(uberRow(await status()).mode).toBe("TAKING_ORDERS");
        }
      );
    });

    test("TC-2428: with the box ticked the store is paused with the main pause's end, and resuming online orders leaves it paused", async () => {
      await allure.description(
        "Pause online orders for 1 hour with alsoPauseMarketplaces [the store's id] (what the dashboard, " +
          "the POS and the Owner app send when the box is ticked): the Uber Eats row is PAUSED with exactly " +
          "the main pause's end, the store is told OFFLINE until it, and an Uber Eats order is refused " +
          "(409 MARKETPLACE_INGEST_STORE_NOT_ACCEPTING). Resume online orders: the store's pause stays on, " +
          "with the resume note, and the store is told nothing. Resume Uber Eats: told ONLINE. Then: the box " +
          "lengthens a shorter Uber Eats pause to the main end; `true` with Until I turn it back on pauses " +
          "the store with no end."
      );
      const refusedNow = async () => {
        const res = await injectMarketplaceOrderRaw(adminToken, {
          restaurantId,
          fulfillment: "PICKUP",
        });
        expect(res.status, JSON.stringify(res.data)).toBe(409);
        expect(res.data.error).toBe("MARKETPLACE_INGEST_STORE_NOT_ACCEPTING");
      };

      let mainEnd = "";
      await allure.step(
        "1 hour with the box ticked: the store is paused with the same end",
        async () => {
          const view = viewOf(
            await pauseOrderingRaw(ownerToken, restaurantId, {
              choice: "MINUTES_60",
              alsoPauseMarketplaces: [uberId],
            })
          );
          expect(view.state).toBe("PAUSED");
          mainEnd = view.pausedUntil ?? "";
          expect(ms(mainEnd)).toBeGreaterThan(Date.now() + 55 * 60_000);
          const row = uberRow(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(mainEnd);
          expect(normalizeSpaces(row.headline)).toBe(
            `Uber Eats orders paused until ${when(mainEnd)}`
          );
          await expectLastPush("OFFLINE", mainEnd);
          await refusedNow();
        }
      );

      await allure.step(
        "Resume online orders: the Uber Eats pause stays on",
        async () => {
          const since = new Date().toISOString();
          const view = viewOf(
            await resumeOrderingRaw(ownerToken, restaurantId)
          );
          expect(view.state).toBe("OPEN");
          expect(view.acceptingOrders).toBe(true);
          const row = uberRow(view);
          expect(row.mode).toBe("PAUSED");
          expect(row.pausedUntil).toBe(mainEnd);
          expect(normalizeSpaces(view.resumeNote ?? "")).toBe(
            `Uber Eats orders stay paused until ${when(mainEnd)}, because the Uber Eats pause is still on.`
          );
          expect(await pushesSince(since)).toEqual([]);
          await refusedNow();
          viewOf(
            await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
          );
          await expectLastPush("ONLINE", null);
        }
      );

      await allure.step(
        "The box lengthens a shorter Uber Eats pause to the main end",
        async () => {
          const short = uberRow(
            viewOf(
              await pauseMarketplaceOrdersRaw(
                ownerToken,
                restaurantId,
                uberId,
                {
                  choice: "MINUTES_30",
                }
              )
            )
          ).pausedUntil;
          const view = viewOf(
            await pauseOrderingRaw(ownerToken, restaurantId, {
              choice: "MINUTES_60",
              alsoPauseMarketplaces: [uberId],
            })
          );
          const row = uberRow(view);
          expect(ms(row.pausedUntil)).toBeGreaterThan(ms(short));
          expect(row.pausedUntil).toBe(view.pausedUntil);
          await expectLastPush("OFFLINE", view.pausedUntil);
          viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
          viewOf(
            await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
          );
        }
      );

      await allure.step(
        "`true` with Until I turn it back on pauses the store with no end",
        async () => {
          const view = viewOf(
            await pauseOrderingRaw(ownerToken, restaurantId, {
              choice: "UNTIL_RESUMED",
              alsoPauseMarketplaces: true,
            })
          );
          expect(view.pausedUntil).toBeNull();
          expect(uberRow(view)).toMatchObject({
            mode: "PAUSED",
            pausedUntil: null,
            headline: "Uber Eats orders paused until you turn it back on",
          });
          await expectLastPush("OFFLINE", null);
          const resumed = viewOf(
            await resumeOrderingRaw(ownerToken, restaurantId)
          );
          expect(uberRow(resumed).mode).toBe("PAUSED");
          expect(resumed.resumeNote).toBe(
            "Uber Eats orders stay paused until you turn it back on, because the Uber Eats pause is still on."
          );
          viewOf(
            await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
          );
          await expectLastPush("ONLINE", null);
        }
      );
    });

    test("TC-2419: an Uber Eats order during the Uber Eats pause is refused; after resume one is taken", async () => {
      await allure.description(
        "With Uber Eats orders paused until turned back on (the restaurant itself open), an order the " +
          "fake Uber Eats sends is refused at the door: the e2e action answers 409 " +
          "MARKETPLACE_INGEST_STORE_NOT_ACCEPTING, the store got denyOrder OTHER (STORE_CLOSED would close the whole Uber store until 4 AM), and no order was " +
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
        // Never STORE_CLOSED: on Uber that closes the whole store until 4 AM,
        // so a 30-minute pause would cost the day (RestauNax, 2026-12-20).
        expect(denials[0]?.args.reason).toBe("OTHER");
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

    test("TC-2421: a manager may not hand Uber Eats orders to the Uber tablet; the owner may, and that ends the Uber Eats pause", async () => {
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
          "TC-2410); the Uber Eats pause and the connection are untouched. The owner, with Uber Eats " +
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

    test("TC-2429: Close the day asks about Uber Eats (pre-ticked); without the field Uber Eats keeps taking orders, with it the store is paused until the next opening", async () => {
      test.setTimeout(180_000);
      await allure.description(
        "Open 6:00 AM – 10:00 PM (Los Angeles). The dashboard's Close Day preview carries the box: " +
          "'Also pause Uber Eats orders for the same time', 'Uber Eats customers can't order from you until " +
          "your next opening time.', ticked to start, naming the store. A close without the field (an old " +
          "client, or the box unticked) stops our own orders for the night but leaves Uber Eats taking " +
          "orders: the store is told nothing and an Uber Eats order is taken. Open now; the day is closed " +
          "again (reclose) with the box ticked: the store is paused until the night's own end, told OFFLINE " +
          "until it, and an Uber Eats order is refused. Open now lifts the night but leaves the Uber Eats " +
          "pause on; Resume Uber Eats ends it."
      );
      await setHours(false);
      try {
        await allure.step("The preview offers the box, ticked", async () => {
          const res = await dayClosePreviewWebRaw(ownerToken, restaurantId);
          expect(res.status, JSON.stringify(res.data)).toBe(200);
          expect(res.data.data?.alsoPauseMarketplaces).toEqual({
            label: "Also pause Uber Eats orders for the same time",
            hint: "Uber Eats customers can't order from you until your next opening time.",
            default: true,
            stores: [
              {
                connectionId: uberId,
                platform: "UBER_EATS",
                name: "Uber Eats",
              },
            ],
          });
        });

        await allure.step(
          "A close without the field leaves Uber Eats taking orders",
          async () => {
            const since = new Date().toISOString();
            const closed = await closeDayWebRaw(ownerToken, restaurantId, {
              depositAmount: 0,
            });
            expect(closed.status, JSON.stringify(closed.data)).toBe(201);
            const view = await status();
            expect(view.state).toBe("CLOSED_FOR_NIGHT");
            expect(uberRow(view).mode).toBe("TAKING_ORDERS");
            const res = await injectMarketplaceOrderRaw(adminToken, {
              restaurantId,
              fulfillment: "PICKUP",
            });
            expect(res.status, JSON.stringify(res.data)).toBe(200);
            expect(await pushesSince(since)).toEqual([]);
            viewOf(await resumeOrderingRaw(ownerToken, restaurantId));
          }
        );

        await allure.step(
          "Closed again with the box ticked: the store is paused until the next opening",
          async () => {
            const closed = await closeDayWebRaw(ownerToken, restaurantId, {
              depositAmount: 0,
              reclose: true,
              alsoPauseMarketplaces: [uberId],
            });
            expect(closed.status, JSON.stringify(closed.data)).toBe(201);
            const view = await status();
            expect(view.state).toBe("CLOSED_FOR_NIGHT");
            const reopens = view.nightResumesAt ?? "";
            expect(ms(reopens)).toBeGreaterThan(Date.now());
            const row = uberRow(view);
            expect(row.mode).toBe("PAUSED");
            expect(row.pausedUntil).toBe(reopens);
            await expectLastPush("OFFLINE", reopens);
            const res = await injectMarketplaceOrderRaw(adminToken, {
              restaurantId,
              fulfillment: "PICKUP",
            });
            expect(res.status, JSON.stringify(res.data)).toBe(409);
            expect(res.data.error).toBe(
              "MARKETPLACE_INGEST_STORE_NOT_ACCEPTING"
            );
          }
        );

        await allure.step(
          "Open now lifts the night, not the Uber Eats pause",
          async () => {
            const view = viewOf(
              await resumeOrderingRaw(ownerToken, restaurantId)
            );
            expect(view.state).not.toBe("CLOSED_FOR_NIGHT");
            expect(uberRow(view).mode).toBe("PAUSED");
            const back = viewOf(
              await resumeMarketplaceOrdersRaw(ownerToken, restaurantId, uberId)
            );
            expect(uberRow(back).mode).toBe("TAKING_ORDERS");
            await expectLastPush("ONLINE", null);
          }
        );
      } finally {
        await resumeOrderingRaw(ownerToken, restaurantId).catch(() => {});
        await setHours(true);
      }
    });
  }
);
