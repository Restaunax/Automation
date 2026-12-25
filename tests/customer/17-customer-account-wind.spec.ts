/**
 * 17-customer-account-wind.spec.ts — one customer account on the restaurant
 * website (template-wind), the UI half of 16-customer-account-api (RestauNax
 * `docs/features/CUSTOMER_ACCOUNT.md`, plan 2026-12-05-one-customer-account,
 * task E2). Feature rows (the F-ids of the plan's web/app parity matrix):
 *
 *   F1  TC-2276..2279  sign in from /account: member, non-member, a restaurant
 *                      with no rewards program, a wrong code
 *   F2  TC-2280..2281  the session survives a reload; a pre-deploy token
 *                      (member id only) still works; sign out
 *   F3  TC-2282        history: this restaurant's orders only, newest first,
 *                      Load more
 *   F4  TC-2283        order page: combo components, breakdown, Order # and
 *                      Receipt #
 *   F5  TC-2284..2285  Order Again: today's price; deleted, 86'd, lost option
 *                      and lost combo named; nothing to order again
 *   F6  TC-2286..2288  Order Again's code: a live shared code applied, an
 *                      ended code explained, a one-time code never reapplied
 *   F7  TC-2289..2290  a cart with items: Add keeps the cart's code; Replace
 *   F8  TC-2291        profile saved on the website shows on the app door, back
 *   F9  TC-2292        saved addresses: one list with the app; default, remove
 *   F10 TC-2293        upcoming reservations with their manage link
 *   F11 TC-2294        delete account: confirm, signed out, request filed
 *   F12 TC-2295..2296  a non-member: no points at checkout, Join offered;
 *                      joins from the rewards panel and sees the points
 *   F13 TC-2297        "My gift cards" for a website-signed-in customer
 *   F14 TC-2298        an order placed in the app is in the website's history,
 *                      same customer
 *   chain TC-2299      an order from another location offers the switch
 *
 * Which tenant wind renders comes from its runtime `/api/config`; each page
 * answers that with this run's restaurant or chain (`pinWind`), so the file
 * runs against any wind (a local dev server or the shared QA site). A saved
 * session is seeded the way wind stores one (`rewardToken`), except where the
 * sign-in itself is the case.
 *
 * Fixture (built in beforeAll through the API, torn down in afterAll):
 *   - Restaurant A: a fresh owner's restaurant, tax 0, open all day, rewards
 *     (50-point welcome bonus), gift cards on; burger, soda, shake, pie, an
 *     item later deleted, a wrap with a side option later deleted, a combo
 *     deal later switched off; shared codes S1, S2, a code later ended, and a
 *     one-time printed code.
 *   - Restaurant B: a reservations tenant (mintPhase4Tenant), no rewards.
 *   - Customer P1 (non-member) has 12 confirmed orders at A (one through the
 *     app door), one at B and an INITIALIZED placeholder at A.
 *   - The chain case uses the persistent Automation Chain (ensureAutomationChain
 *     with the seed owner). On a local stack whose seed owner can't sign in, it
 *     is built for a fresh owner instead.
 *
 * OTP: off production every 555 phone gets 123456 and no text. QA's limits
 * (restaunax-backend src/config/rateLimiter.ts), skipped by a local backend,
 * so only this arithmetic proves them:
 *   - per phone: 3 SENDS per (phone, restaurant, IP) per 5 minutes, 5 per
 *     phone per hour. No phone here gets more than 2 (table below).
 *   - per IP: 60 per 5 minutes, ONE counter for sends AND verifies, so every
 *     sign-in costs 2 (a wrong-code attempt too).
 * Sessions are seeded from one API sign-in, and tokens are reused across
 * cases, instead of signing in again. The file runs with retries: 0 (a serial
 * retry reruns beforeAll and its sign-ins).
 *
 * Shared OTP budget (per runner IP, per 5 minutes), keep it current:
 *   customer/13-member-points               1 sign-in  =  2 (+2 on a retry)
 *   customer/16-customer-account-api        8 sign-ins = 16
 *   customer/17-customer-account-wind       8 sign-ins = 16 on QA (+2
 *                                          locally with CUSTOMER_TOKEN_SECRET:
 *                                          pm's API sign-in)
 *   customer/18-sms-consent-api             3 sign-ups =  6 (+2 or 4 on a
 *                                          retry)
 *   customer/20-saved-cards                 1 sign-in  =  2 (+2 when a case
 *                                          fails: a new worker signs in)
 *   customer-lima/12-rewards-otp            1 sign-in  =  2
 *   customer-lima/16-customer-account-lima  6 sign-ins = 12
 *   customer-lima/22-saved-cards            1 sign-in  =  2
 *   together                               29 sign-ins = 58 of 60
 *   Counted from the code (2026-12-25), not measured. 58 needs all eight files
 *   inside one 5-minute window. CI runs 2 workers in project order (dashboard
 *   -> customer -> customer-lima -> table-qr -> pos), so what can really meet
 *   is the five customer files: 42. dashboard/owner/27-order-breakdown (2
 *   member sign-ins, 4) and POS combo-food / courier-contact (1 each, 4) run
 *   well before and after them. Almost nothing is left: a new OTP spec must
 *   reuse a session or take a sign-in out of these.
 *
 * TC-2281 needs CUSTOMER_TOKEN_SECRET (the backend's secret, local only) to
 * mint the pre-deploy token shape; it skips without it. Never print it.
 */
import * as allure from "allure-js-commons";
import { test, expect, type Page } from "@playwright/test";
import {
  apiLogin,
  apiRequestRaw,
  applyMenuItemChanges,
  appSignInRaw,
  CUSTOMER_TEST_OTP,
  createMenuGroupNamed,
  createMenuItemFull,
  createPublicReservationRaw,
  createRewardProgramRaw,
  createSecondOwner,
  customerAddressesRaw,
  customerOrdersRaw,
  customerProfileRaw,
  deleteTestMenuItem,
  deleteTestRestaurant,
  ensureAutomationChain,
  getMenuItemApi,
  getRestaurantMenuGroups,
  keepTestData,
  legacyWebToken,
  placeCustomerOrderRaw,
  putGiftCardConfigAdminRaw,
  seedFundedGiftCard,
  setAvailability,
  setOpenAllDayHours,
  setRestaurantPublishedApi,
  updateOrderStatus,
  updateRestaurantSettingsApi,
  verifyRewardTokenRaw,
  webSignInRaw,
  type ApiMenuItem,
  type WebSignInBody,
} from "../../utils/apiHelper";
import {
  createCouponPromotion,
  setPromotionStatus,
} from "../../utils/promotionsApi";
import { createPromotionDeal, slotId } from "../../utils/promotionFixtures";
import { mintPhase4Tenant } from "../../utils/reservationPhase4Api";
import { seedRewardMember } from "../../utils/rewardsApi";
import { atLocal, localDateKey } from "../../utils/dealSchedule";
import {
  probeOneCustomerAccountSignIn,
  requireRelease,
} from "../../utils/releaseGate";
import {
  generateRunId,
  generateSeedPhone,
  recordGiftCardForCleanup,
} from "../../utils/testData";
import {
  accountOrderPage,
  accountPage,
  pinWind,
  readWindCart,
  signInModal,
  windToken,
  windUrl,
  type WindSite,
} from "../../pages/customer/WindAccount";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";
const TOKEN_SECRET = process.env.CUSTOMER_TOKEN_SECRET ?? "";
const BACKEND_IS_LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(
  process.env.BACKEND_URL ?? ""
);

