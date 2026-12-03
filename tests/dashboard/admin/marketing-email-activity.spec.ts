/**
 * marketing-email-activity.spec.ts — what HQ sees of promotional email
 * (TC-2142..2149; RestauNax "Customer email spacing, Part 4"; spec: restaunax
 * docs/features/MARKETING_CAMPAIGN_EVENTS.md → "What HQ sees").
 *
 * Screens: Marketing → Coupons & Campaigns → Email activity (Sends, Usage by
 * restaurant, Customer lookup) and the holiday send log under Campaigns.
 * Endpoints: GET /api/marketing/promo-emails/{sends,usage,recipient} (HQ
 * only), GET /api/marketing/campaigns/:id/logs, POST .../retry.
 *
 * FIXTURE — one per-run throwaway restaurant with its own customers, like
 * 22-promotion-send-spacing.spec.ts: a group send holds every customer it
 * reaches for the whole spacing window and nothing releases the hold, so
 * nothing here is ever sent from a shared restaurant. Every number asserted is
 * the throwaway restaurant's own (search by its name, its own usage row), never
 * a platform total: other tests email on QA at the same time.
 *
 * The file is ONE serial story; each customer is emailed once:
 *
 *   customers  who emails them                            row it leaves
 *   A, B       TC-2142 owner group send, coupon 1         c: reached 2, left out 0
 *   C          TC-2143 owner group send, coupon 2         c: reached 1, left out 2
 *   D          TC-2148 HQ holiday offer, sent now         h: D sent; A, B, C held
 *
 * Usage (TC-2144) and the lookup (TC-2145) read the state after the two owner
 * sends (3 customers, 3 emails), so they run before the holiday send.
 *
 * QA is a non-production server: an owner group send emails only the first 2
 * recipients of its batch, so every owner send here has 2 reachable customers
 * or fewer and the counts stay exact. Holiday offers are not capped.
 *
 * Usage counts by UTC calendar month: the two owner sends of one run fall in
 * the same month (a run that straddles UTC midnight on the 1st would split
 * them: not handled). The month for the API is the UTC month of the first
 * send's `sentAt`; the screen step only runs when that month is also in the
 * screen's local month list.
 *
 * The send-log screen offers Retry only for a FAILED or SCHEDULED campaign, so
 * TC-2149 relabels the offer's row as FAILED in the list response the browser
 * receives (page.route); the retry itself is the real POST, and the server
 * still refuses it because the send is COMPLETED.
 */

import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createAdminEmailActivityPage } from "../../../pages/dashboard/admin/AdminEmailActivityPage";
import { apiLogin, deleteTestRestaurant } from "../../../utils/apiHelper";
import {
  createCouponPromotion,
  deletePromotionRaw,
} from "../../../utils/promotionsApi";
import {
  addOptedInCustomer,
  anyMarketingTemplateId,
  campaignLogsRaw,
  createHolidayOfferRaw,
  createSpacingTenant,
  deleteHolidayOfferRaw,
  findHqUsageRow,
  groupSendRaw,
  holidayCampaignRaw,
  hqRecipientRaw,
  hqSendsRaw,
  hqUsageRaw,
  retryCampaignRaw,
  spacingOwnerToken,
  type HolidayCampaign,
  type HqSendRow,
  type SpacingCustomer,
  type SpacingTenant,
} from "../../../utils/promoSpacingApi";
import { generateCouponCode, generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

const DAY_MS = 86_400_000;

/** A UTC day as the HQ endpoints take it: YYYY-MM-DD. */
const utcDay = (offsetDays = 0): string =>
  new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);

/** A count as the grid shows it (a dash for null). */
const shown = (n: number | null): string => (n === null ? "—" : String(n));

test.describe.configure({ mode: "serial" });

