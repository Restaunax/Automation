/**
 * 16-customer-account-lima.spec.ts — one customer account on the embedded
 * ordering surface (template-lima), the lima twin of
 * customer/17-customer-account-wind (RestauNax
 * `docs/features/CUSTOMER_ACCOUNT.md`, plan 2026-12-05-one-customer-account,
 * task E3). Feature rows (the F-ids of the plan's web/app parity matrix):
 *
 *   F1  TC-2200..2203  sign in: a member from /account (closable prompt +
 *                      inline card), a non-member from the gift-card page's
 *                      dialog (straight to the code, no enroll step), a
 *                      restaurant with no rewards program, a wrong code
 *   F2  TC-2204..2205  the UI session survives a reload, then Sign out; a
 *                      pre-deploy token (member id only) still works
 *   F3  TC-2206        history: this restaurant's orders only, newest first,
 *                      Load more
 *   F4  TC-2207        order page: combo components, breakdown, Order # and
 *                      Receipt #
 *   F5  TC-2208..2211  Order Again: today's price; deleted, 86'd, lost option
 *                      and lost combo named; nothing to order again; the deal
 *                      cap; an order placed at another restaurant
 *   F6  TC-2212..2215  Order Again's code: live code applied, ended code
 *                      explained, a code that can't be checked, a one-time
 *                      code never reapplied
 *   F7  TC-2216..2217  a cart with items: Add keeps the cart's code; Replace
 *   F8  TC-2218        profile saved on lima shows on the app door, and back
 *   F9  TC-2219        saved addresses: one list with the app; default, remove
 *   F10 TC-2220        upcoming reservations with their manage link
 *   F12 TC-2221..2222  a non-member at checkout (and a guest's "Have an
 *                      account? Sign in"); joins from the nav and sees points
 *   F11 TC-2223        delete account: confirm, signed out, request filed
 *   F13 TC-2224..2225  "Your cards" for a lima-signed-in customer; a gift-card
 *                      purchase by a signed-in non-member skips the enroll step
 *   F14 TC-2226        an order placed in the app is in lima's history, same
 *                      customer
 * Chain mode is out of scope here: lima scopes history to the location chosen
 * (wind's chain switch is TC-2199).
 *
 * Lima on the shared ordering host is addressed by path slug: every page is
 * `<LIMA_ORDERING_URL>/<slug>/…` and the router's basename is `/<slug>`
 * (01-slug-resolution, 03-routing-basename). Each run mints a slug for its own
 * two restaurants. A saved session is seeded the way lima stores one
 * (`rx:r_<id>:auth_token`), except where the sign-in itself is the case.
 *
 * Fixture (built in beforeAll through the API, torn down in afterAll):
 *   - Restaurant A: a fresh owner's restaurant, tax 0, open all day, rewards
 *     (50-point welcome bonus), gift cards on; burger, soda, shake, pie, taco,
 *     an item later deleted, a wrap with a side option later deleted; a combo
 *     later switched off and a "cap" combo later limited to 1 per order;
 *     shared codes S1, S2, a code later ended, a one-time printed code.
 *   - Restaurant B: a reservations tenant (mintPhase4Tenant), no rewards.
 *   - Customer P1 (non-member; the gate probe's phone) has 12 confirmed orders
 *     at A, one at B and an INITIALIZED placeholder at A.
 *
 * OTP: off production every 555 phone gets 123456 and no text. QA's limits
 * (restaunax-backend src/config/rateLimiter.ts), skipped by a local backend:
 *   - per phone: 3 SENDS per (phone, restaurant, IP) per 5 minutes, 5 per
 *     phone per hour. No phone here gets more than 2 (table below).
 *   - per IP: 60 per 5 minutes, ONE counter for sends AND verifies, so every
 *     sign-in costs 2 (a wrong-code attempt too).
 * The probe's sign-in IS P1's session; tokens are reused across cases; the
 * file runs with retries: 0 (a serial retry reruns beforeAll's sign-ins).
 *
 * Shared OTP budget (per runner IP, per 5 minutes), keep it current:
 *   customer/16-customer-account-api       11 sign-ins = 22
 *   customer/17-customer-account-wind       9 sign-ins = 18 on QA
 *   customer-lima/16-customer-account-lima  6 sign-ins = 12 (this file)
 *   customer-lima/12-rewards-otp            1 sign-in  =  2 (TC-L50)
 *   together                               27 sign-ins = 54 of 60 (each
 *                                          measured from the backend's
 *                                          http_request log, 2026-12-05)
 *   That 54 is the theoretical worst: all four files inside one 5-minute
 *   window. CI runs 2 workers in project order (customer -> customer-lima ->
 *   table-qr -> pos), so realistically E1 + E2 overlap (40) and TC-L50 may
 *   join them (about 42); the lima account file starts ~10 files later. POS
 *   combo-food / courier-contact (1 app sign-in each, 4 hits) run after
 *   table-qr, so the old "58" can't be assembled. A new OTP spec must still
 *   fit what is left of the 54.
 *
 * TC-2205 needs CUSTOMER_TOKEN_SECRET (the backend's secret, local only) to
 * mint the pre-deploy token shape; it skips without it. Never print it.
 */
import * as allure from "allure-js-commons";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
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
  ensureOrderingSlug,
  getMenuItemApi,
  keepTestData,
  legacyWebToken,
  placeCustomerOrderRaw,
  putGiftCardConfigAdminRaw,
  seedFundedGiftCard,
  setAvailability,
  setOpenAllDayHours,
  setRestaurantPublishedApi,
  updateDealRaw,
  updateOrderStatus,
  updateRestaurantSettingsApi,
  verifyRewardTokenRaw,
  type ApiMenuItem,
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
  LIMA_ORDERING_URL,
  recordGiftCardForCleanup,
} from "../../utils/testData";
import {
  limaAccountPage,
  limaOrderPage,
  limaSignInDialog,
  limaToken,
  limaUrl,
  looseItems,
  openLimaAccountMenu,
  readLimaCart,
  saveLimaSession,
  seedLimaSession,
} from "../../pages/lima/LimaAccount";
import { createLimaStorefrontPage } from "../../pages/lima/LimaStorefrontPage";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const TOKEN_SECRET = process.env.CUSTOMER_TOKEN_SECRET ?? "";

const PRICE = {
  burger: 10,
  soda: 3,
  shake: 4,
  shakeToday: 5,
  pie: 6,
  taco: 4,
  gone: 10,
  wrap: 10,
  fries: 2,
  combo: 11,
  cap: 6,
} as const;
const WELCOME_POINTS = 50;
const MEMBER_POINTS = 250;

type Json = Record<string, unknown>;

/** A response body for a failure message: its head and its tail. */
const show = (data: unknown): string => {
  const text = JSON.stringify(data) ?? "";
  return text.length <= 900
    ? text
    : `${text.slice(0, 400)} … ${text.slice(-500)}`;
};

