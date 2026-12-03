/**
 * 26-send-receipt.spec.ts — staff and owners send the receipt of any paid
 * order, download a clean customer PDF, and find a walk-in by card or amount
 * (TC-2068..TC-2075). The portal half is
 * tests/dashboard/owner/order-receipt-download.spec.ts (TC-2076).
 *
 * RestauNax feat/send-receipt (docs/features/RECEIPTS.md). No browser: the POS
 * is played through its own API. A per-run throwaway restaurant with a
 * REGISTER device (the owner signed in with a PIN, drawer open) and a KIOSK
 * device; a second restaurant's owner is the stranger.
 *
 * Runs on QA and locally (gated by RELEASED_ON_QA.sendReceipt). Orders are
 * paid in cash at the register, so no Stripe is needed. Three things no
 * route does go through the backend's test support (utils/e2eSupport.ts,
 * gated by RELEASED_ON_QA.e2eSupport): backdating an order (TC-2068's
 * "30 days old", TC-2069's 24h refusal), the refund row (TC-2070: the owner
 * refund route needs a Stripe payment) and a card last 4 (TC-2075's card
 * half). The sent email is read from Mailpit when
 * MAILPIT_BASE_URL is set. SMS is not sent in tests (Twilio is off locally and
 * real on QA); a text is asserted only where it is refused (bad number).
 *
 *   TC-2068 staff on a register email the receipt of a paid order (30 days old where the database is reachable); the history row is masked.
 *   TC-2069 a kiosk may send a fresh order but not one older than 24h; a register without a staff session gets 401.
 *   TC-2070 a refunded order still sends, and its /r/ page shows the refund.
 *   TC-2071 an open check is refused (400, notPaid).
 *   TC-2072 the 4th send of one receipt on one channel in an hour answers 429.
 *   TC-2073 another restaurant's owner gets 403 on send, history and PDF.
 *   TC-2074 the PDF is application/pdf and shows no Stripe fee or "Net to you".
 *   TC-2075 owner search by card last 4 and by amount finds the walk-in order.
 *   TC-2077 the owner's receipt.pdf of an open check is refused (400, notPaid).
 *
 * Not here on purpose: the hourly caps per restaurant (60 a channel) and per
 * recipient (10, any restaurant) answer RATE_LIMITED (429). They are unit-tested
 * in the backend (sendReceiptForOrder.test.ts); an e2e would have to send 60
 * real receipts.
 */
import { execFileSync } from "child_process";
import * as allure from "allure-js-commons";
import { test, expect } from "../../fixtures/base";
import { generateRunId } from "../../utils/testData";
import {
  ageOrder,
  e2eSupportPresent,
  markOrderRefunded,
  receiptTokensOf,
  setOrderCardLast4,
} from "../../utils/e2eSupport";
import {
  probeSendReceipt,
  RELEASED_ON_QA,
  releasePresent,
  requireRelease,
} from "../../utils/releaseGate";
import { waitForEmail } from "../../utils/emailHelper";
import {
  apiLogin,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  createTabletDevice,
  createTabletOrderRaw,
  deactivateTabletDevice,
  deleteTestRestaurant,
  ensureBusinessHours,
  getOrderDetailRaw,
  getReceiptPdfOwnerRaw,
  getReceiptSendsOwnerRaw,
  listOrdersRaw,
  openRegisterSessionPos,
  sendReceiptOwnerRaw,
  sendReceiptTabletRaw,
  setOwnerPosPin,
  settleTabCashRaw,
  updateRestaurantSettingsApi,
  tabletLogin,
  tabletStaffSignIn,
  updateDeviceModeOwnerRaw,
  BACKEND_URL,
  type ApiMenuItem,
} from "../../utils/apiHelper";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const EMAIL_DOMAIN = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";

