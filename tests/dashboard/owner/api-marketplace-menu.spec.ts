/**
 * api-marketplace-menu.spec.ts — RestauNax runs a restaurant's Uber Eats menu
 * (TC-2371 → TC-2375; RestauNax feat/marketplace-menu-stage), over the API.
 *
 * The marketplace is the backend's fake store, given the fixture menu by the
 * e2e action `marketplace-menu-fixture` (see utils/marketplaceMenuApi.ts for
 * its dishes). Everything RestauNax does with it runs the real code: reading
 * and matching, the review, the send, the menu sent after an edit. Only the
 * calls to the store are faked, and `marketplace-menu-sent` reads back the
 * menus it was sent.
 *
 * One throwaway tenant (fresh owner, one published restaurant with hours and
 * a tax rate), removed in afterAll after the menu is let go and the store
 * disconnected. Our menu: Mains = Burger $11.29, Garden Salad $7.50, Fries
 * $3.90. So the matcher matches Burger and Fries by name, only suggests
 * Garden Salad for their Salad, and finds nothing for Beer, Water and
 * Tostada, which a takeover brings in as dishes sold on Uber Eats only.
 * The file starts clean from any state (freshMarketplaceMenu: a managed menu
 * is let go and an open review cancelled before the fixture is loaded).
 *
 * TC-2371 Reading their menu: `POST …/menu/read` gives the counts (2 matched,
 *         1 suggested, 3 with no match), the list says which dish matches
 *         which, with Uber's prices, and nothing is sent to the store.
 * TC-2372 Their menu changes between the review and the send: 409
 *         TAKEOVER_REVIEW_STALE with words to show, the review is read again
 *         (a new fingerprint, now saying their menu can't be read), and
 *         nothing is sent or added.
 * TC-2373 A takeover with every default: the review keeps every price
 *         (Uber's prices are about 10% above ours, so that is the rule
 *         proposed), the send is ACCEPTED, the menu is managed, and the menu
 *         the store got holds the fixture's dishes at the fixture's prices
 *         (the suggested match goes under our name, the review's default).
 * TC-2374 A dish brought in is sold on Uber Eats only: marked so on the
 *         owner's menu, absent from the storefront's menu, a website order
 *         for it is refused (one for the Burger is taken), and an Uber Eats
 *         order that names it by our id is that dish.
 * TC-2375 After a price edit and "send now", the menu the store gets carries
 *         the new price, by the rule (Burger $13.00 + 10%, up to .99 =
 *         $14.99), and nothing else moves.
 *
 * Deploy gate: `RELEASED_ON_QA.marketplaceMenu`, off until RestauNax
 * feat/marketplace-menu-stage is on QA. Where the server does not offer the
 * menu tools to the tenant (`menu.offered` false: MARKETPLACE_MENU_ENABLED
 * off, or a pilot list without it) the tests skip and say so until
 * `marketplaceMenu` is flipped; then they fail with that reason.
 * `@marketplace-menu`.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { e2e } from "../../../utils/e2eSupport";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  apiRequestRaw,
  applyMenuItemChanges,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  deleteTestRestaurant,
  ensureBusinessHours,
  ensureTaxRate,
  getOrderByIdRaw,
  getPublicMenuItems,
  placeGuestPickupOrderRaw,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
} from "../../../utils/apiHelper";
import {
  FIXTURE_DISHES,
  FIXTURE_ONLY_THERE,
  answerMatchRaw,
  cancelTakeoverRaw,
  freshMarketplaceMenu,
  getTakeoverRaw,
  leaveMarketplace,
  matchesRaw,
  menusSentTo,
  pricesIn,
  readMenuRaw,
  sendMenuNowRaw,
  sendTakeoverRaw,
  startTakeoverRaw,
  takeoverOutcome,
  uberConnectionOf,
  type SentMenu,
} from "../../../utils/marketplaceMenuApi";
import {
  probeMarketplaceMenu,
  requireOffered,
  requireRelease,
} from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const TAX_PERCENT = 8;

interface OwnerMenuItem {
  id: string;
  name: string;
  price: number;
  notOnOwnMenu?: boolean;
  onlyOnMarketplaces?: string[];
}

test.describe.configure({ mode: "serial" });

test.describe("Owner — RestauNax runs the Uber Eats menu: matching, takeover, send now (API) @marketplace-menu", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
  );

  const runId = generateRunId();
  let adminToken = "";
  let token = "";
  let restaurantId = "";
  let connectionId = "";
  let present = false;
  let offered = false;
  const ours = { burger: "", salad: "", fries: "" };

  /** The owner's own read of the menu, as the dashboard asks for it. */
  const ownerMenu = async (): Promise<OwnerMenuItem[]> => {
    const res = await apiRequestRaw<{
      menus?: { groups?: { items?: OwnerMenuItem[] }[] }[];
    }>(
      "GET",
      `/menu/restaurants/${restaurantId}/menus?channel=owner`,
      undefined,
      token
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return (res.data.menus ?? []).flatMap((m) =>
      (m.groups ?? []).flatMap((g) => g.items ?? [])
    );
  };
  const sentCount = async () => (await menusSentTo(restaurantId)).length;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    // Probe before minting anything: nothing is created on a stack without it.
    present = await probeMarketplaceMenu(adminToken);
    if (!present) return;

    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId)
      throw new Error("[marketplace-menu] no throwaway tenant");
    restaurantId = tenant.restaurantId;
    token = tenant.accessToken;
    // A menu without opening hours is not sent (TAKEOVER_MENU_PROBLEM
    // NO_HOURS); the website order of TC-2374 needs the rest.
    await ensureBusinessHours(token, restaurantId);
    await ensureTaxRate(token, restaurantId, TAX_PERCENT);
    await updateRestaurantSettingsApi(token, restaurantId, {
      acceptingOrders: true,
    });
    await setRestaurantPublishedApi(adminToken, restaurantId, true);

    const mains = await createMenuGroupNamed(token, "Mains", {
      restaurantId,
    });
    ours.burger = (
      await createMenuItemFull(token, mains.id, "Burger", 11.29)
    ).id;
    ours.salad = (
      await createMenuItemFull(token, mains.id, "Garden Salad", 7.5)
    ).id;
    ours.fries = (await createMenuItemFull(token, mains.id, "Fries", 3.9)).id;

    connectionId = await freshMarketplaceMenu(token, restaurantId);
    offered =
      (await uberConnectionOf(token, restaurantId))?.menu?.offered === true;
  });

  test.afterAll(async () => {
    if (token && restaurantId) await leaveMarketplace(token, restaurantId);
    if (adminToken && restaurantId)
      await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
        console.warn(
          `[marketplace-menu] cleanup of restaurant ${restaurantId}:`,
          err
        )
      );
  });

  test.beforeEach(async () => {
    requireRelease("marketplaceMenu", present);
    requireOffered(
      "marketplaceMenu",
      offered,
      "This environment does not offer the marketplace menu tools to the tenant (MARKETPLACE_MENU_ENABLED off, or MARKETPLACE_MENU_PILOT_RESTAURANT_IDS without it)"
    );
    await allure.label("feature", "Marketplace menu");
    await allure.label("severity", "critical");
  });

  test("TC-2371: reading their menu gives the counts and the matches, and sends nothing", async () => {
    await allure.description(
      "POST …/menu/read on the fixture menu answers readable with 2 matched (Burger, Fries), 1 " +
        "suggested (their Salad → our Garden Salad) and 3 with no match (Beer, Water, Tostada). The " +
        "match list names our dish for each, with Uber's price in cents. The store was sent nothing."
    );
    const before = await sentCount();

    const read = await readMenuRaw(token, connectionId);
    expect(read.status, JSON.stringify(read.data)).toBe(200);
    expect(read.data.readable).toBe(true);
    expect(read.data.counts).toEqual({
      matched: 2,
      suggested: 1,
      noMatch: 3,
      notOnMenu: 0,
    });

    const list = await matchesRaw(token, connectionId);
    expect(list.status, JSON.stringify(list.data)).toBe(200);
    const dishes = Object.fromEntries(
      (list.data.entries ?? [])
        .filter((e) => e.kind === "ITEM")
        .map((e) => [e.externalName, e])
    );
    expect(Object.keys(dishes).sort()).toEqual(
      Object.keys(FIXTURE_DISHES).sort()
    );
    for (const [name, cents] of Object.entries(FIXTURE_DISHES))
      expect(dishes[name]?.externalPriceCents, name).toBe(cents);
    expect(dishes.Burger).toMatchObject({
      state: "MATCHED",
      ourId: ours.burger,
    });
    expect(dishes.Fries).toMatchObject({ state: "MATCHED", ourId: ours.fries });
    expect(dishes.Salad).toMatchObject({
      state: "SUGGESTED",
      ourId: ours.salad,
      ourName: "Garden Salad",
    });
    for (const name of FIXTURE_ONLY_THERE)
      expect(dishes[name], name).toMatchObject({
        state: "NO_MATCH",
        ourId: null,
      });

    expect(await sentCount(), "nothing is sent while matching").toBe(before);
  });

  test("TC-2372: their menu changes between the review and the send: 409, the review is read again, nothing is sent", async () => {
    await allure.description(
      "The suggestion is confirmed, a review is made, then the store's menu changes (the fixture's " +
        "empty variant). Sending the old review answers 409 TAKEOVER_REVIEW_STALE with a sentence; the " +
        "takeover is still a DRAFT with a new fingerprint and now says their menu can't be read. Nothing " +
        "was sent and nothing was added to our menu."
    );
    const list = await matchesRaw(token, connectionId);
    const salad = (list.data.entries ?? []).find(
      (e) => e.externalName === "Salad"
    );
    const answer = await answerMatchRaw(token, connectionId, salad!.id, {
      action: "CONFIRM",
      ourId: ours.salad,
    });
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    expect(answer.data.counts).toMatchObject({ matched: 3, suggested: 0 });

    const review = await startTakeoverRaw(token, connectionId);
    expect(review.status, JSON.stringify(review.data)).toBe(200);
    const first = review.data.takeover!;
    expect(first).toMatchObject({
      status: "DRAFT",
      unreadable: false,
      unconfirmed: 0,
      problems: [],
    });

    const before = await sentCount();
    try {
      // Their menu changes: the store now shows none.
      await e2e("marketplace-menu-fixture", {
        restaurantId,
        variant: "empty",
      });
      const send = await sendTakeoverRaw(token, connectionId, {
        fingerprint: first.fingerprint,
      });
      expect(send.status, JSON.stringify(send.data)).toBe(409);
      expect(send.data.errorCode).toBe("TAKEOVER_REVIEW_STALE");
      expect(send.data.message).toMatch(/changed after this review was made/);

      const again = (await getTakeoverRaw(token, connectionId)).data.takeover;
      expect(again?.status).toBe("DRAFT");
      expect(again?.fingerprint).not.toBe(first.fingerprint);
      expect(
        again?.unreadable,
        "the review shows their menu as it is now"
      ).toBe(true);
      expect(await sentCount(), "nothing was sent").toBe(before);
      expect((await ownerMenu()).map((i) => i.name).sort()).toEqual([
        "Burger",
        "Fries",
        "Garden Salad",
      ]);
    } finally {
      // Their menu back, and no review left open for the next test.
      await e2e("marketplace-menu-fixture", { restaurantId });
      await cancelTakeoverRaw(token, connectionId);
    }
  });

  test("TC-2373: a takeover with every default is accepted, and the store gets the fixture's dishes at its prices", async () => {
    await allure.description(
      "A new review: readable, no problems, Beer, Water and Tostada brought in at $6.00, $3.00 and " +
        "$5.00, and no price changes (the proposed rule, menu price + 10% up to .99, gives Uber's own " +
        "prices). Sent with nothing changed: ACCEPTED, the connection's menu is managed, and the menu " +
        "the store got has the six dishes at the fixture's prices, their Salad under our name."
    );
    const started = await startTakeoverRaw(token, connectionId);
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const review = started.data.takeover!;
    expect(review).toMatchObject({
      status: "DRAFT",
      unreadable: false,
      unconfirmed: 0,
      problems: [],
    });
    expect(
      review.review.broughtIn.map((b) => [b.name, b.cents]).sort()
    ).toEqual(FIXTURE_ONLY_THERE.map((n) => [n, FIXTURE_DISHES[n]]).sort());
    expect(review.review.priceChanges).toEqual([]);
    expect(review.review.names).toEqual([
      expect.objectContaining({
        ours: "Garden Salad",
        theirs: "Salad",
        pick: "OURS",
      }),
    ]);

    const before = await sentCount();
    const send = await sendTakeoverRaw(token, connectionId, {
      fingerprint: review.fingerprint,
    });
    expect(send.status, JSON.stringify(send.data)).toBe(200);
    expect((await takeoverOutcome(token, connectionId))?.status).toBe(
      "ACCEPTED"
    );
    expect((await uberConnectionOf(token, restaurantId))?.menu?.managed).toBe(
      true
    );

    const sent = await menusSentTo(restaurantId);
    expect(sent.length, "the takeover sent a menu").toBeGreaterThan(before);
    const theTakeovers = sent[before] as SentMenu;
    const expected = {
      ...FIXTURE_DISHES,
      "Garden Salad": FIXTURE_DISHES.Salad,
    };
    delete (expected as Record<string, number>).Salad;
    expect(pricesIn(theTakeovers)).toEqual(expected);
    expect(theTakeovers.items[ours.burger]?.name, "sent under our id").toBe(
      "Burger"
    );
    expect(theTakeovers.categories.map((c) => c.name)).toEqual(
      expect.arrayContaining(["Mains", "Drinks", "Breakfast"])
    );
  });

  test("TC-2374: a dish brought in is sold on Uber Eats only: not on the storefront, refused on the website, ordered on Uber by our id", async () => {
    await allure.description(
      "After the takeover, Beer, Water and Tostada are on the owner's menu marked notOnOwnMenu and " +
        "'Uber Eats' only; the storefront's menu read lists none of them. A website order for the Beer " +
        "is refused, while the same order for the Burger is taken. An Uber Eats order whose line names " +
        "the Beer by our id (e2e marketplace-order with menuItemId) is that dish."
    );
    const menu = await ownerMenu();
    const beer = menu.find((i) => i.name === "Beer");
    expect(beer, JSON.stringify(menu.map((i) => i.name))).toBeTruthy();
    for (const name of FIXTURE_ONLY_THERE) {
      const item = menu.find((i) => i.name === name);
      expect(item?.notOnOwnMenu, name).toBe(true);
      expect(item?.onlyOnMarketplaces, name).toEqual(["Uber Eats"]);
    }
    expect(menu.find((i) => i.id === ours.burger)?.notOnOwnMenu).toBeFalsy();

    const storefront = (await getPublicMenuItems(restaurantId)).map(
      (i) => i.name
    );
    expect(storefront).toContain("Burger");
    for (const name of FIXTURE_ONLY_THERE)
      expect(storefront, `${name} is not on the website`).not.toContain(name);

    const order = (item: { id: string; name: string; price: number }) =>
      placeGuestPickupOrderRaw(restaurantId, {
        item,
        taxPercent: TAX_PERCENT,
        customerEmail: `marketplace-menu-${runId}@restaunax-test.com`,
      });
    const refused = await order({
      id: beer!.id,
      name: "Beer",
      price: beer!.price,
    });
    expect(refused.status, JSON.stringify(refused.data)).toBe(400);
    expect(refused.data.details).toMatchObject({
      code: "menu_item_unavailable",
      menuItemId: beer!.id,
    });
    const taken = await order({
      id: ours.burger,
      name: "Burger",
      price: 11.29,
    });
    expect(taken.status, JSON.stringify(taken.data)).toBeLessThan(300);

    const uber = await e2e<{ orderId: string }>("marketplace-order", {
      restaurantId,
      fulfillment: "PICKUP",
      items: [{ title: "Beer", price: 6, menuItemId: beer!.id }],
    });
    const row = await getOrderByIdRaw(token, uber.orderId);
    expect(row.status, JSON.stringify(row.data)).toBe(200);
    const lines = (row.data as { orderItems?: { menuItemId?: string }[] })
      .orderItems;
    expect(lines?.map((l) => l.menuItemId)).toEqual([beer!.id]);
  });

  test("TC-2375: after a price edit and send now, the menu the store gets carries the new price", async () => {
    await allure.description(
      "The Burger's menu price goes from $11.29 to $13.00. 'Send now' answers how the menu stands; " +
        "the next menu the store gets has the Burger at $14.99 (menu price + 10%, up to .99), and every " +
        "other dish at the price it had."
    );
    const before = await menusSentTo(restaurantId);
    const last = before.at(-1)!;
    await applyMenuItemChanges(token, ours.burger, { price: 13 });

    const now = await sendMenuNowRaw(token, connectionId);
    expect(now.status, JSON.stringify(now.data)).toBe(200);
    expect(now.data.sync, JSON.stringify(now.data)).toBeTruthy();

    // The send runs on the backend's queue: wait for the menu that has it.
    let newest: SentMenu | undefined;
    await expect
      .poll(
        async () => {
          const sent = await menusSentTo(restaurantId);
          newest = sent.length > before.length ? sent.at(-1) : undefined;
          return newest ? pricesIn(newest).Burger : null;
        },
        { timeout: 60_000, intervals: [1_000] }
      )
      .toBe(1499);
    expect(pricesIn(newest!)).toEqual({ ...pricesIn(last), Burger: 1499 });
  });
});
