import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createAdminMarketingPage } from "../../../pages/dashboard/admin/AdminMarketingPage";
import {
  apiLogin,
  createMarketingEventApi,
  createOrgCouponApi,
  deleteMarketingEventApi,
  deleteOrgCouponApi,
  getMarketingEventsApi,
  deleteTestRestaurant,
  renewEventCouponRaw,
} from "../../../utils/apiHelper";
import { listEmailIds } from "../../../utils/emailHelper";
import {
  addOptedInCustomer,
  anyMarketingTemplateId,
  createHolidayOfferRaw,
  createSpacingTenant,
  customerEmailHistoryRaw,
  deleteHolidayOfferRaw,
  holidayCampaignRaw,
  type HolidayCampaign,
  type SpacingTenant,
} from "../../../utils/promoSpacingApi";
import { generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const MAILPIT_BASE_URL = process.env.MAILPIT_BASE_URL ?? "";

/**
 * Admin — Campaign Scheduler events (the pre-existing event/campaign service).
 *
 * Regression suite for the 2026-07-19 campaign-lifecycle fixes (RestauNax
 * #506): derived event status + Upcoming/Past/All filter, seed dedup (no
 * duplicate holiday rows), and renew idempotency (the original bug: a second
 * Renew failed with "coupon already exists").
 *
 * TC-2140 covers the customer email spacing rule on this path (RestauNax
 * #1210): two holiday offers due the same day. It sends real email, so both
 * offers are offered ONLY at a per-run throwaway restaurant with its own two
 * customers; no other restaurant's customers can be reached or held.
 */
test.describe("Admin — Marketing campaign events", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env"
  );

  test.beforeEach(async () => {
    await allure.label("feature", "Admin Marketing Campaigns");
    await allure.label("severity", "normal");
  });

  test("TC-198: events list defaults to Upcoming and Past shows only finished events", async ({
    adminPage,
  }) => {
    await allure.description(
      "The Events sub-tab opens on the Upcoming filter; switching to Past never shows Upcoming-status rows (expired events no longer pollute the default view)."
    );
    const marketing = createAdminMarketingPage(adminPage);

    await allure.step("Open Campaign Scheduler → Events", async () => {
      await marketing.gotoCampaignScheduler();
      await marketing.openEventsSubTab();
    });

    await allure.step("Default filter is Upcoming", async () => {
      await marketing.assertDefaultFilterIsUpcoming();
    });

    await allure.step("Past filter shows no Upcoming rows", async () => {
      await marketing.selectEventFilter("Past");
      await expect(marketing.statusChips("Upcoming")).toHaveCount(0);
    });
  });

  test("TC-199: recurring holiday events are never duplicated across years", async () => {
    await allure.description(
      "Seed dedup regression: after renewals + container-restart seeds, each recurring holiday exists exactly once (the original bug re-created current-year duplicates pointing at expired coupons)."
    );
    const { accessToken } = await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD);
    const events = await getMarketingEventsApi(accessToken, "all");

    const recurringNames = events
      .filter((e) => e.isRecurring)
      .map((e) => e.name.trim().toLowerCase());
    const duplicates = recurringNames.filter(
      (name, i) => recurringNames.indexOf(name) !== i
    );
    expect(
      duplicates,
      `Duplicated recurring events: ${[...new Set(duplicates)].join(", ")}`
    ).toHaveLength(0);
  });

  test("TC-211: the org coupon form supports Free Delivery with no discount value", async ({
    adminPage,
  }) => {
    await allure.description(
      "The admin Create Organization Coupon form offers the Free Delivery type; selecting it hides the Discount Value field (the fee waiver is computed at checkout) and repurposes Maximum Discount as the fee cap. Form is cancelled — nothing is created."
    );
    await adminPage.goto("/admin?tab=marketing&section=coupons", {
      waitUntil: "domcontentloaded",
    });

    await allure.step("Open the Create Coupon form", async () => {
      await adminPage
        .getByRole("button", { name: "Create Coupon", exact: true })
        .first()
        .click();
      await expect(
        adminPage.getByText("Create Organization Coupon")
      ).toBeVisible();
    });

    await allure.step(
      "Free Delivery hides the value field, keeps the fee cap",
      async () => {
        await adminPage.locator("#mui-component-select-type").click();
        await adminPage
          .getByRole("option", { name: "Free Delivery", exact: true })
          .click();
        await expect(adminPage.getByText("Discount Value")).toBeHidden();
        // The generic max-discount field is relabeled as the fee cap
        await expect(
          adminPage.getByText("Covers Delivery Fee Up To")
        ).toBeVisible();
      }
    );

    await allure.step("Cancel without creating", async () => {
      await adminPage
        .getByRole("button", { name: "Cancel", exact: true })
        .click();
      await expect(
        adminPage.getByText("Create Organization Coupon")
      ).toBeHidden();
    });
  });

  test("TC-200: renewing an event coupon is idempotent (second renew succeeds as reuse)", async () => {
    await allure.description(
      "Create an org coupon + recurring event via API, renew twice. Both calls must succeed — the second reuses/repairs the existing next-year coupon instead of failing with 'coupon already exists' (the original bug)."
    );
    const { accessToken } = await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD);

    // AUTO* prefix → swept by globalTeardown if cleanup below is interrupted.
    // Trailing 2 digits are required: renew derives next year's code by
    // replacing them (…26 → …27).
    const suffix = Date.now().toString().slice(-5);
    const code = `AUTORNW${suffix}26`;
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear(), 11, 31);

    let couponId = "";
    let eventId = "";
    let renewedCouponId = "";
    try {
      await allure.step("Create org coupon + recurring event", async () => {
        const coupon = await createOrgCouponApi(accessToken, {
          code,
          type: "PERCENTAGE",
          value: 10,
          description: "Automation renew-idempotency fixture",
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          autoEnrollRestaurants: false,
        });
        couponId = coupon.id;
        const event = await createMarketingEventApi(accessToken, {
          name: `AUTO Renew Fixture ${suffix}`,
          eventDate: end.toISOString(),
          couponId: coupon.id,
          isRecurring: true,
        });
        eventId = event.id;
      });

      await allure.step("First renew succeeds", async () => {
        const first = await renewEventCouponRaw(accessToken, eventId);
        expect(first.ok, JSON.stringify(first.data)).toBe(true);
        expect(first.data.success).toBe(true);
        renewedCouponId = first.data.coupon?.id ?? "";
      });

      await allure.step(
        "Second renew ALSO succeeds (reuse, not 'already exists')",
        async () => {
          const second = await renewEventCouponRaw(accessToken, eventId);
          expect(second.ok, JSON.stringify(second.data)).toBe(true);
          expect(second.data.success).toBe(true);
        }
      );
    } finally {
      if (eventId) {
        await deleteMarketingEventApi(accessToken, eventId).catch(() => {});
      }
      if (renewedCouponId && renewedCouponId !== couponId) {
        await deleteOrgCouponApi(accessToken, renewedCouponId).catch(() => {});
      }
      if (couponId) {
        await deleteOrgCouponApi(accessToken, couponId).catch(() => {});
      }
    }
  });

  test(
    "TC-2140: two holiday offers due the same day: one reaches the customers, the other completes as all_recently_contacted",
    { tag: ["@email"] },
    async () => {
      test.setTimeout(240_000);
      await allure.description(
        "A throwaway restaurant with two opted-in customers. HQ creates two send-now holiday events whose coupons are offered only at that restaurant. The first campaign completes with 2 emails sent and no resultReason; the second completes with resultReason all_recently_contacted and 0 emails (skipped, never failed). The owner's Emails to your customers lists one holiday email reaching 2. With Mailpit: each customer holds exactly one email, from the first offer."
      );
      const startedAt = new Date();
      const runId = generateRunId();
      const { accessToken } = await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD);
      const first = {
        name: `AUTO Holiday first ${runId}`,
        code: `AUTOH1${runId.toUpperCase()}`,
        eventId: "",
        couponId: "",
      };
      const second = {
        name: `AUTO Holiday second ${runId}`,
        code: `AUTOH2${runId.toUpperCase()}`,
        eventId: "",
        couponId: "",
      };
      let tenant: SpacingTenant | undefined;

      /** Creates the event, sends it now and waits for its campaign to finish. */
      const sendNow = async (offer: typeof first): Promise<HolidayCampaign> => {
        const res = await createHolidayOfferRaw(accessToken, {
          name: offer.name,
          code: offer.code,
          restaurantIds: [tenant?.restaurantId ?? ""],
          templateId,
          sendNow: true,
        });
        offer.eventId = res.data.event?.id ?? "";
        offer.couponId = res.data.event?.couponId ?? "";
        expect(res.status, JSON.stringify(res.data)).toBe(201);
        expect(res.data.campaignError).toBeFalsy();
        const campaignId = res.data.campaign?.id ?? "";
        expect(campaignId, "the send-now campaign").toBeTruthy();
        let campaign: HolidayCampaign | undefined;
        await expect
          .poll(
            async () => {
              campaign = (await holidayCampaignRaw(accessToken, campaignId))
                .data.campaign;
              return campaign?.status;
            },
            {
              message: `${offer.name} finishes`,
              timeout: 60_000,
              intervals: [2_000],
            }
          )
          .toBe("COMPLETED");
        return campaign as HolidayCampaign;
      };

      let templateId = "";
      try {
        tenant = await createSpacingTenant(accessToken, runId);
        const customers = [
          await addOptedInCustomer(tenant.ownerToken, tenant, `ha_${runId}`),
          await addOptedInCustomer(tenant.ownerToken, tenant, `hb_${runId}`),
        ];
        templateId = await anyMarketingTemplateId(accessToken);

        const reached = await allure.step(
          "The first offer reaches both customers",
          async () => {
            const campaign = await sendNow(first);
            expect(campaign.resultReason ?? null).toBeNull();
            expect(campaign.totalCustomers).toBe(2);
            expect(campaign.totalEmailsSent).toBe(2);
            expect(campaign.totalEmailsFailed).toBe(0);
            return campaign;
          }
        );

        await allure.step(
          "The second completes as all_recently_contacted",
          async () => {
            const campaign = await sendNow(second);
            expect(campaign.resultReason).toBe("all_recently_contacted");
            expect(campaign.totalEmailsSent).toBe(0);
            // Held back is skipped, never failed.
            expect(campaign.totalEmailsFailed).toBe(0);
          }
        );

        await allure.step(
          "The owner's list shows one holiday email, reaching 2",
          async () => {
            await expect
              .poll(
                async () =>
                  (
                    await customerEmailHistoryRaw(
                      tenant?.ownerToken ?? "",
                      { restaurantId: tenant?.restaurantId ?? "" },
                      { limit: 50 }
                    )
                  ).data.data?.rows.map((r) => ({
                    id: r.id,
                    reached: r.reached,
                    sentBy: r.sentByLabel,
                  })),
                { timeout: 60_000, intervals: [2_000] }
              )
              .toEqual([
                {
                  id: `h:${reached.id}`,
                  reached: 2,
                  sentBy: "RestauNax, for you",
                },
              ]);
          }
        );

        if (MAILPIT_BASE_URL) {
          await allure.step(
            "Each customer holds exactly one holiday email, from the first offer",
            async () => {
              const count = (email: string, name: string) =>
                listEmailIds(email, {
                  notBefore: startedAt,
                  subjectPattern: new RegExp(name),
                }).then((ids) => ids.length);
              await expect
                .poll(
                  async () =>
                    Promise.all(
                      customers.flatMap((c) => [
                        count(c.email, first.name),
                        count(c.email, second.name),
                      ])
                    ),
                  { timeout: 60_000, intervals: [3_000] }
                )
                .toEqual([1, 0, 1, 0]);
            }
          );
        } else {
          // CI must prove the inbox; only a local run may skip that step.
          expect(
            process.env.CI,
            "MAILPIT_BASE_URL must be set in CI — TC-2140 reads the inbox"
          ).toBeFalsy();
          test.info().annotations.push({
            type: "skipped-step",
            description: "MAILPIT_BASE_URL not set — inbox step skipped.",
          });
        }
      } finally {
        // Platform-wide rows first, then the tenant. Never fail the test on
        // cleanup, but say what was left: org coupons have no teardown sweep.
        const left: string[] = [];
        for (const offer of [first, second]) {
          if (!offer.eventId && !offer.couponId) continue;
          const res = await deleteHolidayOfferRaw(accessToken, offer).catch(
            () => undefined
          );
          if (!res || (res.event && !res.event.ok && res.event.status !== 404))
            left.push(`event ${offer.name}`);
          if (
            !res ||
            (res.coupon && !res.coupon.ok && res.coupon.status !== 404)
          )
            left.push(`org coupon ${offer.code}`);
        }
        if (tenant) {
          await deleteTestRestaurant(accessToken, tenant.restaurantId).catch(
            () => left.push(`restaurant ${tenant?.restaurantId}`)
          );
        }
        if (left.length > 0) {
          console.warn(`[TC-2140] cleanup left behind: ${left.join(", ")}`);
        }
      }
    }
  );
});