/** A price no other order in the throwaway tenant shares, so an amount search finds one. */
const PRICE = 13.37;
const PIN = "8462";
/** restaunax-backend src/locales/en/error.json `receipt.*`. A refused send
 *  carries no errorCode (only LINK_UNAVAILABLE does), so the exact text is the
 *  contract asserted here. */
const NOT_PAID = "A receipt can only be sent for a paid order.";
const TOO_OLD = "This receipt is too old to send from a device.";

test.describe.configure({ mode: "serial" });

test.describe("Send any receipt (API)", { tag: ["@send-receipt"] }, () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenants)"
  );

  const runId = generateRunId();
  let adminToken = "";
  let ownerToken = "";
  let rid = "";
  let strangerToken = "";
  let strangerRid = "";
  let item: ApiMenuItem;
  let registerId = "";
  let kioskId = "";
  let register = "";
  let kiosk = "";
  let staffSession = "";
  let mailSeq = 0;
  /** The send-receipt routes exist on this stack (probed once in beforeAll). */
  let present = false;
  const gate = () => requireRelease("sendReceipt", present);
  /** The backend's test support is there (probed once in beforeAll). */
  let support = false;
  const needSupport = () => requireRelease("e2eSupport", support);
  /** For a half of a test: done once the flag is on, or wherever it is there. */
  const supportOn = () => RELEASED_ON_QA.e2eSupport || support;

  const mail = () => `auto-receipt-${runId}-${++mailSeq}@${EMAIL_DOMAIN}`;
  const body = (extra: Record<string, unknown> = {}) => ({
    restaurantId: rid,
    orderType: "PICKUP",
    paymentMethod: "CASH",
    subtotal: PRICE,
    tax: 0,
    tip: 0,
    processingFee: 0,
    total: PRICE,
    customerPhone: "",
    orderItems: [
      {
        menuItemId: item.id,
        menuItemName: item.name,
        quantity: 1,
        price: PRICE,
      },
    ],
    ...extra,
  });
  let tableSeq = 0;
  /** A table check, open: nothing paid yet. */
  const openCheck = async () => {
    const r = await createTabletOrderRaw(
      register,
      staffSession,
      body({
        paymentMethod: undefined,
        openCheck: true,
        tableName: `R${runId}-${++tableSeq}`,
        guestCount: 2,
      })
    );
    expect(r.status, JSON.stringify(r.data)).toBe(201);
    return r.data.id!;
  };
  /** An order paid in full in cash at the register. */
  const paidOrder = async () => {
    const id = await openCheck();
    const s = await settleTabCashRaw(register, staffSession, id, {
      amount: PRICE,
      cashTendered: 20,
      idempotencyKey: `rcpt-${runId}-${id}`,
    });
    expect(s.status, JSON.stringify(s.data)).toBe(200);
    return id;
  };
  /** Move an order's creation time back. */
  const age = (orderId: string, hours: number) => ageOrder(orderId, hours * 60);
  /** The email reached Mailpit (only checked when MAILPIT_BASE_URL is set;
   *  the history row's `succeeded` is the proof otherwise). */
  const mailArrived = async (to: string): Promise<boolean> => {
    if (!process.env.MAILPIT_BASE_URL) return true;
    try {
      await waitForEmail(to, { timeoutMs: 30_000 });
      return true;
    } catch {
      return false;
    }
  };
  /** The PDF's text, or null when pdftotext is not on PATH. */
  const pdfText = (bytes: Buffer): string | null => {
    try {
      return execFileSync("pdftotext", ["-layout", "-", "-"], {
        input: bytes,
        encoding: "utf8",
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  };
  const sends = async (orderId: string) => {
    const r = await getReceiptSendsOwnerRaw(ownerToken, orderId);
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    return r.data.sends as {
      channel: string;
      to: string;
      source: string;
      succeeded: boolean;
    }[];
  };

  test.beforeAll(async () => {
    test.setTimeout(240_000);
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId) throw new Error("[receipt] no tenant");
    rid = tenant.restaurantId;
    ownerToken = tenant.accessToken;
    const other = await createSecondOwner(adminToken, `${runId}x`, {
      alwaysFresh: true,
    });
    strangerToken = other.accessToken;
    strangerRid = other.restaurantId ?? "";
    await ensureBusinessHours(ownerToken, rid);
    await updateRestaurantSettingsApi(ownerToken, rid, {
      tableServiceEnabled: true,
      acceptingOrders: true,
    });

    const group = await createMenuGroupNamed(ownerToken, `Receipt ${runId}`, {
      restaurantId: rid,
    });
    item = await createMenuItemFull(
      ownerToken,
      group.id,
      `Receipt Burger ${runId}`,
      PRICE
    );

    const reg = await createTabletDevice(adminToken, rid, `rcpt-reg-${runId}`);
    registerId = reg.id;
    expect(
      (await updateDeviceModeOwnerRaw(adminToken, rid, reg.id, "REGISTER")).ok
    ).toBe(true);
    register = await tabletLogin(reg.name, reg.code);
    const kio = await createTabletDevice(adminToken, rid, `rcpt-kio-${runId}`);
    kioskId = kio.id;
    expect(
      (await updateDeviceModeOwnerRaw(adminToken, rid, kio.id, "KIOSK")).ok
    ).toBe(true);
    kiosk = await tabletLogin(kio.name, kio.code);

    const member = await setOwnerPosPin(ownerToken, rid, PIN);
    staffSession = await tabletStaffSignIn(register, member, PIN);
    await openRegisterSessionPos(register, staffSession, 100);
    present = await probeSendReceipt(ownerToken, await paidOrder());
    support = await e2eSupportPresent();
  });

  test.afterAll(async () => {
    if (!adminToken) return;
    for (const id of [registerId, kioskId])
      if (id) await deactivateTabletDevice(adminToken, rid, id).catch(() => {});
    for (const id of [rid, strangerRid])
      if (id) await deleteTestRestaurant(adminToken, id).catch(() => {});
  });

  test.beforeEach(async () => {
    await allure.label("feature", "Send any receipt");
    await allure.label("severity", "critical");
  });

  test("TC-2068: staff on a register email the receipt of a paid order (30 days old); the history row is masked", async () => {
    gate();
    const id = await paidOrder();
    // The POS door has no age limit; the 30 days proves it.
    if (supportOn()) await age(id, 30 * 24);
    const to = mail();
    const r = await sendReceiptTabletRaw(register, staffSession, id, {
      channel: "email",
      to,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.success).toBe(true);
    expect(r.data.send).toMatchObject({
      channel: "email",
      source: "POS",
      succeeded: true,
    });
    expect(r.data.send.to).not.toContain(to);
    expect(r.data.send.to).toMatch(/^a•••@/);
    expect(await mailArrived(to), "the email reached Mailpit").toBe(true);
    const rows = await sends(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: "POS", succeeded: true });
    // SMS is off locally: the refusal path is still the real one.
    const bad = await sendReceiptTabletRaw(register, staffSession, id, {
      channel: "sms",
      to: "123",
    });
    expect(bad.status, JSON.stringify(bad.data)).toBe(400);
  });

  test("TC-2069: a kiosk may send a fresh order but not one older than 24h; a register without a staff session gets 401", async () => {
    gate();
    const fresh = await paidOrder();
    const kioskTo = mail();
    const ok = await sendReceiptTabletRaw(kiosk, undefined, fresh, {
      channel: "email",
      to: kioskTo,
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(ok.data.send).toMatchObject({ source: "KIOSK", succeeded: true });
    // The kiosk sends the same receipt email an owner does: View receipt +
    // Download PDF (it used to send the order confirmation, with neither).
    if (process.env.MAILPIT_BASE_URL) {
      const sent = await waitForEmail(kioskTo, { timeoutMs: 30_000 });
      if (
        releasePresent(
          "kioskReceiptEmail",
          /\/r\/[\w-]+\/pdf/.test(sent.html_body)
        )
      ) {
        expect(sent.html_body).toContain("View receipt");
        expect(sent.html_body).toContain("Download PDF");
      }
    }

    // The 24h refusal needs an old order.
    if (supportOn()) {
      const old = await paidOrder();
      await age(old, 25);
      const refused = await sendReceiptTabletRaw(kiosk, undefined, old, {
        channel: "email",
        to: mail(),
      });
      expect(refused.status, JSON.stringify(refused.data)).toBe(400);
      expect(refused.data.success).toBe(false);
      expect(refused.data.message).toBe(TOO_OLD);
      // The same order, from the register with a staff session, has no age limit.
      const staff = await sendReceiptTabletRaw(register, staffSession, old, {
        channel: "email",
        to: mail(),
      });
      expect(staff.status, JSON.stringify(staff.data)).toBe(200);
    }

    const noSession = await sendReceiptTabletRaw(register, undefined, fresh, {
      channel: "email",
      to: mail(),
    });
    expect(noSession.status).toBe(401);
    expect(noSession.data.errorCode).toBe("sessionRequired");
  });

  test("TC-2070: a refunded order still sends, and its /r/ page shows the refund", async () => {
    gate();
    needSupport();
    const id = await paidOrder();
    // The owner refund route needs a Stripe payment (a cash order answers
    // PAYMENT_NOT_FOUND), so the refund is recorded the way the route leaves
    // it: a SUCCEEDED Refund row and a REFUNDED order.
    await markOrderRefunded(id, PRICE);
    const to = mail();
    const r = await sendReceiptOwnerRaw(ownerToken, id, {
      channel: "email",
      to,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.send).toMatchObject({ source: "PORTAL", succeeded: true });
    const [link] = await receiptTokensOf(id);
    expect(link, "a receipt link was minted").toBeTruthy();
    const page = await fetch(`${BACKEND_URL}/r/${link}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toMatch(/refund/i);
    // Control: the page of an order that was not refunded says nothing of it.
    const plain = await paidOrder();
    const sent = await sendReceiptOwnerRaw(ownerToken, plain, {
      channel: "email",
      to: mail(),
    });
    expect(sent.status, JSON.stringify(sent.data)).toBe(200);
    const [plainLink] = await receiptTokensOf(plain);
    const plainPage = await fetch(`${BACKEND_URL}/r/${plainLink}`);
    expect(await plainPage.text()).not.toMatch(/refund/i);
  });

  test("TC-2071: an open check is refused: a receipt needs money taken (400)", async () => {
    gate();
    const id = await openCheck();
    const to = mail();
    const r = await sendReceiptTabletRaw(register, staffSession, id, {
      channel: "email",
      to,
    });
    expect(r.status, JSON.stringify(r.data)).toBe(400);
    expect(r.data.message).toBe(NOT_PAID);
    const o = await sendReceiptOwnerRaw(ownerToken, id, {
      channel: "email",
      to,
    });
    expect(o.status).toBe(400);
    expect(o.data.message).toBe(NOT_PAID);
    expect(await sends(id)).toHaveLength(0);
  });

  test("TC-2072: the 4th send of one receipt on one channel within an hour answers 429", async () => {
    gate();
    const id = await paidOrder();
    for (let i = 0; i < 3; i++) {
      const r = await sendReceiptTabletRaw(register, staffSession, id, {
        channel: "email",
        to: mail(),
      });
      expect(r.status, `send ${i + 1}: ${JSON.stringify(r.data)}`).toBe(200);
    }
    const fourth = await sendReceiptOwnerRaw(ownerToken, id, {
      channel: "email",
      to: mail(),
    });
    expect(fourth.status, JSON.stringify(fourth.data)).toBe(429);
    expect(await sends(id)).toHaveLength(3);
  });

  test("TC-2073: another restaurant's owner gets 403 on send, history and PDF", async () => {
    gate();
    const id = await paidOrder();
    const send = await sendReceiptOwnerRaw(strangerToken, id, {
      channel: "email",
      to: mail(),
    });
    expect(send.status, JSON.stringify(send.data)).toBe(403);
    const hist = await getReceiptSendsOwnerRaw(strangerToken, id);
    expect(hist.status).toBe(403);
    const pdf = await getReceiptPdfOwnerRaw(strangerToken, id);
    expect(pdf.status).toBe(403);
    expect(await sends(id)).toHaveLength(0);
  });

  test("TC-2074: the PDF is application/pdf and shows no Stripe fee or 'Net to you'", async () => {
    gate();
    const id = await paidOrder();
    const pdf = await getReceiptPdfOwnerRaw(ownerToken, id);
    expect(pdf.status).toBe(200);
    expect(pdf.contentType).toContain("application/pdf");
    expect(pdf.disposition).toMatch(/attachment; filename="receipt-.+\.pdf"/);
    expect(pdf.bytes.subarray(0, 5).toString()).toBe("%PDF-");
    // No JS PDF text extractor is in the dependencies (and none is added), so
    // the content checks use the pdftotext binary when it is on PATH.
    const text = pdfText(pdf.bytes);
    if (text === null) {
      test.info().annotations.push({
        type: "skipped-check",
        description:
          "pdftotext is not on PATH: the PDF's text (item, price, no Stripe, no Net to you) was not checked; content type, filename and %PDF- were.",
      });
    } else {
      expect(text).toContain(item.name);
      expect(text).toContain("13.37");
      expect(text).not.toMatch(/stripe/i);
      expect(text).not.toMatch(/net to you/i);
    }
  });

  test("TC-2077: the owner's receipt.pdf of an open check is refused (400, notPaid)", async () => {
    gate();
    const id = await openCheck();
    const pdf = await getReceiptPdfOwnerRaw(ownerToken, id);
    expect(pdf.status, JSON.stringify(pdf.data)).toBe(400);
    expect(pdf.contentType).not.toContain("application/pdf");
    expect(pdf.data?.message).toBe(NOT_PAID);
  });

  test("TC-2075: owner search by card last 4 and by amount finds the walk-in order", async () => {
    gate();
    const id = await paidOrder();
    // The card half needs an order with a card: a cash walk-in has none, so
    // the last 4 is set through test support.
    if (supportOn()) {
      const last4 = String(1000 + (Date.now() % 8999));
      await setOrderCardLast4(id, last4);
      const byCard = await listOrdersRaw(ownerToken, rid, { search: last4 });
      expect(byCard.status, JSON.stringify(byCard.data)).toBe(200);
      expect(byCard.data.orders.map((o) => o.id)).toContain(id);
    }
    const byAmount = await listOrdersRaw(ownerToken, rid, {
      search: `$${PRICE}`,
    });
    expect(byAmount.status).toBe(200);
    expect(byAmount.data.orders.map((o) => o.id)).toContain(id);
    // A bare integer is a receipt/order number, never an amount. Pick one
    // that is neither this order's daily number nor inside its receipt number
    // (receipt search is a "contains"), so a hit could only be an amount match.
    const detail = await getOrderDetailRaw(ownerToken, id);
    expect(detail.status, JSON.stringify(detail.data)).toBe(200);
    const receiptNo = String(detail.data.receiptNumber ?? "");
    const dailyNo = String(detail.data.orderNumber ?? "");
    const bareTerm = ["13", "14", "17", "19", "23", "29", "31", "37"].find(
      (n) => !receiptNo.includes(n) && dailyNo !== n
    )!;
    const bare = await listOrdersRaw(ownerToken, rid, { search: bareTerm });
    expect(bare.status).toBe(200);
    expect(bare.data.orders.map((o) => o.id)).not.toContain(id);
  });
});
