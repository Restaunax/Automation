/**
 * 16-customer-account-api.spec.ts — one customer account through two sign-in
 * doors (RestauNax `docs/features/CUSTOMER_ACCOUNT.md`, plan
 * 2026-12-05-one-customer-account, task E1). API only, no browser.
 *
 * The ordering app signs in at /login/mobile/* (`mobile_customer` token), the
 * restaurant websites at /login/* (`reward_customer` token, member or not).
 * Both find-or-create ONE Customer per phone, and every customer endpoint
 * takes either token. Feature rows (the F-ids of the plan's matrix):
 *
 *   F1  TC-2250..2253  web sign-in: non-member, member, no program, wrong code
 *   F2  TC-2254..2256  saved session; a pre-deploy (member-id only) token; signed out
 *   F3  TC-2257..2260  history: scoped to a restaurant / chain, newest first,
 *                      paged by cursor, bad cursor / limit refused, no INITIALIZED
 *   F6  TC-2261..2263  reorderCoupon: shared code yes, one-time code no, none no
 *   F8  TC-2264        profile edit on one door shows on the other
 *   F9  TC-2265        saved addresses: add / edit / default / delete, same list
 *   F10 TC-2266        reservations: restaurant and chain scope, manage link
 *   F11 TC-2267        delete account from either door (the request is filed)
 *   F12 TC-2268..2270  join rewards; points spend refused for a customer
 *                      token; store credit only from the token
 *   F13 TC-2271        gift cards: "my cards" for a web-signed-in non-member
 *   F14 TC-2272..2273  same phone = same customer; an order through one door
 *                      is in the other's history
 *   F15 TC-2274..2275  a deleted or 86'd option is refused (modifier_unavailable)
 *
 * Fixture (one run, built in beforeAll, torn down in afterAll):
 *   - Restaurant A: a fresh owner's restaurant, tax 0, open all day, with a
 *     rewards program (50-point welcome bonus), a burger + soda, a combo deal,
 *     a shared code and a one-time (unique, printed) code.
 *   - Restaurant B: a fresh reservations tenant (mintPhase4Tenant), no rewards
 *     program, made the founding location of a throwaway chain.
 *   - Customer P1 (non-member at A) orders at A through both doors (plain, the
 *     shared code, the one-time code, the combo, an item since deleted, plus
 *     an INITIALIZED placeholder) and once at B.
 *
 * OTP: off production every 555 phone gets the fixed code 123456 and no text.
 * QA's limits (restaunax-backend src/config/rateLimiter.ts):
 *   - per phone: 3 SENDS per (phone, restaurant, IP) per 5 minutes, 5 per
 *     phone per hour. Every phone here: at most 2 sends per restaurant and 2
 *     in all (P1 web + app at A; the F11/F14 customer app at A, web at B).
 *   - per IP: 60 per 5 minutes, ONE counter for sends AND verifies, so every
 *     sign-in costs 2 (a wrong-code attempt too).
 * The local backend skips both, so only this arithmetic proves it.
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
 *   The three account files run with retries: 0.
 *
 * TC-2255 mints a website token the way the backend did before 2026-12
 * (rewardMemberId, no customerId). That needs the backend's customer-token
 * secret in CUSTOMER_TOKEN_SECRET; without it the case skips (CI holds no
 * backend secrets). Never print it.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "@playwright/test";
import {
  adminCreateChain,
  adminUnlinkRestaurantFromChainRaw,
  apiLogin,
  apiRequestRaw,
  applyMenuItemChanges,
  appSignInRaw,
  CUSTOMER_TEST_OTP,
  createMenuGroupNamed,
  createMenuItemFull,
  createRewardProgramRaw,
  createSecondOwner,
  deleteFeatureOverrideAdminRaw,
  customerAddressesRaw,
  customerOrdersRaw,
  customerProfileRaw,
  customerReservationsRaw,
  createPublicReservationRaw,
  deleteCustomerAccountRaw,
  deleteTestMenuItem,
  deleteTestRestaurant,
  getMenuItemApi,
  getSupplyCatalogOwnerRaw,
  getOrderByIdRaw,
  keepTestData,
  legacyWebToken as legacyWebTokenWith,
  linkGiftCardRaw,
  myGiftCardsRaw,
  placeCustomerOrderRaw,
  quoteOrderRaw,
  seedFundedGiftCard,
  setFeatureOverrideAdminRaw,
  setOpenAllDayHours,
  setRestaurantPublishedApi,
  storeCreditBalanceRaw,
  updateOrderStatus,
  updateRestaurantSettingsApi,
  verifyRewardTokenRaw,
  webSignInRaw,
  type ApiMenuItem,
  type CustomerHistoryOrder,
  type AppSignInBody,
  type WebSignInBody,
} from "../../utils/apiHelper";
import {
  addPromoCardToCartRaw,
  listPromoCardsRaw,
  turnOffPromoCardRaw,
} from "../../utils/printBuildersApi";
import { createCouponPromotion } from "../../utils/promotionsApi";
import {
  deleteSupplyCartItemRaw,
  getSupplyCartRaw,
} from "../../utils/supplyShopCartApi";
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

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const TOKEN_SECRET = process.env.CUSTOMER_TOKEN_SECRET ?? "";

const BURGER = 10;
const SODA = 3;
const COMBO_PRICE = 11;
const WELCOME_POINTS = 50;
const MEMBER_POINTS = 250;
const STORE_CREDIT = 7;

/**
 * A STORE_CREDIT promo card at `restaurantId`, made the only way cards are
 * made: the supply shop's promo card builder (Add to cart creates the code;
 * nothing is checked out or charged). Grants SUPPLY_SHOP for the run only if
 * the restaurant lacks it. `cleanup` turns the card off, removes its cart
 * line and drops a grant this made.
 */
