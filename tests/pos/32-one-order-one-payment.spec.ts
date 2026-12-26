/**
 * 32-one-order-one-payment.spec.ts — an order is paid once and gives back only
 * what it took, whoever takes the money (RestauNax feat/saved-cards-checkout,
 * docs/features/SAVED_CARDS.md "One order, one payment") (TC-2506..2510).
 *
 * No browser: the register is played through its own API, as device-in-store
 * calls it, the guest's pay link and the website's order through theirs. A
 * per-run throwaway restaurant (7% tax, a Stripe TEST account, gift cards on
 * with cash, a REGISTER device); the owner holds the drawer. No card is
 * charged: every payment here is cash or a gift card sold for cash.
 *
 * Gated by RELEASED_ON_QA.savedCardsBackend: before that change every test
 * here fails, because the counter can't take part of a placed order, a paid
 * order can be closed by a status change, and a repeated order is a second one.
 *
 *   TC-2506 An unpaid order with a texted pay link: the counter takes $10.00
 *           of $17.12, so the link takes no money and no new link goes out;
 *           mark as paid records only the $7.12 left; the link then says the
 *           order is paid, and a second tap records nothing.
 *   TC-2507 A $20.33 order part-paid with a $10.00 gift card and $5.00 cash
 *           shrinks to $3.21: the card gets its $10.00 back first, $1.79 is
 *           handed back in cash and closes the order, and a second tap is
 *           refused in words.
 *   TC-2508 A $20.33 order part-paid with a $15.00 gift card shrinks to
 *           $12.84 and is paid; cancelling it gives the card the other
 *           $12.84, so it holds its $25.00 again and not more.
 *   TC-2509 A paid order can't be closed by a status change on either
 *           endpoint, because that keeps the money; an unpaid one still can.
 *   TC-2510 An online order a gift card covers, sent twice with one id: one
 *           order, and the card pays once.
 */
import { randomUUID } from "crypto";
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import { generateRunId, generateSeedPhone } from "../../utils/testData";
import {
  probeSavedCardsBackend,
  requireRelease,
} from "../../utils/releaseGate";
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
  ensureOrderingSlug,
  ensureTaxRate,
  getGiftCardBalanceRaw,
  getOrderFullRaw,
  getOrderStatisticsDetailRaw,
  modifyTabletOrderRaw,
  openRegisterSessionPos,
  putGiftCardConfigAdminRaw,
  setOpenAllDayHours,
  setOwnerPosPin,
  setRestaurantPublishedApi,
  settleTabCashRaw,
  settleTabGiftCardRaw,
  stripeTestOnboardingRaw,
  tabletLogin,
  tabletRaw,
  tabletStaffSignIn,
  updateOrderStatusRaw,
  updateRestaurantSettingsApi,
  type LooseJson,
} from "../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

type Rec = Record<string, LooseJson>;
const list = (v: unknown) => (Array.isArray(v) ? (v as Rec[]) : []);
/** The words the client shows: `message` on the POS, `error` on the link. */
const words = (data: unknown) => {
  const d = data as Rec | undefined;
  return String(d?.message ?? d?.error ?? "");
};
const money = (n: number) => Math.round(n * 100) / 100;

// In order, on one worker (one restaurant), but one failure doesn't skip the
// others: each test makes its own order and gift card.
test.describe.configure({ mode: "default" });

