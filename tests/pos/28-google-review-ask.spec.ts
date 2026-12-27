/**
 * 28-google-review-ask.spec.ts — the "Leave a Google review" button and the
 * "How was your order?" email (TC-2444..TC-2453).
 *
 * RestauNax feat/google-review-requests (docs/features/GOOGLE_REVIEW_REQUESTS.md):
 * the one switch is a linked Google profile (Restaurant.googleBusinessPlaceId).
 * With one, customer emails and every receipt page carry a button to Google's
 * write-a-review page; never on a cancelled or refunded order. Online orders
 * also get ONE follow-up email 2 hours after they were due, sent 10:00-21:00
 * restaurant time, at most once per customer per restaurant every 90 days,
 * with its own unsubscribe.
 *
 *   TC-2444 receipt API + /r/ page: no Google profile → no button; linked →
 *           `review` carries Google's write-a-review URL and the page links it.
 *   TC-2445 a refunded order: no button on the API or the /r/ page.
 *   TC-2446 the emailed receipt (owner "Send receipt") carries the button.
 *   TC-2447 template-wind /receipt/<token> shows the button with that URL.
 *   TC-2448 template-lima <ordering host>/<slug>/receipt/<token>: the same.
 *   TC-2449 an online order's confirmation email carries the button.
 *   TC-2450 the follow-up: due 2 h ago → one "How was your order from …?" email
 *           with the button, the "Something not right?" line, an unsubscribe
 *           link and one-click List-Unsubscribe headers; a second run sends
 *           nothing more.
 *   TC-2451 who is skipped: a POS cash order (SOURCE), a refunded online order
 *           (ORDER_WENT_WRONG), the same customer again (ASKED_RECENTLY).
 *   TC-2452 unsubscribe from the email's link on the dashboard page; the next
 *           order is skipped (OPTED_OUT); the API never shows the email.
 *   TC-2453 a bad unsubscribe link: the API answers 400, the page says so.
 *
 * A throwaway restaurant per run. The Google profile is linked the way
 * RestauNax staff can (HQ setup field `googleBusinessPlaceId`, admin sign-in):
 * a made-up place id, since nothing here calls Google. Orders: one cash order
 * at a register (receipt pages) and paid online orders with a Stripe test card
 * (placePaidOnlineOrder). Receipt tokens come from the backend's test support.
 *
 * The follow-up sweep runs every 15 minutes on QA for every restaurant, so
 * TC-2450..2452 run it for THIS restaurant through test support
 * (`job-review-requests`, gated by RELEASED_ON_QA.reviewRequestJob) after
 * backdating the order (`order-created-ago`) and moving the restaurant to a
 * time zone where it is daytime now (`restaurant-timezone`).
 *
 * Needs ADMIN_EMAIL/ADMIN_PASSWORD; the email cases need MAILPIT_BASE_URL.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import {
  FRONTEND_URL,
  TEMPLATE_WIND_URL,
  generateRunId,
  generateSeedPhone,
} from "../../utils/testData";
import {
  ageOrder,
  e2eSupportPresent,
  markOrderRefunded,
  probeReviewRequestJob,
  readReviewRequest,
  receiptTokensOf,
  runReviewRequests,
  setRestaurantTimeZone,
} from "../../utils/e2eSupport";
import { probeGoogleReviewAsk, requireRelease } from "../../utils/releaseGate";
import {
  emailHeader,
  getEmailHeaders,
  waitForEmail,
  type MailpitMessage,
} from "../../utils/emailHelper";
import { placePaidOnlineOrder } from "../../utils/comboFoodSurfaces";
import {
  apiLogin,
  apiRequestRaw,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  createTabletDevice,
  createTabletOrderRaw,
  deactivateTabletDevice,
  deleteTestRestaurant,
  ensureBusinessHours,
  ensureOrderingSlug,
  ensureTaxRate,
  openRegisterSessionPos,
  sendReceiptOwnerRaw,
  setOwnerPosPin,
  setRestaurantPublishedApi,
  settleTabCashRaw,
  stripeConfigRaw,
  stripeTestOnboardingRaw,
  tabletLogin,
  tabletStaffSignIn,
  updateDeviceModeOwnerRaw,
  updateRestaurantSettingsApi,
  BACKEND_URL,
} from "../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const EMAIL_DOMAIN = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
const LIMA_URL = (
  process.env.LIMA_ORDERING_URL ?? "https://order.qa.restaunax.com"
).replace(/\/+$/, "");
const DASHBOARD_URL = FRONTEND_URL.replace(/\/+$/, "");

const PRICE = 11.73;
const PIN = "8462";
const BUTTON = "Leave a Google review";
const INVALID_LINK = "This unsubscribe link is not valid.";

/** Handlebars escapes `=` and `'`; Mailpit keeps `&amp;`. */
const decode = (html: string): string =>
  html
    .replace(/&#x3D;/g, "=")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");

const reviewUrlOf = (placeId: string) =>
  `https://search.google.com/local/writereview?placeid=${placeId}`;

/** An IANA zone where the local hour is 11..19 right now (inside 10-21). */
const daytimeZone = (now = new Date()): string => {
  const zones = [
    "Pacific/Honolulu",
    "America/Los_Angeles",
    "America/Chicago",
    "America/New_York",
    "America/Sao_Paulo",
    "Atlantic/Azores",
    "Europe/London",
    "Europe/Berlin",
    "Europe/Moscow",
    "Asia/Dubai",
    "Asia/Kolkata",
    "Asia/Bangkok",
    "Asia/Shanghai",
    "Asia/Tokyo",
    "Australia/Sydney",
    "Pacific/Auckland",
  ];
  const hourIn = (timeZone: string) =>
    Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "numeric",
        hourCycle: "h23",
      }).format(now)
    ) % 24;
  const zone = zones.find((z) => hourIn(z) >= 11 && hourIn(z) <= 19);
  if (!zone) throw new Error("no daytime zone in the list (impossible)");
  return zone;
};

