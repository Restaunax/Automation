/**
 * 22-promotion-send-spacing.spec.ts — the customer email spacing rule and
 * what the owner is shown about it (TC-2128..2139; RestauNax #1210 / #1214 /
 * #1222; spec: restaunax docs/features/MARKETING_CAMPAIGN_EVENTS.md →
 * "Spacing between promotional emails" and "Emails to your customers").
 *
 * The rule: a customer gets at most one promotional email from a restaurant
 * in any `promoSpacingDays` local days (HQ setting, 3 on QA; read from the
 * API here, never hardcoded). A group send skips the customers inside the
 * window and tells the owner how many; when nobody is left it is refused with
 * 409 PROMO_SPACING_ALL_RECENT and the first day a send can go again. One
 * promotion to one typed-in contact is exempt.
 *
 * FIXTURE — everything here goes to ONE per-run throwaway restaurant with its
 * own customers (`createSpacingTenant` + `addOptedInCustomer`), never to a
 * shared one: a group send holds every customer it reaches for the whole
 * window and nothing releases the hold, so a send from the seed restaurant or
 * the Automation Chain would block later runs and other people's tests. The
 * two holiday offers are HQ events whose coupon is offered ONLY at this
 * restaurant (`createHolidayOfferRaw`, audience SPECIFIC), so they can reach
 * nobody else's customers.
 *
 * The file is ONE serial story: each send changes who is inside the window,
 * and a hold cannot be undone, so every customer can be emailed once.
 *
 *   customers   who emails them                              then they are held
 *   A, B        TC-2128  owner group send, coupon 1          yes
 *   C           TC-2131  owner group send, coupon 2          yes (A, B left out)
 *   A           TC-2133  coupon 2 to one typed email         exempt, sent anyway
 *   D           TC-2134  RestauNax holiday offer, sent now   yes (A, B, C left out)
 *   E           TC-2136  owner send from the screen, a deal  yes (A..D left out)
 *
 * QA is a non-production server: an owner group send emails only the first 2
 * customers of its batch and gives the others back, so every owner send here
 * reaches 2 customers or fewer and the counts stay exact.
 *
 * Emails go to QA's Mailpit sandbox. TC-2132 reads the inbox and skips
 * without MAILPIT_BASE_URL (locally only: in CI a missing MAILPIT_BASE_URL
 * fails it). The other tests assert on the API and the dashboard.
 *
 * Browser: the throwaway owner signs in through the UI (`loginViaUi`); the
 * `ownerPage` fixture is the seed owner, who does not own this restaurant.
 */

