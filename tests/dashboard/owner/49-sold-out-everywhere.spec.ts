/**
 * 49-sold-out-everywhere.spec.ts — a food that runs out is off everywhere it
 * is on the menu, and comes back everywhere (TC-2467..2478).
 *
 * One throwaway restaurant with French Fries as an item and as an option in
 * three others, so every place is known:
 *   French Fries (the item) · Burger Combo → Side* → Fries / Side Salad ·
 *   Fish Basket → Comes with* → Fries only · Chicken Wings → Extras → Fries,
 *   Dips → Ranch, and 6 Wings → Sauce → Ranch (an option inside an option) ·
 *   Loaded French Fries (a similar name). * = customers must pick one.
 *
 *  - TC-2467 the item editor has no Sold Out tick and keeps the marks.
 *  - TC-2468..2478 the sheet, the Options view, View Details, bringing back
 *    from either side, orders, the website, deals, who may, and chains.
 *
 * Gates: `RELEASED_ON_QA.soldOutEverywhere`, `soldOutEverywhereDashboard` and
 * `soldOutClearer` (the texts in the sheet, View Details, the editor).
 * `@sold-out-everywhere`. The tenant is deleted in afterAll.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createCustomerItemModal } from "../../../pages/customer/CustomerItemModal";
import { createCustomerMenuPage } from "../../../pages/customer/CustomerMenuPage";
import { createMenuAvailabilityPage } from "../../../pages/dashboard/restaurant/MenuManagementPage";
import { createSoldOutSheet } from "../../../pages/dashboard/restaurant/SoldOutSheet";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { createRestaurantManager } from "../../../utils/managerApi";
import {
  adminCreateChain,
  adminLinkRestaurantToChainRaw,
  adminUnlinkRestaurantFromChainRaw,
  apiLogin,
  createDealApi,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  deleteTestRestaurant,
  ensureBusinessHours,
  ensureTaxRate,
  flattenMenuItems,
  getMenuItemApi,
  getRestaurantMenusApi,
  quoteOrderRaw,
  setRestaurantPublishedApi,
  updateRestaurantSettingsApi,
  type ApiMenuItem,
  type ApiModifier,
} from "../../../utils/apiHelper";
import {
  probeSoldOutClearer,
  probeSoldOutEverywhere,
  probeSoldOutEverywhereDashboard,
  requireRelease,
} from "../../../utils/releaseGate";
import {
  menuOptionsRaw,
  postSoldOutRaw,
  soldOutMatchesRaw,
} from "../../../utils/soldOutApi";
import { generateRunId } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const DOMAIN = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
const FRIES = "French Fries";
const SIDES = "Sides";
const MAINS = "Mains";

test.describe(
  "Owner — sold out everywhere a food is on the menu",
  { tag: ["@sold-out-everywhere"] },
  () => {
    test.skip(
      !ADMIN_EMAIL || !ADMIN_PASSWORD,
      "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
    );

    const runId = generateRunId();
    let adminToken = "";
    let ownerToken = "";
    let ownerEmail = "";
    let ownerPassword = "";
    let restaurantId = "";
    let session: UiLoginSession | undefined;
    let backendPresent = false;
    let dashboardPresent = false;
    let clearerPresent = false;
    let fries: ApiMenuItem;
    let combo: ApiMenuItem;
    let basket: ApiMenuItem;
    let wings: ApiMenuItem;

    const page = (): Page => {
      if (!session) throw new Error("no browser session");
      return session.page;
    };
    const needsRelease = () => {
      requireRelease("soldOutEverywhere", backendPresent);
      requireRelease("soldOutEverywhereDashboard", dashboardPresent);
    };

    /** Every option of an item, those inside an option too. */
    const optionsOf = async (item: ApiMenuItem): Promise<ApiModifier[]> => {
      const { modifierGroups } = await getMenuItemApi(ownerToken, item.id);
      return (modifierGroups ?? []).flatMap((g) =>
        g.modifiers.flatMap((m) => [
          m,
          ...(m.childModifierGroups ?? []).flatMap((c) => c.modifiers),
        ])
      );
    };
    const optionIn = async (item: ApiMenuItem, name: string) => {
      const found = (await optionsOf(item)).find((o) => o.name === name);
      if (!found) throw new Error(`${item.name} has no option ${name}`);
      return found;
    };
    const isOff = async (item: ApiMenuItem, option: string) =>
      (await optionIn(item, option)).outOfStock;
    /** Where fries are off: the item, and the option in each of the three. */
    const friesOff = async () => {
      const [inCombo, inBasket, inWings, own] = await Promise.all([
        isOff(combo, FRIES),
        isOff(basket, FRIES),
        isOff(wings, FRIES),
        getMenuItemApi(ownerToken, fries.id),
      ]);
      return {
        item: own.outOfStock,
        combo: inCombo,
        basket: inBasket,
        wings: inWings,
      };
    };
    const EVERYWHERE = { item: true, combo: true, basket: true, wings: true };
    const NOWHERE = { item: false, combo: false, basket: false, wings: false };

    /** Everything back on sale, whatever the last test left. */
    const restoreAll = async () => {
      if (!backendPresent) return;
      const ids = (
        await Promise.all([combo, basket, wings].map((i) => optionsOf(i)))
      ).flat();
      const res = await postSoldOutRaw(ownerToken, restaurantId, {
        action: "restore",
        unavailableChannels: [],
        itemIds: [fries.id, combo.id, basket.id, wings.id],
        modifierIds: ids.map((o) => o.id),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    const markAllFries = async (unavailableChannels: string[] = []) => {
      const options = await Promise.all(
        [combo, basket, wings].map((i) => optionIn(i, FRIES))
      );
      const res = await postSoldOutRaw(ownerToken, restaurantId, {
        action: "mark",
        unavailableChannels,
        itemIds: [fries.id],
        modifierIds: options.map((o) => o.id),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    /** The combo as a customer's checkout prices it, with fries or salad. */
    const quoteCombo = async (side: string) =>
      quoteOrderRaw(restaurantId, {
        orderItems: [
          {
            menuItemId: combo.id,
            quantity: 1,
            selectedModifiers: [
              { modifierId: (await optionIn(combo, side)).id, quantity: 1 },
            ],
          },
        ],
      });

    /** What a customer is told who still has fries in the cart. */
    const expectRefused = async () => {
      const { status, data } = await quoteCombo(FRIES);
      expect(status, JSON.stringify(data)).toBe(400);
      expect(data.message).toBe(
        "Burger Combo: one of your choices is no longer available. Please choose again."
      );
    };

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(240_000);
      if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
      adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
      const tenant = await createSecondOwner(adminToken, `${runId}soe`, {
        alwaysFresh: true,
      });
      if (!tenant.restaurantId || !tenant.password)
        throw new Error("[sold-out-everywhere] no throwaway tenant");
      restaurantId = tenant.restaurantId;
      ownerToken = tenant.accessToken;
      ownerEmail = tenant.email;
      ownerPassword = tenant.password;
      await updateRestaurantSettingsApi(ownerToken, restaurantId, {
        acceptingOrders: true,
      });
      await setRestaurantPublishedApi(adminToken, restaurantId, true);
      await ensureBusinessHours(ownerToken, restaurantId);
      await ensureTaxRate(ownerToken, restaurantId);

      const sides = await createMenuGroupNamed(ownerToken, SIDES, {
        restaurantId,
      });
      const mains = await createMenuGroupNamed(ownerToken, MAINS, {
        restaurantId,
      });
      fries = await createMenuItemFull(ownerToken, sides.id, FRIES, 4);
      await createMenuItemFull(ownerToken, sides.id, `Loaded ${FRIES}`, 7);
      combo = await createMenuItemFull(
        ownerToken,
        mains.id,
        "Burger Combo",
        12,
        {
          modifierGroups: [
            {
              name: "Side",
              pricingMode: "INCLUDED",
              minSelections: 1,
              maxSelections: 1,
              modifiers: [{ name: FRIES }, { name: "Side Salad" }],
            },
          ],
        }
      );
      basket = await createMenuItemFull(
        ownerToken,
        mains.id,
        "Fish Basket",
        14,
        {
          modifierGroups: [
            {
              name: "Comes with",
              pricingMode: "INCLUDED",
              minSelections: 1,
              maxSelections: 1,
              modifiers: [{ name: FRIES }],
            },
          ],
        }
      );
      wings = await createMenuItemFull(
        ownerToken,
        mains.id,
        "Chicken Wings",
        10,
        {
          modifierGroups: [
            {
              name: "Extras",
              pricingMode: "ADJUSTS_PRICE",
              modifiers: [{ name: FRIES, price: 3 }],
            },
            {
              name: "Dips",
              pricingMode: "INCLUDED",
              modifiers: [{ name: "Ranch" }, { name: "Mayo" }],
            },
            {
              name: "How many",
              pricingMode: "INCLUDED",
              modifiers: [
                {
                  name: "6 Wings",
                  childModifierGroups: [
                    {
                      name: "Sauce",
                      pricingMode: "INCLUDED",
                      modifiers: [{ name: "Ranch" }, { name: "Buffalo" }],
                    },
                  ],
                },
              ],
            },
          ],
        }
      );
      backendPresent = await probeSoldOutEverywhere(ownerToken, restaurantId);
      dashboardPresent = await probeSoldOutEverywhereDashboard();
      clearerPresent = await probeSoldOutClearer();
      session = await loginViaUi(browser, ownerEmail, ownerPassword);
    });

    test.afterAll(async () => {
      if (session) await session.context.close().catch(() => {});
      if (adminToken && restaurantId)
        await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
          console.warn(`[sold-out-everywhere] cleanup ${restaurantId}:`, err)
        );
    });

    test.beforeEach(async () => {
      await allure.label("feature", "Sold out everywhere");
      await allure.label("severity", "critical");
      ownerToken = (await apiLogin(ownerEmail, ownerPassword)).accessToken;
      await restoreAll();
    });

    test("TC-2467: the item editor has no Sold Out tick, says where to do it, and saving an edit keeps what is sold out", async () => {
      requireRelease("soldOutClearer", clearerPresent);
      await allure.description(
        "Fries off online in Fish Basket. Edit the item, change its price: the Modifiers step has no Sold Out tick and " +
          "points to the Menu page. Save Item → the new price is there and fries are still sold out."
      );
      const { groupId, price } = await getMenuItemApi(ownerToken, basket.id);
      const marked = await postSoldOutRaw(ownerToken, restaurantId, {
        action: "mark",
        unavailableChannels: ["ONLINE"],
        itemIds: [],
        modifierIds: [(await optionIn(basket, FRIES)).id],
      });
      expect(marked.status, JSON.stringify(marked.data)).toBe(200);
      const editor = `/restaurant/restaurantId/${restaurantId}/groupId/${groupId}/itemId/${basket.id}/edit?from=menu`;
      await page().goto(editor, { waitUntil: "domcontentloaded" });
      const priceBox = page().locator('input[name="price"]').first();
      await expect(priceBox).toHaveValue(/^14/, { timeout: 20_000 });
      await priceBox.fill(String(price + 1));
      const next = page().getByRole("button", { name: /^Next/ });
      await next.click();
      await expect(
        page().getByText(
          "Ran out of an option? Mark it sold out on the Menu page"
        )
      ).toBeVisible();
      await expect(
        page()
          .getByText(FRIES)
          .or(page().locator(`input[value="${FRIES}"]`))
          .first()
      ).toBeVisible();
      await expect(page().getByTestId(/\.outOfStock$/)).toHaveCount(0);
      const save = page().getByRole("button", { name: "Save Item" });
      for (let i = 0; i < 4 && !(await save.isVisible()); i++) {
        await next.click();
        await page().waitForTimeout(500);
      }
      await save.click();
      await expect
        .poll(async () => (await getMenuItemApi(ownerToken, basket.id)).price, {
          timeout: 15_000,
        })
        .toBe(price + 1);
      const { outOfStock, unavailableChannels } = await optionIn(basket, FRIES);
      expect({ outOfStock, unavailableChannels }).toEqual({
        outOfStock: true,
        unavailableChannels: ["ONLINE"],
      });
    });

    test("TC-2468: turning an item off lists every item it is an option in, warns where nothing would be left, and turns off what stays ticked", async () => {
      needsRelease();
      await allure.description(
        "Menu → French Fries off: the sheet lists Burger Combo, Fish Basket and Chicken Wings, ticked, and Loaded " +
          "French Fries under similar names, not ticked. Fish Basket says nothing would be left to pick. Untick " +
          "Chicken Wings → 'Mark sold out in 3 places' → off in those three, still on in the wings."
      );
      const tab = createMenuAvailabilityPage(page());
      const sheet = createSoldOutSheet(page());
      await tab.goto(restaurantId);
      await tab.expandCategory(SIDES);
      await tab.itemRow(SIDES, FRIES).getByRole("switch").click();
      await sheet.waitForPlaces();
      for (const name of ["Burger Combo", "Fish Basket", "Chicken Wings"])
        await expect(sheet.box(sheet.same(name))).toBeChecked();
      await expect(
        sheet.box(sheet.similar(`Loaded ${FRIES}`))
      ).not.toBeChecked();
      await expect(
        sheet.same("Fish Basket").getByTestId("sold-out-none-left")
      ).toBeVisible();
      await expect(
        sheet.same("Burger Combo").getByTestId("sold-out-none-left")
      ).toHaveCount(0);

      await sheet.box(sheet.same("Chicken Wings")).click();
      await expect(sheet.confirmButton()).toHaveText(
        "Mark sold out in 3 places"
      );
      const { status, body } = await sheet.confirm();
      expect(status).toBe(200);
      expect(body).toMatchObject({ action: "mark", unavailableChannels: [] });
      await expect(
        tab.toast(`${FRIES} is now sold out in 3 places`)
      ).toBeVisible();
      await tab.assertItemOutOfStock(SIDES, FRIES);
      expect(await friesOff()).toEqual({ ...EVERYWHERE, wings: false });
    });

    test("TC-2469: checkout refuses a sold-out option and still takes the others", async () => {
      requireRelease("soldOutEverywhere", backendPresent);
      await allure.description(
        "Fries off everywhere: the public quote for a Burger Combo with fries says one of the choices is no longer available, with " +
          "Side Salad it prices. Off for in-person orders only: the online quote with fries prices again."
      );
      await markAllFries();
      await expectRefused();
      expect((await quoteCombo("Side Salad")).data.quote?.subtotal).toBe(12);
      await restoreAll();
      await markAllFries(["IN_PERSON"]);
      const priced = await quoteCombo(FRIES);
      expect(priced.status, JSON.stringify(priced.data)).toBe(200);
      expect(priced.data.quote?.subtotal).toBe(12);
    });

    test("TC-2470: the website greys the option out while it is sold out, and offers it again after", async ({
      page: customer,
    }) => {
      requireRelease("soldOutEverywhere", backendPresent);
      await allure.description(
        "Burger Combo on the website: with fries off, French Fries can't be picked and Side Salad can; the French " +
          "Fries item itself is off the menu. Back on: both can be picked."
      );
      const menu = createCustomerMenuPage(customer);
      const modal = createCustomerItemModal(customer);
      await markAllFries();
      await menu.goto(restaurantId);
      await expect(menu.menuItemCard("Burger Combo")).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        customer.getByRole("heading", { name: FRIES, exact: true })
      ).toHaveCount(0);
      await menu.openItemModal("Burger Combo");
      await modal.assertOptionDisabled(FRIES);
      await modal.selectOption("Side Salad");
      await modal.assertAddToCartEnabled();

      await restoreAll();
      await menu.goto(restaurantId);
      await menu.openItemModal("Burger Combo");
      await modal.selectOption(FRIES);
      await modal.assertAddToCartEnabled();
    });

    test("TC-2471: turning the item back on lists the places still off, already ticked, and one tap brings them all back", async () => {
      needsRelease();
      await allure.description(
        "Fries off in four places. Menu → French Fries on: 'Bring \"French Fries\" back?' lists the three items, " +
          "ticked; confirm → on in all four. With fries off in one place only, the switch just turns it on. Two items " +
          "switched on quickly both come back, and a failed search is said, not hidden."
      );
      const tab = createMenuAvailabilityPage(page());
      const sheet = createSoldOutSheet(page());
      await markAllFries();
      await tab.goto(restaurantId);
      await tab.expandCategory(SIDES);
      await tab.assertItemOutOfStock(SIDES, FRIES);
      const toggle = tab.itemRow(SIDES, FRIES).getByRole("switch");
      await toggle.click();
      await sheet.waitForPlaces();
      await expect(
        sheet.sheet().getByText(`Bring "${FRIES}" back?`)
      ).toBeVisible();
      for (const name of ["Burger Combo", "Fish Basket", "Chicken Wings"])
        await expect(sheet.box(sheet.same(name))).toBeChecked();
      await expect(sheet.confirmButton()).toHaveText("Bring back in 4 places");
      expect((await sheet.confirm()).body.action).toBe("restore");
      await tab.assertItemAvailable(SIDES, FRIES);
      expect(await friesOff()).toEqual(NOWHERE);

      await allure.step("Off in one place only: no question", async () => {
        const res = await postSoldOutRaw(ownerToken, restaurantId, {
          action: "mark",
          unavailableChannels: [],
          itemIds: [fries.id],
          modifierIds: [],
        });
        expect(res.status).toBe(200);
        await tab.goto(restaurantId);
        await tab.expandCategory(SIDES);
        await tab.assertItemOutOfStock(SIDES, FRIES);
        const { status } = await tab.markAvailable(SIDES, FRIES);
        expect(status).toBe(200);
        await expect(sheet.sheet()).toBeHidden();
        await tab.assertItemAvailable(SIDES, FRIES);
      });

      const MATCHES = /\/sold-out\/matches/;
      const markItems = async (category: string, items: ApiMenuItem[]) => {
        const res = await postSoldOutRaw(ownerToken, restaurantId, {
          action: "mark",
          unavailableChannels: [],
          itemIds: items.map((i) => i.id),
          modifierIds: [],
        });
        expect(res.status).toBe(200);
        await tab.goto(restaurantId);
        await tab.expandCategory(category);
        for (const { name } of items)
          await tab.assertItemOutOfStock(category, name);
      };

      await allure.step("Two switched on one after the other", async () => {
        await markItems(MAINS, [combo, basket]);
        // Slow enough that the second tap lands while the first still looks.
        await page().route(MATCHES, async (route) => {
          await new Promise((r) => setTimeout(r, 1_200));
          await route.continue();
        });
        await tab.itemRow(MAINS, combo.name).getByRole("switch").click();
        await tab.itemRow(MAINS, basket.name).getByRole("switch").click();
        await tab.assertItemAvailable(MAINS, combo.name);
        await tab.assertItemAvailable(MAINS, basket.name);
        await page().unroute(MATCHES);
        for (const { id } of [combo, basket])
          expect((await getMenuItemApi(ownerToken, id)).outOfStock).toBe(false);
      });

      await allure.step("The other places can't be checked", async () => {
        await markItems(SIDES, [fries]);
        await page().route(MATCHES, (route) => route.abort());
        await tab.itemRow(SIDES, FRIES).getByRole("switch").click();
        await expect(
          sheet.sheet().getByTestId("sold-out-search-failed")
        ).toBeVisible();
        await page().unroute(MATCHES);
        expect((await sheet.confirm()).body.action).toBe("restore");
        await tab.assertItemAvailable(SIDES, FRIES);
        expect((await friesOff()).item).toBe(false);
      });
    });

    test("TC-2472: the Options view turns an option off in every item at once, changes where, and brings it back with the item itself", async () => {
      needsRelease();
      await allure.description(
        "Menu → Options lists French Fries once, 'in 3 items'. Off for online orders: the item French Fries is in " +
          "the list too; all four read online only. The amber chip changes it to everywhere. Turning it on again " +
          "from here brings the item back as well."
      );
      const sheet = createSoldOutSheet(page());
      await sheet.gotoOptions(restaurantId);
      const row = sheet.optionRow(FRIES);
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("in 3 items");
      await page()
        .getByRole("textbox", { name: "Search options" })
        .fill("fren");
      await expect(page().getByTestId("option-row")).toHaveCount(1);

      await sheet.optionSwitch(FRIES).click();
      await sheet.waitForPlaces();
      await expect(sheet.box(sheet.same(FRIES))).toBeChecked();
      await sheet.scope("Online orders").check();
      expect((await sheet.confirm()).body).toMatchObject({
        action: "mark",
        unavailableChannels: ["ONLINE"],
      });
      await expect(row.getByTestId("option-scope-chip")).toHaveText(
        "Sold out online"
      );
      expect(await friesOff()).toEqual(EVERYWHERE);
      const listed = await menuOptionsRaw(ownerToken, restaurantId);
      expect(
        listed.data.data?.options.find((o) => o.name === FRIES)
      ).toMatchObject({
        itemCount: 3,
        soldOutItemCount: 3,
        unavailableChannels: ["ONLINE"],
      });

      await row.getByTestId("option-scope-chip").click();
      await sheet.waitForPlaces();
      await expect(sheet.scope("Online orders")).toBeChecked();
      await sheet.scope("Everywhere").check();
      expect((await sheet.confirm()).body).toMatchObject({
        action: "change",
        unavailableChannels: [],
      });
      await expect(row.getByTestId("option-scope-chip")).toHaveCount(0);

      await sheet.optionSwitch(FRIES).click();
      await sheet.waitForPlaces();
      await sheet.confirm();
      expect(await friesOff()).toEqual(NOWHERE);
    });

    test("TC-2473: View Details turns one option off in one item, and the Options view says where it is off", async () => {
      needsRelease();
      await allure.description(
        "View Details on Burger Combo → French Fries off → Untick all → 'Mark sold out' → off in the combo only. " +
          "The Options view reads 'Sold out in 1'; its chip lists that place and brings it back."
      );
      const tab = createMenuAvailabilityPage(page());
      const sheet = createSoldOutSheet(page());
      await tab.goto(restaurantId);
      await tab.expandCategory(MAINS);
      await tab
        .itemRow(MAINS, "Burger Combo")
        .getByTestId("menu-row-view")
        .click();
      if (clearerPresent)
        await expect(
          page().getByTestId("option-switch-heading").first()
        ).toHaveText("Available");
      await sheet.detailOptionRow(FRIES).getByRole("switch").click();
      await sheet.waitForPlaces();
      await sheet.sheet().getByRole("button", { name: "Untick all" }).click();
      await expect(sheet.confirmButton()).toHaveText("Mark sold out");
      await sheet.confirm();
      expect(await friesOff()).toEqual({ ...NOWHERE, combo: true });

      await sheet.gotoOptions(restaurantId);
      const chip = sheet.optionRow(FRIES).getByTestId("option-sold-out-in");
      await expect(chip).toHaveText("Sold out in 1");
      await chip.click();
      await sheet.waitForPlaces();
      await sheet.confirm();
      await expect(chip).toHaveCount(0);
      expect(await friesOff()).toEqual(NOWHERE);
    });

    test("TC-2474: an option inside an option is found too", async () => {
      requireRelease("soldOutEverywhere", backendPresent);
      await allure.description(
        "Ranch is a dip in Chicken Wings and a sauce inside its '6 Wings': the matches list both places with " +
          "their paths, and marking them turns both off."
      );
      const found = await soldOutMatchesRaw(ownerToken, restaurantId, {
        optionName: "ranch",
        action: "mark",
      });
      expect(found.status, JSON.stringify(found.data)).toBe(200);
      const [only] = found.data.data?.same ?? [];
      expect(only?.itemName).toBe("Chicken Wings");
      expect(only?.places.map((p) => p.path)).toEqual([
        ["Dips"],
        ["How many", "6 Wings", "Sauce"],
      ]);
      const res = await postSoldOutRaw(ownerToken, restaurantId, {
        action: "mark",
        unavailableChannels: [],
        itemIds: [],
        modifierIds: only?.places.map((p) => p.id),
      });
      expect(res.data.data?.places).toHaveLength(2);
      const ranch = (await optionsOf(wings)).filter((o) => o.name === "Ranch");
      expect(ranch.map((o) => o.outOfStock)).toEqual([true, true]);

      if (!clearerPresent) return;
      await allure.step("The sheet: one of the two places only", async () => {
        await restoreAll();
        const sheet = createSoldOutSheet(page());
        await sheet.gotoOptions(restaurantId);
        await sheet.optionSwitch("Ranch").click();
        await sheet.waitForPlaces();
        const item = sheet.same("Chicken Wings");
        await expect(item).toContainText("Offered in 2 places in this item:");
        await expect(item.getByTestId("sold-out-place")).toHaveText([
          'Option in "Dips"',
          'Option in "How many > 6 Wings > Sauce"',
        ]);
        await item.getByLabel('Option in "Dips"', { exact: true }).uncheck();
        await expect(sheet.confirmButton()).toHaveText("Mark sold out");
        await sheet.confirm();
        const now = (await optionsOf(wings)).filter((o) => o.name === "Ranch");
        expect(now.map((o) => o.outOfStock)).toEqual([false, true]);
      });
    });

    test("TC-2475: a combo that needs the item is named before it is marked, stops while it is off, and returns with it", async () => {
      needsRelease();
      await allure.description(
        "A live combo needs French Fries. Turning fries off names the combo under 'Good to know'; once off, the " +
          "public deals no longer list it; back on, they do."
      );
      const name = `AUTO Fries Combo ${runId}`;
      await createDealApi(ownerToken, restaurantId, name, 9, [
        { id: fries.id, name: FRIES, price: 4 },
        { id: wings.id, name: "Chicken Wings", price: 10 },
      ]);
      const offered = async () => {
        const res = await fetch(
          `${process.env.BACKEND_URL ?? "https://api.qa.restaunax.com"}/api/deals/restaurant/${restaurantId}/active`
        );
        expect(res.status).toBe(200);
        return JSON.stringify(await res.json()).includes(name);
      };
      expect(await offered()).toBe(true);
      const tab = createMenuAvailabilityPage(page());
      const sheet = createSoldOutSheet(page());
      await tab.goto(restaurantId);
      await tab.expandCategory(SIDES);
      await tab.itemRow(SIDES, FRIES).getByRole("switch").click();
      await sheet.waitForPlaces();
      await expect(sheet.sheet().getByTestId("sold-out-notes")).toContainText(
        name
      );
      await sheet.confirm();
      expect(await offered()).toBe(false);
      await restoreAll();
      expect(await offered()).toBe(true);
    });

    test("TC-2476: nobody else's login may read or mark the menu, and a bad request changes nothing", async () => {
      requireRelease("soldOutEverywhere", backendPresent);
      await allure.description(
        "Without a login 401; another restaurant's owner 403, on all three routes. An unknown channel, an unknown " +
          "action or no place at all is a 400. An option of another menu is refused. Nothing changes."
      );
      const other = await createSecondOwner(adminToken, `${runId}soo`, {
        alwaysFresh: true,
      });
      const friesInCombo = (await optionIn(combo, FRIES)).id;
      const mark = {
        action: "mark",
        unavailableChannels: [] as string[],
        itemIds: [fries.id],
        modifierIds: [friesInCombo],
      };
      try {
        for (const [token, status] of [
          [undefined, 401],
          [other.accessToken, 403],
        ] as const) {
          const answers = [
            await soldOutMatchesRaw(token, restaurantId, {
              itemId: fries.id,
              action: "mark",
            }),
            await postSoldOutRaw(token, restaurantId, mark),
            await menuOptionsRaw(token, restaurantId),
          ];
          expect(answers.map((a) => a.status)).toEqual([
            status,
            status,
            status,
          ]);
        }
        for (const bad of [
          { ...mark, unavailableChannels: ["ONLNE"] },
          { ...mark, action: "delete" },
          { ...mark, itemIds: [], modifierIds: [] },
        ])
          expect(
            (await postSoldOutRaw(ownerToken, restaurantId, bad)).status
          ).toBe(400);
        // Their own restaurant, our option.
        expect(
          (
            await postSoldOutRaw(other.accessToken, other.restaurantId ?? "", {
              ...mark,
              tapped: { modifierId: friesInCombo },
            })
          ).status
        ).toBe(403);
        expect(await friesOff()).toEqual(NOWHERE);
      } finally {
        if (other.restaurantId)
          await deleteTestRestaurant(adminToken, other.restaurantId).catch(
            () => {}
          );
      }
    });

    test("TC-2477: a manager marks options sold out and back on, without the menu editing buttons", async ({
      browser,
    }) => {
      needsRelease();
      test.skip(
        !process.env.MAILPIT_BASE_URL,
        "MAILPIT_BASE_URL not set (the manager's invite travels by email)"
      );
      test.setTimeout(180_000);
      await allure.description(
        "A manager opens Menu → Options, turns French Fries off everywhere and on again. They see no 'Add or edit " +
          "items'."
      );
      const email = `auto-mgr-${runId}soe@${DOMAIN}`;
      const password = `Automation!Mgr-${runId}`;
      await createRestaurantManager({
        adminToken,
        ownerToken,
        restaurantId,
        email,
        password,
        firstName: "Mia",
        lastName: "Manager",
        tag: "[sold-out-everywhere]",
      });
      const manager = await loginViaUi(browser, email, password);
      try {
        const sheet = createSoldOutSheet(manager.page);
        await sheet.gotoOptions(restaurantId);
        await expect(
          manager.page.getByRole("button", { name: "Add or edit items" })
        ).toHaveCount(0);
        await sheet.optionSwitch(FRIES).click();
        await sheet.waitForPlaces();
        expect((await sheet.confirm()).status).toBe(200);
        expect(await friesOff()).toEqual(EVERYWHERE);
        await sheet.optionSwitch(FRIES).click();
        await sheet.waitForPlaces();
        expect((await sheet.confirm()).status).toBe(200);
        expect(await friesOff()).toEqual(NOWHERE);
      } finally {
        await manager.context.close();
      }
    });

    test("TC-2478: in a chain, one location's sold-out option stays on sale at the others", async () => {
      needsRelease();
      test.setTimeout(180_000);
      await allure.description(
        "Two locations share an item with a 'Curly Fries' option. Turned off in location A's Options view, it is " +
          "off on A's menu and on sale on B's. The chain view has no switches for options: it says to pick a " +
          "location."
      );
      const second = await createSecondOwner(adminToken, `${runId}sob`, {
        alwaysFresh: true,
      });
      const locB = second.restaurantId ?? "";
      const chain = await adminCreateChain(
        adminToken,
        restaurantId,
        `AUTO Sold Out Chain ${runId}`
      );
      try {
        const linked = await adminLinkRestaurantToChainRaw(
          adminToken,
          chain.id,
          locB
        );
        expect(linked.status, JSON.stringify(linked.data)).toBeLessThan(300);
        const shared = await createMenuGroupNamed(ownerToken, "Shared", {
          groupId: chain.id,
        });
        const melt = await createMenuItemFull(
          ownerToken,
          shared.id,
          "Patty Melt",
          11,
          {
            modifierGroups: [
              {
                name: "Side",
                pricingMode: "INCLUDED",
                modifiers: [{ name: "Curly Fries" }],
              },
            ],
          }
        );
        const offAt = async (id: string) =>
          flattenMenuItems((await getRestaurantMenusApi(id)).menus).find(
            (i) => i.id === melt.id
          )?.modifierGroups?.[0]?.modifiers[0]?.outOfStock;

        const sheet = createSoldOutSheet(page());
        await sheet.gotoOptions(restaurantId);
        await sheet.optionSwitch("Curly Fries").click();
        await expect(sheet.sheet()).toBeVisible();
        expect((await sheet.confirm()).status).toBe(200);
        expect(await offAt(restaurantId)).toBe(true);
        expect(await offAt(locB)).toBe(false);

        await page().goto(
          `/chain/${chain.id}/restaurantManagement?tab=Menu&view=options`,
          { waitUntil: "domcontentloaded" }
        );
        await expect(
          page().getByText("What's sold out is set for each location.")
        ).toBeVisible({ timeout: 20_000 });
        await expect(page().getByTestId("option-row")).toHaveCount(0);
      } finally {
        for (const id of [locB, restaurantId])
          await adminUnlinkRestaurantFromChainRaw(
            adminToken,
            chain.id,
            id
          ).catch(() => {});
        if (locB) await deleteTestRestaurant(adminToken, locB).catch(() => {});
      }
    });
  }
);