const PRICE = {
  burger: 10,
  soda: 3,
  shake: 4,
  shakeToday: 5,
  pie: 6,
  gone: 10,
  wrap: 10,
  fries: 2,
  combo: 11,
} as const;
const WELCOME_POINTS = 50;
const MEMBER_POINTS = 250;

type Json = Record<string, unknown>;
/** A restaurant's acceptingOrders setting, or null when it can't be read. */
const acceptingOrdersOf = async (
  token: string,
  restaurantId: string
): Promise<boolean | null> => {
  const res = await apiRequestRaw<{
    acceptingOrders?: boolean;
    settings?: { acceptingOrders?: boolean };
  }>("GET", `/api/restaurantId/${restaurantId}/settings`, undefined, token);
  const v = res.data?.settings?.acceptingOrders ?? res.data?.acceptingOrders;
  return res.ok && typeof v === "boolean" ? v : null;
};

/** A response body for a failure message: its head and its tail. */
const show = (data: unknown): string => {
  const text = JSON.stringify(data) ?? "";
  return text.length <= 900
    ? text
    : `${text.slice(0, 400)} … ${text.slice(-500)}`;
};

/**
 * Sign-ins (send + verify) per phone on QA. No phone gets more than 2 sends.
 *   p1      web @A (the gate probe) + app @A
 *                                    -> every P1 case, TC-2299 chain too    2
 *   pm      UI @A (TC-2276); API @A only with CUSTOMER_TOKEN_SECRET       1(+1)
 *   pn      UI @A (TC-2277) + UI @B (TC-2278) -> TC-2296 joins, then
 *                                       TC-2294 deletes                     2
 *   pw      UI @A, wrong code (TC-2279)                                   1
 *   pf      app @A + UI @A (TC-2298)                                      2
 *   total                                                                 8 = 16 hits
 */