test.describe("One order, one payment (API) @one-charge", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
  );

  const runId = generateRunId();
  let released = false;
  let adminToken = "";
  let ownerToken = "";
  let restaurantId = "";
  let deviceId = "";
  let tablet = "";
  /** The owner on the register: holds the drawer, may approve anything. */
  let session = "";
  const items = {
    burger: { id: "", name: "Burger", price: 12 },
    fries: { id: "", name: "Fries", price: 4 },
    soda: { id: "", name: "Soda", price: 3 },
  };
  type ItemKey = keyof typeof items;

  const lines = (keys: ItemKey[]) =>
    keys.map((key) => ({
      menuItemId: items[key].id,
      menuItemName: items[key].name,
      quantity: 1,
      price: items[key].price,
    }));
  const pos = (method: "GET" | "POST", path: string, body?: Rec) =>
    tabletRaw<Rec>(tablet, method, path, body, session);

  /** A placed, unpaid pickup order at 7% tax: not an open check. */
  const placeUnpaid = async (keys: ItemKey[], total: number) => {
    const subtotal = keys.reduce((sum, key) => sum + items[key].price, 0);
    const res = await createTabletOrderRaw(tablet, session, {
      restaurantId,
      orderType: "PICKUP",
      subtotal,
      tax: money(subtotal * 0.07),
      tip: 0,
      total,
      customerPhone: "",
      orderItems: lines(keys),
    });
    expect(res.status, JSON.stringify(res.data)).toBe(201);
    expect(Number(res.data.total)).toBe(total);
    return String(res.data.id);
  };
  const readOrder = async (orderId: string) => {
    const res = await getOrderFullRaw(ownerToken, orderId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Rec;
  };
  /** Leave only these items on the order. */
  const shrinkTo = async (orderId: string, keep: ItemKey[]) => {
    const placed = list((await readOrder(orderId)).orderItems);
    const res = await modifyTabletOrderRaw(tablet, session, orderId, {
      orderItems: lines(keep).map((line) => {
        const row = placed.find((i) => i.menuItemId === line.menuItemId);
        expect(row, `${line.menuItemName} is on the order`).toBeTruthy();
        return { ...line, id: row!.id };
      }),
      voidReason: "Guest changed their mind",
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Rec;
  };
  /** A $25 gift card sold for cash: its full code. */
  const sellCard = async (key: string) => {
    const res = await pos("POST", "/gift-cards/sell", {
      amount: 25,
      tender: "CASH",
      deliveryMethod: "PHYSICAL",
      idempotencyKey: `one-${runId}-sell-${key}`,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(201);
    return String((res.data.data as Rec).code);
  };
  const balanceOf = async (code: string) => {
    const res = await getGiftCardBalanceRaw(code);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return Number(((res.data as Rec).data as Rec).currentBalance);
  };

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    released = await probeSavedCardsBackend(adminToken);
    if (!released) return;
    const tenant = await createSecondOwner(adminToken, `${runId}one`, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId) throw new Error("[one-payment] no tenant");
    restaurantId = tenant.restaurantId;
    ownerToken = tenant.accessToken;
    await updateRestaurantSettingsApi(ownerToken, restaurantId, {
      acceptingOrders: true,
    });
    await ensureTaxRate(ownerToken, restaurantId, 7);
    await setOpenAllDayHours(ownerToken, restaurantId);
    await setRestaurantPublishedApi(adminToken, restaurantId, true);
    const onboard = await stripeTestOnboardingRaw(ownerToken, restaurantId);
    if (onboard.status !== 200)
      throw new Error(`[one-payment] stripe: ${JSON.stringify(onboard.data)}`);
    // A pay link points at the restaurant's ordering site.
    await ensureOrderingSlug(
      adminToken,
      "restaurant",
      restaurantId,
      `auto-one-${runId}`
    );
    const config = await putGiftCardConfigAdminRaw(adminToken, restaurantId, {
      isEnabled: true,
      allowPhysicalActivation: true,
      allowCashFunding: true,
    });
    if (!config.ok)
      throw new Error(`[one-payment] config: ${JSON.stringify(config.data)}`);

    const food = await createMenuGroupNamed(ownerToken, `Food ${runId}`, {
      restaurantId,
    });
    for (const item of Object.values(items))
      item.id = (
        await createMenuItemFull(ownerToken, food.id, item.name, item.price)
      ).id;

    const device = await createTabletDevice(
      adminToken,
      restaurantId,
      `auto-one-${runId}`
    );
    deviceId = device.id;
    tablet = await tabletLogin(device.name, device.code);
    const member = await setOwnerPosPin(ownerToken, restaurantId, "8462");
    session = await tabletStaffSignIn(tablet, member, "8462");
    await openRegisterSessionPos(tablet, session, 100);
  });

  test.afterAll(async () => {
    if (!adminToken || !restaurantId) return;
    if (deviceId)
      await deactivateTabletDevice(adminToken, restaurantId, deviceId).catch(
        () => {}
      );
    await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
  });

  test.beforeEach(async () => {
    await allure.label("feature", "POS money paths");
    await allure.label("story", "One order, one payment");
    await allure.label("severity", "critical");
    requireRelease("savedCardsBackend", released);
  });

  test("TC-2506: once the counter took a part, the pay link takes nothing; mark as paid records only the rest", async () => {
    const orderId = await placeUnpaid(["burger", "fries"], 17.12);
    const customerPhone = generateSeedPhone();
    const sendLink = () =>
      pos("POST", "/send-payment-link", { orderId, customerPhone });
    const sent = await sendLink();
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    const token =
      /\/token\/([^/?#]+)$/.exec(String(sent.data.paymentLinkUrl))?.[1] ?? "";
    expect(token, "the link carries a token").not.toBe("");
    const link = (method: "GET" | "POST", path = "", body?: Rec) =>
      apiRequestRaw<Rec>(
        method,
        `/api/voice/order/${orderId}/${token}${path}`,
        body
      );
    const open = await link("GET");
    expect(open.status, JSON.stringify(open.data)).toBe(200);
    expect((open.data.data as Rec).amountDueBeforeTip).toBe(17.12);

    const part = await settleTabCashRaw(tablet, session, orderId, {
      amount: 10,
      cashTendered: 10,
      idempotencyKey: `one-${runId}-part`,
    });
    expect(part.status, JSON.stringify(part.data)).toBe(200);
    expect(part.data).toMatchObject({ remaining: 7.12, closed: false });

    const card = await link("POST", "/payment-intent", {});
    expect(card.status, JSON.stringify(card.data)).toBe(400);
    expect(card.data.errorCode).toBe("PAID_AT_COUNTER");
    expect(words(card.data)).toBe(
      "This order is being paid at the restaurant. Please pay the rest there."
    );
    const resend = await sendLink();
    expect(resend.status, JSON.stringify(resend.data)).toBe(400);
    expect(words(resend.data)).toBe(
      "The counter already took a part of this order, or has a card on the reader for it. Take the rest there, or remove that payment first."
    );

    const markPaid = () =>
      pos("POST", `/orders/${orderId}/mark-paid`, {
        cashTendered: 10,
        cashChange: 2.88,
      });
    const rest = await markPaid();
    expect(rest.status, JSON.stringify(rest.data)).toBe(200);
    // A second tap: already paid, and no cash is written down again.
    expect((await markPaid()).status).toBe(200);
    const detail = await getOrderStatisticsDetailRaw(ownerToken, orderId);
    expect(detail.status, JSON.stringify(detail.data)).toBe(200);
    expect(detail.data.paymentStatus).toBe("COMPLETED");
    expect(
      list(detail.data.payments)
        .map((p) => `${p.paymentMethod} ${p.status} ${p.amount}`)
        .sort()
    ).toEqual(["CASH SUCCEEDED 10", "CASH SUCCEEDED 7.12"]);

    const paidPage = await link("GET");
    expect(paidPage.status).toBe(401);
    const paidCard = await link("POST", "/payment-intent", {});
    expect(paidCard.status).toBe(400);
    for (const res of [paidPage, paidCard]) {
      expect(res.data).toMatchObject({
        alreadyPaid: true,
        errorCode: "PAY_LINK_ALREADY_PAID",
      });
      expect(words(res.data)).toBe(
        "This order has already been paid, so please don't pay again. If your card was charged more than once, contact the restaurant."
      );
    }
  });

  test("TC-2507: a part-paid order made smaller gives the gift card its money first, then cash, once", async () => {
    const code = await sellCard("shrink");
    const orderId = await placeUnpaid(["burger", "fries", "soda"], 20.33);
    const gift = await settleTabGiftCardRaw(tablet, orderId, {
      code,
      amount: 10,
      idempotencyKey: `one-${runId}-shrink-gift`,
    });
    expect(gift.status, JSON.stringify(gift.data)).toBe(200);
    expect(await balanceOf(code)).toBe(15);
    const cash = await settleTabCashRaw(tablet, session, orderId, {
      amount: 5,
      cashTendered: 5,
      idempotencyKey: `one-${runId}-shrink-cash`,
    });
    expect(cash.status, JSON.stringify(cash.data)).toBe(200);
    expect(cash.data).toMatchObject({ remaining: 5.33, closed: false });

    // $15.00 taken for a $3.21 soda: $11.79 too much.
    const smaller = await shrinkTo(orderId, ["soda"]);
    expect(smaller).toMatchObject({
      refundedToGiftCard: 10,
      requiresRefund: 1.79,
    });
    expect(await balanceOf(code)).toBe(25);
    expect(Number((await readOrder(orderId)).refundDueAmount)).toBe(1.79);

    const handBack = () =>
      pos("POST", `/orders/${orderId}/record-cash-refund`, {});
    const handed = await handBack();
    expect(handed.status, JSON.stringify(handed.data)).toBe(200);
    expect(handed.data).toMatchObject({ recorded: 1.79, refundDue: 0 });
    const again = await handBack();
    expect(again.status, JSON.stringify(again.data)).toBe(400);
    expect(words(again.data)).toBe(
      "No cash is left to hand back on this order. It may already be recorded."
    );

    const after = await readOrder(orderId);
    expect(Number(after.total)).toBe(3.21);
    expect(Number(after.refundDueAmount ?? 0)).toBe(0);
    expect(after.paymentStatus).toBe("COMPLETED");
  });

  test("TC-2508: cancelling gives a gift card only what it still paid", async () => {
    const code = await sellCard("cancel");
    const orderId = await placeUnpaid(["burger", "fries", "soda"], 20.33);
    const gift = await settleTabGiftCardRaw(tablet, orderId, {
      code,
      amount: 15,
      idempotencyKey: `one-${runId}-cancel-gift`,
    });
    expect(gift.status, JSON.stringify(gift.data)).toBe(200);
    expect(await balanceOf(code)).toBe(10);

    // $15.00 taken for a $12.84 burger: $2.16 back, and the order is paid.
    const smaller = await shrinkTo(orderId, ["burger"]);
    expect(smaller).toMatchObject({
      refundedToGiftCard: 2.16,
      requiresRefund: 0,
    });
    expect(await balanceOf(code)).toBe(12.16);
    expect((await readOrder(orderId)).paymentStatus).toBe("COMPLETED");

    const preview = await pos("GET", `/orders/${orderId}/cancel-preview`);
    expect(preview.status, JSON.stringify(preview.data)).toBe(200);
    expect(preview.data.totals).toMatchObject({ giftCard: 12.84, cash: 0 });
    const cancelled = await pos("POST", `/cancel-order/${orderId}`, {
      reason: "Guest left",
      refundSettledPayments: true,
    });
    expect(cancelled.status, JSON.stringify(cancelled.data)).toBe(200);
    expect((await readOrder(orderId)).status).toBe("REFUNDED");
    expect(await balanceOf(code)).toBe(25);
  });

  test("TC-2509: a paid order can't be closed by a status change, which would keep the money", async () => {
    const orderId = await placeUnpaid(["burger"], 12.84);
    const paid = await pos("POST", `/orders/${orderId}/mark-paid`, {
      cashTendered: 20,
      cashChange: 7.16,
    });
    expect(paid.status, JSON.stringify(paid.data)).toBe(200);
    const { status } = await readOrder(orderId);

    for (const via of ["order", "statistics"] as const)
      for (const closed of ["CANCELLED", "REFUNDED"]) {
        const res = await updateOrderStatusRaw(
          ownerToken,
          orderId,
          closed,
          via
        );
        expect(res.status, `${via} ${closed}`).toBe(400);
        expect(words(res.data), `${via} ${closed}`).toBe(
          "This order is already paid. Use Cancel on the order: it cancels it and gives the money back."
        );
      }
    const after = await readOrder(orderId);
    expect(after.status, "nothing moved").toBe(status);
    expect(after.paymentStatus).toBe("COMPLETED");

    // No money on it: a status change may still close it.
    const unpaid = await placeUnpaid(["soda"], 3.21);
    const closed = await updateOrderStatusRaw(ownerToken, unpaid, "CANCELLED");
    expect(closed.status, JSON.stringify(closed.data)).toBe(200);
    expect((await readOrder(unpaid)).status).toBe("CANCELLED");
  });

  test("TC-2510: an online order a gift card covers, sent twice with one id, is one order and one payment", async () => {
    const code = await sellCard("online");
    const body = {
      restaurantId,
      orderType: "PICKUP",
      orderSource: "WEB",
      subtotal: 12,
      tax: 0.84,
      tip: 0,
      total: 12.84,
      customerEmail: `auto-one-${runId}@restaunax-test.com`,
      customerPhone: generateSeedPhone(),
      firstName: "Gia",
      lastName: "Guest",
      giftCardCode: code,
      giftCardAmountUsed: 12.84,
      orderItems: lines(["burger"]),
      clientRequestId: randomUUID(),
    };
    const place = () =>
      apiRequestRaw<Rec>(
        "POST",
        `/api/order/new/restaurantId/${restaurantId}`,
        body
      );
    const first = await place();
    expect(first.status, JSON.stringify(first.data)).toBe(201);
    expect(first.data).toMatchObject({ paymentStatus: "COMPLETED", total: 0 });
    // The card is debited right after the order is placed (in the background).
    await expect.poll(() => balanceOf(code), { timeout: 20_000 }).toBe(12.16);

    // The answer got lost, so the page sends it again. The card holds too
    // little for a second order, so only the first one can be the answer.
    const second = await place();
    expect(second.status, JSON.stringify(second.data)).toBe(201);
    expect(second.data.id, "the first order again").toBe(first.data.id);
    expect(await balanceOf(code)).toBe(12.16);
  });
});