/** A JWT's payload (no verification: the test only reads its own token). */
const jwtPayload = (token: string): Json =>
  JSON.parse(
    Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")
  ) as Json;

/**
 * Is the account build of lima deployed on this host? Every path of the SPA
 * answers 200, so read the bundle the tenant page loads: only the account
 * build carries the signed-out card's sentence.
 */
async function limaHasAccount(slug: string): Promise<boolean> {
  try {
    const html = await (await fetch(limaUrl(slug, "/menu"))).text();
    const src = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1];
    if (!src) return false;
    const js = await fetch(new URL(src, LIMA_ORDERING_URL));
    return js.ok && (await js.text()).includes("Sign in to see your orders");
  } catch {
    return false;
  }
}

/**
 * Sign-ins (send + verify) per phone on QA. No phone gets more than 2 sends.
 *   p1   web @A (the gate probe)    -> every P1 case                         1
 *   pm   UI @A, /account (TC-2200)  -> its member id feeds TC-2205           1
 *   pn   UI @A, gift card (TC-2201) -> TC-2204 same tab, TC-2222 joins,
 *                                      TC-2223 deletes                      1
 *   pw   UI @A, wrong code (TC-2203)                                       1
 *   pf   app @B + UI @B (TC-2202)   -> TC-2218, TC-2219, TC-2226           2
 *   total                                                                  6 = 12 hits
 */
