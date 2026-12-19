/**
 * api-marketplace-menu.spec.ts — RestauNax runs a restaurant's Uber Eats menu
 * (TC-2387 → TC-2391, TC-2396 → TC-2399; RestauNax feat/marketplace-menu-stage
 * and its follow-up of 2026-12-15), over the API.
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
 * TC-2387 Reading their menu: `POST …/menu/read` gives the counts (2 matched,
 *         1 suggested, 3 with no match), the list says which dish matches
 *         which, with Uber's prices, and nothing is sent to the store.
 * TC-2388 Their menu changes between the review and the send: 409
 *         TAKEOVER_REVIEW_STALE with words to show, the review is read again
 *         (a new fingerprint, now saying their menu can't be read), and
 *         nothing is sent or added.
 * TC-2389 A takeover with every default: the review keeps every price
 *         (Uber's prices are about 10% above ours, so that is the rule
 *         proposed), the send is ACCEPTED, the menu is managed, and the menu
 *         the store got holds the fixture's dishes at the fixture's prices
 *         (the suggested match goes under our name, the review's default).
 * TC-2390 A dish brought in is sold on Uber Eats only: marked so on the
 *         owner's menu, absent from the storefront's menu, a website order
 *         for it is refused (one for the Burger is taken), and an Uber Eats
 *         order that names it by our id is that dish.
 * TC-2391 After a price edit and "send now", the menu the store gets carries
 *         the new price, by the rule (Burger $13.00 + 10%, up to .99 =
 *         $14.99), and nothing else moves.
 * TC-2396 Before the hand-over (two menus), the item read says which dishes
 *         are matched: Burger and Fries yes, the suggested Salad no (the
 *         editor's "Changes here don't reach Uber Eats" line).
 * TC-2397 After it (one shared menu), the Burger and the Beer read managed
 *         and sold there (the "Changes here also go to your Uber Eats menu"
 *         line, and the delete / option-removal questions).
 * TC-2398 Who may: the owner reads canConnect; RestauNax staff read
 *         canConnect false, canManage true, are refused the takeover, Stop
 *         managing, Disconnect (and the Uber sign-in) with 403
 *         NOT_RESTAURANT_OWNER, nothing changes, Send now still works; the
 *         Change store routes are gone (404).
 * TC-2399 A co-owner (canConnect true) stops managing, starts and cancels a
 *         takeover and disconnects; a manager (both flags false) is refused
 *         all three. Needs Mailpit (the two are invited by email); it runs
 *         last, as it lets the menu go and disconnects the store.
 *
 * Deploy gate: `RELEASED_ON_QA.marketplaceMenu`, off until RestauNax
 * feat/marketplace-menu-stage is on QA. Where the server does not offer the
 * menu tools to the tenant (`menu.offered` false: a production backend,
 * where RestauNax's release check keeps the marketplace off) the tests skip
 * and say so until
 * `marketplaceMenu` is flipped; then they fail with that reason. The tests
 * that hand the menu over (TC-2388..2391, TC-2397..2399) also need the
 * takeover offered (`menu.takeoverOffered`: on locally and on QA, off in
 * production until menu management is released).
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
  changeStoreRoutesRaw,
  connectStartRaw,
  connectionsRaw,
  disconnectRaw,
  freshMarketplaceMenu,
  getTakeoverRaw,
  leaveMarketplace,
  matchesRaw,
  menuSettingsRaw,
  menusSentTo,
  pricesIn,
  readMenuRaw,
  sendMenuNowRaw,
  sendTakeoverRaw,
  startTakeoverRaw,
  stopManagingRaw,
  takeoverOutcome,
  uberConnectionOf,
  type SentMenu,
} from "../../../utils/marketplaceMenuApi";
import {
  createRestaurantCoOwner,
  createRestaurantManager,
} from "../../../utils/managerApi";
import {
  probeMarketplaceMenu,
  requireOffered,
  requireRelease,
} from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const TAX_PERCENT = 8;
const MAILPIT = !!process.env.MAILPIT_BASE_URL;
const EMAIL_DOMAIN = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";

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
  let takeoverOffered = false;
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
    // NO_HOURS); the website order of TC-2390 needs the rest.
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
    const menuView = (await uberConnectionOf(token, restaurantId))?.menu;
    offered = menuView?.offered === true;
    takeoverOffered = menuView?.takeoverOffered === true;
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

  /**
   * The steps after matching hand the menu over to RestauNax, so they need
   * "Manage my Uber Eats menu from RestauNax" offered here
   * (`menu.takeoverOffered`: on locally and on QA, off in production until
   * menu management is released), not only the matching tools
   * (`menu.offered`).
   */
  const requireTakeover = () =>
    requireOffered(
      "marketplaceMenu",
      takeoverOffered,
      'This environment does not offer "Manage my Uber Eats menu from RestauNax" to the tenant (`menu.takeoverOffered` false: a production backend, where menu management is not released yet)'
    );

  test.beforeEach(async () => {
    requireRelease("marketplaceMenu", present);
    requireOffered(
      "marketplaceMenu",
      offered,
      "This environment does not offer the marketplace menu tools to the tenant (`menu.offered` false: a production backend, where RestauNax's release check keeps the marketplace off)"
    );
    await allure.label("feature", "Marketplace menu");
    await allure.label("severity", "critical");
  });

  test("TC-2387: reading their menu gives the counts and the matches, and sends nothing", async () => {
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

  test("TC-2396: before the menu is handed over, the item read says which dishes are matched (the two-menus line)", async () => {
    await allure.description(
      "GET /api/marketplace/menu-settings for our dishes while Uber Eats keeps its own menu: the Uber " +
        "Eats entry is not managed and names the platform ('Uber Eats'); the Burger and the Fries are " +
        "matched (the editor says 'Changes here don't reach Uber Eats. Change it there too.'), the " +
        "Garden Salad, only suggested so far, is not (no line)."
    );
    const uberOf = async (menuItemId: string) => {
      const res = await menuSettingsRaw(token, restaurantId, menuItemId);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const uber = res.data.marketplaces?.find(
        (m) => m.platform === "UBER_EATS"
      );
      expect(uber, JSON.stringify(res.data)).toBeTruthy();
      return uber!;
    };
    const burger = await uberOf(ours.burger);
    expect(burger).toMatchObject({
      displayName: "Uber Eats",
      managed: false,
      matched: true,
    });
    expect((await uberOf(ours.fries)).matched).toBe(true);
    const salad = await uberOf(ours.salad);
    expect(salad.managed).toBe(false);
    expect(salad.matched, "a suggestion is not a match").toBe(false);
  });

  test("TC-2388: their menu changes between the review and the send: 409, the review is read again, nothing is sent", async () => {
    requireTakeover();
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

  test("TC-2389: a takeover with every default is accepted, and the store gets the fixture's dishes at its prices", async () => {
    requireTakeover();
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

  test("TC-2397: once the menu is handed over, the item read says it is one shared menu (the shared-menu line)", async () => {
    requireTakeover();
    await allure.description(
      "After the takeover, GET /api/marketplace/menu-settings for the Burger and for the Beer brought " +
        "in: the Uber Eats entry is managed and the item is sold there, which is what makes the editor " +
        "say 'Changes here also go to your Uber Eats menu.' and ask before a delete or an option removal."
    );
    const beer = (await ownerMenu()).find((i) => i.name === "Beer");
    expect(beer).toBeTruthy();
    for (const [name, id] of [
      ["Burger", ours.burger],
      ["Beer", beer!.id],
    ] as const) {
      const res = await menuSettingsRaw(token, restaurantId, id);
      expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(200);
      const uber = res.data.marketplaces?.find(
        (m) => m.platform === "UBER_EATS"
      );
      expect(uber?.managed, name).toBe(true);
      expect(uber?.item.isSold, name).toBe(true);
    }
  });

  test("TC-2390: a dish brought in is sold on Uber Eats only: not on the storefront, refused on the website, ordered on Uber by our id", async () => {
    requireTakeover();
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

  test("TC-2391: after a price edit and send now, the menu the store gets carries the new price", async () => {
    requireTakeover();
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

  test("TC-2398: owner-level: the owner may connect and hand over; RestauNax staff may do the everyday work only, and Change store is gone", async () => {
    requireTakeover();
    await allure.description(
      "GET /api/marketplace/connections says who may do what: the owner reads canConnect and canManage " +
        "true; RestauNax staff (ADMIN) read canConnect false and canManage true. As staff, starting a " +
        "takeover and stopping the managed menu answer 403 NOT_RESTAURANT_OWNER with 'Only the " +
        "restaurant's owner or a co-owner can do this.', disconnecting answers 403 NOT_RESTAURANT_OWNER, " +
        "and (where Uber Eats can be connected here) so does starting the Uber sign-in. Nothing changed: " +
        "the menu is still managed and the store still connected. Send now, everyday work, still answers " +
        "200 for staff. The Change store routes answer 404."
    );
    const NOT_OWNER = "Only the restaurant's owner or a co-owner can do this.";
    const owner = await connectionsRaw(token, restaurantId);
    expect(owner.status, JSON.stringify(owner.data)).toBe(200);
    expect(owner.data).toMatchObject({ canConnect: true, canManage: true });
    const staff = await connectionsRaw(adminToken, restaurantId);
    expect(staff.status, JSON.stringify(staff.data)).toBe(200);
    expect(staff.data).toMatchObject({ canConnect: false, canManage: true });

    const before = await uberConnectionOf(token, restaurantId);
    expect(before?.menu?.managed).toBe(true);

    const start = await startTakeoverRaw(adminToken, connectionId);
    expect(start.status, JSON.stringify(start.data)).toBe(403);
    expect(start.data).toMatchObject({
      code: "NOT_RESTAURANT_OWNER",
      message: NOT_OWNER,
    });
    const stop = await stopManagingRaw(adminToken, connectionId);
    expect(stop.status, JSON.stringify(stop.data)).toBe(403);
    expect(stop.data).toMatchObject({
      code: "NOT_RESTAURANT_OWNER",
      message: NOT_OWNER,
    });
    const disconnect = await disconnectRaw(adminToken, connectionId);
    expect(disconnect.status, JSON.stringify(disconnect.data)).toBe(403);
    expect(disconnect.data.code).toBe("NOT_RESTAURANT_OWNER");
    if (owner.data.uberEats?.available === true) {
      const connect = await connectStartRaw(adminToken, restaurantId);
      expect(connect.status, JSON.stringify(connect.data)).toBe(403);
      expect(connect.data.code).toBe("NOT_RESTAURANT_OWNER");
      expect(connect.data.authorizeUrl).toBeUndefined();
    }

    const after = await uberConnectionOf(token, restaurantId);
    expect(after?.status, "the store is still connected").toBe(before?.status);
    expect(after?.menu?.managed, "the menu is still managed").toBe(true);

    const now = await sendMenuNowRaw(adminToken, connectionId);
    expect(now.status, JSON.stringify(now.data)).toBe(200);

    const [stores, change] = await changeStoreRoutesRaw(token, connectionId);
    expect(stores.status, "GET …/stores is gone").toBe(404);
    expect(change.status, "POST …/change-store is gone").toBe(404);
  });

  test("TC-2399: a co-owner may hand the menu over, stop managing it and disconnect; a manager may do none of it", async () => {
    requireTakeover();
    test.skip(
      !MAILPIT,
      "MAILPIT_BASE_URL not set: the co-owner and the manager are invited by email"
    );
    test.setTimeout(300_000);
    await allure.description(
      "Two team members with their own accounts (invite → Mailpit → register): one made a co-owner, " +
        "one a manager. The manager reads canConnect and canManage false and is refused stopping the " +
        "managed menu, starting a takeover and disconnecting (403 or 404; nothing changes). The " +
        "co-owner reads canConnect true; where Uber Eats can be connected here, starting the Uber " +
        "sign-in gives them an authorize URL. The co-owner stops managing (200, the menu is no longer " +
        "managed), starts a takeover (200, a DRAFT) and cancels it, then disconnects (200, the store " +
        "is DISCONNECTED)."
    );
    const coOwnerEmail = `auto-mkco-${runId}@${EMAIL_DOMAIN}`;
    const coOwnerPassword = `Automation!Co-${runId}`;
    const managerEmail = `auto-mkmgr-${runId}@${EMAIL_DOMAIN}`;
    const managerPassword = `Automation!Mgr-${runId}`;
    await createRestaurantCoOwner({
      adminToken,
      ownerToken: token,
      restaurantId,
      email: coOwnerEmail,
      password: coOwnerPassword,
      firstName: "Cora",
      lastName: "Coowner",
      tag: "[marketplace-menu]",
    });
    await createRestaurantManager({
      adminToken,
      ownerToken: token,
      restaurantId,
      email: managerEmail,
      password: managerPassword,
      firstName: "Milo",
      lastName: "Manager",
      tag: "[marketplace-menu]",
    });
    const coOwner = (await apiLogin(coOwnerEmail, coOwnerPassword)).accessToken;
    const manager = (await apiLogin(managerEmail, managerPassword)).accessToken;

    await allure.step("A manager may do none of it", async () => {
      const list = await connectionsRaw(manager, restaurantId);
      expect(list.status, JSON.stringify(list.data)).toBe(200);
      expect(list.data).toMatchObject({ canConnect: false, canManage: false });
      for (const [what, call] of [
        ["stop managing", () => stopManagingRaw(manager, connectionId)],
        ["start a takeover", () => startTakeoverRaw(manager, connectionId)],
        ["disconnect", () => disconnectRaw(manager, connectionId)],
      ] as const) {
        const res = await call();
        expect(
          [403, 404],
          `${what}: ${res.status} ${JSON.stringify(res.data)}`
        ).toContain(res.status);
      }
      const still = await uberConnectionOf(token, restaurantId);
      expect(still?.menu?.managed, "the menu is still managed").toBe(true);
      expect(still?.status).not.toBe("DISCONNECTED");
    });

    await allure.step("A co-owner is owner-level", async () => {
      const list = await connectionsRaw(coOwner, restaurantId);
      expect(list.status, JSON.stringify(list.data)).toBe(200);
      expect(list.data).toMatchObject({ canConnect: true, canManage: true });
      if (list.data.uberEats?.available === true) {
        const connect = await connectStartRaw(coOwner, restaurantId);
        expect(connect.status, JSON.stringify(connect.data)).toBe(200);
        expect(connect.data.authorizeUrl).toBeTruthy();
      }

      const stop = await stopManagingRaw(coOwner, connectionId);
      expect(stop.status, JSON.stringify(stop.data)).toBe(200);
      expect((await uberConnectionOf(token, restaurantId))?.menu?.managed).toBe(
        false
      );

      const review = await startTakeoverRaw(coOwner, connectionId);
      expect(review.status, JSON.stringify(review.data)).toBe(200);
      expect(review.data.takeover?.status).toBe("DRAFT");
      const cancel = await cancelTakeoverRaw(coOwner, connectionId);
      expect(cancel.status, JSON.stringify(cancel.data)).toBe(200);

      const gone = await disconnectRaw(coOwner, connectionId);
      expect(gone.status, JSON.stringify(gone.data)).toBe(200);
      expect((await uberConnectionOf(token, restaurantId))?.status).toBe(
        "DISCONNECTED"
      );
    });
  });
});