async function mintSeedPromoCard(
  adminToken: string,
  restaurantId: string
): Promise<{ code: string; cleanup: () => Promise<void> }> {
  const owner = (
    await apiLogin(
      process.env.OWNER_EMAIL ?? "",
      process.env.OWNER_PASSWORD ?? ""
    )
  ).accessToken;
  let granted = false;
  let catalog = await getSupplyCatalogOwnerRaw(owner, restaurantId);
  if (catalog.status !== 200) {
    const grant = await setFeatureOverrideAdminRaw(
      adminToken,
      restaurantId,
      "SUPPLY_SHOP",
      true,
      "Automation: one customer account store-credit case (removed after)"
    );
    expect(grant.ok, show(grant.data)).toBe(true);
    granted = true;
    catalog = await getSupplyCatalogOwnerRaw(owner, restaurantId);
  }
  expect(catalog.status, show(catalog.data)).toBe(200);
  const promo = (
    catalog.data.data as unknown as {
      slug: string;
      availability?: "ORDER" | "QUOTE";
      variants: { id: string }[];
    }[]
  ).find((p) => p.slug === "promo-card");
  const variantId = promo?.variants[0]?.id ?? "";
  expect(variantId, "the promo card is in the supply catalog").toBeTruthy();

  const linesBefore = new Set(
    ((await getSupplyCartRaw(owner, restaurantId)).data?.data?.lines ?? []).map(
      (l) => l.id
    )
  );
  const cardsBefore = new Set(
    (
      (await listPromoCardsRaw(owner, restaurantId)).data?.data?.cards ?? []
    ).map((c) => c.id)
  );
  // Launched → the owner's own door; not launched yet → HQ's.
  const door = promo!.availability === "ORDER" ? owner : adminToken;
  const added = await addPromoCardToCartRaw(door, restaurantId, {
    variantId,
    quantity: 250,
    design: "clean",
    codes: "ORDER",
    offer: {
      kind: "PROMO_CARD",
      amount: STORE_CREDIT,
      maxRedemptions: 1,
      newCustomersOnly: false,
      endDate: null,
    },
  });
  expect(added.status, show(added.data)).toBe(200);
  const listed = await listPromoCardsRaw(owner, restaurantId);
  const made = (listed.data?.data?.cards ?? []).find(
    (c) => !cardsBefore.has(c.id)
  );
  expect(made, show(listed.data)).toBeTruthy();

  const cleanup = async (): Promise<void> => {
    await turnOffPromoCardRaw(owner, restaurantId, made!.id).catch(() => {});
    const lines =
      (await getSupplyCartRaw(owner, restaurantId).catch(() => null))?.data
        ?.data?.lines ?? [];
    for (const line of lines)
      if (!linesBefore.has(line.id))
        await deleteSupplyCartItemRaw(owner, restaurantId, line.id).catch(
          () => {}
        );
    if (granted)
      await deleteFeatureOverrideAdminRaw(
        adminToken,
        restaurantId,
        "SUPPLY_SHOP"
      ).catch(() => {});
  };
  return { code: made!.code, cleanup };
}

// The backend's sentence (restaunax-backend src/locales/en/api.json).
// The machine-readable refusal (RestauNax task A7: details.code on every
// pricing refusal); the sentence is the secondary check.
const OPTION_GONE = (item: string) =>
  `${item}: one of your choices is no longer available. Please choose again.`;

type Json = Record<string, unknown>;
/** Contact fields an order view must not show anyone but its customer. */
const CONTACT_FIELDS = [
  "phone",
  "customerPhone",
  "email",
  "customerEmail",
  "deliveryAddress",
];
const show = (data: unknown) => JSON.stringify(data).slice(0, 600);

/** A website token as the backend signed it before 2026-12 (HS256). */
const legacyWebToken = (claims: Json): string =>
  legacyWebTokenWith(TOKEN_SECRET, claims);