import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createOwnerMarketingAutomationsPage } from "../../../pages/dashboard/owner/OwnerMarketingAutomationsPage";
import { createOwnerSendToCustomersPage } from "../../../pages/dashboard/owner/OwnerSendToCustomersPage";
import {
  apiLogin,
  createDealApi,
  deleteTestRestaurant,
} from "../../../utils/apiHelper";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { listEmailIds, waitForEmail } from "../../../utils/emailHelper";
import {
  createCouponPromotion,
  deletePromotionRaw,
} from "../../../utils/promotionsApi";
import {
  PROMO_SPACING_ALL_RECENT,
  addOptedInCustomer,
  anyMarketingTemplateId,
  audiencePreviewRaw,
  createHolidayOfferRaw,
  createSpacingTenant,
  customerEmailHistoryRaw,
  customerEmailsRaw,
  deleteHolidayOfferRaw,
  groupSendRaw,
  holidayCampaignRaw,
  oneTimeGroupSendRaw,
  ownerHolidayOffersRaw,
  sendToContactRaw,
  spacingOwnerToken,
  type GroupSendResponse,
  type SpacingCustomer,
  type SpacingTenant,
} from "../../../utils/promoSpacingApi";
import { generateCouponCode, generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const MAILPIT_BASE_URL = process.env.MAILPIT_BASE_URL ?? "";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-07" → "Dec 7, 2026" (the dashboard's moment "ll"). */
const longDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** "2026-12-07" → "Dec 7" (the holiday offer rows' "MMM D"). */
const shortDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

test.describe.configure({ mode: "serial" });

test.describe(
  "Owner — Promotion sends and the email spacing rule",
  { tag: ["@email"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
    );

    const runId = generateRunId();
    /** Mailpit baseline: nothing this file sends is older. */
    const startedAt = new Date();

    let tenant: SpacingTenant;
    let ownerToken = "";
    let adminToken = "";
    let session: UiLoginSession | undefined;
    let spacingDays = 0;

    // Promotions of the throwaway restaurant.
    const coupon1 = { id: "", code: generateCouponCode() };
    const coupon2 = { id: "", code: generateCouponCode() };
    const deal = { id: "", name: `AUTO Spacing combo ${runId}` };

    // Customers, in the order the story adds them.
    let custA: SpacingCustomer;
    let custB: SpacingCustomer;
    let custC: SpacingCustomer;

    // Sends, by CouponCampaign / AutomatedCampaign id.
    let send1Id = "";
    let send2Id = "";
    let holidayCampaignId = "";
    let screenSendId = "";
    /** The first local day a send can go again, as the refusals state it. */
    let nextSendDate = "";

    // HQ holiday offers (event + its coupon), deleted in afterAll.
    const holidayNow = {
      name: `AUTO Holiday now ${runId}`,
      code: `AUTOHN${runId.toUpperCase()}`,
      eventId: "",
      couponId: "",
    };
    const holidaySoon = {
      name: `AUTO Holiday soon ${runId}`,
      code: `AUTOHS${runId.toUpperCase()}`,
      eventId: "",
      couponId: "",
    };

    const scope = () => ({ restaurantId: tenant.restaurantId });
    const page = () => {
      if (!session) throw new Error("the throwaway owner is not signed in");
      return session.page;
    };

    const sendAll = (
      what: { couponId: string } | { dealId: string }
    ): ReturnType<typeof groupSendRaw> =>
      groupSendRaw(ownerToken, {
        restaurantId: tenant.restaurantId,
        targetingCategory: "all",
        ...what,
      });

    /** The 409 every group send gets while nobody is outside the window. */
    const expectRefusedAllRecent = (
      res: { status: number; data: GroupSendResponse },
      what: string
    ) => {
      expect(res.status, `${what}: ${JSON.stringify(res.data)}`).toBe(409);
      expect(res.data.success).toBe(false);
      expect(res.data.code).toBe(PROMO_SPACING_ALL_RECENT);
      expect(res.data.errorCode).toBe(PROMO_SPACING_ALL_RECENT);
      expect(res.data.nextSendDate).toBe(nextSendDate);
      expect(res.data.spacingDays).toBe(spacingDays);
      expect(res.data.campaignId).toBeUndefined();
    };

    /** The list's row for one send, once the worker has logged its emails. */
    const expectHistoryRow = async (
      rowId: string,
      expected: { reached: number; leftOut: number; sentBy: string }
    ) => {
      await expect
        .poll(
          async () => {
            const res = await customerEmailHistoryRaw(ownerToken, scope(), {
              limit: 50,
            });
            const row = res.data.data?.rows.find((r) => r.id === rowId);
            return row
              ? {
                  reached: row.reached,
                  leftOut: row.leftOut,
                  sentBy: row.sentByLabel,
                }
              : null;
          },
          {
            message: `Emails to your customers lists ${rowId}`,
            timeout: 60_000,
            intervals: [2_000],
          }
        )
        .toEqual(expected);
    };

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(240_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      tenant = await createSpacingTenant(adminToken, runId);
      ownerToken = tenant.ownerToken;

      const c1 = await createCouponPromotion(ownerToken, tenant.restaurantId, {
        name: `AUTO Spacing one ${runId}`,
        code: coupon1.code,
        type: "FIXED_AMOUNT",
        value: 3,
      });
      coupon1.id = c1.id;
      const c2 = await createCouponPromotion(ownerToken, tenant.restaurantId, {
        name: `AUTO Spacing two ${runId}`,
        code: coupon2.code,
        type: "PERCENTAGE",
        value: 10,
      });
      coupon2.id = c2.id;
      // A combo needs two items; the same one twice is allowed.
      const made = await createDealApi(
        ownerToken,
        tenant.restaurantId,
        deal.name,
        20,
        [
          {
            id: tenant.item.menuItemId,
            name: tenant.item.name,
            price: tenant.item.price,
            quantity: 2,
          },
        ]
      );
      deal.id = made.id;

      custA = await addOptedInCustomer(ownerToken, tenant, `a_${runId}`);
      custB = await addOptedInCustomer(ownerToken, tenant, `b_${runId}`);

      session = await loginViaUi(
        browser,
        tenant.ownerEmail,
        tenant.ownerPassword
      );
    });

    test.beforeEach(async () => {
      await allure.label("feature", "Promotions");
      await allure.label("severity", "critical");
      // Tokens last 15 minutes; the file waits on email more than once.
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      ownerToken = await spacingOwnerToken(tenant);
    });

    test.afterAll(async () => {
      await session?.context.close();
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !tenant) return;
      const admin = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      const owner = await spacingOwnerToken(tenant);
      const failures: string[] = [];
      // The HQ offers first: they are platform-wide rows, not the tenant's.
      for (const offer of [holidayNow, holidaySoon]) {
        if (!offer.eventId && !offer.couponId) continue;
        const res = await deleteHolidayOfferRaw(admin, offer);
        if (res.event && !res.event.ok && res.event.status !== 404)
          failures.push(`event ${offer.name} → ${res.event.status}`);
        if (res.coupon && !res.coupon.ok && res.coupon.status !== 404)
          failures.push(`offer ${offer.code} → ${res.coupon.status}`);
      }
      for (const row of [
        { id: coupon1.id, source: "COUPON" as const },
        { id: coupon2.id, source: "COUPON" as const },
        { id: deal.id, source: "DEAL" as const },
      ]) {
        if (!row.id) continue;
        const res = await deletePromotionRaw(owner, row);
        if (!res.ok && res.status !== 404)
          failures.push(`${row.source} ${row.id} → ${res.status}`);
      }
      // A restaurant with orders is archived, not purged: its customers and
      // orders stay as AUTO residue (there is no delete API for either).
      await deleteTestRestaurant(admin, tenant.restaurantId).catch((err) =>
        failures.push(`restaurant ${tenant.restaurantId} → ${String(err)}`)
      );
      expect(failures, "spacing fixture cleanup").toEqual([]);
    });

    test("TC-2128: a group send reaches the whole segment, and a second one right after is refused with PROMO_SPACING_ALL_RECENT and the next send date", async () => {
      await allure.description(
        "Two fresh opted-in customers. The preview counts both and nobody held back. A coupon sent to All customers queues 2 with 0 skipped. The same send again answers 409 PROMO_SPACING_ALL_RECENT with nextSendDate (a local day) and spacingDays; the preview then counts 0 reachable, 2 recently contacted, and the same next send date."
      );
      const before = await audiencePreviewRaw(
        ownerToken,
        tenant.restaurantId,
        "all"
      );
      expect(before.status, JSON.stringify(before.data)).toBe(200);
      expect(before.data.count).toBe(2);
      expect(before.data.recentlyContactedCount).toBe(0);
      expect(before.data.nextSendDate).toBeNull();
      spacingDays = before.data.spacingDays ?? 0;
      expect(spacingDays).toBeGreaterThanOrEqual(1);

      const first = await sendAll({ couponId: coupon1.id });
      expect(first.status, JSON.stringify(first.data)).toBe(200);
      expect(first.data.totalQueued).toBe(2);
      expect(first.data.totalSkippedRecent).toBe(0);
      expect(first.data.campaignId).toBeTruthy();
      send1Id = first.data.campaignId ?? "";

      const second = await sendAll({ couponId: coupon1.id });
      expect(second.status, JSON.stringify(second.data)).toBe(409);
      expect(second.data.code).toBe(PROMO_SPACING_ALL_RECENT);
      expect(second.data.nextSendDate).toMatch(DAY);
      nextSendDate = second.data.nextSendDate ?? "";
      // The window is whole local days: the next day a send can go is later
      // than "now" by at least a day and at most the window (+1 for the
      // runner / restaurant timezone gap).
      const daysAhead =
        (Date.parse(`${nextSendDate}T00:00:00Z`) - Date.now()) / 86_400_000;
      expect(daysAhead).toBeGreaterThan(0);
      expect(daysAhead).toBeLessThanOrEqual(spacingDays + 1);
      expectRefusedAllRecent(second, "second send of the same coupon");
      // The owner reads the reason and the date, not a code.
      expect(second.data.message).toContain(`last ${spacingDays} days`);

      const after = await audiencePreviewRaw(
        ownerToken,
        tenant.restaurantId,
        "all"
      );
      expect(after.data.count).toBe(0);
      expect(after.data.recentlyContactedCount).toBe(2);
      expect(after.data.nextSendDate).toBe(nextSendDate);
    });

    test("TC-2129: a second send with a different coupon is refused the same way", async () => {
      await allure.description(
        "The rule counts emails per customer, not per coupon (the old limit was per coupon, so a second coupon got through): another coupon to the same segment answers the same 409."
      );
      expectRefusedAllRecent(
        await sendAll({ couponId: coupon2.id }),
        "send of a different coupon"
      );
    });

    test("TC-2130: a deal send and a one-time discount send are refused the same way", async () => {
      await allure.description(
        "Every kind of group send goes through the rule: a deal (dealId) and a one-time discount to the same segment both answer 409 PROMO_SPACING_ALL_RECENT with the same next send date."
      );
      expectRefusedAllRecent(await sendAll({ dealId: deal.id }), "deal send");
      expectRefusedAllRecent(
        await oneTimeGroupSendRaw(ownerToken, {
          restaurantId: tenant.restaurantId,
          targetingCategory: "all",
          discountType: "PERCENTAGE",
          discountValue: 10,
          expiresInDays: 7,
        }),
        "one-time discount send"
      );
    });

    test("TC-2131: a group send to a segment with one new customer reaches only that customer and reports totalSkippedRecent", async () => {
      await allure.description(
        "A third customer orders. The preview counts 1 reachable and 2 recently contacted; the send queues 1 with totalSkippedRecent 2, and its message tells the owner. Emails to your customers then lists the send with 1 reached and 2 left out, and the first send with 2 reached and nobody left out."
      );
      custC = await addOptedInCustomer(ownerToken, tenant, `c_${runId}`);
      const preview = await audiencePreviewRaw(
        ownerToken,
        tenant.restaurantId,
        "all"
      );
      expect(preview.data.count).toBe(1);
      expect(preview.data.recentlyContactedCount).toBe(2);

      const res = await sendAll({ couponId: coupon2.id });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.totalQueued).toBe(1);
      expect(res.data.totalSkippedRecent).toBe(2);
      expect(res.data.message).toContain("2 got an email from you");
      send2Id = res.data.campaignId ?? "";
      expect(send2Id).toBeTruthy();

      await expectHistoryRow(`c:${send2Id}`, {
        reached: 1,
        leftOut: 2,
        sentBy: "You",
      });
      await expectHistoryRow(`c:${send1Id}`, {
        reached: 2,
        leftOut: 0,
        sentBy: "You",
      });
    });

    test("TC-2132: exactly one promotional email per customer arrives in Mailpit after the sends of one day", async () => {
      await allure.description(
        "Five group sends were tried against customers A and B (one sent, four refused) and two against C (one sent): each inbox holds exactly one promotional email from the restaurant. Other mail (the order confirmation) is not counted."
      );
      // CI must prove the inbox; only a local run may skip it.
      if (process.env.CI) {
        expect(
          MAILPIT_BASE_URL,
          "MAILPIT_BASE_URL must be set in CI — TC-2132 reads the inbox"
        ).toBeTruthy();
      }
      test.skip(!MAILPIT_BASE_URL, "MAILPIT_BASE_URL not set");

      // Both sends are finished (TC-2131 saw their emails logged), so the
      // counts below are final; the poll only covers Mailpit's own delay.
      const promo = new RegExp(
        `off at ${tenant.restaurantName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`
      );
      const counts = async () =>
        Promise.all(
          [custA, custB, custC].map(
            async (c) =>
              (
                await listEmailIds(c.email, {
                  notBefore: startedAt,
                  subjectPattern: promo,
                })
              ).length
          )
        );
      await expect
        .poll(counts, {
          message: "promotional emails to A, B and C",
          timeout: 60_000,
          intervals: [3_000],
        })
        .toEqual([1, 1, 1]);
    });

    test("TC-2133: sending one promotion to one customer still works right after a group send", async () => {
      await allure.description(
        "Customer A was emailed by the group send minutes ago. One promotion sent to A's typed-in email (send-to-contact) is exempt from the rule: 200, and the email with the promotion's code arrives. It does not start the clock either: the group preview is unchanged."
      );
      const sentAt = new Date();
      const res = await sendToContactRaw(ownerToken, coupon2.id, {
        restaurantId: tenant.restaurantId,
        email: custA.email,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.success).toBe(true);

      if (MAILPIT_BASE_URL) {
        // A's group email was coupon 1 ("$3.00 off…"); this one is coupon 2.
        const email = await waitForEmail(custA.email, {
          notBefore: sentAt,
          subjectPattern: /10% off/,
          timeoutMs: 60_000,
        });
        expect(`${email.html_body}\n${email.text_body}`).toContain(
          coupon2.code
        );
      } else {
        test.info().annotations.push({
          type: "skipped-step",
          description: "MAILPIT_BASE_URL not set — email step skipped.",
        });
      }

      const preview = await audiencePreviewRaw(
        ownerToken,
        tenant.restaurantId,
        "all"
      );
      expect(preview.data.count).toBe(0);
      expect(preview.data.recentlyContactedCount).toBe(3);
      expect(preview.data.nextSendDate).toBe(nextSendDate);
    });

    test("TC-2134: the send screen lists a recent RestauNax email and an upcoming holiday email beside the owner's own sends", async () => {
      test.setTimeout(180_000);
      await allure.description(
        "HQ sends a holiday offer now and schedules another 5 or more days ahead, on a day the spacing rule leaves free, both offered only at this restaurant. A fourth customer gets the holiday email; the three the owner emailed are left out of it. The send screen's Recently sent to your customers shows the holiday email as RestauNax, for you and the owner's two sends as You, each with its people count; Coming up shows the scheduled holiday offer with its day."
      );
      const templateId = await anyMarketingTemplateId(adminToken);
      await addOptedInCustomer(ownerToken, tenant, `d_${runId}`);

      await allure.step("HQ sends one holiday offer now", async () => {
        const res = await createHolidayOfferRaw(adminToken, {
          name: holidayNow.name,
          code: holidayNow.code,
          restaurantIds: [tenant.restaurantId],
          templateId,
          sendNow: true,
        });
        holidayNow.eventId = res.data.event?.id ?? "";
        holidayNow.couponId = res.data.event?.couponId ?? "";
        expect(res.status, JSON.stringify(res.data)).toBe(201);
        expect(res.data.campaignError).toBeFalsy();
        holidayCampaignId = res.data.campaign?.id ?? "";
        expect(holidayCampaignId).toBeTruthy();

        await expect
          .poll(
            async () =>
              (await holidayCampaignRaw(adminToken, holidayCampaignId)).data
                .campaign?.status,
            { timeout: 60_000, intervals: [2_000] }
          )
          .toBe("COMPLETED");
        const done = (await holidayCampaignRaw(adminToken, holidayCampaignId))
          .data.campaign;
        expect(done?.resultReason ?? null).toBeNull();
        expect(done?.totalEmailsSent).toBe(1);
        // The owner's three customers were inside the window.
        await expectHistoryRow(`h:${holidayCampaignId}`, {
          reached: 1,
          leftOut: 3,
          sentBy: "RestauNax, for you",
        });
      });

      await allure.step("HQ schedules another on a free day", async () => {
        // The real holiday calendar reaches this restaurant too, and an email
        // too close to another isn't listed (near New Year's a fixed day was
        // taken). Coming up looks 14 days ahead.
        const planned =
          (await customerEmailsRaw(ownerToken, scope())).data.data?.upcoming ??
          [];
        const sendAt = [5, 6, 7, 8, 9, 10, 11, 12, 13]
          .map((days) => Date.now() + days * 86_400_000)
          .find((at) =>
            planned.every(
              (u) =>
                Math.abs(at - Date.parse(u.sendAt)) >= spacingDays * 86_400_000
            )
          );
        expect(sendAt, `no free day: ${JSON.stringify(planned)}`).toBeTruthy();
        const res = await createHolidayOfferRaw(adminToken, {
          name: holidaySoon.name,
          code: holidaySoon.code,
          restaurantIds: [tenant.restaurantId],
          templateId,
          scheduledSendTime: new Date(sendAt ?? 0).toISOString(),
        });
        holidaySoon.eventId = res.data.event?.id ?? "";
        holidaySoon.couponId = res.data.event?.couponId ?? "";
        expect(res.status, JSON.stringify(res.data)).toBe(201);
      });

      const activity = (await customerEmailsRaw(ownerToken, scope())).data.data;
      expect(activity, "customer-emails").toBeTruthy();
      const recent = activity?.recent ?? [];
      const holidayRow = recent.find((r) => r.sendId === holidayCampaignId);
      expect(holidayRow?.sentBy).toBe("RESTAUNAX");
      expect(holidayRow?.sentByLabel).toBe("RestauNax, for you");
      expect(holidayRow?.recipients).toBe(1);
      const ownRows = recent.filter((r) => r.sentBy === "YOU");
      expect(ownRows.map((r) => r.sendId).sort()).toEqual(
        [send1Id, send2Id].sort()
      );
      const upcoming = activity?.upcoming.find(
        (u) => u.eventId === holidaySoon.eventId
      );
      expect(upcoming?.sendDay).toMatch(DAY);
      expect(upcoming?.sentByLabel).toBe("RestauNax, for you");

      const send = createOwnerSendToCustomersPage(page());
      await send.goto(tenant.restaurantId);
      await allure.step("Recently sent to your customers", async () => {
        // A row's title is the email's subject line.
        await expect(send.recentRow(holidayNow.name)).toContainText(
          `RestauNax, for you · ${people(1)}`
        );
        for (const row of ownRows) {
          await expect(send.recentRow(row.title)).toContainText(
            `You · ${people(row.recipients)}`
          );
        }
        await expect(
          send.recentRow(/./),
          "one row per send, nothing else"
        ).toHaveCount(3);
      });
      await allure.step("Coming up", async () => {
        await expect(send.upcomingRow(holidaySoon.name)).toContainText(
          `${holidaySoon.name} 15% off`
        );
        await expect(send.upcomingRow(holidaySoon.name)).toContainText(
          `${longDay(upcoming?.sendDay ?? "")} · RestauNax, for you`
        );
      });
    });

    test("TC-2135: the send screen shows how many will and won't get the send, and blocks when nobody is left", async () => {
      await allure.description(
        "All four customers are inside the window: This send reads 4 customers picked, 0 will get it, 4 won't get this one, with the warning naming the next send date, and Send is off. A fifth customer orders; after Refresh it reads 5 picked, 1 will get it, 4 won't, the warning is gone and Send to 1 customer is on."
      );
      const send = createOwnerSendToCustomersPage(page());
      await send.goto(tenant.restaurantId);
      await send.pickPromotion(deal.name);
      await send.pickSegment("All customers");

      await allure.step("nobody is left: the send is blocked", async () => {
        await send.expectPlan({
          picked: 4,
          willGet: 0,
          wontGet: 4,
          spacingDays,
        });
        await expect(send.blockedAlert()).toHaveText(
          `All of these customers got an email from you in the last ${spacingDays} days. You can send this from ${longDay(nextSendDate)}.`
        );
        await send.expectSendButton({ reach: 0, enabled: false });
      });

      await allure.step("one new customer: the send is open", async () => {
        await addOptedInCustomer(ownerToken, tenant, `e_${runId}`);
        await send.refreshAudience();
        await send.expectPlan({
          picked: 5,
          willGet: 1,
          wontGet: 4,
          spacingDays,
        });
        await expect(send.blockedAlert()).toHaveCount(0);
        await send.expectSendButton({ reach: 1, enabled: true });
      });
    });

    test("TC-2136: after a send the screen says it was sent and the Send button is off", async () => {
      await allure.description(
        "The owner sends the deal to All customers from the screen. The confirmation names the 1 customer who gets it and the 4 who won't. After Send: Sent to 1 customer at <time>, the 4 left out, and (on a test server) the test-environment note; the button reads Sent and is off; Recently sent to your customers gains the send as You."
      );
      const send = createOwnerSendToCustomersPage(page());
      await send.goto(tenant.restaurantId);
      await send.pickPromotion(deal.name);
      await send.pickSegment("All customers");
      await send.expectPlan({ picked: 5, willGet: 1, wontGet: 4, spacingDays });

      const wontGet = `4 won't get this one: they got an email from you in the last ${spacingDays} days`;
      const res = await send.send([
        "1 customer will get an email.",
        wontGet,
        "You can't unsend it.",
      ]);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body?.totalQueued).toBe(1);
      expect(res.body?.totalSkippedRecent).toBe(4);
      screenSendId = res.body?.campaignId ?? "";
      expect(screenSendId).toBeTruthy();

      await expect(send.sentAlert()).toContainText(
        /Sent to 1 customer at \d{1,2}:\d{2} (AM|PM)\./
      );
      await expect(send.sentAlert()).toContainText(wontGet);
      // QA is a test server; production shows no such note.
      const testNote =
        "Test environment: only the first 2 customers get the email. The others can be sent to again.";
      if (res.body?.isDevMode) {
        await expect(send.sentAlert()).toContainText(testNote);
      } else {
        await expect(send.sentAlert()).not.toContainText(testNote);
      }
      await send.expectSendButton("sent");
      await expect(send.blockedAlert()).toHaveCount(0);
      await expect(
        send.recentRow(`${deal.name} at ${tenant.restaurantName}`)
      ).toContainText(`You · ${people(1)}`);
    });

    test("TC-2137: Emails to your customers lists the owner's sends and the RestauNax holiday email with who sent each", async () => {
      await allure.description(
        "The send screen's See emails to your customers opens the list on Results. Each of the owner's three group sends is a row titled by what was offered, sent by You, with its people reached, the customers left out and See who got it; the holiday email is a row sent by RestauNax, for you. The send to one person (TC-2133) is not a row. The list says from when RestauNax emails are listed."
      );
      // The worker logs emails a few seconds after a send, and the page reads
      // the list once: wait for the last send's row before opening it.
      await expectHistoryRow(`c:${screenSendId}`, {
        reached: 1,
        leftOut: 4,
        sentBy: "You",
      });
      const history = (
        await customerEmailHistoryRaw(ownerToken, scope(), { limit: 50 })
      ).data.data;
      expect(history?.rows.map((r) => r.id).sort()).toEqual(
        [
          `c:${send1Id}`,
          `c:${send2Id}`,
          `c:${screenSendId}`,
          `h:${holidayCampaignId}`,
        ].sort()
      );

      const send = createOwnerSendToCustomersPage(page());
      await send.goto(tenant.restaurantId);
      await send.openEmailsToCustomers();

      const leftOut = (n: number) =>
        `${n} left out: they got an email from you just before`;
      const ownerRows: [string, number, number][] = [
        [coupon1.code, 2, 0],
        [coupon2.code, 1, 2],
        [deal.name, 1, 4],
      ];
      for (const [offered, reached, held] of ownerRows) {
        await expect(send.emailRow(offered)).toHaveCount(1);
        await expect(send.emailRowCell(offered, 2)).toHaveText("You");
        await expect(send.emailRowCell(offered, 3)).toHaveText(String(reached));
        // The "left out" line sits under what was offered (RestauNax #1224).
        if (held > 0) {
          await expect(send.emailRowCell(offered, 1)).toContainText(
            leftOut(held)
          );
        } else {
          await expect(send.emailRowCell(offered, 1)).not.toContainText(
            "left out"
          );
        }
        await expect(
          send
            .emailRow(offered)
            .getByRole("button", { name: "See who got it", exact: true })
        ).toBeVisible();
      }

      await expect(send.emailRowCell(holidayNow.name, 1)).toHaveText(
        `${holidayNow.name} 15% off${leftOut(3)}`
      );
      await expect(send.emailRowCell(holidayNow.name, 2)).toHaveText(
        "RestauNax, for you"
      );
      await expect(send.emailRowCell(holidayNow.name, 3)).toHaveText("1");

      // Header + the four group emails: the send to one person is not listed.
      await expect(send.emailsSection().getByRole("row")).toHaveCount(5);
      expect(history?.completeSince).toBeTruthy();
      await expect(
        send
          .emailsSection()
          .getByText(/^Emails RestauNax sent for you are listed from .+\.$/)
      ).toBeVisible();
    });

    test("TC-2138: a holiday offer row shows when its emails go out", async () => {
      await allure.description(
        "Promotions > Holiday offers we send for you: the offer scheduled in TC-2134 shows Emails go out <day>, matching emailDays of the offers API; an offer with several email days lists them all; and the section says a date can be left out."
      );
      const offers =
        (await ownerHolidayOffersRaw(ownerToken, tenant.restaurantId)).data
          .coupons ?? [];
      const soon = offers.find((o) => o.id === holidaySoon.couponId);
      expect(soon?.marketingEvent?.id).toBe(holidaySoon.eventId);
      expect(soon?.emailDays).toHaveLength(1);
      const soonDay = soon?.emailDays?.[0] ?? "";
      expect(soonDay).toMatch(DAY);

      const p = page();
      await p.goto(
        `/restaurant/restaurantId/${tenant.restaurantId}/restaurantManagement?tab=promotions`,
        { waitUntil: "domcontentloaded" }
      );
      await expect(
        p.getByRole("heading", {
          name: "Holiday offers we send for you",
          exact: true,
        })
      ).toBeVisible({ timeout: 20_000 });
      /** An offer's text block: its name, "offer · code · dates" and the email line. */
      const offerText = (name: string) =>
        p.getByText(name, { exact: true }).locator("xpath=..");

      await expect(offerText(holidaySoon.name)).toContainText(
        `Emails go out ${shortDay(soonDay)}`
      );
      await expect(
        p.getByRole("checkbox", {
          name: `Take part in ${holidaySoon.name}`,
          exact: true,
        })
      ).toBeChecked();
      await expect(
        p.getByText(
          "Customers get at most one email every few days, so a date can be left out.",
          { exact: true }
        )
      ).toBeVisible();

      // Read-only on a platform offer: several days are listed in order.
      const several = offers.find(
        (o) => (o.emailDays?.length ?? 0) > 1 && o.description
      );
      if (several?.description && several.emailDays) {
        await expect(offerText(several.description)).toContainText(
          `Emails go out ${several.emailDays.map(shortDay).join(", ")}`
        );
      } else {
        test.info().annotations.push({
          type: "skipped-step",
          description:
            "No platform holiday offer with several email days on QA right now — the multi-day line was not checked.",
        });
      }
    });

    test("TC-2139: owner screens say 'Holiday offers we send for you' and 'Offers that send on their own'", async () => {
      await allure.description(
        "The owner's wording after RestauNax #1222: the promotions list titles the platform offers Holiday offers we send for you (not RestauNax campaigns) with an 'N of M on' count; the automations tab is Offers that send on their own (not Automated Marketing); the send screen links to See emails to your customers and has no Send history."
      );
      const p = page();
      await p.goto(
        `/restaurant/restaurantId/${tenant.restaurantId}/restaurantManagement?tab=promotions`,
        { waitUntil: "domcontentloaded" }
      );
      await expect(
        p.getByRole("heading", {
          name: "Holiday offers we send for you",
          exact: true,
        })
      ).toBeVisible({ timeout: 20_000 });
      await expect(p.getByText(/^\d+ of \d+ on$/)).toBeVisible();
      await expect(p.getByText("RestauNax campaigns")).toHaveCount(0);
      await expect(p.getByText(/enroll/i)).toHaveCount(0);

      const automations = createOwnerMarketingAutomationsPage(p);
      await automations.goto(tenant.restaurantId);
      await expect(automations.masterSwitch()).toBeVisible();
      await expect(p.getByText("Automated Marketing")).toHaveCount(0);

      const send = createOwnerSendToCustomersPage(p);
      await send.goto(tenant.restaurantId);
      await expect(
        p.getByRole("button", {
          name: "See emails to your customers",
          exact: true,
        })
      ).toBeVisible();
      await expect(p.getByText(/send history/i)).toHaveCount(0);
      await expect(p.getByText(/campaign/i)).toHaveCount(0);
    });
  }
);