test.describe.configure({ mode: "serial" });

test.describe(
  "Google review asks in customer emails and receipts",
  { tag: ["@google-review-ask", "@email"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
    );

    const runId = generateRunId();
    const placeId = `ChIJauto${runId.replace(/[^A-Za-z0-9]/g, "")}`;
    const reviewUrl = reviewUrlOf(placeId);
    const haveMail = !!process.env.MAILPIT_BASE_URL;

    let adminToken = "";
    let ownerToken = "";
    let rid = "";
    let restaurantName = "";
    let registerId = "";
    let register = "";
    let staffSession = "";
    let pk = "";
    let itemId = "";
    let present = false;
    let jobPresent = false;
    let support = false;
    let mailSeq = 0;
    const mail = (tag: string) =>
      `auto-gra-${tag}-${runId}-${++mailSeq}@${EMAIL_DOMAIN}`;

    // The follow-up's customer, reused across orders (90-day rule, opt-out).
    const regular = `auto-gra-regular-${runId}@${EMAIL_DOMAIN}`;
    const regularPhone = generateSeedPhone();
    let mainOrder = "";
    let againOrder = "";
    let afterOptOutOrder = "";
    let refundedOnline = "";
    let unsubscribeUrl = "";

    const gate = () => requireRelease("googleReviewAsk", present);
    const needJob = () => {
      requireRelease("reviewRequestJob", jobPresent);
      test.skip(!haveMail, "needs MAILPIT_BASE_URL to read the email");
    };

    const linkGoogle = async (value: string | null) => {
      const r = await apiRequestRaw(
        "POST",
        `/restaurant/restaurantId/${rid}`,
        { payload: { googleBusinessPlaceId: value } },
        adminToken
      );
      expect(r.status, JSON.stringify(r.data)).toBe(200);
    };

    /** A cash walk-in at the register, paid. */
    const cashOrder = async (): Promise<string> => {
      const open = await createTabletOrderRaw(register, staffSession, {
        restaurantId: rid,
        orderType: "PICKUP",
        openCheck: true,
        tableName: `G${runId}${++mailSeq}`,
        guestCount: 1,
        subtotal: PRICE,
        tax: 0,
        tip: 0,
        processingFee: 0,
        total: PRICE,
        customerPhone: "",
        orderItems: [
          {
            menuItemId: itemId,
            menuItemName: "Review Burger",
            quantity: 1,
            price: PRICE,
          },
        ],
      });
      expect(open.status, JSON.stringify(open.data)).toBe(201);
      const id = open.data.id!;
      const paid = await settleTabCashRaw(register, staffSession, id, {
        amount: PRICE,
        cashTendered: 20,
        idempotencyKey: `gra-${runId}-${id}`,
      });
      expect(paid.status, JSON.stringify(paid.data)).toBe(200);
      return id;
    };

    /** A receipt token for the order (sends one receipt email to mint it). */
    const tokenOf = async (orderId: string): Promise<string> => {
      requireRelease("e2eSupport", support);
      const sent = await sendReceiptOwnerRaw(ownerToken, orderId, {
        channel: "email",
        to: mail("mint"),
      });
      expect(sent.status, JSON.stringify(sent.data)).toBe(200);
      const [token] = await receiptTokensOf(orderId);
      expect(token, "a receipt link was minted").toBeTruthy();
      return token!;
    };

    const receiptJson = async (token: string) => {
      const res = await fetch(`${BACKEND_URL}/api/public/receipts/${token}`);
      expect(res.status).toBe(200);
      return ((await res.json()) as { data: Record<string, unknown> }).data;
    };
    const receiptPage = async (token: string) => {
      const res = await fetch(`${BACKEND_URL}/r/${token}`);
      expect(res.status).toBe(200);
      return decode(await res.text());
    };

    const onlineOrder = (email: string, phone: string) =>
      placePaidOnlineOrder(pk, rid, {
        orderType: "PICKUP",
        orderSource: "WEB",
        subtotal: 12,
        tax: 0.84,
        tip: 0,
        deliveryFee: 0,
        total: 12.84,
        customerEmail: email,
        customerPhone: phone,
        firstName: "Rae",
        lastName: `Review${runId}`,
        orderItems: [
          {
            menuItemId: itemId,
            menuItemName: "Review Burger",
            quantity: 1,
            price: 12,
          },
        ],
      });

    const followUpTo = (to: string, notBefore: number) =>
      waitForEmail(to, {
        subjectPattern: /^How was your order from /,
        timeoutMs: 45_000,
        notBefore,
      });

    test.beforeAll(async () => {
      test.setTimeout(300_000);
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      present = await probeGoogleReviewAsk(BACKEND_URL);
      support = await e2eSupportPresent();
      jobPresent = support && (await probeReviewRequestJob());
      if (!present) return;

      const tenant = await createSecondOwner(adminToken, runId, {
        alwaysFresh: true,
      });
      if (!tenant.restaurantId) throw new Error("[review-ask] no tenant");
      rid = tenant.restaurantId;
      ownerToken = tenant.accessToken;
      await updateRestaurantSettingsApi(ownerToken, rid, {
        tableServiceEnabled: true,
        acceptingOrders: true,
      });
      await ensureTaxRate(ownerToken, rid, 7);
      await setRestaurantPublishedApi(adminToken, rid, true);
      await ensureBusinessHours(ownerToken, rid);
      const got = await apiRequestRaw<{ restaurant?: { name?: string } }>(
        "GET",
        `/restaurant/restaurantId/${rid}`,
        undefined,
        ownerToken
      );
      expect(got.status, JSON.stringify(got.data)).toBe(200);
      restaurantName = String(got.data.restaurant?.name ?? "");
      expect(restaurantName, "the restaurant has a name").not.toBe("");

      const group = await createMenuGroupNamed(ownerToken, `Review ${runId}`, {
        restaurantId: rid,
      });
      itemId = (
        await createMenuItemFull(ownerToken, group.id, "Review Burger", PRICE)
      ).id;

      const reg = await createTabletDevice(adminToken, rid, `gra-reg-${runId}`);
      registerId = reg.id;
      expect(
        (await updateDeviceModeOwnerRaw(adminToken, rid, reg.id, "REGISTER")).ok
      ).toBe(true);
      register = await tabletLogin(reg.name, reg.code);
      const member = await setOwnerPosPin(ownerToken, rid, PIN);
      staffSession = await tabletStaffSignIn(register, member, PIN);
      await openRegisterSessionPos(register, staffSession, 100);
    });

    test.afterAll(async () => {
      if (!adminToken) return;
      if (registerId)
        await deactivateTabletDevice(adminToken, rid, registerId).catch(
          () => {}
        );
      if (rid) await deleteTestRestaurant(adminToken, rid).catch(() => {});
    });

    test.beforeEach(async () => {
      await allure.label("feature", "Google review requests");
      await allure.label("severity", "normal");
    });

    // ── The button on receipts ────────────────────────────────────────────

    let cashToken = "";

    test("TC-2444: no Google profile, no button; once linked, the receipt API and the /r/ page link Google's write-a-review page", async () => {
      gate();
      await linkGoogle(null);
      const id = await cashOrder();
      cashToken = await tokenOf(id);

      const before = await receiptJson(cashToken);
      expect(before.review ?? null).toBeNull();
      expect(await receiptPage(cashToken)).not.toContain(BUTTON);

      await linkGoogle(placeId);
      const after = await receiptJson(cashToken);
      expect(after.review).toEqual({
        url: reviewUrl,
        heading: "Enjoyed your order?",
        body: expect.stringContaining(restaurantName),
        button: BUTTON,
      });
      const html = await receiptPage(cashToken);
      expect(html).toContain(BUTTON);
      expect(html).toContain(`href="${reviewUrl}"`);
    });

    test("TC-2445: a refunded order shows no button on the receipt API or the /r/ page", async () => {
      gate();
      const id = await cashOrder();
      const token = await tokenOf(id);
      expect((await receiptJson(token)).review).toBeTruthy();
      await markOrderRefunded(id, PRICE);
      expect((await receiptJson(token)).review ?? null).toBeNull();
      expect(await receiptPage(token)).not.toContain(BUTTON);
    });

    test("TC-2446: the emailed receipt carries the button", async () => {
      gate();
      test.skip(!haveMail, "needs MAILPIT_BASE_URL to read the email");
      const id = await cashOrder();
      const to = mail("receipt");
      const notBefore = Date.now();
      const r = await sendReceiptOwnerRaw(ownerToken, id, {
        channel: "email",
        to,
      });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      const m = await waitForEmail(to, {
        subjectPattern: /^Your receipt from /,
        timeoutMs: 30_000,
        notBefore,
      });
      const html = decode(m.html_body);
      expect(html).toContain(BUTTON);
      expect(html).toContain(`href="${reviewUrl}"`);
      expect(html).toContain("Enjoyed your order?");
    });

    const expectStorefrontButton = async (page: Page, url: string) => {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      const link = page.getByRole("link", { name: BUTTON });
      await expect(link).toBeVisible({ timeout: 20_000 });
      await expect(link).toHaveAttribute("href", reviewUrl);
      await expect(page.getByText("Enjoyed your order?")).toBeVisible();
    };

    test("TC-2447: template-wind /receipt/<token> shows the button", async ({
      page,
    }) => {
      gate();
      test.skip(!cashToken, "TC-2444 did not mint a receipt token");
      await expectStorefrontButton(
        page,
        `${TEMPLATE_WIND_URL.replace(/\/+$/, "")}/receipt/${cashToken}`
      );
    });

    test("TC-2448: template-lima <ordering host>/<slug>/receipt/<token> shows the button", async ({
      page,
    }) => {
      gate();
      test.skip(!cashToken, "TC-2444 did not mint a receipt token");
      const slug = await ensureOrderingSlug(
        adminToken,
        "restaurant",
        rid,
        `gra-${runId.toLowerCase()}`
      );
      test.skip(!slug, "could not claim an ordering slug for the restaurant");
      await expectStorefrontButton(
        page,
        `${LIMA_URL}/${slug}/receipt/${cashToken}`
      );
    });

    // ── Online orders: confirmation email and the follow-up ───────────────

    test("TC-2449: an online order's confirmation email carries the button", async () => {
      gate();
      test.skip(!haveMail, "needs MAILPIT_BASE_URL to read the email");
      test.setTimeout(180_000);
      const onboard = await stripeTestOnboardingRaw(ownerToken, rid);
      expect(onboard.status, JSON.stringify(onboard.data)).toBe(200);
      pk = String((await stripeConfigRaw()).data.data?.publishableKey ?? "");
      expect(pk, "a Stripe publishable key").toMatch(/^pk_/);

      const notBefore = Date.now();
      mainOrder = (await onlineOrder(regular, regularPhone)).id;
      const m = await waitForEmail(regular, {
        subjectPattern: /^Your Order Confirmation - /,
        timeoutMs: 60_000,
        notBefore,
      });
      const html = decode(m.html_body);
      expect(html).toContain(BUTTON);
      expect(html).toContain(`href="${reviewUrl}"`);

      // The rest of the online orders the follow-up cases need, placed now
      // while the restaurant is in its own time zone and open.
      refundedOnline = (await onlineOrder(mail("refund"), generateSeedPhone()))
        .id;
      againOrder = (await onlineOrder(regular, regularPhone)).id;
      afterOptOutOrder = (await onlineOrder(regular, regularPhone)).id;
    });

    let followUp: MailpitMessage | undefined;

    test("TC-2450: two hours after it was due, one 'How was your order?' email with the button, the problem line and a one-click unsubscribe", async () => {
      gate();
      needJob();
      test.skip(!mainOrder, "TC-2449 did not place the online order");
      test.setTimeout(120_000);
      await setRestaurantTimeZone(rid, daytimeZone());

      // Not due yet: the sweep waits and writes nothing.
      await runReviewRequests(rid);
      expect(await readReviewRequest(mainOrder)).toBeNull();

      await ageOrder(mainOrder, 150);
      const notBefore = Date.now();
      const first = await runReviewRequests(rid);
      expect(first.sent).toBe(1);
      expect(await readReviewRequest(mainOrder)).toEqual({
        status: "SENT",
        reason: null,
      });

      followUp = await followUpTo(regular, notBefore);
      expect(followUp.subject).toBe(
        `How was your order from ${restaurantName}?`
      );
      const html = decode(followUp.html_body);
      expect(html).toContain("How was your order?");
      expect(html).toContain(`href="${reviewUrl}"`);
      expect(html).toContain("Something not right?");
      expect(html).not.toMatch(/just reply/i);
      const link = html.match(
        /https?:\/\/[^"'\s<>]+\/review-requests\/unsubscribe\?token=[^"'\s<>]+/
      );
      expect(link, "an unsubscribe link in the email").toBeTruthy();
      unsubscribeUrl = link![0];
      expect(unsubscribeUrl.startsWith(DASHBOARD_URL)).toBe(true);

      const headers = await getEmailHeaders(followUp.id);
      expect(emailHeader(headers, "List-Unsubscribe").join(" ")).toMatch(
        /\/api\/review-requests\/unsubscribe\?token=/
      );
      expect(emailHeader(headers, "List-Unsubscribe-Post")).toContain(
        "List-Unsubscribe=One-Click"
      );

      // Once per order: running again sends nothing more.
      const second = await runReviewRequests(rid);
      expect(second.sent).toBe(0);
    });

    test("TC-2451: skipped: a POS cash order, a refunded online order, the same customer again within 90 days", async () => {
      gate();
      needJob();
      test.skip(!followUp, "TC-2450 did not send the first follow-up");
      const cash = await cashOrder();
      await markOrderRefunded(refundedOnline, 12.84);
      await ageOrder(cash, 150);
      await ageOrder(refundedOnline, 150);
      await ageOrder(againOrder, 150);
      const res = await runReviewRequests(rid);
      expect(res.sent).toBe(0);
      // The sweep only looks up online orders, so an in-store order is never
      // asked and leaves no record either.
      expect(await readReviewRequest(cash)).toBeNull();
      expect(await readReviewRequest(refundedOnline)).toEqual({
        status: "SKIPPED",
        reason: "ORDER_WENT_WRONG",
      });
      expect(await readReviewRequest(againOrder)).toEqual({
        status: "SKIPPED",
        reason: "ASKED_RECENTLY",
      });
    });

    test("TC-2452: the email's unsubscribe link stops review emails from this restaurant; the next order is skipped", async ({
      page,
    }) => {
      gate();
      needJob();
      test.skip(!unsubscribeUrl, "TC-2450 did not read an unsubscribe link");
      const token = new URL(unsubscribeUrl).searchParams.get("token")!;

      // The info read names the restaurant and never shows the email.
      const info = await fetch(
        `${BACKEND_URL}/api/review-requests/unsubscribe?token=${encodeURIComponent(token)}`
      );
      expect(info.status).toBe(200);
      const raw = await info.text();
      expect(JSON.parse(raw)).toMatchObject({
        success: true,
        data: { restaurantName, alreadyUnsubscribed: false },
      });
      expect(raw).not.toContain(regular);

      // Opening the page changes nothing (mail scanners open links); the
      // button does.
      await page.goto(unsubscribeUrl, { waitUntil: "domcontentloaded" });
      await expect(
        page.getByRole("heading", { name: "Stop review requests?" })
      ).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(restaurantName).first()).toBeVisible();
      await page.getByRole("button", { name: "Stop review requests" }).click();
      await expect(page.getByText("You're unsubscribed")).toBeVisible({
        timeout: 20_000,
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByText("You're unsubscribed")).toBeVisible({
        timeout: 20_000,
      });

      await ageOrder(afterOptOutOrder, 150);
      expect((await runReviewRequests(rid)).sent).toBe(0);
      expect(await readReviewRequest(afterOptOutOrder)).toEqual({
        status: "SKIPPED",
        reason: "OPTED_OUT",
      });
    });

    test("TC-2453: a bad unsubscribe link answers 400 on the API and the page says it isn't valid", async ({
      page,
    }) => {
      gate();
      const bad = "not-a-real-token";
      const get = await fetch(
        `${BACKEND_URL}/api/review-requests/unsubscribe?token=${bad}`
      );
      expect(get.status).toBe(400);
      expect(await get.json()).toEqual({ success: false, error: INVALID_LINK });
      const post = await fetch(
        `${BACKEND_URL}/api/review-requests/unsubscribe`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: bad }),
        }
      );
      expect(post.status).toBe(400);

      for (const path of [
        `/review-requests/unsubscribe?token=${bad}`,
        "/review-requests/unsubscribe",
      ]) {
        await page.goto(`${DASHBOARD_URL}${path}`, {
          waitUntil: "domcontentloaded",
        });
        await expect(page.getByText("Something went wrong")).toBeVisible({
          timeout: 20_000,
        });
        await expect(
          page.getByText(/This unsubscribe link isn.t valid/)
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Stop review requests" })
        ).toHaveCount(0);
      }
    });
  }
);