test.describe("One customer account — app and web sign-in (API) @customer-account", () => {
  // No retry: a serial file's retry reruns beforeAll and its OTP sign-ins,
  // which would overflow QA's per-IP OTP ceiling (see the header).
  test.describe.configure({ mode: "serial", retries: 0 });
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenants)"
  );

  const runId = generateRunId();
  let released = false;
  let probe = { released: false, phone: "", token: "" };
  let adminToken = "";
  // Restaurant A (rewards, menu, codes)
  let ownerA = "";
  let rA = "";
  let programId = "";
  let burger: ApiMenuItem;
  let soda: ApiMenuItem;
  let gone: ApiMenuItem;
  let optioned: { id: string; name: string; okId: string; outId: string };
  let comboId = "";
  let comboSlots: [string, string] = ["", ""];
  let sharedCouponId = "";
  let sharedCode = "";
  let uniqueCouponId = "";
  let oneTimeCodeId = "";
  // Restaurant B (reservations, chain founder, no rewards program)
  let ownerB = "";
  let rB = "";
  let bItem: ApiMenuItem;
  let chainId = "";
  let tzB = "America/New_York";

  // Customer P1: non-member at A, signed in through both doors
  const p1 = generateSeedPhone();
  let p1Id = "";
  let p1Web = "";
  let p1WebBody: WebSignInBody = {};
  let p1App = "";
  // Seeded member at A
  const pm = generateSeedPhone();
  let pmWebBody: WebSignInBody = {};
  let pmWeb = "";
  /**
   * A new customer: first sign-in in the app at A, then on the website at B.
   * Signed in once, for TC-2252, TC-2267 and TC-2272.
   */
  let pairSignIns:
    | Promise<{ app: AppSignInBody; web: WebSignInBody }>
    | undefined;
  const appThenWeb = () =>
    (pairSignIns ??= (async () => {
      const phone = generateSeedPhone();
      const app = signedIn(await appSignInRaw(phone, rA), "app first");
      const web = signedIn(await webSignInRaw(phone, rB), "web second");
      return { app, web };
    })());

  const orders: Record<
    "plain" | "shared" | "oneTime" | "combo" | "gone" | "initialized" | "atB",
    string
  > = {
    plain: "",
    shared: "",
    oneTime: "",
    combo: "",
    gone: "",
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

  /** A PICKUP order body; money is claimed at full price (server reprices). */
  const orderBody = (
    lines: { item: ApiMenuItem; mods?: string[] }[],
    extra: Json = {}
  ): Json => {
    const subtotal = lines.reduce((s, l) => s + l.item.price, 0);
    return {
      orderType: "PICKUP",
      orderSource: "WEB",
      subtotal,
      tax: 0,
      tip: 0,
      deliveryFee: 0,
      total: subtotal,
      customerPhone: p1,
      firstName: "Auto",
      lastName: `OneAcct${runId}`,
      orderItems: lines.map((l) => ({
        menuItemId: l.item.id,
        menuItemName: l.item.name,
        quantity: 1,
        price: l.item.price,
        ...(l.mods
          ? {
              selectedModifiers: l.mods.map((modifierId) => ({
                modifierId,
                quantity: 1,
              })),
            }
          : {}),
      })),
      ...extra,
    };
  };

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

  const history = async (
    token: string,
    scope: Parameters<typeof customerOrdersRaw>[1] = {}
  ): Promise<{ orders: CustomerHistoryOrder[]; nextCursor: string | null }> => {
    const res = await customerOrdersRaw(token, scope);
    expect(res.status, `history ${show(scope)}: ${show(res.data)}`).toBe(200);
    return {
      orders: res.data.orders ?? [],
      nextCursor: res.data.nextCursor ?? null,
    };
  };

  test.beforeAll(async () => {
    test.setTimeout(300_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;

    // ── Restaurant A ────────────────────────────────────────────────────────
    const a = await createSecondOwner(adminToken, `${runId}acct`, {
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

    const groupId = (
      await createMenuGroupNamed(ownerA, `AUTO One Account ${runId}`, {
        restaurantId: rA,
      })
    ).id;
    burger = await createMenuItemFull(
      ownerA,
      groupId,
      `Burger ${runId}`,
      BURGER
    );
    soda = await createMenuItemFull(ownerA, groupId, `Soda ${runId}`, SODA);
    gone = await createMenuItemFull(ownerA, groupId, `Gone ${runId}`, BURGER);
    // F15: one group kept (one live option, one 86'd), one group deleted below.
    const optName = `Wrap ${runId}`;
    const wrap = await createMenuItemFull(ownerA, groupId, optName, BURGER, {
      modifierGroups: [
        {
          name: `Sauce ${runId}`,
          pricingMode: "ADJUSTS_PRICE",
          minSelections: 0,
          maxSelections: 2,
          modifiers: [
            { name: `Mild ${runId}`, price: 0 },
            { name: `Ghost ${runId}`, price: 1, outOfStock: true },
          ],
        },
        {
          name: `Side ${runId}`,
          pricingMode: "ADJUSTS_PRICE",
          minSelections: 0,
          maxSelections: 1,
          modifiers: [{ name: `Fries ${runId}`, price: 2 }],
        },
      ],
    });
    const wrapDetail = await getMenuItemApi(ownerA, wrap.id);
    const sauce = wrapDetail.modifierGroups!.find((g) =>
      g.name.startsWith("Sauce")
    )!;
    optioned = {
      id: wrap.id,
      name: optName,
      okId: sauce.modifiers.find((m) => m.name.startsWith("Mild"))!.id,
      outId: sauce.modifiers.find((m) => m.name.startsWith("Ghost"))!.id,
    };

    const program = await createRewardProgramRaw(adminToken, {
      name: `AUTO One Account ${runId}`,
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

    // Deploy gate: until the backend change is on this stack, every case
    // skips (RELEASED_ON_QA.oneCustomerAccount off) instead of failing.
    // The probe's sign-in (a fresh non-member at A) is TC-2268's joiner.
    probe = await probeOneCustomerAccountSignIn(rA, generateSeedPhone());
    released = probe.released;
    if (!released) return;

    const combo = await createPromotionDeal(ownerA, rA, {
      name: `AUTO Burger + soda ${runId}`,
      dealType: "COMBO",
      dealPrice: COMBO_PRICE,
      applyMode: "AUTOMATIC",
      items: [
        {
          menuItemId: burger.id,
          quantity: 1,
          role: "INCLUDED",
          isRequired: true,
          itemName: burger.name,
          itemPrice: 0,
          sortOrder: 0,
        },
        {
          menuItemId: soda.id,
          quantity: 1,
          role: "INCLUDED",
          isRequired: true,
          itemName: soda.name,
          itemPrice: 0,
          sortOrder: 1,
        },
      ],
    } as Parameters<typeof createPromotionDeal>[2]);
    comboId = combo.id;
    comboSlots = [slotId(combo, 0), slotId(combo, 1)];

    sharedCode = `AUTOACCT${runId}`.toUpperCase();
    sharedCouponId = (
      await createCouponPromotion(ownerA, rA, {
        name: `AUTO shared ${runId}`,
        code: sharedCode,
        type: "FIXED_AMOUNT",
        value: 1,
        applyMode: "CODE",
      })
    ).id;
    // A one-time code: a UNIQUE-mode printed coupon, one generated code.
    const unique = await apiRequestRaw<{ coupon?: { id: string } }>(
      "POST",
      `/api/coupons/restaurant/${rA}`,
      {
        type: "FIXED_AMOUNT",
        value: 2,
        description: `AUTO one-time ${runId}`,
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

    // ── Restaurant B: reservations, no rewards, a one-location chain ───────
    const b = await mintPhase4Tenant(runId, { label: "OneAcctB" });
    ownerB = b.token;
    rB = b.restaurantId;
    tzB = b.timeZone;
    bItem = b.item;
    await updateRestaurantSettingsApi(ownerB, rB, { tax: 0 });
    await setOpenAllDayHours(ownerB, rB);
    chainId = (
      await adminCreateChain(adminToken, rB, `AUTO One Account ${runId}`)
    ).id;

    // ── Customers ──────────────────────────────────────────────────────────
    p1WebBody = signedIn(await webSignInRaw(p1, rA), "P1 web sign-in");
    p1Web = p1WebBody.token!;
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
    pmWebBody = signedIn(await webSignInRaw(pm, rA), "member web sign-in");
    pmWeb = pmWebBody.token!;

    // ── P1's orders, oldest first ──────────────────────────────────────────
    orders.atB = await place(p1Web, rB, ownerB, orderBody([{ item: bItem }]));
    orders.plain = await place(
      p1App,
      rA,
      ownerA,
      orderBody([{ item: burger }])
    );
    orders.shared = await place(
      p1Web,
      rA,
      ownerA,
      orderBody([{ item: burger }], { couponId: sharedCouponId })
    );
    orders.oneTime = await place(
      p1Web,
      rA,
      ownerA,
      orderBody([{ item: burger }], {
        couponId: uniqueCouponId,
        couponCodeId: oneTimeCodeId,
      })
    );
    orders.combo = await place(
      p1Web,
      rA,
      ownerA,
      orderBody([], {
        subtotal: BURGER + SODA,
        total: BURGER + SODA,
        orderDeals: [
          {
            dealId: comboId,
            quantity: 1,
            items: [
              {
                dealItemId: comboSlots[0],
                menuItemId: burger.id,
                menuItemName: burger.name,
                quantity: 1,
              },
              {
                dealItemId: comboSlots[1],
                menuItemId: soda.id,
                menuItemName: soda.name,
                quantity: 1,
              },
            ],
          },
        ],
      })
    );
    orders.gone = await place(p1Web, rA, ownerA, orderBody([{ item: gone }]));
    await deleteTestMenuItem(ownerA, gone.id);
    // A pre-payment placeholder: never confirmed, never in history.
    orders.initialized = await place(
      p1Web,
      rA,
      ownerA,
      orderBody([{ item: soda }]),
      false
    );
  });

  test.afterAll(async () => {
    // Best-effort: archiving each throwaway restaurant takes its menu, deal,
    // codes and orders with it. Customers have no delete endpoint (seeded
    // customers stay, like every seeded order's). KEEP_TEST_DATA keeps all.
    if (!adminToken || keepTestData()) return;
    // A program with members can't be deleted: switch it off instead.
    if (programId)
      await apiRequestRaw(
        "PUT",
        `/api/rewards/programs/${programId}`,
        { isActive: false },
        adminToken
      ).catch(() => {});
    // There is no DELETE /api/admin/chains: a chain goes away only when an
    // unlink dissolves it, and the server refuses to unlink an established
    // member (published, with real orders), which B is by now. Try anyway
    // and name the leftover so it can be found.
    let dissolved = false;
    if (chainId && rB) {
      const r = await adminUnlinkRestaurantFromChainRaw(
        adminToken,
        chainId,
        rB
      ).catch(() => null);
      dissolved = r?.status === 200 && r.data?.dissolved === true;
    }
    if (chainId && !dissolved)
      console.warn(
        `[customer-account] chain group left behind (no admin delete; member established): "AUTO One Account ${runId}" (${chainId})`
      );
    for (const rid of [rA, rB])
      if (rid) await deleteTestRestaurant(adminToken, rid).catch(() => {});
  });

  test.beforeEach(async () => {
    requireRelease("oneCustomerAccount", released);
    await allure.label("feature", "One customer account");
  });

  // ── F1 Sign in ─────────────────────────────────────────────────────────────
  test.describe("F1 web sign-in for every customer", () => {
    test("TC-2250: a non-member signs in on the website: token, customerId, the program on the envelope only", async () => {
      // P1's sign-in from beforeAll (web first): a second send to the same
      // (phone, restaurant) would eat into QA's 3-per-5-minutes cap.
      const res = p1WebBody;
      expect(res.token).toBeTruthy();
      expect(res.authenticated).toBe(true);
      expect(res.hasRewardProgram).toBe(true);
      expect(res.isMember).toBe(false);
      expect(res.rewardProgram?.id).toBe(programId);
      expect(res.customer?.customerId).toBe(p1Id);
      expect(res.customer?.phone).toBe(p1);
      expect(res.customer?.member).toBeNull();
      expect(res.customer?.program).toBeNull();
      expect(res.customer?.restaurantPermissions).toEqual({
        canEarnPoints: false,
        canRedeemPoints: false,
      });
    });

    test("TC-2251: a member signs in on the website: isMember, member and program, the member's customer", async () => {
      const c = pmWebBody.customer!;
      expect(pmWebBody.hasRewardProgram).toBe(true);
      expect(pmWebBody.isMember).toBe(true);
      expect(c.member, show(c)).toBeTruthy();
      expect(c.member!.customerId).toBe(c.customerId);
      expect(c.member!.currentPointBalance).toBe(MEMBER_POINTS);
      expect(c.program?.id).toBe(programId);
      expect(c.restaurantPermissions).toEqual({
        canEarnPoints: true,
        canRedeemPoints: true,
      });
    });

    test("TC-2252: a restaurant with no rewards program: signed in, hasRewardProgram false, rewardProgram null", async () => {
      const { app, web: res } = await appThenWeb();
      expect(res.hasRewardProgram).toBe(false);
      expect(res.isMember).toBe(false);
      expect(res.rewardProgram).toBeNull();
      expect(res.customer?.customerId).toBe(app.customer?.id);
      expect(res.customer?.member).toBeNull();
    });

    test("TC-2253: a wrong code is refused with no token", async () => {
      const res = await webSignInRaw(generateSeedPhone(), rA, {
        otp: "000000",
      });
      expect(res.status, show(res.data)).toBe(400);
      expect(res.data.token).toBeUndefined();
      expect(res.data.authenticated).not.toBe(true);
    });
  });

  // ── F2 Session ─────────────────────────────────────────────────────────────
  test.describe("F2 the website session", () => {
    test("TC-2254: a saved website token signs back in (verify-reward-token) as the same customer", async () => {
      const res = await verifyRewardTokenRaw(p1Web, rA);
      expect(res.status, show(res.data)).toBe(200);
      expect(res.data.customer?.customerId).toBe(p1Id);
      expect(res.data.isMember).toBe(false);
      expect(res.data.hasRewardProgram).toBe(true);
      expect(res.data.customer?.member).toBeNull();
    });

    test("TC-2255: a pre-deploy website token (rewardMemberId only, no customerId) still resolves", async () => {
      test.skip(
        !TOKEN_SECRET,
        "CUSTOMER_TOKEN_SECRET not set: the old token shape can only be minted with the backend's secret"
      );
      const c = pmWebBody.customer!;
      const old = legacyWebToken({
        type: "reward_customer",
        phone: pm,
        rewardMemberId: c.member!.id,
        rewardProgramId: programId,
      });
      const verify = await verifyRewardTokenRaw(old, rA);
      expect(verify.status, show(verify.data)).toBe(200);
      expect(verify.data.customer?.customerId).toBe(c.customerId);
      expect(verify.data.isMember).toBe(true);
      const list = await customerOrdersRaw(old, { restaurantId: rA });
      expect(list.status, show(list.data)).toBe(200);
      expect(Array.isArray(list.data.orders)).toBe(true);
      const profile = await customerProfileRaw(old, {});
      expect(profile.status, show(profile.data)).toBe(200);
      expect(profile.data.customer?.id).toBe(c.customerId);
    });

    test("TC-2256: signed out (no token) and a tampered token are refused with 401", async () => {
      const none = await customerOrdersRaw(undefined, { restaurantId: rA });
      expect(none.status).toBe(401);
      const tampered = await customerOrdersRaw(`${p1Web.slice(0, -2)}xx`, {
        restaurantId: rA,
      });
      expect(tampered.status).toBe(401);
      const verify = await verifyRewardTokenRaw(`${p1Web}x`, rA);
      expect(verify.status, show(verify.data)).toBe(401);
    });
  });

  // ── F3 Order history ───────────────────────────────────────────────────────
  test.describe("F3 order history", () => {
    test("TC-2257: scoped to restaurant A: only A's orders, newest first; B's order and the INITIALIZED placeholder are absent", async () => {
      const { orders: rows, nextCursor } = await history(p1Web, {
        restaurantId: rA,
      });
      const ids = rows.map((o) => o.id);
      const expected = [
        orders.gone,
        orders.combo,
        orders.oneTime,
        orders.shared,
        orders.plain,
      ];
      expect(ids.sort()).toEqual([...expected].sort());
      expect(rows.every((o) => o.restaurantId === rA)).toBe(true);
      expect(ids).not.toContain(orders.atB);
      expect(ids).not.toContain(orders.initialized);
      expect(rows.some((o) => o.status === "INITIALIZED")).toBe(false);
      expect(nextCursor).toBeNull();
      // Newest first: (createdAt, id) never rises down the list.
      const again = (await history(p1Web, { restaurantId: rA })).orders;
      for (let i = 1; i < again.length; i++) {
        const prev = again[i - 1]!;
        const cur = again[i]!;
        const order =
          prev.createdAt > cur.createdAt ||
          (prev.createdAt === cur.createdAt && prev.id > cur.id);
        expect(order, `${prev.createdAt} ${cur.createdAt}`).toBe(true);
      }
      // The order of placement matches: the last placed is first.
      expect(again[0]!.id).toBe(orders.gone);
      expect(again[again.length - 1]!.id).toBe(orders.plain);
      // The deleted item's order is still listed with its food; the combo
      // order's food is its components.
      const goneRow = again.find((o) => o.id === orders.gone)!;
      expect(goneRow.orderItems?.[0]?.menuItemId).toBe(gone.id);
      const comboRow = again.find((o) => o.id === orders.combo)!;
      expect(comboRow.orderDeals?.[0]?.dealId).toBe(comboId);
      expect(comboRow.orderDeals?.[0]?.orderDealItems).toHaveLength(2);
      expect(comboRow.foodItemCount).toBe(2);
    });

    test("TC-2258: scoped to a chain: only the chain's restaurants (B), not A; unscoped (the app) lists both", async () => {
      const chain = await history(p1Web, { chainId });
      expect(chain.orders.map((o) => o.id)).toEqual([orders.atB]);
      const all = await history(p1App);
      const ids = all.orders.map((o) => o.id);
      expect(ids).toContain(orders.atB);
      expect(ids).toContain(orders.plain);
      expect(ids).not.toContain(orders.initialized);
      expect(all.nextCursor).toBeNull();
    });

    test("TC-2259: Load more: limit=2 pages through every A order by nextCursor, last page null, same rows as one list", async () => {
      const full = (await history(p1Web, { restaurantId: rA })).orders.map(
        (o) => o.id
      );
      const paged: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 10; page++) {
        const res = await history(p1Web, {
          restaurantId: rA,
          limit: 2,
          ...(cursor ? { cursor } : {}),
        });
        expect(res.orders.length).toBeLessThanOrEqual(2);
        paged.push(...res.orders.map((o) => o.id));
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
      }
      expect(paged).toEqual(full);
      expect(paged).toHaveLength(5);
      // limit=5 is exactly one page: nothing more to load.
      const exact = await history(p1Web, { restaurantId: rA, limit: 5 });
      expect(exact.orders).toHaveLength(5);
      expect(exact.nextCursor).toBeNull();
    });

    test("TC-2260: a malformed cursor and an out-of-range limit are refused with 400", async () => {
      for (const cursor of ["not-a-date", "2026-12-05T00:00:00.000Z|"]) {
        const res = await customerOrdersRaw(p1Web, {
          restaurantId: rA,
          cursor,
        });
        expect(res.status, `cursor ${cursor}: ${show(res.data)}`).toBe(400);
        expect(res.data.errorCode).toBe("SYSTEM_VALIDATION_ERROR");
      }
      for (const limit of ["0", "51", "abc", "2.5"]) {
        const res = await customerOrdersRaw(p1Web, { restaurantId: rA, limit });
        expect(res.status, `limit ${limit}: ${show(res.data)}`).toBe(400);
        expect(res.data.errorCode).toBe("SYSTEM_VALIDATION_ERROR");
      }
    });
  });

  // ── F6 Order Again promo (server half) ─────────────────────────────────────
  test.describe("F6 reorderCoupon", () => {
    test("TC-2261: an order paid with a shared code carries reorderCoupon {code} in history and on its detail", async () => {
      const row = (await history(p1Web, { restaurantId: rA })).orders.find(
        (o) => o.id === orders.shared
      )!;
      expect(row.couponId).toBe(sharedCouponId);
      expect(row.reorderCoupon).toEqual({ code: sharedCode });
      for (const token of [p1Web, p1App]) {
        const detail = await getOrderByIdRaw(token, orders.shared);
        expect(detail.status, show(detail.data)).toBe(200);
        expect((detail.data as Json).reorderCoupon).toEqual({
          code: sharedCode,
        });
      }
      // Another customer's token never earns the reorder code, nor the
      // customer's contact: it gets the bare public view.
      const other = await getOrderByIdRaw(pmWeb, orders.shared);
      const view = (other.data ?? {}) as Json;
      expect(view.reorderCoupon).toBeUndefined();
      for (const field of CONTACT_FIELDS)
        expect(view, `other customer sees ${field}`).not.toHaveProperty(field);
      // The owner's own token does get the contact (the control).
      const mine = (await getOrderByIdRaw(p1Web, orders.shared)).data as Json;
      expect(mine.phone ?? mine.customerPhone, show(mine)).toBe(p1);
    });

    test("TC-2262: an order paid with a one-time code: reorderCoupon is null (the code is spent)", async () => {
      const row = (await history(p1Web, { restaurantId: rA })).orders.find(
        (o) => o.id === orders.oneTime
      )!;
      expect(row.couponCodeId, "precondition: the one-time code applied").toBe(
        oneTimeCodeId
      );
      expect(row.reorderCoupon).toBeNull();
      const detail = await getOrderByIdRaw(p1Web, orders.oneTime);
      expect(detail.status).toBe(200);
      expect((detail.data as Json).reorderCoupon).toBeNull();
    });

    test("TC-2263: orders with no code (plain, combo) carry reorderCoupon null", async () => {
      const rows = (await history(p1Web, { restaurantId: rA })).orders;
      for (const id of [orders.plain, orders.combo, orders.gone]) {
        const row = rows.find((o) => o.id === id)!;
        expect(row).toHaveProperty("reorderCoupon", null);
      }
    });
  });

  // ── F8 Profile ─────────────────────────────────────────────────────────────
  test.describe("F8 profile", () => {
    test("TC-2264: F8 a name and email saved on the website show on the app door (and back)", async () => {
      const email = `oneacct-${runId}@restaunax-test.com`;
      const web = await customerProfileRaw(p1Web, {
        firstName: "Webby",
        lastName: `Acct${runId}`,
        email,
      });
      expect(web.status, show(web.data)).toBe(200);
      expect(web.data.customer?.id).toBe(p1Id);
      const app = await apiRequestRaw<{ customer?: Json }>(
        "POST",
        "/login/mobile/verify-token",
        { token: p1App, restaurantId: rA }
      );
      expect(app.status, show(app.data)).toBe(200);
      expect(app.data.customer?.firstName).toBe("Webby");
      expect(app.data.customer?.email).toBe(email);

      const back = await customerProfileRaw(p1App, { firstName: "Appy" });
      expect(back.status, show(back.data)).toBe(200);
      const webAgain = await verifyRewardTokenRaw(p1Web, rA);
      expect(webAgain.data.customer?.firstName).toBe("Appy");
      expect(webAgain.data.customer?.lastName).toBe(`Acct${runId}`);
      expect(webAgain.data.customer?.email).toBe(email);
    });
  });

  // ── F9 Addresses ───────────────────────────────────────────────────────────
  test.describe("F9 saved addresses", () => {
    test("TC-2265: F9 saved addresses: add and edit on the web, default and delete on the app; one list on both doors", async () => {
      const at = { restaurantId: rA };
      const add = (token: string, street: string, isDefault: boolean) =>
        customerAddressesRaw(token, {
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
      const first = await add(p1Web, `1 Web St ${runId}`, true);
      expect(first.status, show(first.data)).toBe(201);
      const second = await add(p1Web, `2 Web St ${runId}`, false);
      expect(second.status, show(second.data)).toBe(201);
      const id1 = first.data.address!.id;
      const id2 = second.data.address!.id;

      const edit = await customerAddressesRaw(p1Web, {
        ...at,
        method: "PUT",
        addressId: id2,
        body: { street: `2 Edited St ${runId}` },
      });
      expect(edit.status, show(edit.data)).toBe(200);

      const list = async (token: string) => {
        const res = await customerAddressesRaw(token, at);
        expect(res.status, show(res.data)).toBe(200);
        return res.data.addresses ?? [];
      };
      const appView = await list(p1App);
      expect(appView.map((a) => a.id).sort()).toEqual([id1, id2].sort());
      expect(appView.find((a) => a.id === id2)?.street).toBe(
        `2 Edited St ${runId}`
      );
      expect(appView.find((a) => a.isDefault)?.id).toBe(id1);

      const def = await customerAddressesRaw(p1App, {
        ...at,
        addressId: id2,
        setDefault: true,
      });
      expect(def.status, show(def.data)).toBe(200);
      expect((await list(p1Web)).find((a) => a.isDefault)?.id).toBe(id2);

      const del = await customerAddressesRaw(p1App, {
        ...at,
        method: "DELETE",
        addressId: id1,
      });
      expect(del.status, show(del.data)).toBe(200);
      const webView = await list(p1Web);
      expect(webView.map((a) => a.id)).toEqual([id2]);
      expect(webView[0]!.isDefault).toBe(true);
      expect(await list(p1App)).toEqual(webView);
      expect((await customerAddressesRaw(undefined, at)).status).toBe(401);
    });
  });

  // ── F10 Reservations ───────────────────────────────────────────────────────
  test.describe("F10 reservations", () => {
    test("TC-2266: F10 a booking at B is listed for both doors, by restaurant and by chain, with its manage link; not at A", async () => {
      const booked = await createPublicReservationRaw(rB, {
        partySize: 2,
        scheduledAt: atLocal(tzB, localDateKey(tzB, 1), "18:00"),
        guestName: `Acct Guest ${runId}`,
        guestPhone: p1,
      });
      expect(booked.status, show(booked.data)).toBe(201);
      const reservationId = String(
        (booked.data.data as Json | undefined)?.reservationId ?? ""
      );
      expect(reservationId).toBeTruthy();

      for (const token of [p1Web, p1App]) {
        for (const scope of [{ restaurantId: rB }, { chainId }]) {
          const res = await customerReservationsRaw(token, scope);
          expect(res.status, show(res.data)).toBe(200);
          const row = (res.data.data ?? []).find((r) => r.id === reservationId);
          expect(row, `${show(scope)}: ${show(res.data)}`).toBeTruthy();
          expect(row!.manageUrl).toMatch(/^\/reservations\/manage\/.+/);
        }
        const atA = await customerReservationsRaw(token, { restaurantId: rA });
        expect(atA.status).toBe(200);
        expect(atA.data.data ?? []).toHaveLength(0);
      }
      expect(
        (await customerReservationsRaw(undefined, { chainId })).status
      ).toBe(401);
    });
  });

  // ── F11 Delete account ─────────────────────────────────────────────────────
  test.describe("F11 delete account", () => {
    test("TC-2267: F11 delete account from the website and from the app files a deletion request; signed out is 401", async () => {
      const { app, web } = await appThenWeb();
      for (const token of [web.token, app.token]) {
        const res = await deleteCustomerAccountRaw(token);
        expect(res.status, show(res.data)).toBe(200);
        expect(res.data.success).toBe(true);
        expect(res.data.confirmationCode).toMatch(/^DEL_[0-9A-F]{32}$/);
        // The request row exists: the public status page reads it as PENDING.
        const status = await apiRequestRaw<{
          data?: {
            status?: string;
            confirmationCode?: string;
            awaitingConfirmation?: boolean;
          };
        }>(
          "GET",
          `/api/social-media/data-deletion/status/${res.data.confirmationCode}`
        );
        expect(status.status, show(status.data)).toBe(200);
        expect(status.data.data?.status, show(status.data)).toBe("PENDING");
        expect(status.data.data?.confirmationCode).toBe(
          res.data.confirmationCode
        );
        // Asked for while signed in: no emailed link to wait for. (The field
        // is new with RestauNax feat/saved-cards-checkout.)
        expect(status.data.data?.awaitingConfirmation ?? false).toBe(false);
      }
      expect((await deleteCustomerAccountRaw(undefined)).status).toBe(401);
    });
  });

  // ── F12 Rewards ────────────────────────────────────────────────────────────
  test.describe("F12 rewards and money", () => {
    test("TC-2268: a non-member joins: the next web sign-in is a member with the welcome points", async () => {
      // The gate probe's sign-in: a fresh non-member (saves an OTP sign-in).
      const phone = probe.phone;
      const verify = await verifyRewardTokenRaw(probe.token, rA);
      expect(verify.status, show(verify.data)).toBe(200);
      const before = verify.data;
      expect(before.isMember).toBe(false);
      const join = await apiRequestRaw(
        "POST",
        `/api/rewards/programs/${programId}/enroll`,
        { phone, firstName: "Joiner", lastName: `Acct${runId}` }
      );
      expect([200, 201], show(join.data)).toContain(join.status);
      const after = signedIn(await webSignInRaw(phone, rA), "after join");
      expect(after.isMember).toBe(true);
      expect(after.customer?.customerId).toBe(before.customer?.customerId);
      expect(after.customer?.member?.currentPointBalance).toBe(WELCOME_POINTS);
      expect(after.customer?.program?.id).toBe(programId);
    });

    test("TC-2269: points spend: refused for a non-member's checkout and for any customer token at the redeem route", async () => {
      // Checkout: a non-member asks for points — nothing comes off.
      const quote = await apiRequestRaw<{
        quote?: { discountTotal?: number; amountToCharge?: number };
        issues?: { code: string; severity: string }[];
      }>(
        "POST",
        `/api/order/${rA}/quote`,
        {
          orderType: "PICKUP",
          orderItems: [{ menuItemId: burger.id, quantity: 1 }],
          appliedRedemption: { pointsToRedeem: 100 },
        },
        p1Web
      );
      expect(quote.status, show(quote.data)).toBe(200);
      expect(
        (quote.data.issues ?? []).some(
          (i) => i.code === "points_exceed_balance" && i.severity === "ERROR"
        ),
        show(quote.data)
      ).toBe(true);
      expect(quote.data.quote?.amountToCharge).toBe(BURGER);
      // The member gets the discount on the same cart (the control).
      const memberQuote = await apiRequestRaw<{
        quote?: { amountToCharge?: number };
      }>(
        "POST",
        `/api/order/${rA}/quote`,
        {
          orderType: "PICKUP",
          orderItems: [{ menuItemId: burger.id, quantity: 1 }],
          appliedRedemption: { pointsToRedeem: 100 },
        },
        pmWeb
      );
      expect(memberQuote.status).toBe(200);
      expect(memberQuote.data.quote?.amountToCharge).toBe(BURGER - 5);
      // The spend route belongs to staff: every customer token is refused.
      for (const token of [p1Web, p1App, pmWeb]) {
        const res = await apiRequestRaw(
          "POST",
          `/api/rewards/restaurant/${rA}/redeem`,
          { phone: pm, points: 100 },
          token
        );
        expect(res.status, show(res.data)).toBe(401);
      }
    });

    test("TC-2270: store credit: each token reads its own balance (another customer's ?customerId= changes nothing); no token is 401", async () => {
      for (const token of [p1Web, p1App]) {
        const res = await storeCreditBalanceRaw(token, { restaurantId: rA });
        expect(res.status, show(res.data)).toBe(200);
        expect(res.data.balance).toBe(0);
      }
      const pmId = pmWebBody.customer!.customerId;
      // Seeded credit, the legitimate way: a promo card (made in the supply
      // shop, the only place cards are made) claimed with the member's phone
      // (promo OTP, the fixed code off production). A promo
      // card needs a restaurant with a website, and a throwaway restaurant
      // can only get one through the Domains tab, which registers the host
      // with Cloudflare and Stripe. So the card goes on the seed restaurant
      // (it has a website); the card is turned off and its cart line removed after.
      const creditAt = process.env.SEED_RESTAURANT_ID ?? "";
      if (!creditAt) {
        test.info().annotations.push({
          type: "skipped part",
          description:
            "SEED_RESTAURANT_ID not set: no restaurant with a website to seed store credit at",
        });
      } else {
        const card = await mintSeedPromoCard(adminToken, creditAt);
        const promoCode = card.code;
        expect(promoCode).toBeTruthy();
        try {
          const send = await apiRequestRaw("POST", "/api/promo/otp/send", {
            phone: pm,
            firstName: "AUTO",
            lastName: `Member${runId}`,
            email: `oneacct-credit-${runId}@restaunax-test.com`,
            promoCode,
            restaurantId: creditAt,
          });
          expect(send.status, show(send.data)).toBe(200);
          const claim = await apiRequestRaw("POST", "/api/promo/otp/verify", {
            phone: pm,
            otp: CUSTOMER_TEST_OTP,
            promoCode,
            restaurantId: creditAt,
          });
          expect(claim.status, show(claim.data)).toBe(200);

          const own = await storeCreditBalanceRaw(pmWeb, {
            restaurantId: creditAt,
          });
          expect(own.status, show(own.data)).toBe(200);
          expect(own.data.balance).toBe(STORE_CREDIT);
          // P1's tokens naming the member still read P1's own balance (0).
          for (const token of [p1Web, p1App]) {
            const named = await storeCreditBalanceRaw(token, {
              restaurantId: creditAt,
              customerId: pmId,
            });
            expect(named.status, show(named.data)).toBe(200);
            expect(named.data.balance).toBe(0);
          }
        } finally {
          await card.cleanup();
        }
      }
      const none = await storeCreditBalanceRaw(undefined, { restaurantId: rA });
      expect(none.status).toBe(401);
      const byQuery = await storeCreditBalanceRaw(undefined, {
        restaurantId: rA,
        customerId: pmId,
      });
      expect(byQuery.status, show(byQuery.data)).toBe(401);
    });
  });

  // ── F13 Gift cards ─────────────────────────────────────────────────────────
  test.describe("F13 gift cards", () => {
    test("TC-2271: F13 a web-signed-in non-member links a card; my cards lists it on both doors, and only at the site that takes it", async () => {
      const card = await seedFundedGiftCard(adminToken, rA, 25);
      recordGiftCardForCleanup(card.id);
      const link = await linkGiftCardRaw(p1Web, card.code);
      expect(link.status, show(link.data)).toBe(200);
      for (const token of [p1Web, p1App]) {
        const mine = await myGiftCardsRaw(token);
        expect(mine.status, show(mine.data)).toBe(200);
        const row = (mine.data.data ?? []).find((c) => c.id === card.id);
        expect(row, show(mine.data)).toBeTruthy();
        expect(row!.code).toBe(card.code);
        expect(row!.currentBalance).toBe(25);
      }
      expect((await myGiftCardsRaw(undefined)).status).toBe(401);

      // One account holds every restaurant's cards; a site asks for its own
      // (final review I6). A's card is listed at A, never at B; a repeated
      // scope key is refused, never widened to every card.
      const atA = await myGiftCardsRaw(p1Web, `restaurantId=${rA}`);
      expect(atA.status, show(atA.data)).toBe(200);
      expect((atA.data.data ?? []).map((c) => c.id)).toContain(card.id);
      const atB = await myGiftCardsRaw(p1Web, `restaurantId=${rB}`);
      expect(atB.status, show(atB.data)).toBe(200);
      expect((atB.data.data ?? []).map((c) => c.id)).not.toContain(card.id);
      const twice = await myGiftCardsRaw(
        p1Web,
        `restaurantId=${rA}&restaurantId=${rB}`
      );
      expect(twice.status, show(twice.data)).toBe(400);
    });
  });

  // ── F14 One account ────────────────────────────────────────────────────────
  test.describe("F14 one account through both doors", () => {
    test("TC-2272: the same phone signs in on the app first, then the website: one customerId", async () => {
      const { app, web } = await appThenWeb();
      expect(app.customer?.isNewCustomer).toBe(true);
      expect(web.customer?.customerId).toBe(app.customer?.id);
      // The other order (web first, then app) is P1: TC-2250 checks its web
      // customerId against the app's (p1Id). App first at the SAME
      // restaurant is TC-2298 (17-customer-account-wind).
    });

    test("TC-2273: an order placed in the app is in the website's history, and a website order is in the app's", async () => {
      const web = (await history(p1Web, { restaurantId: rA })).orders.map(
        (o) => o.id
      );
      expect(web, "app-placed order on the website").toContain(orders.plain);
      const app = (await history(p1App)).orders.map((o) => o.id);
      expect(app, "web-placed orders in the app").toEqual(
        expect.arrayContaining([orders.shared, orders.oneTime, orders.atB])
      );
      // The app's order detail opens for the website token too.
      const detail = await getOrderByIdRaw(p1Web, orders.plain);
      expect(detail.status, show(detail.data)).toBe(200);
      expect((detail.data as Json).reorderCoupon).toBeNull();
    });
  });

  // ── F15 Pricing ────────────────────────────────────────────────────────────
  test.describe("F15 a gone option is refused, never charged $0", () => {
    const quoteWith = (token: string, modifierId: string) =>
      apiRequestRaw<{ message?: string; error?: string; quote?: Json }>(
        "POST",
        `/api/order/${rA}/quote`,
        {
          orderType: "PICKUP",
          orderItems: [
            {
              menuItemId: optioned.id,
              quantity: 1,
              selectedModifiers: [{ modifierId, quantity: 1 }],
            },
          ],
        },
        token
      );
    /** 400 ORDER_VALIDATION_FAILED, details {code: modifier_unavailable, menuItemId}. */
    const expectOptionRefused = (
      res: { status: number; data: unknown },
      what: string
    ) => {
      const body = (res.data ?? {}) as {
        errorCode?: string;
        details?: { code?: string; menuItemId?: string };
        message?: string;
        error?: string;
      };
      expect(res.status, `${what}: ${show(body)}`).toBe(400);
      expect(body.errorCode, what).toBe("ORDER_VALIDATION_FAILED");
      expect(body.details?.code, what).toBe("modifier_unavailable");
      expect(body.details?.menuItemId, what).toBe(optioned.id);
      expect(body.message ?? body.error, what).toBe(OPTION_GONE(optioned.name));
    };

    test("TC-2274: an option deleted from the item: /quote and order submit refuse it naming the item", async () => {
      const detail = await getMenuItemApi(ownerA, optioned.id);
      const side = detail.modifierGroups!.find((g) =>
        g.name.startsWith("Side")
      )!;
      const friesId = side.modifiers[0]!.id;
      const ok = await quoteWith(p1App, friesId);
      expect(ok.status, `before delete: ${show(ok.data)}`).toBe(200);
      await applyMenuItemChanges(ownerA, optioned.id, {
        modifierGroups: { deleted: [side.id] },
      });
      for (const token of [p1App, p1Web])
        expectOptionRefused(await quoteWith(token, friesId), "quote");
      const submit = await placeCustomerOrderRaw(
        p1Web,
        rA,
        orderBody([{ item: { ...optioned, price: BURGER }, mods: [friesId] }])
      );
      expectOptionRefused(submit, "submit");
    });

    test("TC-2275: an 86'd option is refused the same way; the live option still prices", async () => {
      const live = await quoteWith(p1Web, optioned.okId);
      expect(live.status, show(live.data)).toBe(200);
      expectOptionRefused(await quoteWith(p1Web, optioned.outId), "quote");
      const guest = await quoteOrderRaw(rA, {
        orderType: "PICKUP",
        orderItems: [
          {
            menuItemId: optioned.id,
            quantity: 1,
            selectedModifiers: [{ modifierId: optioned.outId, quantity: 1 }],
          },
        ],
      });
      expectOptionRefused(guest, "guest quote");
    });
  });
});