test.describe("One customer account on the ordering site (template-lima) @customer-account", () => {
  // No retry: it would rerun beforeAll's sign-ins into QA's per-IP OTP
  // ceiling (header).
  test.describe.configure({ mode: "serial", retries: 0 });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenants)"
  );

  const runId = generateRunId();
  const slugA = `auto-acct-a-${runId}`;
  const slugB = `auto-acct-b-${runId}`;
  let released = false;
  let releaseDetail = "";
  let adminToken = "";
  // Restaurant A
  let ownerA = "";
  let rA = "";
  let programId = "";
  let programName = "";
  let groupA = "";
  const item = {} as Record<
    "burger" | "soda" | "shake" | "pie" | "taco" | "gone" | "wrap",
    ApiMenuItem
  >;
  let fries: Mod;
  let sideGroupId = "";
  let comboId = "";
  let comboName = "";
  let capId = "";
  let capName = "";
  const code = { s1: "", s2: "", ended: "" };
  const couponId = { s1: "", s2: "" };
  let endedCouponId = "";
  let uniqueCouponId = "";
  let oneTimeCodeId = "";
  // Restaurant B
  let ownerB = "";
  let rB = "";
  let nameB = "";
  let bItem: ApiMenuItem;
  let tzB = "America/New_York";

  // Customers
  const p1 = generateSeedPhone();
  let p1Web = "";
  const pm = generateSeedPhone();
  /** pm's reward member id, read from its UI sign-in token (TC-2200). */
  let pmMemberId = "";
  const pn = generateSeedPhone();
  /** pn's tab, signed in through the nav (TC-2201) and reused by TC-2204. */
  let pnContext: BrowserContext | undefined;
  let pnPage: Page | undefined;
  let pnToken = "";
  const pf = generateSeedPhone();
  let pfApp = "";
  let pfId = "";
  let pfAppOrder = "";
  /** pf's lima token at B, from its UI sign-in (TC-2202). */
  let pfWeb = "";

  const orders = {
    fillers: [] as string[],
    oneTime: "",
    ended: "",
    combo: "",
    cap: "",
    shared2: "",
    mixed: "",
    pieOnly: "",
    shared: "",
    initialized: "",
    atB: "",
  };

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
      lastName: `Lima${runId}`,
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

  let slotA = "";
  let slotB = "";
  let capSlotA = "";
  let capSlotB = "";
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
  const capDeal = (): Json => ({
    dealId: capId,
    quantity: 1,
    items: [
      {
        dealItemId: capSlotA,
        menuItemId: item.taco.id,
        menuItemName: item.taco.name,
        quantity: 1,
      },
      {
        dealItemId: capSlotB,
        menuItemId: item.soda.id,
        menuItemName: item.soda.name,
        quantity: 1,
      },
    ],
  });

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

  /** Open a lima page of `slug`, signed in at `rid` with `token` when given. */
  const open = async (
    page: Page,
    slug: string,
    path: string,
    session?: { rid: string; token: string; user?: unknown }
  ): Promise<void> => {
    if (session)
      await seedLimaSession(page, session.rid, session.token, session.user);
    await page.goto(limaUrl(slug, path), { waitUntil: "domcontentloaded" });
  };

  /** The order page of A, then Order Again (enabled once the menu is in). */
  const orderAgainFrom = async (page: Page, orderId: string) => {
    const view = limaOrderPage(page);
    if (!page.url().endsWith(`/account/orders/${orderId}`))
      await page.goto(limaUrl(slugA, `/account/orders/${orderId}`));
    await expect(view.header()).toBeVisible({ timeout: 20_000 });
    await expect(view.orderAgain()).toBeEnabled({ timeout: 20_000 });
    await view.orderAgain().click();
    return view;
  };
  const asP1 = () => ({ rid: rA, token: p1Web });
  const onCart = (slug: string) => new RegExp(`/${slug}/cart(\\?|$)`);

  /** Sign in through lima's dialog; resolves with the verify answer. */
  const signInThroughDialog = async (
    page: Page,
    phone: string,
    otp = CUSTOMER_TEST_OTP
  ) => {
    const verified = page.waitForResponse((r) =>
      r.url().endsWith("/login/verify-otp")
    );
    await limaSignInDialog(page).submit(phone, otp);
    return verified;
  };

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;

    // ── Restaurant A ────────────────────────────────────────────────────────
    const a = await createSecondOwner(adminToken, `${runId}lima`, {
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
    const savedSlug = await ensureOrderingSlug(
      adminToken,
      "restaurant",
      rA,
      slugA
    );
    expect(savedSlug, "restaurant A's ordering slug").toBe(slugA);

    programName = `AUTO Lima Account ${runId}`;
    const program = await createRewardProgramRaw(adminToken, {
      name: programName,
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
    // and this lima (its bundle has the account pages). Until both are there,
    // every case skips (RELEASED_ON_QA.oneCustomerAccount off) instead of
    // failing. The probe's sign-in is P1's session: no second sign-in.
    const probe = await probeOneCustomerAccountSignIn(rA, p1);
    const backend = probe.released;
    const limaAccount = await limaHasAccount(slugA);
    released = backend && limaAccount;
    releaseDetail = `backend ${backend ? "has" : "lacks"} it, lima ${
      limaAccount ? "has" : "lacks"
    } the account pages`;
    if (!released) return;
    p1Web = probe.token;

    const gc = await putGiftCardConfigAdminRaw(adminToken, rA, {
      isEnabled: true,
    });
    expect(gc.ok, show(gc.data)).toBe(true);

    groupA = (
      await createMenuGroupNamed(ownerA, `AUTO Lima Account ${runId}`, {
        restaurantId: rA,
      })
    ).id;
    const mk = (name: string, price: number) =>
      createMenuItemFull(ownerA, groupA, `${name} ${runId}`, price);
    item.burger = await mk("Burger", PRICE.burger);
    item.soda = await mk("Soda", PRICE.soda);
    item.shake = await mk("Shake", PRICE.shake);
    item.pie = await mk("Pie", PRICE.pie);
    item.taco = await mk("Taco", PRICE.taco);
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

    const twoItemCombo = (
      name: string,
      price: number,
      first: ApiMenuItem,
      second: ApiMenuItem
    ) =>
      createPromotionDeal(ownerA, rA, {
        name,
        dealType: "COMBO",
        dealPrice: price,
        applyMode: "AUTOMATIC",
        items: [first, second].map((it, i) => ({
          menuItemId: it.id,
          quantity: 1,
          role: "INCLUDED",
          isRequired: true,
          itemName: it.name,
          itemPrice: 0,
          sortOrder: i,
        })),
      } as Parameters<typeof createPromotionDeal>[2]);
    comboName = `AUTO Lima combo ${runId}`;
    const combo = await twoItemCombo(
      comboName,
      PRICE.combo,
      item.burger,
      item.soda
    );
    comboId = combo.id;
    slotA = slotId(combo, 0);
    slotB = slotId(combo, 1);
    capName = `AUTO Lima cap combo ${runId}`;
    const cap = await twoItemCombo(capName, PRICE.cap, item.taco, item.soda);
    capId = cap.id;
    capSlotA = slotId(cap, 0);
    capSlotB = slotId(cap, 1);

    const shared = async (tag: string) => {
      const c = `AUTOL${tag}${runId}`.toUpperCase();
      const made = await createCouponPromotion(ownerA, rA, {
        name: `AUTO lima ${tag} ${runId}`,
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
        description: `AUTO lima one-time ${runId}`,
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
    const b = await mintPhase4Tenant(runId, { label: "LimaAcctB" });
    ownerB = b.token;
    rB = b.restaurantId;
    tzB = b.timeZone;
    bItem = b.item;
    await updateRestaurantSettingsApi(ownerB, rB, { tax: 0 });
    await setOpenAllDayHours(ownerB, rB);
    await setRestaurantPublishedApi(adminToken, rB, true);
    expect(
      await ensureOrderingSlug(adminToken, "restaurant", rB, slugB),
      "restaurant B's ordering slug"
    ).toBe(slugB);
    const bInfo = await apiRequestRaw<{ restaurant?: { name?: string } }>(
      "GET",
      `/api/order/restaurantId/${rB}`
    );
    nameB = bInfo.data.restaurant?.name ?? "";
    expect(nameB, show(bInfo.data)).toBeTruthy();

    // ── Customers ──────────────────────────────────────────────────────────
    await seedRewardMember(
      adminToken,
      rA,
      pm,
      MEMBER_POINTS,
      "",
      `AUTO Member ${runId}`
    );
    // pf: the app door at B, and an order placed through it (F14). Its
    // website sign-in at B is TC-2202's UI case.
    const app = signedIn(await appSignInRaw(pf, rB), "pf app sign-in");
    pfApp = app.token;
    pfId = app.customer!.id;
    pfAppOrder = await place(
      pfApp,
      rB,
      ownerB,
      orderBody(pf, [{ item: bItem }])
    );

    // ── P1's orders, oldest first ──────────────────────────────────────────
    const at = (body: Json, confirm = true) =>
      place(p1Web, rA, ownerA, body, confirm);
    orders.atB = await place(
      p1Web,
      rB,
      ownerB,
      orderBody(p1, [{ item: bItem }])
    );
    for (let i = 0; i < 4; i++)
      orders.fillers.push(await at(orderBody(p1, [{ item: item.burger }])));
    orders.oneTime = await at(
      orderBody(p1, [{ item: item.burger }], {
        couponId: uniqueCouponId,
        couponCodeId: oneTimeCodeId,
      })
    );
    orders.ended = await at(
      orderBody(p1, [{ item: item.burger }], { couponId: endedCouponId })
    );
    orders.combo = await at(
      orderBody(p1, [], {
        subtotal: PRICE.burger + PRICE.soda,
        total: PRICE.burger + PRICE.soda,
        orderDeals: [comboDeal()],
      })
    );
    // Two copies of the cap combo (the limit comes after, below).
    orders.cap = await at(
      orderBody(p1, [], {
        subtotal: 2 * PRICE.cap,
        total: 2 * PRICE.cap,
        orderDeals: [capDeal(), capDeal()],
      })
    );
    orders.shared2 = await at(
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
      orderBody(p1, mixedLines, {
        subtotal: mixedFood,
        total: mixedFood,
        orderDeals: [comboDeal()],
      })
    );
    orders.pieOnly = await at(orderBody(p1, [{ item: item.pie }]));
    orders.shared = await at(
      orderBody(p1, [{ item: item.burger }], { couponId: couponId.s1 })
    );
    // A pre-payment placeholder: never confirmed, never in history.
    orders.initialized = await at(orderBody(p1, [{ item: item.soda }]), false);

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
    const limited = await updateDealRaw(ownerA, capId, { maxPerOrder: 1 });
    expect(limited.status, show(limited.data)).toBe(200);
  });

  test.afterAll(async () => {
    if (pnContext) await pnContext.close().catch(() => {});
    // Best-effort: archiving each throwaway restaurant takes its menu, deals,
    // codes, slug and orders with it. Customers have no delete endpoint
    // (seeded customers stay, like every seeded order's). KEEP_TEST_DATA
    // keeps all.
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
    await allure.label("feature", "One customer account (ordering site)");
  });

  // ── F1 Sign in ─────────────────────────────────────────────────────────────
  test.describe("F1 sign in on lima", () => {
    test("TC-2200: F1 a member signs in from /account: the prompt closes and reopens, the account opens, the nav menu shows the points", async ({
      page,
    }) => {
      await open(page, slugA, "/account");
      const dialog = limaSignInDialog(page).dialog();
      const view = limaAccountPage(page);
      // Signed out: the closable prompt and the inline card; nothing asked.
      await expect(dialog).toBeVisible({ timeout: 20_000 });
      await expect(view.signInCard()).toContainText(
        "Sign in to see your orders"
      );
      await expect(view.orders()).toHaveCount(0);
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toBeHidden();
      await expect(view.signInCard()).toBeVisible();
      await view.signInCard().getByRole("button", { name: "Sign in" }).click();
      await expect(dialog).toBeVisible();

      const verified = await signInThroughDialog(page, pm);
      expect(verified.status()).toBe(200);
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(view.title()).toBeVisible({ timeout: 20_000 });
      await expect(view.orders()).toContainText(
        "You haven't placed an order yet.",
        { timeout: 20_000 }
      );
      const token = await limaToken(page, rA);
      expect(token, "the session is saved in A's namespace").toBeTruthy();
      pmMemberId = String(jwtPayload(token!).rewardMemberId ?? "");
      expect(pmMemberId, "a member's token carries its member id").toBeTruthy();

      const menu = await openLimaAccountMenu(page);
      await expect(menu).toContainText("Points");
      await expect(menu).toContainText(MEMBER_POINTS.toLocaleString("en-US"));
      await expect(
        menu.getByRole("menuitem", { name: "My Rewards" })
      ).toBeVisible();
    });

    test("TC-2201: F1 a non-member signs in from the gift-card page (straight to the code, no enroll step): no points, Join rewards offered, the Account link opens the account", async ({
      browser,
    }) => {
      // The gift-card page's "Sign In" opens GiftCardAuthDialog, the only
      // dialog that still holds an enroll step ("Create Account" / "Sign Up &
      // Continue", shown when a send is refused as "not a member"). pn is a
      // non-member, so an enroll step that comes back for everyone shows
      // here (checked by mutation, fix round 1). Limit: this page passes the
      // dialog no rewardProgramId, and today's enroll switch needs one, so a
      // switch gated on the program id is only reachable from /claim (receipt
      // claim), which this file doesn't drive. The nav's own Login → Go path
      // is TC-L50 (12-rewards-otp).
      pnContext = await browser.newContext();
      pnPage = await pnContext.newPage();
      const page = pnPage;
      const lima = createLimaStorefrontPage(page);
      await open(page, slugA, "/gift-cards");
      await expect(
        page.getByRole("heading", { name: "Choose an amount" })
      ).toBeVisible({ timeout: 20_000 });
      // "For myself" is the default; signed out it offers Sign In.
      await expect(
        page.getByText("Sign in to add this card to your account.")
      ).toBeVisible();
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      // Its subtitle changes per step, so hold the one open dialog itself.
      const dialog = page.getByRole("dialog");
      await expect(dialog).toHaveCount(1, { timeout: 15_000 });
      await expect(dialog).toContainText(
        "Enter your phone number to sign in or create an account"
      );
      await dialog.getByLabel("Phone Number").fill(pn);
      const sent = page.waitForResponse((r) =>
        r.url().endsWith("/login/send-otp")
      );
      await dialog
        .getByRole("button", { name: "Send Verification Code" })
        .click();
      expect((await sent).status()).toBe(200);
      // Straight to the code step: no enroll form, ever.
      await expect(dialog.getByPlaceholder("000000")).toBeVisible({
        timeout: 15_000,
      });
      await expect(dialog).toContainText(/Code sent to/);
      await expect(page.getByText("Create Account")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /Sign Up & Continue/i })
      ).toHaveCount(0);
      await expect(dialog.getByLabel("First Name")).toHaveCount(0);

      const verified = page.waitForResponse((r) =>
        r.url().endsWith("/login/verify-otp")
      );
      await dialog.getByPlaceholder("000000").fill(CUSTOMER_TEST_OTP);
      await dialog.getByRole("button", { name: "Verify Code" }).click();
      const answer = await verified;
      expect(answer.status()).toBe(200);
      const body = (await answer.json()) as {
        isMember?: boolean;
        customer?: { member?: unknown };
      };
      expect(body.isMember).toBe(false);
      expect(body.customer?.member ?? null).toBeNull();
      // Signed in: the dialog's Welcome step. Its 1.5 s auto-close never
      // fires (lima GiftCardAuthDialog: the timer's effect is cleaned up by
      // its own setStep("success"); on main since 2026-03), so the customer
      // taps Done. If that auto-close is ever fixed, the dialog may be gone
      // before the click; both end with it closed.
      await expect(dialog).toContainText("Welcome!", { timeout: 15_000 });
      const done = dialog.getByRole("button", { name: "Done" });
      if (await done.isVisible()) await done.click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      // Back on the gift-card page, signed in: the prompt is gone.
      await expect(
        page.getByText("Sign in to add this card to your account.")
      ).toHaveCount(0);
      pnToken = (await limaToken(page, rA)) ?? "";
      expect(pnToken).toBeTruthy();

      const menu = await openLimaAccountMenu(page);
      await expect(menu).not.toContainText("Points");
      await expect(
        menu.getByRole("menuitem", { name: "Join rewards" })
      ).toBeVisible();
      await expect(
        menu.getByRole("menuitem", { name: "My Rewards" })
      ).toHaveCount(0);
      await page.keyboard.press("Escape");

      await lima.navLink("Account").click();
      await expect(page).toHaveURL(new RegExp(`/${slugA}/account$`));
      await expect(limaAccountPage(page).orders()).toContainText(
        "You haven't placed an order yet.",
        { timeout: 20_000 }
      );
    });

    test("TC-2202: F1 a restaurant with no rewards program: the customer signs in all the same, with nothing to join", async ({
      page,
    }) => {
      await open(page, slugB, "/account");
      const dialog = limaSignInDialog(page).dialog();
      await expect(dialog).toBeVisible({ timeout: 20_000 });
      const verified = await signInThroughDialog(page, pf);
      expect(verified.status()).toBe(200);
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(limaAccountPage(page).title()).toBeVisible({
        timeout: 20_000,
      });
      pfWeb = (await limaToken(page, rB)) ?? "";
      expect(pfWeb).toBeTruthy();
      const verify = await verifyRewardTokenRaw(pfWeb, rB);
      expect(verify.status, show(verify.data)).toBe(200);
      expect(verify.data.hasRewardProgram).toBe(false);
      expect(verify.data.isMember).toBe(false);
      // What the customer sees: signed in, no points, nothing to join.
      const menu = await openLimaAccountMenu(page);
      await expect(menu).toContainText("Account");
      await expect(menu).not.toContainText("Points");
      await expect(
        menu.getByRole("menuitem", { name: /Join rewards|My Rewards/ })
      ).toHaveCount(0);
    });

    test("TC-2203: F1 a wrong code is refused: the dialog stays on the code step and nothing is saved", async ({
      page,
    }) => {
      await open(page, slugA, "/account");
      const dialog = limaSignInDialog(page).dialog();
      await expect(dialog).toBeVisible({ timeout: 20_000 });
      const refused = await signInThroughDialog(
        page,
        generateSeedPhone(),
        "000000"
      );
      expect(refused.status()).toBe(400);
      const message = String(
        ((await refused.json()) as { message?: string }).message ?? ""
      );
      expect(message, "the server's refusal").toBeTruthy();
      await expect(
        dialog.getByRole("alert").filter({ hasText: message })
      ).toBeVisible({ timeout: 15_000 });
      await expect(dialog.getByPlaceholder("000000")).toBeVisible();
      await expect(limaAccountPage(page).title()).toHaveCount(0);
      expect(await limaToken(page, rA)).toBeNull();
    });
  });

  // ── F2 The session ─────────────────────────────────────────────────────────
  test.describe("F2 the lima session", () => {
    test("TC-2204: F2 the UI session survives a reload; Sign out ends it and /account asks to sign in again", async () => {
      test.skip(!pnPage, "TC-2201 did not leave a signed-in tab");
      const page = pnPage!;
      const view = limaAccountPage(page);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(new RegExp(`/${slugA}/account$`));
      await expect(view.title()).toBeVisible({ timeout: 20_000 });
      await expect(view.orders()).toBeVisible();
      expect(await limaToken(page, rA)).toBe(pnToken);

      await view.signOut().click();
      await expect(page).not.toHaveURL(/\/account$/, { timeout: 15_000 });
      expect(page.url()).toContain(`/${slugA}`);
      expect(await limaToken(page, rA)).toBeNull();
      await page.goto(limaUrl(slugA, "/account"));
      await expect(view.signInCard()).toBeVisible({ timeout: 20_000 });
      await expect(view.orders()).toHaveCount(0);
    });

    test("TC-2205: F2 a session saved before the deploy (member id only) still opens the account", async ({
      page,
    }) => {
      test.skip(
        !TOKEN_SECRET,
        "CUSTOMER_TOKEN_SECRET not set: the old token shape can only be minted with the backend's secret"
      );
      test.skip(!pmMemberId, "TC-2200 did not read pm's member id");
      const old = legacyWebToken(TOKEN_SECRET, {
        type: "reward_customer",
        phone: pm,
        rewardMemberId: pmMemberId,
        rewardProgramId: programId,
      });
      // What an older lima build saved beside that token: the reward member
      // and its program, with no isMember and no customerId (lima's pre-
      // account shape). The balance is stale on purpose: the account must
      // show the server's 250, read back through verify-reward-token.
      const oldUser = {
        member: {
          id: pmMemberId,
          phone: pm,
          rewardProgramId: programId,
          currentPointBalance: 7,
          totalPointsEarned: 7,
          totalPointsRedeemed: 0,
          isActive: true,
        },
        program: {
          id: programId,
          name: programName,
          isActive: true,
          pointsPerDollar: 1,
          pointsPerRedemption: 100,
          redemptionValue: 5,
          minimumRedemption: 100,
          welcomeBonusPoints: 50,
        },
      };
      await open(page, slugA, "/account", {
        rid: rA,
        token: old,
        user: oldUser,
      });
      const view = limaAccountPage(page);
      await expect(view.title()).toBeVisible({ timeout: 20_000 });
      await expect(view.orders()).toContainText(
        "You haven't placed an order yet.",
        { timeout: 20_000 }
      );
      const menu = await openLimaAccountMenu(page);
      await expect(menu).toContainText(MEMBER_POINTS.toLocaleString("en-US"));
    });
  });

  // ── F3 Order history ───────────────────────────────────────────────────────
  test.describe("F3 order history", () => {
    test("TC-2206: F3 /account lists only this restaurant's orders, newest first, ten at a time with Load more", async ({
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
      // Newest first on its own terms, not only "the UI matches the API":
      // shared was placed last, and createdAt never rises down the list.
      expect(expected[0]).toBe(orders.shared);
      const times = (api.data.orders ?? []).map((o) =>
        Date.parse(String((o as { createdAt?: string }).createdAt))
      );
      expect(times.every((t) => Number.isFinite(t))).toBe(true);
      expect(times).toEqual([...times].sort((x, y) => y - x));

      await open(page, slugA, "/account", asP1());
      const view = limaAccountPage(page);
      await expect(view.orderRows()).toHaveCount(10, { timeout: 20_000 });
      await expect(view.loadMore()).toBeVisible();
      await view.loadMore().click();
      await expect(view.orderRows()).toHaveCount(12, { timeout: 20_000 });
      await expect(view.loadMore()).toHaveCount(0);
      const hrefs = await view
        .orderRows()
        .evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
      // Rows link inside the tenant's basename.
      expect(hrefs).toEqual(
        expected.map((id) => `/${slugA}/account/orders/${id}`)
      );
      // Each row names the daily Order # (never the receipt as Order #).
      const first = (api.data.orders ?? [])[0]!;
      await expect(view.orderRows().first()).toContainText(
        `Order #${first.orderNumber}`
      );
    });
  });

  // ── F4 Order detail ────────────────────────────────────────────────────────
  test.describe("F4 order detail", () => {
    test("TC-2207: F4 a combo order's page: Order # and Receipt #, the combo with its food, the money breakdown", async ({
      page,
    }) => {
      const api = await customerOrdersRaw(p1Web, {
        restaurantId: rA,
        limit: 50,
      });
      const row = (api.data.orders ?? []).find((o) => o.id === orders.combo)!;
      expect(row, "combo order in history").toBeTruthy();
      expect(row.receiptNumber, "receiptNumber on the order").toBeTruthy();

      await open(page, slugA, `/account/orders/${orders.combo}`, asP1());
      const view = limaOrderPage(page);
      await expect(view.header()).toBeVisible({ timeout: 20_000 });
      await expect(view.header().getByRole("heading")).toHaveText(
        `Order #${row.orderNumber} · Receipt #${row.receiptNumber}`
      );
      await expect(view.items()).toContainText(comboName);
      await expect(view.items()).toContainText(item.burger.name);
      await expect(view.items()).toContainText(item.soda.name);
      await expect(view.summary()).toContainText("Subtotal");
      await expect(view.summary()).toContainText("Total");
      await expect(view.summary()).toContainText(`$${PRICE.combo.toFixed(2)}`);
    });
  });

  // ── F5 Order Again ─────────────────────────────────────────────────────────
  test.describe("F5 Order Again", () => {
    test("TC-2208: F5 what can't come back is named (deleted, 86'd, option gone, combo gone); the rest goes to the cart at today's price", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.mixed}`, asP1());
      const view = await orderAgainFrom(page, orders.mixed);
      const review = view.review();
      await expect(review).toBeVisible({ timeout: 20_000 });
      await expect(review).toContainText("Some items can't be added");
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
      await expect(review).toContainText(
        "The remaining 1 will be added to your cart."
      );
      await review.getByRole("button", { name: "Continue" }).click();
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });
      const cart = await readLimaCart(page, rA);
      expect(cart?.deals ?? []).toEqual([]);
      expect(
        cart?.items.map((i) => ({ id: i.menuItemId, price: i.price }))
      ).toEqual([{ id: item.shake.id, price: PRICE.shakeToday }]);
      await expect(page.getByText(item.shake.name).first()).toBeVisible();
    });

    test("TC-2209: F5 an order with nothing left to bring back says Nothing to order again and leaves the cart alone", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.pieOnly}`, asP1());
      const view = await orderAgainFrom(page, orders.pieOnly);
      await expect(view.nothing()).toBeVisible({ timeout: 20_000 });
      await expect(view.nothing()).toContainText("Nothing to order again");
      await expect(view.nothing()).toContainText(
        `${item.pie.name} (out of stock)`
      );
      await expect(page).toHaveURL(/\/account\/orders\//);
      const cart = await readLimaCart(page, rA);
      expect(cart?.items ?? []).toEqual([]);
      expect(cart?.deals ?? []).toEqual([]);
    });

    test("TC-2210: F5 a combo now limited per order: the copies that fit are added and the rest named", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.cap}`, asP1());
      // KNOWN BUG (lima capDeals, orderAgain.ts): each copy of a deal is its
      // own entry, so the over-cap copy is reported as "None of the 1 you
      // ordered" although 2 were ordered. This pins TODAY's wording; when
      // capDeals groups copies by deal (final wave) the expected text must
      // become "We added 1 of the 2 you ordered." (the cart check stays).
      const view = await orderAgainFrom(page, orders.cap);
      const done = view.done();
      await expect(done).toBeVisible({ timeout: 20_000 });
      await expect(done).toContainText("Added to your cart.");
      await expect(
        done
          .getByRole("alert")
          .filter({ hasText: `Only 1 of ${capName} can be in one order.` })
      ).toHaveText(
        `Only 1 of ${capName} can be in one order. None of the 1 you ordered were added.`
      );
      // A notice keeps the customer on the page until they go to the cart.
      await expect(page).toHaveURL(/\/account\/orders\//);
      const cart = await readLimaCart(page, rA);
      expect(cart?.deals.map((d) => [d.dealId, d.quantity])).toEqual([
        [capId, 1],
      ]);
      await done.getByRole("link", { name: "Go to cart" }).click();
      await expect(page).toHaveURL(onCart(slugA));
    });

    test("TC-2211: F5 an order placed at another restaurant names that restaurant and offers no Order Again", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.atB}`, asP1());
      const view = limaOrderPage(page);
      await expect(view.header()).toBeVisible({ timeout: 20_000 });
      await expect(view.elsewhere()).toHaveText(
        `This order was placed at ${nameB}.`
      );
      await expect(view.orderAgain()).toHaveCount(0);
    });
  });

  // ── F6 Order Again and the order's code ────────────────────────────────────
  test.describe("F6 Order Again's code", () => {
    test("TC-2212: F6 a live shared code from the order is applied again on the way to the cart", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.shared}`, asP1());
      await orderAgainFrom(page, orders.shared);
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });
      const cart = await readLimaCart(page, rA);
      expect(cart?.coupon?.code).toBe(code.s1);
      expect(looseItems(cart).map((i) => i.menuItemId)).toEqual([
        item.burger.id,
      ]);
      await expect(page.getByText(code.s1).first()).toBeVisible({
        timeout: 20_000,
      });
    });

    test("TC-2213: F6 an ended code is explained with the server's reason; the food is still added", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.ended}`, asP1());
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
      const cart = await readLimaCart(page, rA);
      expect(cart?.coupon ?? null).toBeNull();
      expect(looseItems(cart).map((i) => i.menuItemId)).toEqual([
        item.burger.id,
      ]);
      await done.getByRole("link", { name: "Go to cart" }).click();
      await expect(page).toHaveURL(onCart(slugA));
    });

    test("TC-2214: F6 a code that can't be checked right now is named, to add at checkout; the food is added", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.shared}`, asP1());
      // The redeem check never gets an answer (a dropped connection).
      await page.route("**/api/promotions/redeem-code", (route) =>
        route.abort("connectionfailed")
      );
      const view = await orderAgainFrom(page, orders.shared);
      const done = view.done();
      await expect(done).toBeVisible({ timeout: 20_000 });
      await expect(done).toContainText("Added to your cart.");
      await expect(done).toContainText(
        `We couldn't check your code ${code.s1}. You can add it at checkout.`
      );
      await expect(done.getByTestId("order-again-reason")).toHaveCount(0);
      const cart = await readLimaCart(page, rA);
      expect(cart?.coupon ?? null).toBeNull();
      expect(looseItems(cart).map((i) => i.menuItemId)).toEqual([
        item.burger.id,
      ]);
    });

    test("TC-2215: F6 a one-time code is never reapplied and nothing is said about it", async ({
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

      let redeemAsked = false;
      page.on("request", (r) => {
        if (r.url().includes("/api/promotions/redeem-code")) redeemAsked = true;
      });
      await open(page, slugA, `/account/orders/${orders.oneTime}`, asP1());
      await orderAgainFrom(page, orders.oneTime);
      // Straight to the cart: no notice was shown.
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });
      const cart = await readLimaCart(page, rA);
      expect(cart?.coupon ?? null).toBeNull();
      expect(looseItems(cart).map((i) => i.menuItemId)).toEqual([
        item.burger.id,
      ]);
      expect(redeemAsked, "the one-time code is never even checked").toBe(
        false
      );
    });
  });

  // ── F7 Into a cart that has items ──────────────────────────────────────────
  test.describe("F7 Order Again into a cart with items", () => {
    test("TC-2216: F7 Add keeps the cart's items and its own code; the old order's code is not swapped in", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.shared}`, asP1());
      await orderAgainFrom(page, orders.shared);
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });
      expect((await readLimaCart(page, rA))?.coupon?.code).toBe(code.s1);

      const view = await orderAgainFrom(page, orders.shared2);
      await expect(view.choose()).toBeVisible({ timeout: 20_000 });
      await expect(view.choose()).toContainText(
        "You already have items in your cart"
      );
      await view.choose().getByRole("button", { name: "Add to cart" }).click();
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });
      const cart = await readLimaCart(page, rA);
      expect(cart?.coupon?.code).toBe(code.s1);
      expect(
        looseItems(cart)
          .map((i) => i.menuItemId)
          .sort()
      ).toEqual([item.burger.id, item.soda.id].sort());
    });

    test("TC-2217: F7 Replace swaps the cart for the order, and brings the order's own code", async ({
      page,
    }) => {
      await open(page, slugA, `/account/orders/${orders.shared}`, asP1());
      await orderAgainFrom(page, orders.shared);
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });

      const view = await orderAgainFrom(page, orders.shared2);
      await expect(view.choose()).toBeVisible({ timeout: 20_000 });
      await view.choose().getByRole("button", { name: "Replace cart" }).click();
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });
      const cart = await readLimaCart(page, rA);
      expect(looseItems(cart).map((i) => i.menuItemId)).toEqual([item.soda.id]);
      expect(cart?.coupon?.code).toBe(code.s2);
    });
  });

  // ── F8 Profile ─────────────────────────────────────────────────────────────
  test.describe("F8 profile", () => {
    test("TC-2218: F8 name and email saved on /account show on the app door; an app edit shows on lima", async ({
      page,
    }) => {
      test.skip(!pfWeb, "TC-2202 did not leave a lima session at B");
      const email = `limaacct-${runId}@restaunax-test.com`;
      await open(page, slugB, "/account", { rid: rB, token: pfWeb });
      const profile = limaAccountPage(page).profile();
      await expect(profile).toBeVisible({ timeout: 20_000 });
      await profile.getByLabel("First name").fill("Limey");
      await profile.getByLabel("Last name").fill(`Lima${runId}`);
      await profile.getByLabel("Email").fill(email);
      await profile.getByRole("button", { name: "Save" }).click();
      await expect(profile.getByRole("status")).toHaveText(
        "Your details are saved."
      );

      const app = await apiRequestRaw<{ customer?: Json }>(
        "POST",
        "/login/mobile/verify-token",
        { token: pfApp, restaurantId: rB }
      );
      expect(app.status, show(app.data)).toBe(200);
      expect(app.data.customer?.id, "one customer behind both doors").toBe(
        pfId
      );
      expect(app.data.customer?.firstName).toBe("Limey");
      expect(app.data.customer?.lastName).toBe(`Lima${runId}`);
      expect(app.data.customer?.email).toBe(email);

      const back = await customerProfileRaw(pfApp, { firstName: "Appy" });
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
    test("TC-2219: F9 the app's saved addresses (added, edited) are lima's; Make default and Remove there show in the app", async ({
      page,
    }) => {
      test.skip(!pfWeb, "TC-2202 did not leave a lima session at B");
      const at = { restaurantId: rB };
      const add = async (street: string, isDefault: boolean) => {
        const res = await customerAddressesRaw(pfApp, {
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
      const edit = await customerAddressesRaw(pfApp, {
        ...at,
        method: "PUT",
        addressId: id2,
        body: { label: two, street: two },
      });
      expect(edit.status, show(edit.data)).toBe(200);

      await open(page, slugB, "/account", { rid: rB, token: pfWeb });
      const list = limaAccountPage(page).addresses();
      const row = (street: string) =>
        list.getByRole("listitem").filter({ hasText: street });
      await expect(row(one)).toBeVisible({ timeout: 20_000 });
      await expect(row(two)).toBeVisible();
      await expect(row(one)).toContainText("Default");
      await expect(row(two)).not.toContainText("Default");

      await row(two).getByRole("button", { name: "Make default" }).click();
      await expect(row(two)).toContainText("Default", { timeout: 15_000 });
      await expect(
        row(one).getByRole("button", { name: "Make default" })
      ).toBeVisible();
      await row(one).getByRole("button", { name: "Remove" }).click();
      await expect(row(one)).toHaveCount(0, { timeout: 15_000 });

      const app = await customerAddressesRaw(pfApp, at);
      expect(app.status, show(app.data)).toBe(200);
      expect((app.data.addresses ?? []).map((a) => a.id)).toEqual([id2]);
      expect(app.data.addresses![0]!.isDefault).toBe(true);
      expect(id1).toBeTruthy();
    });
  });

  // ── F10 Reservations ───────────────────────────────────────────────────────
  test.describe("F10 reservations", () => {
    test("TC-2220: F10 an upcoming booking is listed on the restaurant's /account with its Manage link; not on another restaurant's", async ({
      page,
    }) => {
      const booked = await createPublicReservationRaw(rB, {
        partySize: 2,
        scheduledAt: atLocal(tzB, localDateKey(tzB, 1), "18:00"),
        guestName: `Lima Guest ${runId}`,
        guestPhone: p1,
      });
      expect(booked.status, show(booked.data)).toBe(201);

      await open(page, slugB, "/account", { rid: rB, token: p1Web });
      const view = limaAccountPage(page);
      const list = view.reservations();
      await expect(list).toBeVisible({ timeout: 20_000 });
      await expect(list).toContainText("Upcoming reservations");
      await expect(list).toContainText("Party of 2");
      // The router link carries the tenant's basename.
      await expect(list.getByRole("link", { name: "Manage" })).toHaveAttribute(
        "href",
        new RegExp(`^/${slugB}/reservations/manage/[^/]+$`)
      );
      // B's own site lists B's order only (none of A's).
      await expect(view.orderRows()).toHaveCount(1, { timeout: 20_000 });
      await expect(view.orderRows().first()).toHaveAttribute(
        "href",
        `/${slugB}/account/orders/${orders.atB}`
      );

      // A's list really loaded (200, scoped to A) and is empty: no section.
      const atA = page.waitForResponse(
        (r) =>
          r.url().includes("/api/mobile/customer/reservations") &&
          r.url().includes(`restaurantId=${rA}`)
      );
      await saveLimaSession(page, rA, p1Web);
      await page.goto(limaUrl(slugA, "/account"));
      const resA = await atA;
      expect(resA.status()).toBe(200);
      const bodyA = (await resA.json()) as { data?: unknown[] };
      expect(bodyA.data ?? []).toEqual([]);
      await expect(view.orderRows().first()).toBeVisible({ timeout: 20_000 });
      await expect(view.reservations()).toHaveCount(0);
    });
  });

  // ── F12 Rewards ────────────────────────────────────────────────────────────
  test.describe("F12 rewards for a non-member", () => {
    test("TC-2221: F12 a signed-in non-member at checkout: Join offered, no points or Redeem; a guest's checkout reads Have an account? Sign in", async ({
      page,
      browser,
    }) => {
      await open(page, slugA, `/account/orders/${orders.fillers[0]}`, asP1());
      await orderAgainFrom(page, orders.fillers[0]!);
      await expect(page).toHaveURL(onCart(slugA), { timeout: 20_000 });
      await page.goto(limaUrl(slugA, "/checkout"));
      await expect(
        page.getByRole("heading", { name: "Complete Your Order" })
      ).toBeVisible({ timeout: 20_000 });
      // The enrollment card: the program by name and an explicit Join switch.
      await expect(page.getByText(programName).first()).toBeVisible({
        timeout: 20_000,
      });
      await expect(
        page.getByText(`Join the ${programName} to start earning points`)
      ).toBeVisible();
      await expect(page.getByLabel("Join Program")).not.toBeChecked();
      // No member dashboard: no points to spend, nothing to redeem.
      await expect(page.getByText("Current Points")).toHaveCount(0);
      await expect(page.getByRole("button", { name: /Redeem/ })).toHaveCount(0);
      await expect(page.getByText("Have an account? Sign in")).toHaveCount(0);

      // A guest at the same checkout is offered the sign-in, program or not.
      const guest = await browser.newContext();
      try {
        const g = await guest.newPage();
        const lima = createLimaStorefrontPage(g);
        await lima.gotoMenu(slugA);
        await lima.openItemModal(item.burger.name);
        await lima.clickAddToCart();
        await g.goto(limaUrl(slugA, "/checkout"));
        await expect(g.getByText("Have an account? Sign in")).toBeVisible({
          timeout: 20_000,
        });
      } finally {
        await guest.close();
      }
    });

    test("TC-2222: F12 a non-member joins from the nav and sees the welcome points", async ({
      page,
    }) => {
      test.skip(!pnToken, "TC-2201 did not leave a signed-in session");
      await open(page, slugA, "/menu", { rid: rA, token: pnToken });
      const menu = await openLimaAccountMenu(page);
      await menu.getByRole("menuitem", { name: "Join rewards" }).click();
      const join = page
        .getByRole("dialog")
        .filter({ hasText: `Join ${programName}` });
      await expect(join).toBeVisible({ timeout: 20_000 });
      await expect(join).toContainText(
        "Earn points on every order. It's free."
      );
      await join.getByLabel("First name").fill("Joiner");
      await join.getByLabel("Last name").fill(`Lima${runId}`);
      await join
        .getByLabel("Email")
        .fill(`limajoin-${runId}@restaunax-test.com`);
      await join.getByRole("button", { name: "Join rewards" }).click();
      // The same dialog now shows the member's rewards.
      const mine = page.getByRole("dialog").filter({ hasText: "My Rewards" });
      await expect(mine.getByTestId("rewards-current-points")).toHaveText(
        String(WELCOME_POINTS),
        { timeout: 20_000 }
      );
      const verify = await verifyRewardTokenRaw(pnToken, rA);
      expect(verify.data.isMember).toBe(true);
    });
  });

  // ── F11 Delete account ─────────────────────────────────────────────────────
  test.describe("F11 delete account", () => {
    test("TC-2223: F11 Delete my account asks to confirm, files the request and signs the customer out", async ({
      page,
    }) => {
      // pn (TC-2201/2204/2222) is done with: delete that account, no new
      // sign-in.
      test.skip(!pnToken, "TC-2201 did not leave a signed-in session");
      await open(page, slugA, "/account", { rid: rA, token: pnToken });
      const section = limaAccountPage(page).deleteSection();
      await expect(section).toBeVisible({ timeout: 20_000 });
      await section.getByRole("button", { name: "Delete my account" }).click();
      await expect(
        page.getByText("Are you sure you want to delete your account?")
      ).toBeVisible();
      const answer = page.waitForResponse(
        (r) =>
          r.url().includes("/api/mobile/customer/account") &&
          r.request().method() === "DELETE"
      );
      await page
        .getByRole("button", { name: "Yes, delete my account" })
        .click();
      const res = await answer;
      expect(res.status()).toBe(200);
      const { confirmationCode } = (await res.json()) as {
        confirmationCode?: string;
      };
      expect(confirmationCode).toBeTruthy();
      await expect(page).not.toHaveURL(/\/account$/, { timeout: 15_000 });
      expect(page.url()).toContain(`/${slugA}`);
      expect(await limaToken(page, rA)).toBeNull();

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
    test("TC-2224: F13 a lima-signed-in customer links a gift card by code and sees it under Your cards", async ({
      page,
    }) => {
      const card = await seedFundedGiftCard(adminToken, rA, 25);
      recordGiftCardForCleanup(card.id);
      await open(page, slugA, "/gift-cards", asP1());
      const yours = page.getByRole("heading", { name: "Your cards" });
      await expect(yours).toBeVisible({ timeout: 20_000 });
      await page.getByRole("button", { name: "Link a card" }).click();
      const dialog = page.getByRole("dialog", { name: "Link a gift card" });
      await dialog.getByLabel("Gift card code").fill(card.code);
      await dialog.getByRole("button", { name: "Link", exact: true }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      // The card's own row (an <li> under Your cards), found by its last 4.
      const row = page
        .getByRole("listitem")
        .filter({ hasText: card.code.slice(-4) });
      await expect(row).toHaveCount(1, { timeout: 20_000 });
      await expect(row).toContainText("$25.00");
      await expect(row).toContainText("Active");
    });

    test("TC-2225: F13 a gift-card purchase by a signed-in non-member skips the enroll step", async ({
      page,
    }) => {
      // The premise: P1 is still not a member of A's program.
      const premise = await verifyRewardTokenRaw(p1Web, rA);
      expect(premise.status, show(premise.data)).toBe(200);
      expect(premise.data.isMember).toBe(false);
      // A signed-in buyer never sees GiftCardAuthDialog (the enroll step's
      // only home); that dialog's no-enroll case is TC-2201's sign-in.
      await open(page, slugA, "/gift-cards", asP1());
      await expect(
        page.getByRole("heading", { name: "Choose an amount" })
      ).toBeVisible({ timeout: 20_000 });
      await page
        .getByRole("group", { name: "Gift card amount" })
        .getByRole("button")
        .first()
        .click();
      // Signed in: "For myself" asks for no sign-in, only where to send it.
      await expect(
        page.getByText("Sign in to add this card to your account.")
      ).toHaveCount(0);
      const self = page.getByLabel(/Email to send your card to/);
      if (await self.isVisible())
        await self.fill(`limagift-${runId}@restaunax-test.com`);
      const intent = page.waitForRequest((r) =>
        r.url().includes("/api/stripe/gift-card-payment-intent")
      );
      await page.getByRole("button", { name: /^Continue/ }).click();
      // Straight to payment: the intent is requested, no dialog opened.
      const sent = (await intent).postDataJSON() as {
        recipientEmail?: string;
      };
      expect(sent.recipientEmail).toBeTruthy();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByText(/Sign Up & Continue/i)).toHaveCount(0);
      await expect(page.getByText("Create Account")).toHaveCount(0);
    });
  });

  // ── F14 One account ────────────────────────────────────────────────────────
  test.describe("F14 one account through both doors", () => {
    test("TC-2226: F14 an order placed in the app is in lima's history after a lima sign-in with the same phone; same customer", async ({
      page,
    }) => {
      test.skip(!pfWeb, "TC-2202 did not leave a lima session at B");
      const verify = await verifyRewardTokenRaw(pfWeb, rB);
      expect(verify.status, show(verify.data)).toBe(200);
      expect(verify.data.customer?.customerId, "same customer").toBe(pfId);

      await open(page, slugB, "/account", { rid: rB, token: pfWeb });
      const rows = limaAccountPage(page).orderRows();
      await expect(rows).toHaveCount(1, { timeout: 20_000 });
      await expect(rows.first()).toHaveAttribute(
        "href",
        `/${slugB}/account/orders/${pfAppOrder}`
      );
      await rows.first().click();
      await expect(limaOrderPage(page).items()).toContainText(bItem.name, {
        timeout: 20_000,
      });
    });
  });
});