test.describe("One customer account on the website (template-wind) @customer-account", () => {
  // No retry: it would rerun beforeAll's sign-ins into QA's per-IP OTP
  // ceiling (header).
  test.describe.configure({ mode: "serial", retries: 0 });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenants)"
  );

  const runId = generateRunId();
  let released = false;
  /** pn's website token, saved by TC-2277. */
  let pnToken = "";
  /** pn's session; signs in only when a case runs without TC-2277 (`-g`). */
  const pnSession = async (): Promise<string> =>
    (pnToken ||= signedIn(await webSignInRaw(pn, rA), "pn web sign-in").token);
  let releaseDetail = "";
  let adminToken = "";
  // Restaurant A
  let ownerA = "";
  let rA = "";
  let programId = "";
  let groupA = "";
  const item = {} as Record<
    "burger" | "soda" | "shake" | "pie" | "gone" | "wrap",
    ApiMenuItem
  >;
  let fries: Mod;
  let sideGroupId = "";
  let comboId = "";
  let comboName = "";
  const code = { s1: "", s2: "", ended: "" };
  const couponId = { s1: "", s2: "" };
  let endedCouponId = "";
  let uniqueCouponId = "";
  let oneTimeCodeId = "";
  // Restaurant B
  let ownerB = "";
  let rB = "";
  let bItem: ApiMenuItem;
  let tzB = "America/New_York";

  // Customers
  const p1 = generateSeedPhone();
  let p1Web = "";
  let p1App = "";
  let p1Id = "";
  const pm = generateSeedPhone();
  let pmBody: WebSignInBody = {};
  /** The non-member of TC-2277 (at A) and TC-2278 (at B). */
  const pn = generateSeedPhone();

  const orders = {
    fillers: [] as string[],
    oneTime: "",
    ended: "",
    combo: "",
    shared2: "",
    mixed: "",
    pieOnly: "",
    shared: "",
    plain: "",
    initialized: "",
    atB: "",
  };

  const siteA = (): WindSite => ({ restaurantId: rA });
  const siteB = (): WindSite => ({ restaurantId: rB });

  const signedIn = <T extends { token?: string }>(
    res: { status: number; data: T },
    what: string
  ): T & { token: string } => {
    expect(res.status, `${what}: ${show(res.data)}`).toBe(200);
    expect(res.data.token, what).toBeTruthy();
    return res.data as T & { token: string };
  };

  type Mod = { id: string; name: string; price: number };
  type Line = { item: ApiMenuItem; mods?: Mod[]; price?: number };
  /** A PICKUP order body at full price (the server reprices it anyway). */
  const orderBody = (phone: string, lines: Line[], extra: Json = {}): Json => {
    const subtotal = lines.reduce((s, l) => s + (l.price ?? l.item.price), 0);
    return {
      orderType: "PICKUP",
      orderSource: "WEB",
      subtotal,
      tax: 0,
      tip: 0,
      deliveryFee: 0,
      total: subtotal,
      customerPhone: phone,
      firstName: "Auto",
      lastName: `Wind${runId}`,
      orderItems: lines.map((l) => ({
        menuItemId: l.item.id,
        menuItemName: l.item.name,
        quantity: 1,
        price: l.item.price,
        ...(l.mods
          ? {
              selectedModifiers: l.mods.map((m) => ({
                modifierId: m.id,
                modifierName: m.name,
                modifierPrice: m.price,
                quantity: 1,
              })),
            }
          : {}),
      })),
      ...extra,
    };
  };

  const comboDeal = (): Json => ({
    dealId: comboId,
    quantity: 1,
    items: [
      {
        dealItemId: slotA,
        menuItemId: item.burger.id,
        menuItemName: item.burger.name,
        quantity: 1,
      },
      {
        dealItemId: slotB,
        menuItemId: item.soda.id,
        menuItemName: item.soda.name,
        quantity: 1,
      },
    ],
  });
  let slotA = "";
  let slotB = "";

  /** Place as the signed-in customer, then confirm (unless `confirm` false). */
  const place = async (
    token: string,
    restaurantId: string,
    ownerToken: string,
    body: Json,
    confirm = true
  ): Promise<string> => {
    const res = await placeCustomerOrderRaw(token, restaurantId, body);
    expect(res.status, `place order: ${show(res.data)}`).toBe(201);
    const id = res.data.order?.id ?? res.data.id ?? "";
    expect(id).toBeTruthy();
    if (confirm) await updateOrderStatus(ownerToken, id, "CONFIRMED");
    return id;
  };

  /** Open a wind page for `site`, signed in with `token` when given. */
  const open = async (
    page: Page,
    site: WindSite,
    path: string,
    token?: string
  ): Promise<void> => {
    await pinWind(page, site, token ? { token } : {});
    // The sign-in modal needs the restaurant loaded (else "Restaurant
    // information not available"): wait for wind's own restaurant fetch.
    const rid = "chainId" in site ? site.locationId : site.restaurantId;
    const loaded = rid
      ? page.waitForResponse(
          (r) => r.url().includes(`/api/order/restaurantId/${rid}`) && r.ok(),
          { timeout: 30_000 }
        )
      : Promise.resolve();
    await page.goto(windUrl(path));
    await loaded;
  };

  /** Order Again on an order page; lands on /checkout when nothing to read. */
  const orderAgainFrom = async (page: Page, orderId: string) => {
    const view = accountOrderPage(page);
    if (!page.url().endsWith(`/account/orders/${orderId}`))
      await page.goto(windUrl(`/account/orders/${orderId}`));
    await expect(view.header()).toBeVisible({ timeout: 20_000 });
    await expect(view.orderAgain()).toBeEnabled({ timeout: 20_000 });
    await view.orderAgain().click();
    return view;
  };

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;

    // ── Restaurant A ────────────────────────────────────────────────────────
    const a = await createSecondOwner(adminToken, `${runId}wind`, {
      alwaysFresh: true,
    });
    if (!a.restaurantId) throw new Error("could not mint restaurant A");
    ownerA = a.accessToken;
    rA = a.restaurantId;
    await updateRestaurantSettingsApi(ownerA, rA, {
      acceptingOrders: true,
      tax: 0,
    });
    await setOpenAllDayHours(ownerA, rA);
    await setRestaurantPublishedApi(adminToken, rA, true);

    const program = await createRewardProgramRaw(adminToken, {
      name: `AUTO Wind Account ${runId}`,
      pointsPerDollar: 1,
      pointsPerRedemption: 100,
      redemptionValue: 5,
      minimumRedemption: 100,
      welcomeBonusPoints: WELCOME_POINTS,
      isActive: true,
      participatingRestaurants: [{ restaurantId: rA }],
    });
    expect([200, 201], show(program.data)).toContain(program.status);
    programId = String(
      (program.data.data as Json | undefined)?.id ??
        ((program.data as Json).rewardProgram as Json | undefined)?.id ??
        ""
    );
    expect(programId, show(program.data)).toBeTruthy();

    // Deploy gate: the backend (a non-member's web sign-in answers isMember)
    // and this wind (it has /account). Until both are there, every case skips
    // (RELEASED_ON_QA.oneCustomerAccount off) instead of failing.
    // The probe's sign-in (a fresh non-member at A) IS P1's website session.
    const probe = await probeOneCustomerAccountSignIn(rA, p1);
    const backend = probe.released;
    const windAccount = await fetch(windUrl("/account"))
      .then((r) => r.ok)
      .catch(() => false);
    released = backend && windAccount;
    releaseDetail = `backend ${backend ? "has" : "lacks"} it, wind ${
      windAccount ? "has" : "lacks"
    } /account`;
    if (!released) return;

    const gc = await putGiftCardConfigAdminRaw(adminToken, rA, {
      isEnabled: true,
    });
    expect(gc.ok, show(gc.data)).toBe(true);

    groupA = (
      await createMenuGroupNamed(ownerA, `AUTO Wind Account ${runId}`, {
        restaurantId: rA,
      })
    ).id;
    const mk = (name: string, price: number) =>
      createMenuItemFull(ownerA, groupA, `${name} ${runId}`, price);
    item.burger = await mk("Burger", PRICE.burger);
    item.soda = await mk("Soda", PRICE.soda);
    item.shake = await mk("Shake", PRICE.shake);
    item.pie = await mk("Pie", PRICE.pie);
    item.gone = await mk("Gone", PRICE.gone);
    item.wrap = await createMenuItemFull(
      ownerA,
      groupA,
      `Wrap ${runId}`,
      PRICE.wrap,
      {
        modifierGroups: [
          {
            name: `Side ${runId}`,
            pricingMode: "ADJUSTS_PRICE",
            minSelections: 0,
            maxSelections: 1,
            modifiers: [{ name: `Fries ${runId}`, price: PRICE.fries }],
          },
        ],
      }
    );
    const side = (
      await getMenuItemApi(ownerA, item.wrap.id)
    ).modifierGroups!.find((g) => g.name.startsWith("Side"))!;
    sideGroupId = side.id;
    fries = {
      id: side.modifiers[0]!.id,
      name: side.modifiers[0]!.name,
      price: PRICE.fries,
    };

    comboName = `AUTO Wind combo ${runId}`;
    const combo = await createPromotionDeal(ownerA, rA, {
      name: comboName,
      dealType: "COMBO",
      dealPrice: PRICE.combo,
      applyMode: "AUTOMATIC",
      items: [
        {
          menuItemId: item.burger.id,
          quantity: 1,
          role: "INCLUDED",
          isRequired: true,
          itemName: item.burger.name,
          itemPrice: 0,
          sortOrder: 0,
        },
        {
          menuItemId: item.soda.id,
          quantity: 1,
          role: "INCLUDED",
          isRequired: true,
          itemName: item.soda.name,
          itemPrice: 0,
          sortOrder: 1,
        },
      ],
    } as Parameters<typeof createPromotionDeal>[2]);
    comboId = combo.id;
    slotA = slotId(combo, 0);
    slotB = slotId(combo, 1);

    const shared = async (tag: string) => {
      const c = `AUTOW${tag}${runId}`.toUpperCase();
      const made = await createCouponPromotion(ownerA, rA, {
        name: `AUTO wind ${tag} ${runId}`,
        code: c,
        type: "FIXED_AMOUNT",
        value: 1,
        applyMode: "CODE",
      });
      return { code: c, id: made.id };
    };
    ({ code: code.s1, id: couponId.s1 } = await shared("S1"));
    ({ code: code.s2, id: couponId.s2 } = await shared("S2"));
    const ended = await shared("END");
    code.ended = ended.code;
    endedCouponId = ended.id;
    // A one-time code: a UNIQUE-mode printed coupon, one generated code.
    const unique = await apiRequestRaw<{ coupon?: { id: string } }>(
      "POST",
      `/api/coupons/restaurant/${rA}`,
      {
        type: "FIXED_AMOUNT",
        value: 2,
        description: `AUTO wind one-time ${runId}`,
        applyMode: "CODE",
        codeMode: "UNIQUE",
        distributionMode: "PRINT",
        startDate: new Date(Date.now() - 86_400_000).toISOString(),
        endDate: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      },
      ownerA
    );
    expect(unique.ok, show(unique.data)).toBe(true);
    uniqueCouponId = unique.data.coupon!.id;
    const gen = await apiRequestRaw(
      "POST",
      `/api/coupons/${uniqueCouponId}/codes/generate`,
      { quantity: 1, purpose: "PRINT", restaurantId: rA },
      ownerA
    );
    expect(gen.status, show(gen.data)).toBe(201);
    const codes = await apiRequestRaw<{
      data?: { items?: { id: string; code: string }[] };
    }>(
      "GET",
      `/api/coupons/${uniqueCouponId}/codes?restaurantId=${rA}`,
      undefined,
      ownerA
    );
    oneTimeCodeId = codes.data.data?.items?.[0]?.id ?? "";
    expect(oneTimeCodeId, show(codes.data)).toBeTruthy();

    // ── Restaurant B: reservations, no rewards program ─────────────────────
    const b = await mintPhase4Tenant(runId, { label: "WindAcctB" });
    ownerB = b.token;
    rB = b.restaurantId;
    tzB = b.timeZone;
    bItem = b.item;
    await updateRestaurantSettingsApi(ownerB, rB, { tax: 0 });
    await setOpenAllDayHours(ownerB, rB);

    // ── Customers ──────────────────────────────────────────────────────────
    p1Web = probe.token;
    expect(p1Web, "P1's website token").toBeTruthy();
    const app = signedIn(await appSignInRaw(p1, rA), "P1 app sign-in");
    p1App = app.token;
    p1Id = app.customer!.id;
    await seedRewardMember(
      adminToken,
      rA,
      pm,
      MEMBER_POINTS,
      "",
      `AUTO Member ${runId}`
    );
    // pm's member body is only for TC-2281, which needs the secret: no
    // sign-in spent on QA, where it skips.
    if (TOKEN_SECRET)
      pmBody = signedIn(await webSignInRaw(pm, rA), "member web sign-in");

    // ── P1's orders, oldest first ──────────────────────────────────────────
    const at = (token: string, body: Json, confirm = true) =>
      place(token, rA, ownerA, body, confirm);
    orders.atB = await place(
      p1Web,
      rB,
      ownerB,
      orderBody(p1, [{ item: bItem }])
    );
    for (let i = 0; i < 4; i++)
      orders.fillers.push(
        await at(p1Web, orderBody(p1, [{ item: item.burger }]))
      );
    orders.oneTime = await at(
      p1Web,
      orderBody(p1, [{ item: item.burger }], {
        couponId: uniqueCouponId,
        couponCodeId: oneTimeCodeId,
      })
    );
    orders.ended = await at(
      p1Web,
      orderBody(p1, [{ item: item.burger }], { couponId: endedCouponId })
    );
    orders.combo = await at(
      p1Web,
      orderBody(p1, [], {
        subtotal: PRICE.burger + PRICE.soda,
        total: PRICE.burger + PRICE.soda,
        orderDeals: [comboDeal()],
      })
    );
    orders.shared2 = await at(
      p1Web,
      orderBody(p1, [{ item: item.soda }], { couponId: couponId.s2 })
    );
    // Everything that will not come back, plus the shake (repriced below).
    const mixedLines: Line[] = [
      { item: item.shake },
      { item: item.gone },
      { item: item.pie },
      { item: item.wrap, mods: [fries], price: PRICE.wrap + PRICE.fries },
    ];
    const mixedFood =
      mixedLines.reduce((s, l) => s + (l.price ?? l.item.price), 0) +
      PRICE.burger +
      PRICE.soda;
    orders.mixed = await at(
      p1Web,
      orderBody(p1, mixedLines, {
        subtotal: mixedFood,
        total: mixedFood,
        orderDeals: [comboDeal()],
      })
    );
    orders.pieOnly = await at(p1Web, orderBody(p1, [{ item: item.pie }]));
    orders.shared = await at(
      p1Web,
      orderBody(p1, [{ item: item.burger }], { couponId: couponId.s1 })
    );
    // Through the app door.
    orders.plain = await at(p1App, orderBody(p1, [{ item: item.burger }]));
    // A pre-payment placeholder: never confirmed, never in history.
    orders.initialized = await at(
      p1Web,
      orderBody(p1, [{ item: item.soda }]),
      false
    );

    // ── Today's menu differs from the day of those orders ──────────────────
    await deleteTestMenuItem(ownerA, item.gone.id);
    await setAvailability(ownerA, item.pie.id, true);
    await applyMenuItemChanges(ownerA, item.wrap.id, {
      modifierGroups: { deleted: [sideGroupId] },
    });
    await applyMenuItemChanges(ownerA, item.shake.id, {
      price: PRICE.shakeToday,
    });
    await setPromotionStatus(ownerA, "DEAL", comboId, "INACTIVE");
    await setPromotionStatus(ownerA, "COUPON", endedCouponId, "INACTIVE");
  });

  test.afterAll(async () => {
    // Best-effort: archiving each throwaway restaurant takes its menu, deal,
    // codes and orders with it. Customers have no delete endpoint (seeded
    // customers stay, like every seeded order's). KEEP_TEST_DATA keeps all.
    if (!adminToken || keepTestData()) return;
    if (programId)
      await apiRequestRaw(
        "PUT",
        `/api/rewards/programs/${programId}`,
        { isActive: false },
        adminToken
      ).catch(() => {});
    for (const rid of [rA, rB])
      if (rid) await deleteTestRestaurant(adminToken, rid).catch(() => {});
  });

  test.beforeEach(async () => {
    requireRelease("oneCustomerAccount", released, releaseDetail);
    await allure.label("feature", "One customer account (website)");
  });

  // ── F1 Sign in ─────────────────────────────────────────────────────────────
  test.describe("F1 sign in on the website", () => {
    test("TC-2276: F1 a member signs in from /account: their account opens, the nav says Rewards Member with points", async ({
      page,
    }) => {
      await open(page, siteA(), "/account");
      const modal = signInModal(page);
      // Signed out: the closable modal and the inline card.
      await expect(modal.heading()).toBeVisible({ timeout: 20_000 });
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await expect(modal.heading()).toBeHidden();
      await expect(accountPage(page).signInCard()).toBeVisible();
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await modal.submit(pm, CUSTOMER_TEST_OTP);
      await modal.expectSignedIn();
      await expect(accountPage(page).title()).toBeVisible();
      await expect(accountPage(page).orders()).toBeVisible();
      await page.getByTestId("nav-account-menu").click();
      await expect(
        page.getByText(`Rewards Member • ${MEMBER_POINTS} points`)
      ).toBeVisible();
      expect(await windToken(page)).toBeTruthy();
    });

    test("TC-2277: F1 a non-member signs in (no refusal): account opens, the nav says Signed in with no points", async ({
      page,
    }) => {
      await open(page, siteA(), "/account");
      const modal = signInModal(page);
      await expect(modal.heading()).toBeVisible({ timeout: 20_000 });
      await modal.submit(pn, CUSTOMER_TEST_OTP);
      await modal.expectSignedIn();
      pnToken = (await windToken(page)) ?? "";
      await expect(accountPage(page).title()).toBeVisible();
      await expect(
        accountPage(page).orders().getByText("You haven't placed an order yet.")
      ).toBeVisible();
      await page.getByTestId("nav-account-menu").click();
      const menu = page.getByText("Signed in", { exact: true });
      await expect(menu).toBeVisible();
      await expect(page.getByText(/Rewards Member/)).toHaveCount(0);
      // The Account link in the nav opens the same page.
      await page.getByRole("button", { name: "Account", exact: true }).click();
      await expect(page).toHaveURL(/\/account$/);
    });

    test("TC-2278: F1 a restaurant with no rewards program: the customer signs in all the same", async ({
      page,
    }) => {
      await open(page, siteB(), "/account");
      const modal = signInModal(page);
      await expect(modal.heading()).toBeVisible({ timeout: 20_000 });
      await modal.submit(pn, CUSTOMER_TEST_OTP);
      await modal.expectSignedIn();
      await expect(accountPage(page).title()).toBeVisible();
      const token = await windToken(page);
      expect(token).toBeTruthy();
      const verify = await verifyRewardTokenRaw(token!, rB);
      expect(verify.status, show(verify.data)).toBe(200);
      expect(verify.data.hasRewardProgram).toBe(false);
      expect(verify.data.isMember).toBe(false);
      // What the customer sees: signed in, no member label, nothing to join.
      await page.getByTestId("nav-account-menu").click();
      await expect(page.getByText("Signed in", { exact: true })).toBeVisible();
      await expect(page.getByText(/Rewards Member/)).toHaveCount(0);
      await page.getByRole("button", { name: "View My Rewards" }).click();
      await expect(
        page.getByText("There's no rewards program to join here yet.")
      ).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("Join our rewards")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Join rewards (free)" })
      ).toHaveCount(0);
    });

    test("TC-2279: F1 a wrong code is refused: the modal stays on the code step and nothing is saved", async ({
      page,
    }) => {
      await open(page, siteA(), "/account");
      const modal = signInModal(page);
      await expect(modal.heading()).toBeVisible({ timeout: 20_000 });
      const refused = page.waitForResponse((r) =>
        r.url().endsWith("/login/verify-otp")
      );
      await modal.submit(generateSeedPhone(), "000000");
      expect((await refused).status()).toBe(400);
      // The modal's own alert (Next also renders an empty route announcer).
      await expect(
        page.getByRole("alert").filter({ hasText: "Invalid verification code" })
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByPlaceholder("123456")).toBeVisible();
      await expect(page.getByText("Successfully signed in")).toHaveCount(0);
      expect(await windToken(page)).toBeNull();
    });
  });

  // ── F2 The session ─────────────────────────────────────────────────────────
  test.describe("F2 the website session", () => {
    test("TC-2280: F2 the session survives a reload; Sign out ends it and /account asks to sign in again", async ({
      page,
    }) => {
      await open(page, siteA(), "/account", p1Web);
      await expect(accountPage(page).orderRows().first()).toBeVisible({
        timeout: 20_000,
      });
      await page.reload();
      await expect(accountPage(page).title()).toBeVisible({ timeout: 20_000 });
      await expect(accountPage(page).orderRows().first()).toBeVisible({
        timeout: 20_000,
      });
      await accountPage(page).signOut().click();
      await expect(page).toHaveURL(windUrl("/"));
      expect(await windToken(page)).toBeNull();
      await page.goto(windUrl("/account"));
      await expect(accountPage(page).signInCard()).toBeVisible({
        timeout: 20_000,
      });
      await expect(accountPage(page).orders()).toHaveCount(0);
    });

    test("TC-2281: F2 a session saved before the deploy (member id only) still opens the account", async ({
      page,
    }) => {
      test.skip(
        !TOKEN_SECRET,
        "CUSTOMER_TOKEN_SECRET not set: the old token shape can only be minted with the backend's secret"
      );
      const old = legacyWebToken(TOKEN_SECRET, {
        type: "reward_customer",
        phone: pm,
        rewardMemberId: pmBody.customer!.member!.id,
        rewardProgramId: programId,
      });
      await open(page, siteA(), "/account", old);
      await expect(accountPage(page).title()).toBeVisible({ timeout: 20_000 });
      await expect(
        accountPage(page).orders().getByText("You haven't placed an order yet.")
      ).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("nav-account-menu").click();
      await expect(
        page.getByText(`Rewards Member • ${MEMBER_POINTS} points`)
      ).toBeVisible();
    });
  });

  // ── F3 Order history ───────────────────────────────────────────────────────
  test.describe("F3 order history", () => {
    test("TC-2282: F3 /account lists only this restaurant's orders, newest first, ten at a time with Load more", async ({
      page,
    }) => {
      const api = await customerOrdersRaw(p1Web, {
        restaurantId: rA,
        limit: 50,
      });
      expect(api.status, show(api.data)).toBe(200);
      const expected = (api.data.orders ?? []).map((o) => o.id);
      expect(expected).toHaveLength(12);
      expect(expected).not.toContain(orders.atB);
      expect(expected).not.toContain(orders.initialized);

      await open(page, siteA(), "/account", p1Web);
      const view = accountPage(page);
      await expect(view.orderRows()).toHaveCount(10, { timeout: 20_000 });
      await expect(view.loadMore()).toBeVisible();
      await view.loadMore().click();
      await expect(view.orderRows()).toHaveCount(12, { timeout: 20_000 });
      await expect(view.loadMore()).toHaveCount(0);
      const hrefs = await view
        .orderRows()
        .evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
      expect(hrefs.map((h) => h.split("/").pop())).toEqual(expected);
      // Each row names the daily Order # (never the receipt as Order #).
      const first = (api.data.orders ?? [])[0]!;
      await expect(view.orderRows().first()).toContainText(
        `Order #${first.orderNumber}`
      );
    });
  });

  // ── F4 Order detail ────────────────────────────────────────────────────────
  test.describe("F4 order detail", () => {
    test("TC-2283: F4 a combo order's page: Order # and Receipt #, the combo with its food, the money breakdown", async ({
      page,
    }) => {
      const api = await customerOrdersRaw(p1Web, {
        restaurantId: rA,
        limit: 50,
      });
      const row = (api.data.orders ?? []).find((o) => o.id === orders.combo)!;
      expect(row, "combo order in history").toBeTruthy();
      // Every web order gets a permanent receipt number at creation.
      expect(row.receiptNumber, "receiptNumber on the order").toBeTruthy();

      await open(page, siteA(), `/account/orders/${orders.combo}`, p1Web);
      const view = accountOrderPage(page);
      await expect(view.header()).toBeVisible({ timeout: 20_000 });
      await expect(view.header()).toContainText(`Order #${row.orderNumber}`);
      await expect(view.header()).toContainText(
        `Receipt #${row.receiptNumber}`
      );
      // A receipt number is never labelled as the Order #.
      await expect(view.header()).not.toContainText(
        `Order #${row.receiptNumber}`
      );
      const items = page.getByTestId("account-order-items");
      await expect(items).toContainText(comboName);
      await expect(items).toContainText(item.burger.name);
      await expect(items).toContainText(item.soda.name);
      const summary = page.getByTestId("account-order-summary");
      await expect(summary).toContainText("Subtotal");
      await expect(summary).toContainText("Total");
      await expect(summary).toContainText(`$${PRICE.combo.toFixed(2)}`);
    });
  });

  // ── F5 Order Again ─────────────────────────────────────────────────────────
  test.describe("F5 Order Again", () => {
    test("TC-2284: F5 what can't come back is named (deleted, 86'd, option gone, combo gone); the rest goes to checkout at today's price", async ({
      page,
    }) => {
      await open(page, siteA(), `/account/orders/${orders.mixed}`, p1Web);
      const view = await orderAgainFrom(page, orders.mixed);
      const review = view.review();
      await expect(review).toBeVisible({ timeout: 20_000 });
      await expect(review).toContainText(
        `${item.gone.name} (no longer available)`
      );
      await expect(review).toContainText(`${item.pie.name} (out of stock)`);
      await expect(review).toContainText(
        `${item.wrap.name} (an option is unavailable)`
      );
      await expect(review).toContainText(`${comboName} (no longer offered)`);
      await expect(review).toContainText(
        `Open ${item.wrap.name} from the menu to choose its options again.`
      );
      await expect(review).toContainText("The remaining 1 will be added");
      await review.getByRole("button", { name: "Continue" }).click();
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
      const cart = await readWindCart(page);
      expect(cart?.deals ?? []).toEqual([]);
      expect(
        cart?.items.map((i) => ({ id: i.menuItemId, price: i.price }))
      ).toEqual([{ id: item.shake.id, price: PRICE.shakeToday }]);
      await expect(page.getByText(item.shake.name).first()).toBeVisible();
    });

    test("TC-2285: F5 an order with nothing left to bring back says Nothing to order again and leaves the cart alone", async ({
      page,
    }) => {
      await open(page, siteA(), `/account/orders/${orders.pieOnly}`, p1Web);
      const view = await orderAgainFrom(page, orders.pieOnly);
      await expect(view.nothing()).toBeVisible({ timeout: 20_000 });
      await expect(view.nothing()).toContainText("Nothing to order again");
      await expect(view.nothing()).toContainText(
        `${item.pie.name} (out of stock)`
      );
      await expect(page).toHaveURL(/\/account\/orders\//);
      const cart = await readWindCart(page);
      expect(cart?.items ?? []).toEqual([]);
    });
  });

  // ── F6 Order Again and the order's code ────────────────────────────────────
  test.describe("F6 Order Again's code", () => {
    test("TC-2286: F6 a live shared code from the order is applied again on the way to checkout", async ({
      page,
    }) => {
      await open(page, siteA(), `/account/orders/${orders.shared}`, p1Web);
      await orderAgainFrom(page, orders.shared);
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
      const cart = await readWindCart(page);
      expect(cart?.coupon?.code).toBe(code.s1);
      expect(cart?.items.map((i) => i.menuItemId)).toEqual([item.burger.id]);
      await expect(page.getByText(code.s1).first()).toBeVisible({
        timeout: 20_000,
      });
    });

    test("TC-2287: F6 an ended code is explained with the server's reason; the food is still added", async ({
      page,
    }) => {
      await open(page, siteA(), `/account/orders/${orders.ended}`, p1Web);
      const refusal = page.waitForResponse((r) =>
        r.url().includes("/api/promotions/redeem-code")
      );
      const view = await orderAgainFrom(page, orders.ended);
      const redeem = await refusal;
      expect(redeem.status()).toBeGreaterThanOrEqual(400);
      expect(redeem.status()).toBeLessThan(500);
      const reason = String(
        ((await redeem.json()) as { message?: string }).message ?? ""
      ).trim();
      expect(reason, "the server's refusal sentence").toBeTruthy();
      const done = view.done();
      await expect(done).toBeVisible({ timeout: 20_000 });
      await expect(done).toContainText("Added to your cart.");
      await expect(done).toContainText(
        `Your code ${code.ended} from this order no longer applies`
      );
      // The server's own reason sits under the headline, word for word.
      await expect(done.getByTestId("order-again-reason")).toHaveText(reason);
      await expect(page).toHaveURL(/\/account\/orders\//);
      const cart = await readWindCart(page);
      expect(cart?.coupon ?? null).toBeNull();
      expect(cart?.items.map((i) => i.menuItemId)).toEqual([item.burger.id]);
      await done.getByRole("link", { name: "Go to checkout" }).click();
      await expect(page).toHaveURL(/\/checkout/);
    });

    test("TC-2288: F6 a one-time code is never reapplied and nothing is said about it", async ({
      page,
    }) => {
      // Precondition: the order really carries the one-time code.
      const api = await customerOrdersRaw(p1Web, {
        restaurantId: rA,
        limit: 50,
      });
      const row = (api.data.orders ?? []).find((o) => o.id === orders.oneTime);
      expect(row?.couponCodeId, "one-time code on the order").toBe(
        oneTimeCodeId
      );
      expect(row?.reorderCoupon).toBeNull();

      await open(page, siteA(), `/account/orders/${orders.oneTime}`, p1Web);
      await orderAgainFrom(page, orders.oneTime);
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
      const cart = await readWindCart(page);
      expect(cart?.coupon ?? null).toBeNull();
      expect(cart?.items.map((i) => i.menuItemId)).toEqual([item.burger.id]);
    });
  });

  // ── F7 Into a cart that has items ──────────────────────────────────────────
  test.describe("F7 Order Again into a cart with items", () => {
    test("TC-2289: F7 Add keeps the cart's items and its own code; the old order's code is not swapped in", async ({
      page,
    }) => {
      await open(page, siteA(), `/account/orders/${orders.shared}`, p1Web);
      await orderAgainFrom(page, orders.shared);
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
      expect((await readWindCart(page))?.coupon?.code).toBe(code.s1);

      const view = await orderAgainFrom(page, orders.shared2);
      await expect(view.choose()).toBeVisible({ timeout: 20_000 });
      await expect(view.choose()).toContainText(
        "You already have items in your cart"
      );
      await view.choose().getByRole("button", { name: "Add to cart" }).click();
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
      const cart = await readWindCart(page);
      expect(cart?.coupon?.code).toBe(code.s1);
      expect(cart?.items.map((i) => i.menuItemId).sort()).toEqual(
        [item.burger.id, item.soda.id].sort()
      );
    });

    test("TC-2290: F7 Replace swaps the cart for the order, and brings the order's own code", async ({
      page,
    }) => {
      await open(page, siteA(), `/account/orders/${orders.shared}`, p1Web);
      await orderAgainFrom(page, orders.shared);
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });

      const view = await orderAgainFrom(page, orders.shared2);
      await expect(view.choose()).toBeVisible({ timeout: 20_000 });
      await view.choose().getByRole("button", { name: "Replace cart" }).click();
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
      const cart = await readWindCart(page);
      expect(cart?.items.map((i) => i.menuItemId)).toEqual([item.soda.id]);
      expect(cart?.coupon?.code).toBe(code.s2);
    });
  });

  // ── F8 Profile ─────────────────────────────────────────────────────────────
  test.describe("F8 profile", () => {
    test("TC-2291: F8 name and email saved on /account show on the app door; an app edit shows on the website", async ({
      page,
    }) => {
      const email = `windacct-${runId}@restaunax-test.com`;
      await open(page, siteA(), "/account", p1Web);
      const profile = accountPage(page).profile();
      await expect(profile).toBeVisible({ timeout: 20_000 });
      await profile.getByLabel("First name").fill("Webby");
      await profile.getByLabel("Last name").fill(`Wind${runId}`);
      await profile.getByLabel("Email").fill(email);
      await profile.getByRole("button", { name: "Save" }).click();
      await expect(profile.getByRole("status")).toHaveText(
        "Your details are saved."
      );

      const app = await apiRequestRaw<{ customer?: Json }>(
        "POST",
        "/login/mobile/verify-token",
        { token: p1App, restaurantId: rA }
      );
      expect(app.status, show(app.data)).toBe(200);
      expect(app.data.customer?.id, "one customer behind both doors").toBe(
        p1Id
      );
      expect(app.data.customer?.firstName).toBe("Webby");
      expect(app.data.customer?.lastName).toBe(`Wind${runId}`);
      expect(app.data.customer?.email).toBe(email);

      const back = await customerProfileRaw(p1App, { firstName: "Appy" });
      expect(back.status, show(back.data)).toBe(200);
      await page.reload();
      await expect(profile.getByLabel("First name")).toHaveValue("Appy", {
        timeout: 20_000,
      });
      await expect(profile.getByLabel("Email")).toHaveValue(email);
    });
  });

  // ── F9 Addresses ───────────────────────────────────────────────────────────
  test.describe("F9 saved addresses", () => {
    test("TC-2292: F9 the app's saved addresses (added, edited) are the website's; Make default and Remove there show in the app", async ({
      page,
    }) => {
      const at = { restaurantId: rA };
      const add = async (street: string, isDefault: boolean) => {
        const res = await customerAddressesRaw(p1App, {
          ...at,
          method: "POST",
          body: {
            label: street,
            street,
            city: "Miami",
            state: "FL",
            zipCode: "33101",
            isDefault,
          },
        });
        expect(res.status, show(res.data)).toBe(201);
        return res.data.address!.id;
      };
      const one = `1 App St ${runId}`;
      const id1 = await add(one, true);
      const id2 = await add(`2 App St ${runId}`, false);
      const two = `2 Edited St ${runId}`;
      const edit = await customerAddressesRaw(p1App, {
        ...at,
        method: "PUT",
        addressId: id2,
        body: { label: two, street: two },
      });
      expect(edit.status, show(edit.data)).toBe(200);

      await open(page, siteA(), "/account", p1Web);
      const list = accountPage(page).addresses();
      const row = (street: string) =>
        list.locator("li").filter({ hasText: street });
      await expect(row(one)).toBeVisible({ timeout: 20_000 });
      await expect(row(two)).toBeVisible();
      await expect(row(one)).toContainText("Default");

      await row(two).getByRole("button", { name: "Make default" }).click();
      await expect(row(two)).toContainText("Default", { timeout: 15_000 });
      await expect(
        row(one).getByRole("button", { name: "Make default" })
      ).toBeVisible();
      await row(one).getByRole("button", { name: "Remove" }).click();
      await expect(row(one)).toHaveCount(0, { timeout: 15_000 });

      const app = await customerAddressesRaw(p1App, at);
      expect(app.status, show(app.data)).toBe(200);
      expect((app.data.addresses ?? []).map((a) => a.id)).toEqual([id2]);
      expect(app.data.addresses![0]!.isDefault).toBe(true);
      expect(id1).toBeTruthy();
    });
  });

  // ── F10 Reservations ───────────────────────────────────────────────────────
  test.describe("F10 reservations", () => {
    test("TC-2293: F10 an upcoming booking is listed on the restaurant's /account with its Manage link; not on another restaurant's", async ({
      page,
    }) => {
      const booked = await createPublicReservationRaw(rB, {
        partySize: 2,
        scheduledAt: atLocal(tzB, localDateKey(tzB, 1), "18:00"),
        guestName: `Wind Guest ${runId}`,
        guestPhone: p1,
      });
      expect(booked.status, show(booked.data)).toBe(201);

      await open(page, siteB(), "/account", p1Web);
      const list = accountPage(page).reservations();
      await expect(list).toBeVisible({ timeout: 20_000 });
      await expect(list).toContainText("Party of 2");
      const manage = list.getByRole("link", { name: "Manage" });
      await expect(manage).toHaveAttribute(
        "href",
        /^\/reservations\/manage\/[^/]+$/
      );
      // B's own site lists B's order only (none of A's).
      await expect(accountPage(page).orderRows()).toHaveCount(1);
      await expect(accountPage(page).orderRows().first()).toHaveAttribute(
        "href",
        `/account/orders/${orders.atB}`
      );

      await page.goto(windUrl("/"));
      await pinWind(page, siteA());
      // A's list really loaded (200, scoped to A) and is empty.
      const atA = page.waitForResponse(
        (r) =>
          r.url().includes("/api/mobile/customer/reservations") &&
          r.url().includes(`restaurantId=${rA}`)
      );
      await page.goto(windUrl("/account"));
      const resA = await atA;
      expect(resA.status()).toBe(200);
      const bodyA = (await resA.json()) as { data?: unknown[] };
      expect(bodyA.data ?? []).toEqual([]);
      await expect(accountPage(page).orderRows().first()).toBeVisible({
        timeout: 20_000,
      });
      await expect(accountPage(page).reservations()).toHaveCount(0);
    });
  });

  // ── F12 Rewards ────────────────────────────────────────────────────────────
  test.describe("F12 rewards for a non-member", () => {
    test("TC-2295: F12 a signed-in non-member at checkout: no points or Redeem, Join our rewards offered", async ({
      page,
    }) => {
      await open(page, siteA(), `/account/orders/${orders.fillers[0]}`, p1Web);
      await orderAgainFrom(page, orders.fillers[0]!);
      await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
      await expect(page.getByText("Join our rewards")).toBeVisible({
        timeout: 20_000,
      });
      await expect(
        page.getByRole("button", { name: "Join rewards (free)" })
      ).toBeVisible();
      await expect(page.getByText(/points available/)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Redeem" })).toHaveCount(0);
    });

    test("TC-2296: F12 a non-member joins from My Rewards on the loyalty page and sees the welcome points", async ({
      page,
    }) => {
      // pn (TC-2277/2278): still a non-member at A.
      const token = await pnSession();
      await open(page, siteA(), "/loyalty", token);
      await page.getByTestId("nav-account-menu").click({ timeout: 20_000 });
      await expect(page.getByText("Signed in", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "View My Rewards" }).click();
      // The My Rewards panel is the only dialog open on the page.
      await expect(
        page.getByRole("heading", { name: "My Rewards" })
      ).toBeVisible();
      const panel = page;
      await expect(panel.getByText("Join our rewards")).toBeVisible({
        timeout: 20_000,
      });
      await panel.getByRole("button", { name: "Join rewards (free)" }).click();
      await panel.getByPlaceholder("First name").fill("Joiner");
      await panel.getByPlaceholder("Last name").fill(`Wind${runId}`);
      await panel
        .getByPlaceholder("your@email.com")
        .fill(`windjoin-${runId}@restaunax-test.com`);
      await panel.getByRole("button", { name: "Join", exact: true }).click();
      await expect(panel.getByTestId("rewards-current-points")).toHaveText(
        String(WELCOME_POINTS),
        { timeout: 20_000 }
      );
      // Program Benefits shows THIS program's real terms (1 point per $1,
      // 100 points = $5), never made-up fallback numbers (final review I4).
      await expect(panel.getByText("1 points per $1")).toBeVisible();
      await expect(panel.getByText("100 points = $5")).toBeVisible();
      const verify = await verifyRewardTokenRaw(token, rA);
      expect(verify.data.isMember).toBe(true);
    });
  });

  // ── F11 Delete account ─────────────────────────────────────────────────────
  test.describe("F11 delete account", () => {
    test("TC-2294: F11 Delete my account asks to confirm, files the request and signs the customer out", async ({
      page,
    }) => {
      // pn (TC-2277/2278/2296) is done with: delete that account, no new
      // sign-in.
      await open(page, siteA(), "/account", await pnSession());
      const section = accountPage(page).deleteSection();
      await expect(section).toBeVisible({ timeout: 20_000 });
      await section.getByRole("button", { name: "Delete my account" }).click();
      const confirm = section.getByRole("alertdialog", {
        name: "Confirm account deletion",
      });
      await expect(confirm).toContainText(
        "Are you sure you want to delete your account?"
      );
      const answer = page.waitForResponse(
        (r) =>
          r.url().includes("/api/mobile/customer/account") &&
          r.request().method() === "DELETE"
      );
      await confirm
        .getByRole("button", { name: "Yes, delete my account" })
        .click();
      const res = await answer;
      expect(res.status()).toBe(200);
      const { confirmationCode } = (await res.json()) as {
        confirmationCode?: string;
      };
      expect(confirmationCode).toBeTruthy();
      await expect(page).toHaveURL(windUrl("/"));
      expect(await windToken(page)).toBeNull();

      const status = await apiRequestRaw<{ data?: { status?: string } }>(
        "GET",
        `/api/social-media/data-deletion/status/${confirmationCode}`
      );
      expect(status.status, show(status.data)).toBe(200);
      expect(status.data.data?.status).toBe("PENDING");
    });
  });

  // ── F13 Gift cards ─────────────────────────────────────────────────────────
  test.describe("F13 gift cards", () => {
    test("TC-2297: F13 a website-signed-in customer links a gift card by code and sees it under My gift cards", async ({
      page,
    }) => {
      const card = await seedFundedGiftCard(adminToken, rA, 25);
      recordGiftCardForCleanup(card.id);
      await open(page, siteA(), "/gift-cards", p1Web);
      await expect(
        page.getByRole("heading", { name: "My gift cards" })
      ).toBeVisible({ timeout: 20_000 });
      await page
        .getByRole("textbox", { name: "Add a gift card by code" })
        .fill(card.code);
      await page.getByRole("button", { name: "Link", exact: true }).click();
      const mine = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "My gift cards" }) });
      await expect(mine).toContainText(card.code.slice(-4), {
        timeout: 20_000,
      });
      await expect(mine).toContainText("Balance $25.00");
    });
  });

  // ── F14 One account ────────────────────────────────────────────────────────
  test.describe("F14 one account through both doors", () => {
    test("TC-2298: F14 an order placed in the app is in the website's history after a website sign-in with the same phone", async ({
      page,
    }) => {
      const pf = generateSeedPhone();
      const app = signedIn(await appSignInRaw(pf, rA), "F14 app sign-in");
      const appOrder = await place(
        app.token,
        rA,
        ownerA,
        orderBody(pf, [{ item: item.soda }])
      );

      await open(page, siteA(), "/account");
      const modal = signInModal(page);
      await expect(modal.heading()).toBeVisible({ timeout: 20_000 });
      await modal.submit(pf, CUSTOMER_TEST_OTP);
      await modal.expectSignedIn();
      await expect(accountPage(page).orderRows()).toHaveCount(1, {
        timeout: 20_000,
      });
      await expect(accountPage(page).orderRows().first()).toHaveAttribute(
        "href",
        `/account/orders/${appOrder}`
      );
      const verify = await verifyRewardTokenRaw((await windToken(page))!, rA);
      expect(verify.data.customer?.customerId).toBe(app.customer!.id);
    });
  });

  // ── Chain: another location's order ────────────────────────────────────────
  test.describe("Chain: an order from another location", () => {
    test("TC-2299: chain mode: an order from location B, seen at location A, offers the switch and orders again there", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      // The seed owner's persistent Automation Chain; a local stack whose seed
      // owner can't sign in builds one for a fresh owner (never on QA).
      let owner: { accessToken: string; userId: string } | null =
        OWNER_EMAIL && OWNER_PASSWORD
          ? await apiLogin(OWNER_EMAIL, OWNER_PASSWORD).catch(() => null)
          : null;
      let freshOwner = false;
      if (!owner && BACKEND_IS_LOCAL) {
        const fresh = await createSecondOwner(adminToken, `${runId}chain`, {
          alwaysFresh: true,
        });
        owner = { accessToken: fresh.accessToken, userId: fresh.userId };
        freshOwner = true;
        if (fresh.restaurantId) chainLeftovers.push(fresh.restaurantId);
      }
      test.skip(!owner, "OWNER_EMAIL / OWNER_PASSWORD can't sign in");
      const chain = await ensureAutomationChain(
        owner!.accessToken,
        owner!.userId,
        adminToken
      );
      test.skip(!chain, "Automation Chain could not be built");
      const { locationA, locationB } = chain!;
      if (freshOwner) chainLeftovers.push(locationA.id, locationB.id);
      // Orders need a published, open storefront. The persistent chain is put
      // back the way it was found (afterAll).
      for (const loc of [locationA, locationB]) {
        const { previous } = await setRestaurantPublishedApi(
          adminToken,
          loc.id,
          true
        );
        if (!previous && !freshOwner) chainUnpublish.push(loc.id);
      }
      const wasAccepting = await acceptingOrdersOf(
        owner!.accessToken,
        locationB.id
      );
      if (wasAccepting === false && !freshOwner)
        chainRestoreAccepting.push({
          token: owner!.accessToken,
          id: locationB.id,
        });
      await updateRestaurantSettingsApi(owner!.accessToken, locationB.id, {
        acceptingOrders: true,
      });

      // One item of B's own, kept for the next run: an item that has orders
      // can't be removed, so a per-run item would pile up on the fixture.
      const groupName = "Automation Wind Account";
      const itemName = "Wind Account Bagel";
      const groups = await getRestaurantMenuGroups(
        owner!.accessToken,
        locationB.id
      );
      const groupId =
        groups.find((g) => g.name === groupName)?.id ??
        (
          await createMenuGroupNamed(owner!.accessToken, groupName, {
            restaurantId: locationB.id,
          })
        ).id;
      const bagel =
        groups
          .find((g) => g.id === groupId)
          ?.menuItems?.find((i) => i.name === itemName) ??
        (await createMenuItemFull(owner!.accessToken, groupId, itemName, 4));

      // P1 (no new sign-in): a token is the customer's, not the restaurant's,
      // and P1 has no other order in this chain.
      const orderAtB = await place(
        p1Web,
        locationB.id,
        owner!.accessToken,
        orderBody(p1, [{ item: bagel }])
      );

      await open(
        page,
        { chainId: chain!.groupId, locationId: locationA.id },
        "/account",
        p1Web
      );
      const rows = accountPage(page).orderRows();
      await expect(rows).toHaveCount(1, { timeout: 20_000 });
      await expect(rows.first()).toHaveAttribute(
        "href",
        `/account/orders/${orderAtB}`
      );
      await expect(rows.first()).toContainText(locationB.name);
      await rows.first().click();
      const box = accountOrderPage(page).orderAgainBox();
      await expect(box).toContainText(
        `This order was from ${locationB.name}.`,
        { timeout: 20_000 }
      );
      await expect(accountOrderPage(page).orderAgain()).toHaveCount(0);
      await box
        .getByRole("button", {
          name: `Switch to ${locationB.name} and order again`,
        })
        .click();
      await expect(page).toHaveURL(/\/checkout/, { timeout: 30_000 });
      const cart = await readWindCart(page);
      expect(cart?.items.map((i) => i.menuItemId)).toEqual([bagel.id]);
    });
  });

  // Chain-case leftovers (afterAll below the cases that fill them).
  const chainLeftovers: string[] = [];
  const chainUnpublish: string[] = [];
  const chainRestoreAccepting: { token: string; id: string }[] = [];
  test.afterAll(async () => {
    for (const r of chainRestoreAccepting)
      await updateRestaurantSettingsApi(r.token, r.id, {
        acceptingOrders: false,
      }).catch(() => {});
    for (const rid of chainUnpublish)
      await setRestaurantPublishedApi(adminToken, rid, false).catch(() => {});
    if (!adminToken || keepTestData()) return;
    for (const rid of chainLeftovers)
      await deleteTestRestaurant(adminToken, rid).catch(() => {});
  });
});