test.describe(
  "Admin — Marketing email activity (what HQ sees)",
  { tag: ["@email"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
    );

    const runId = generateRunId();

    let tenant: SpacingTenant;
    let adminToken = "";
    let ownerToken = "";

    const coupon1 = { id: "", code: generateCouponCode() };
    const coupon2 = { id: "", code: generateCouponCode() };
    const holiday = {
      name: `AUTO HQ log ${runId}`,
      code: `AUTOHL${runId.toUpperCase()}`,
      eventId: "",
      couponId: "",
    };

    let custA: SpacingCustomer;
    let custC: SpacingCustomer;
    let custD: SpacingCustomer;

    // Ids of the sends, as the list names them ("c:<CouponCampaign.id>").
    let send1Row = "";
    let send2Row = "";
    let holidayCampaignId = "";
    let holidayCampaign: HolidayCampaign | undefined;

    /** The throwaway restaurant's rows of the send list, newest first. */
    const tenantSends = async (extra: { source?: string } = {}) => {
      const res = await hqSendsRaw(adminToken, {
        q: tenant.restaurantName,
        limit: 100,
        ...extra,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data.data;
    };

    /** Polls until the list has `count` rows for the restaurant and returns them. */
    const waitForSends = async (count: number): Promise<HqSendRow[]> => {
      let rows: HqSendRow[] = [];
      await expect
        .poll(
          async () => {
            rows = (await tenantSends())?.rows ?? [];
            return rows.length;
          },
          {
            message: `the send list shows ${count} send(s) of the restaurant`,
            timeout: 60_000,
            intervals: [2_000],
          }
        )
        .toBe(count);
      return rows;
    };

    test.beforeAll(async () => {
      test.setTimeout(240_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      tenant = await createSpacingTenant(adminToken, runId);
      ownerToken = tenant.ownerToken;

      coupon1.id = (
        await createCouponPromotion(ownerToken, tenant.restaurantId, {
          name: `AUTO Activity one ${runId}`,
          code: coupon1.code,
          type: "FIXED_AMOUNT",
          value: 3,
        })
      ).id;
      coupon2.id = (
        await createCouponPromotion(ownerToken, tenant.restaurantId, {
          name: `AUTO Activity two ${runId}`,
          code: coupon2.code,
          type: "PERCENTAGE",
          value: 10,
        })
      ).id;

      custA = await addOptedInCustomer(ownerToken, tenant, `ea_${runId}`);
      await addOptedInCustomer(ownerToken, tenant, `eb_${runId}`);
    });

    test.beforeEach(async () => {
      await allure.label("feature", "Admin Marketing Email Activity");
      await allure.label("severity", "critical");
      // Tokens last 15 minutes; the file waits on email more than once.
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      if (tenant) ownerToken = await spacingOwnerToken(tenant);
    });

    test.afterAll(async () => {
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !tenant) return;
      const admin = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      const owner = await spacingOwnerToken(tenant);
      const failures: string[] = [];
      // The HQ offer first: it is a platform-wide row, not the tenant's.
      if (holiday.eventId || holiday.couponId) {
        const res = await deleteHolidayOfferRaw(admin, holiday);
        if (res.event && !res.event.ok && res.event.status !== 404)
          failures.push(`event ${holiday.name} → ${res.event.status}`);
        if (res.coupon && !res.coupon.ok && res.coupon.status !== 404)
          failures.push(`offer ${holiday.code} → ${res.coupon.status}`);
      }
      for (const id of [coupon1.id, coupon2.id]) {
        if (!id) continue;
        const res = await deletePromotionRaw(owner, { id, source: "COUPON" });
        if (!res.ok && res.status !== 404)
          failures.push(`COUPON ${id} → ${res.status}`);
      }
      // A restaurant with orders is archived, not purged: its customers and
      // orders stay as AUTO residue (there is no delete API for either).
      await deleteTestRestaurant(admin, tenant.restaurantId).catch((err) =>
        failures.push(`restaurant ${tenant.restaurantId} → ${String(err)}`)
      );
      expect(failures, "email activity fixture cleanup").toEqual([]);
    });

    test("TC-2142: one owner group send is one row in Email activity → Sends: sent by Restaurant, reached 2, the same numbers as the API; filtering Sent by Holiday offer hides it", async ({
      adminPage,
    }) => {
      test.setTimeout(180_000);
      await allure.description(
        "The throwaway owner sends coupon 1 to All customers (2 customers). Sends, searched by the restaurant's name, lists exactly one row: Sent by 'Restaurant', Reached 2, and every count cell equals the same row of GET /promo-emails/sends. Sent by → Holiday offer shows the empty state; the API with source=HOLIDAY has no row of this restaurant."
      );
      const activity = createAdminEmailActivityPage(adminPage);

      const sent = await groupSendRaw(ownerToken, {
        restaurantId: tenant.restaurantId,
        targetingCategory: "all",
        couponId: coupon1.id,
      });
      expect(sent.status, JSON.stringify(sent.data)).toBe(200);
      expect(sent.data.totalQueued).toBe(2);
      expect(sent.data.campaignId).toBeTruthy();
      send1Row = `c:${sent.data.campaignId}`;

      const apiRow = await allure.step(
        "The API lists one row once the worker has logged both emails",
        async () => {
          let row: HqSendRow | undefined;
          await expect
            .poll(
              async () => {
                row = (await tenantSends())?.rows.find(
                  (r) => r.id === send1Row
                );
                return row?.reached;
              },
              { timeout: 60_000, intervals: [2_000] }
            )
            .toBe(2);
          const page = await tenantSends();
          expect(page?.total).toBe(1);
          expect(row?.source).toBe("OWNER");
          expect(row?.scope).toMatchObject({
            kind: "RESTAURANT",
            id: tenant.restaurantId,
            name: tenant.restaurantName,
            restaurants: 1,
          });
          expect(row?.leftOut).toBe(0);
          return row as HqSendRow;
        }
      );

      await allure.step(
        "The screen shows that one row with the API's numbers",
        async () => {
          await activity.useWideWindow();
          await activity.gotoSends();
          await activity.searchFor(tenant.restaurantName);
          await expect(activity.sendRows()).toHaveCount(1);
          await expect(activity.sendRow(send1Row)).toBeVisible();
          expect(await activity.cellText(send1Row, "source")).toBe(
            "Restaurant"
          );
          expect(await activity.cellText(send1Row, "reached")).toBe("2");
          for (const field of [
            "reached",
            "leftOut",
            "opened",
            "clicked",
            "bounced",
            "complained",
            "unsubscribed",
            "used",
          ] as const) {
            expect(
              await activity.cellText(send1Row, field),
              `the ${field} cell`
            ).toBe(shown(apiRow[field]));
          }
        }
      );

      await allure.step(
        "Sent by → Holiday offer hides the owner's send",
        async () => {
          await activity.filterSentBy("Holiday offer");
          await expect(activity.sendRows()).toHaveCount(0);
          await expect(activity.emptyState()).toBeVisible();
          const holidayOnly = await tenantSends({ source: "HOLIDAY" });
          expect(holidayOnly?.total).toBe(0);
          expect(holidayOnly?.rows).toEqual([]);
        }
      );
    });

    test("TC-2143: a second send with one new customer shows reached 1 and left out 2", async ({
      adminPage,
    }) => {
      test.setTimeout(180_000);
      await allure.description(
        "Customer C orders; coupon 2 to All customers reaches only C (A and B are inside the spacing window). Email activity lists two rows of the restaurant; the new one has Reached 1 and Left out 2, in the API and on screen. The summary cards total the restaurant's two sends: Sends 2, Emails reached 3, Left out 2."
      );
      const activity = createAdminEmailActivityPage(adminPage);
      custC = await addOptedInCustomer(ownerToken, tenant, `ec_${runId}`);

      const sent = await groupSendRaw(ownerToken, {
        restaurantId: tenant.restaurantId,
        targetingCategory: "all",
        couponId: coupon2.id,
      });
      expect(sent.status, JSON.stringify(sent.data)).toBe(200);
      expect(sent.data.totalQueued).toBe(1);
      expect(sent.data.totalSkippedRecent).toBe(2);
      send2Row = `c:${sent.data.campaignId}`;

      await allure.step("The API: the new row, and the totals", async () => {
        await expect
          .poll(
            async () => {
              const row = (await tenantSends())?.rows.find(
                (r) => r.id === send2Row
              );
              return row && { reached: row.reached, leftOut: row.leftOut };
            },
            { timeout: 60_000, intervals: [2_000] }
          )
          .toEqual({ reached: 1, leftOut: 2 });
        const page = await tenantSends();
        expect(page?.total).toBe(2);
        expect(page?.summary).toMatchObject({
          sends: 2,
          reached: 3,
          leftOut: 2,
        });
      });

      await allure.step(
        "The screen shows both rows and the totals",
        async () => {
          await activity.useWideWindow();
          await activity.gotoSends();
          await activity.searchFor(tenant.restaurantName);
          await expect(activity.sendRows()).toHaveCount(2);
          expect(await activity.cellText(send2Row, "reached")).toBe("1");
          expect(await activity.cellText(send2Row, "leftOut")).toBe("2");
          // The first send is still reached 2, left out 0.
          expect(await activity.cellText(send1Row, "reached")).toBe("2");
          expect(await activity.cellText(send1Row, "leftOut")).toBe("0");
          await expect(activity.summaryValue("Emails reached")).toHaveText("3");
          await expect(
            activity.summaryValue("Left out by the spacing rule")
          ).toHaveText("2");
        }
      );
    });

    test("TC-2144: Usage by restaurant lists the restaurant for the month: customers 3, emails 3, emails per customer 1.0", async ({
      adminPage,
    }) => {
      test.setTimeout(120_000);
      await allure.description(
        "Three customers each got one email in the month (A and B from the first send, C from the second). GET /promo-emails/usage for that UTC month has the restaurant's own row (found by its id across pages): customers 3, emails 3, emailsPerCustomer 1, sends 2. The Usage screen, opened on the page that holds it, shows 3, 3 and 1.0 in that row."
      );
      const activity = createAdminEmailActivityPage(adminPage);
      const month = (await waitForSends(2))[0]?.sentAt.slice(0, 7) ?? "";

      await allure.step("The API's row for the restaurant", async () => {
        const result = await findHqUsageRow(
          adminToken,
          tenant.restaurantId,
          month
        );
        expect(result, "the restaurant's usage row").toBeDefined();
        const { row } = result!;
        expect(row.kind).toBe("RESTAURANT");
        expect(row.name).toBe(tenant.restaurantName);
        expect(row.customers).toBe(3);
        expect(row.emails).toBe(3);
        expect(row.emailsPerCustomer).toBe(1);
        expect(row.sends).toBe(2);
        return result!;
      });

      await activity.useWideWindow();
      // The screen's month list is the viewer's last 12 LOCAL months; the
      // API's month is UTC. They agree except around a month boundary, where
      // the screen step is skipped rather than failed.
      const localMonths = [0, 1].map((back) => {
        const d = new Date();
        d.setMonth(d.getMonth() - back, 1);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      });
      if (!localMonths.includes(month)) {
        test.info().annotations.push({
          type: "skipped-step",
          description: `UTC month ${month} is not in the screen's local month list.`,
        });
        return;
      }
      // The page is re-read from the API on every attempt: rows with equal
      // emails per customer can swap places between requests.
      await expect(async () => {
        const again = await findHqUsageRow(
          adminToken,
          tenant.restaurantId,
          month
        );
        expect(again, "the restaurant's usage row").toBeDefined();
        await activity.gotoUsage(month, again?.page ?? 1, 100);
        const row = activity.usageRow(tenant.restaurantId);
        await expect(row).toBeVisible({ timeout: 10_000 });
        await expect(row.locator('[data-field="customers"]')).toHaveText("3");
        await expect(row.locator('[data-field="emails"]')).toHaveText("3");
        await expect(row.locator('[data-field="perCustomer"]')).toHaveText(
          "1.0"
        );
      }).toPass({ timeout: 60_000 });
    });

    test("TC-2145: Customer lookup shows exactly one customer's emails, finds the same rows for an address typed in capitals, and says so when there are none; email=notanemail is a 400", async ({
      adminPage,
    }) => {
      test.setTimeout(120_000);
      await allure.description(
        "Customer A got one promotional email (the first send); customer C got one (the second). GET /promo-emails/recipient for A's address has one row (this restaurant, source OWNER), none of C's; the same address in capitals returns the same row id. On screen: 'Look up' shows '1 promotional email' with the restaurant and 'Restaurant' in it, the capitalised address the same; an address nobody emailed shows the empty state; email=notanemail answers 400 with a message."
      );
      const activity = createAdminEmailActivityPage(adminPage);

      const forA = await allure.step("The API, for A", async () => {
        const res = await hqRecipientRaw(adminToken, { email: custA.email });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const rows = res.data.data?.rows ?? [];
        expect(rows).toHaveLength(1);
        expect(rows[0]?.restaurantName).toBe(tenant.restaurantName);
        expect(rows[0]?.source).toBe("OWNER");
        expect(res.data.data?.truncated).toBe(false);

        const forC = await hqRecipientRaw(adminToken, { email: custC.email });
        expect(forC.data.data?.rows).toHaveLength(1);
        expect(forC.data.data?.rows[0]?.id).not.toBe(rows[0]?.id);
        return rows;
      });

      await allure.step(
        "The API: capitals find the same row; a made-up address finds none",
        async () => {
          const upper = await hqRecipientRaw(adminToken, {
            email: custA.email.toUpperCase(),
          });
          expect(upper.status, JSON.stringify(upper.data)).toBe(200);
          expect(upper.data.data?.rows.map((r) => r.id)).toEqual(
            forA.map((r) => r.id)
          );
          const unknown = await hqRecipientRaw(adminToken, {
            email: `nobody_${runId}@example.com`,
          });
          expect(unknown.status).toBe(200);
          expect(unknown.data.data?.rows).toEqual([]);
        }
      );

      await allure.step("The API: not an address → 400", async () => {
        const bad = await hqRecipientRaw(adminToken, { email: "notanemail" });
        expect(bad.status).toBe(400);
        expect(bad.data.success).toBe(false);
        expect(bad.data.error, "a translated message").toBeTruthy();
        const missing = await hqRecipientRaw(adminToken, {});
        expect(missing.status).toBe(400);
      });

      await allure.step("The screen, for A", async () => {
        await activity.gotoLookup();
        await activity.lookUp(custA.email);
        await expect(adminPage.getByText("1 promotional email")).toBeVisible();
        await expect(activity.lookupRows()).toHaveCount(1);
        await expect(activity.lookupRows().first()).toContainText(
          tenant.restaurantName
        );
        await expect(activity.lookupRows().first()).toContainText("Restaurant");
      });

      await allure.step(
        "The screen: capitals find the same email",
        async () => {
          // The previous lookup left the same text on screen: wait for the
          // request that carries the capitalised address first.
          const upper = custA.email.toUpperCase();
          const answered = adminPage.waitForResponse(
            (r) =>
              r.url().includes("/promo-emails/recipient") &&
              decodeURIComponent(r.url()).includes(`email=${upper}`)
          );
          await activity.lookUp(upper);
          expect((await answered).status()).toBe(200);
          await expect(
            adminPage.getByText("1 promotional email")
          ).toBeVisible();
          await expect(activity.lookupRows()).toHaveCount(1);
          await expect(activity.lookupRows().first()).toContainText(
            tenant.restaurantName
          );
        }
      );

      await allure.step("The screen: an unknown address", async () => {
        await activity.lookUp(`nobody_${runId}@example.com`);
        await expect(activity.lookupEmpty()).toBeVisible();
        await expect(activity.lookupRows()).toHaveCount(0);
      });
    });

    test("TC-2146: a range with `to` before `from`, or longer than a year, is refused with 400 and a message", async () => {
      await allure.description(
        "GET /promo-emails/sends with to before from, and with a 400-day range (both inclusive UTC days), answers 400 { success: false, error } with a translated message and no data. A malformed day is refused the same way."
      );
      const refused = async (
        what: string,
        query: { from?: string; to?: string }
      ) => {
        const res = await hqSendsRaw(adminToken, {
          restaurantId: tenant.restaurantId,
          ...query,
        });
        expect(res.status, `${what}: ${JSON.stringify(res.data)}`).toBe(400);
        expect(res.data.success).toBe(false);
        expect(res.data.error, `${what}: a message`).toEqual(
          expect.stringMatching(/\S/)
        );
        expect(res.data.data).toBeUndefined();
      };

      await refused("to before from", { from: utcDay(0), to: utcDay(-5) });
      await refused("400 days", { from: utcDay(-399), to: utcDay(0) });
      await refused("not a day", { from: "2026-13-45", to: utcDay(0) });
    });

    test("TC-2147: the three HQ endpoints answer 403 to the restaurant's own owner", async () => {
      await allure.description(
        "With the throwaway restaurant owner's token, GET /promo-emails/sends, /usage and /recipient (a valid address) answer 403 and carry no data: promotional email across restaurants is HQ only."
      );
      const sends = await hqSendsRaw(ownerToken, {
        restaurantId: tenant.restaurantId,
      });
      const usage = await hqUsageRaw(ownerToken, {});
      const recipient = await hqRecipientRaw(ownerToken, {
        email: custA.email,
      });
      for (const [name, res] of [
        ["sends", sends],
        ["usage", usage],
        ["recipient", recipient],
      ] as const) {
        expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(403);
        expect(res.data.data, `${name}: no data`).toBeUndefined();
      }
    });

    test("TC-2148: a holiday send's log filters by status and by email, with the total the screen pages by", async ({
      adminPage,
    }) => {
      test.setTimeout(240_000);
      await allure.description(
        "Customer D orders; HQ sends a holiday offer now, offered only at this restaurant. D is the only customer outside the spacing window. GET /campaigns/:id/logs?status=SENT returns only sent rows (D's) and pagination.total equals the rows and the campaign's emails sent; an email fragment of D finds D (any case) and a fragment of A finds nothing among the sent; status=FAILED has none. On screen, the offer's View Logs filtered to Sent lists D's row (not 0 rows)."
      );
      const activity = createAdminEmailActivityPage(adminPage);
      custD = await addOptedInCustomer(ownerToken, tenant, `ed_${runId}`);
      const templateId = await anyMarketingTemplateId(adminToken);

      await allure.step("HQ sends the holiday offer now", async () => {
        const res = await createHolidayOfferRaw(adminToken, {
          name: holiday.name,
          code: holiday.code,
          restaurantIds: [tenant.restaurantId],
          templateId,
          sendNow: true,
        });
        holiday.eventId = res.data.event?.id ?? "";
        holiday.couponId = res.data.event?.couponId ?? "";
        expect(res.status, JSON.stringify(res.data)).toBe(201);
        expect(res.data.campaignError).toBeFalsy();
        holidayCampaignId = res.data.campaign?.id ?? "";
        expect(holidayCampaignId, "the send-now campaign").toBeTruthy();
        await expect
          .poll(
            async () => {
              holidayCampaign = (
                await holidayCampaignRaw(adminToken, holidayCampaignId)
              ).data.campaign;
              return holidayCampaign?.status;
            },
            {
              message: "the holiday campaign finishes",
              timeout: 60_000,
              intervals: [2_000],
            }
          )
          .toBe("COMPLETED");
        expect(holidayCampaign?.totalEmailsSent).toBe(1);
        expect(holidayCampaign?.totalEmailsFailed).toBe(0);
      });

      const fragmentD = custD.email.split("@")[0] ?? "";
      const fragmentA = custA.email.split("@")[0] ?? "";

      await allure.step("The API: status and email filters", async () => {
        const sentOnly = await campaignLogsRaw(adminToken, holidayCampaignId, {
          status: "SENT",
        });
        expect(sentOnly.status, JSON.stringify(sentOnly.data)).toBe(200);
        const logs = sentOnly.data.logs ?? [];
        expect(logs.length).toBeGreaterThan(0);
        expect(logs.every((l) => l.emailStatus === "SENT")).toBe(true);
        expect(logs.map((l) => l.customerEmail)).toEqual([custD.email]);
        expect(sentOnly.data.pagination).toMatchObject({
          page: 1,
          total: logs.length,
        });
        expect(sentOnly.data.pagination?.total).toBe(
          holidayCampaign?.totalEmailsSent
        );

        const byEmail = await campaignLogsRaw(adminToken, holidayCampaignId, {
          email: fragmentD.toUpperCase(),
        });
        expect(byEmail.data.logs?.map((l) => l.customerEmail)).toEqual([
          custD.email,
        ]);
        expect(byEmail.data.pagination?.total).toBe(1);

        const heldBack = await campaignLogsRaw(adminToken, holidayCampaignId, {
          email: fragmentA,
          status: "SENT",
        });
        expect(heldBack.data.logs).toEqual([]);
        expect(heldBack.data.pagination?.total).toBe(0);

        const failed = await campaignLogsRaw(adminToken, holidayCampaignId, {
          status: "FAILED",
        });
        expect(failed.data.logs).toEqual([]);
        expect(failed.data.pagination?.total).toBe(0);
      });

      await allure.step("The screen: View Logs, filtered to Sent", async () => {
        await activity.openCampaignList(holiday.name);
        await activity.openLogs(holiday.name);
        await activity.filterLogsByStatus("Sent");
        await expect(activity.logRows()).not.toHaveCount(0);
        await expect(adminPage.getByText(custD.email)).toBeVisible();
      });
    });

    test("TC-2149: retrying the completed holiday send is a 400 with a message (not a 404), and the retry dialog shows that message", async ({
      adminPage,
    }) => {
      test.setTimeout(120_000);
      await allure.description(
        "POST /campaigns/:id/retry on the COMPLETED send answers 400 { success: false, message } with a message that is not the 'not found' one. On screen the list is relabelled FAILED in the browser only (Retry is offered for FAILED or SCHEDULED campaigns), the real retry request is sent, and the dialog shows the server's message. Nothing is restarted: the campaign stays COMPLETED."
      );
      const activity = createAdminEmailActivityPage(adminPage);

      const refused = await retryCampaignRaw(adminToken, holidayCampaignId);
      expect(refused.status, JSON.stringify(refused.data)).toBe(400);
      expect(refused.data.success).toBe(false);
      const message = refused.data.message ?? "";
      expect(message).toMatch(/\S/);
      const unknown = await retryCampaignRaw(
        adminToken,
        "00000000-0000-4000-8000-000000000000"
      );
      expect(unknown.data.message, "the not-found message differs").not.toBe(
        message
      );

      await adminPage.route(
        (url) =>
          url.pathname === "/api/marketing/campaigns" &&
          url.searchParams.has("limit"),
        async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          body.campaigns = (body.campaigns ?? []).map((c: { id: string }) =>
            c.id === holidayCampaignId ? { ...c, status: "FAILED" } : c
          );
          await route.fulfill({ response, json: body });
        }
      );

      await activity.openCampaignList(holiday.name);
      await activity.retryButtonOfRow(holiday.name).click();
      await expect(activity.retryDialog()).toBeVisible();
      await activity.confirmRetry();
      await expect(activity.retryDialog()).toContainText(message);

      const after = await holidayCampaignRaw(adminToken, holidayCampaignId);
      expect(after.data.campaign?.status).toBe("COMPLETED");
    });
  }
);
