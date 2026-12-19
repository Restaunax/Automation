/**
 * 46-marketplace-menu.spec.ts — RestauNax runs a restaurant's Uber Eats menu,
 * in the dashboard (TC-2392 → TC-2395, TC-2400 → TC-2403, TC-2405; RestauNax
 * feat/marketplace-menu-stage and its follow-up of 2026-12-15).
 *
 * Store Settings → Connections → the Uber Eats card: its settings hold
 * "Match your Uber Eats menu", the card offers "Manage my Uber Eats menu from
 * RestauNax" (three steps and a review, then the send), and once the menu is
 * managed the card shows how it stands, with Send now. The item editor gains
 * "Where it's sold", where a dish's own Uber Eats price is set.
 *
 * The marketplace is the backend's fake store, given the fixture menu by the
 * e2e action `marketplace-menu-fixture` (dishes in utils/marketplaceMenuApi.ts).
 * One throwaway tenant (fresh owner, one restaurant with hours), signed in
 * through the UI and removed in afterAll after the menu is let go and the
 * store disconnected. Our menu: Mains = Burger $11.29 (with an "Extras" option
 * group: Bacon +$1.50, Cheese +$1.00), Garden Salad $7.50, Fries $3.90 — so
 * their Salad is only a suggested match, and Beer, Water and
 * Tostada are brought in by the takeover. The file starts clean from any
 * state (freshMarketplaceMenu: a managed menu is let go and an open review
 * cancelled before the fixture is loaded).
 *
 * TC-2392 Matching: the panel reads their menu on request, shows the headline
 *         ("We found 6 items on your Uber Eats menu. …") and "Nothing here is
 *         sent to Uber Eats."; confirming the suggested Salad lowers the "To
 *         check" count by one, and the store was sent nothing.
 * TC-2393 Their menu changes between the review and the send: the server's
 *         words ("…changed after this review was made…") and the review again,
 *         now saying their menu can't be read, with the send off until the box
 *         is ticked. Cancel closes it; nothing was sent.
 * TC-2394 The takeover: the review lists the dishes coming in as "sold on Uber
 *         Eats only". A send that Uber refuses shows its words with Try again
 *         (the fake store takes every menu, so that one answer is made in the
 *         browser: the real review with status REFUSED); Try again sends for
 *         real (ACCEPTED). The card then says RestauNax manages the menu and
 *         "Uber Eats menu up to date", or "Changes waiting" while the send the
 *         takeover asks for afterwards waits out MARKETPLACE_MENU_SEND_DELAY_MS
 *         (two minutes by default); the store got the six dishes, and the Menu page
 *         marks the categories brought in "Only on Uber Eats".
 * TC-2395 The item editor's "Where it's sold": the Burger is sold on Uber
 *         Eats at the rule's price; an own price of $15.50 saves at once
 *         (without Save Item) and is still there after a reload; Send now on
 *         the card puts $15.50 on Uber Eats.
 * TC-2400 Two menus (before the hand-over): the matched Burger's editor says
 *         "Changes here don't reach Uber Eats. Change it there too."
 * TC-2401 One shared menu: the Burger's editor says "Changes here also go to
 *         your Uber Eats menu.", and Delete asks with "It is also deleted
 *         from your Uber Eats menu." (Cancel deletes nothing).
 * TC-2402 RestauNax staff: Stop managing, Disconnect (and Reconnect) are
 *         greyed out with "Only the owner or a co-owner can do this.";
 *         Send now stays enabled.
 * TC-2403 One shared menu: taking out the Burger's "Sauce" group (theirs,
 *         brought in with the matched dish, so sold on Uber Eats; our own
 *         "Extras" is switched off there by the takeover, so taking it out
 *         asks nothing) and pressing Save Item asks "This also changes your
 *         Uber Eats menu" first; Cancel saves nothing (the group is still on
 *         the item and sold there, nothing sent), Save saves, and the group
 *         is gone from the item and from the next menu sent.
 * TC-2405 One shared menu: renaming an option inside a sub-group (their
 *         Large's "Extras" sub-group, "Cheese" at Uber's $1.00) keeps the
 *         sub-group and its options under their ids, with their Uber Eats
 *         price, on/off and match rows, and the next menu sent has the new
 *         name by the same id (RestauNax 370264538).
 *
 * Deploy gates: `RELEASED_ON_QA.marketplaceMenu` (backend) and
 * `marketplaceMenuDashboard` (the screens), both off until RestauNax
 * feat/marketplace-menu-stage is on QA. Where the server does not offer the
 * menu tools to the tenant (`menu.offered` false) the tests skip and say so
 * until `marketplaceMenu` is flipped; then they fail with that reason. The
 * tests that hand the menu over (TC-2393..2395, TC-2401..2403, TC-2405) also
 * need the takeover offered (`menu.takeoverOffered`: on locally and on QA,
 * off in production until menu management is released).
 * `@marketplace-menu`.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createMarketplacesPage } from "../../../pages/dashboard/owner/MarketplacesPage";
import { createMenuItemWizardPage } from "../../../pages/dashboard/restaurant/MenuItemWizardPage";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { e2e } from "../../../utils/e2eSupport";
import { DESKTOP } from "../../../utils/humanQa";
import { generateRunId } from "../../../utils/testData";
import {
  apiLogin,
  createMenuGroupNamed,
  createMenuItemFull,
  createSecondOwner,
  deleteTestRestaurant,
  ensureBusinessHours,
} from "../../../utils/apiHelper";
import {
  FIXTURE_ONLY_THERE,
  freshMarketplaceMenu,
  getTakeoverRaw,
  groupNamesOf,
  leaveMarketplace,
  matchesRaw,
  menuSentAfterEdit,
  menuSettingsRaw,
  menusSentTo,
  settledMenuSends,
  pricesIn,
  takeoverOutcome,
  uberConnectionOf,
} from "../../../utils/marketplaceMenuApi";
import {
  probeMarketplaceMenu,
  probeMarketplaceMenuDashboard,
  requireOffered,
  requireRelease,
} from "../../../utils/releaseGate";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

test.describe.configure({ mode: "serial" });

test.describe("Owner — the Uber Eats menu run from RestauNax: matching, takeover, where it's sold (UI) @marketplace-menu", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
  );

  const runId = generateRunId();
  let adminToken = "";
  let token = "";
  let restaurantId = "";
  let connectionId = "";
  let backendPresent = false;
  let dashboardPresent = false;
  let offered = false;
  let takeoverOffered = false;
  let mainsId = "";
  let burgerId = "";
  let session: UiLoginSession | undefined;

  const page = (): Page => {
    if (!session) throw new Error("no browser session");
    return session.page;
  };
  const sentCount = async () => (await menusSentTo(restaurantId)).length;
  /** The index of the item's own option group with this name, on the
   *  editor's Modifiers step (a sub-group is not one of them). */
  const groupIndexNamed = async (name: string): Promise<number> => {
    const wizard = createMenuItemWizardPage(page());
    await expect(wizard.groupNameInput(0)).toBeVisible({ timeout: 20_000 });
    const names: string[] = [];
    for (let g = 0; (await wizard.groupMinInput(g).count()) > 0; g++)
      names.push(await wizard.groupNameInput(g).inputValue());
    const g = names.indexOf(name);
    if (g < 0) throw new Error(`no option group ${name}: ${names.join(", ")}`);
    return g;
  };
  /** A sub-group's card on the Modifiers step: the innermost block with the
   *  "Free sub-group" badge and the sub-group's name in its header. */
  const subGroupCard = (name: string) =>
    page()
      .locator("div")
      .filter({ has: page().getByText("Free sub-group", { exact: true }) })
      .filter({ has: page().getByText(name, { exact: true }) })
      .filter({ has: page().getByPlaceholder("e.g., 2 Sauces Free") })
      .last();
  /** The name field of a sub-group's option, found by the name it has now. */
  const subOptionInput = async (subGroup: string, option: string) => {
    const inputs = subGroupCard(subGroup).getByPlaceholder(
      "Option name (e.g., Large, Extra Cheese)"
    );
    await expect(inputs.first()).toBeVisible({ timeout: 20_000 });
    const values = await inputs.evaluateAll((els) =>
      els.map((e) => (e as HTMLInputElement).value)
    );
    const i = values.indexOf(option);
    if (i < 0)
      throw new Error(`no ${option} in ${subGroup}: ${values.join(", ")}`);
    return inputs.nth(i);
  };

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    // Probe before minting anything: nothing is created on a stack without it.
    backendPresent = await probeMarketplaceMenu(adminToken);
    dashboardPresent = await probeMarketplaceMenuDashboard();
    if (!backendPresent || !dashboardPresent) return;

    const tenant = await createSecondOwner(adminToken, runId, {
      alwaysFresh: true,
    });
    if (!tenant.restaurantId || !tenant.password)
      throw new Error("[marketplace-menu-ui] no throwaway tenant");
    restaurantId = tenant.restaurantId;
    token = tenant.accessToken;
    // A menu without opening hours is not sent (NO_HOURS).
    await ensureBusinessHours(token, restaurantId);
    const mains = await createMenuGroupNamed(token, "Mains", {
      restaurantId,
    });
    mainsId = mains.id;
    // An option group of our own. Their Burger has none like it, so the
    // takeover switches it off on Uber Eats (TC-2403 checks that).
    burgerId = (
      await createMenuItemFull(token, mainsId, "Burger", 11.29, {
        modifierGroups: [
          {
            name: "Extras",
            pricingMode: "ADJUSTS_PRICE",
            minSelections: 0,
            maxSelections: null,
            modifiers: [
              { name: "Bacon", price: 1.5 },
              { name: "Cheese", price: 1 },
            ],
          },
        ],
      })
    ).id;
    await createMenuItemFull(token, mainsId, "Garden Salad", 7.5);
    await createMenuItemFull(token, mainsId, "Fries", 3.9);

    connectionId = await freshMarketplaceMenu(token, restaurantId);
    const menuView = (await uberConnectionOf(token, restaurantId))?.menu;
    offered = menuView?.offered === true;
    takeoverOffered = menuView?.takeoverOffered === true;
    session = await loginViaUi(browser, tenant.email, tenant.password);
  });

  test.afterAll(async () => {
    if (token && restaurantId) await leaveMarketplace(token, restaurantId);
    if (adminToken && restaurantId)
      await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
        console.warn(
          `[marketplace-menu-ui] cleanup of restaurant ${restaurantId}:`,
          err
        )
      );
    if (session) await session.context.close().catch(() => {});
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
    requireRelease("marketplaceMenu", backendPresent);
    requireRelease("marketplaceMenuDashboard", dashboardPresent);
    requireOffered(
      "marketplaceMenu",
      offered,
      "This environment does not offer the marketplace menu tools to the tenant (`menu.offered` false: a production backend, where RestauNax's release check keeps the marketplace off)"
    );
    await allure.label("feature", "Marketplace menu");
    await allure.label("severity", "critical");
    await page().setViewportSize(DESKTOP);
  });

  test("TC-2392: the matching panel reads their menu, says nothing is sent, and confirming a suggestion lowers the count", async () => {
    await allure.description(
      "Uber Eats settings → 'Match your Uber Eats menu': not read yet, so 'Check my Uber Eats menu' " +
        "reads it; the headline then says 6 items, 2 matching, and 'Nothing here is sent to Uber Eats.' " +
        "is under it. Their Salad shows 'Check this match' with our Garden Salad; Confirm turns it into " +
        "'Matches' and 'To check' drops by one, in the filter and in the headline. The store was sent nothing."
    );
    const market = createMarketplacesPage(page());
    const before = await sentCount();

    await allure.step("The panel, before and after reading", async () => {
      await market.openMatching(restaurantId);
      await expect(market.matchingNotSent()).toBeVisible();
      await expect(market.matchingHeadline()).toHaveText(
        "We have not read your Uber Eats menu yet. Press the button below to read it."
      );
      await market.checkMenuButton().click();
      await expect(market.matchingHeadline()).toHaveText(
        /^We found 6 items on your Uber Eats menu\. Matching your menu: 2\. To check: \d+\.$/,
        { timeout: 30_000 }
      );
      await expect(market.matchingNotSent()).toBeVisible();
    });

    await allure.step(
      "Confirming the suggested Salad lowers the count",
      async () => {
        await expect(market.toCheckFilter()).toBeVisible();
        const toCheck = await market.toCheckCount();
        expect(toCheck).toBeGreaterThan(0);
        await expect(
          market
            .matchRow("Salad")
            .getByRole("combobox", { name: "Same dish on your menu" })
        ).toHaveValue("Garden Salad");
        await market.confirmSuggestion("Salad");
        await expect(market.toCheckFilter()).toHaveText(
          `To check (${toCheck - 1})`,
          { timeout: 20_000 }
        );
        await expect(market.matchingHeadline()).toHaveText(
          `We found 6 items on your Uber Eats menu. Matching your menu: 3. To check: ${toCheck - 1}.`
        );
      }
    );

    expect(await sentCount(), "nothing is sent while matching").toBe(before);
  });

  test("TC-2400: two menus: a matched item's editor says changes don't reach Uber Eats", async () => {
    await allure.description(
      "Before the menu is handed over, Uber Eats keeps its own menu. The Burger, matched to their " +
        "Burger, opens in the item editor with one line above the form: 'Changes here don't reach Uber " +
        "Eats. Change it there too.' The line names the platform from the server's answer."
    );
    const wizard = createMenuItemWizardPage(page());
    await wizard.gotoEdit(restaurantId, mainsId, burgerId);
    await wizard.waitForStep0();
    await expect(wizard.marketplaceEditLines()).toHaveText(
      ["Changes here don't reach Uber Eats. Change it there too."],
      { timeout: 20_000 }
    );
  });

  test("TC-2393: their menu changes between the review and the send: the server's words and the review again", async () => {
    requireTakeover();
    await allure.description(
      "Manage my Uber Eats menu → Next, Next → the review. The store's menu then changes (the fixture's " +
        "empty variant) and 'Replace my Uber Eats menu with this one' is pressed: the server's 409 words " +
        "show and the review is read again, now saying their current menu can't be read, with the send " +
        "off until the box is ticked. Their menu is put back and Cancel closes the window. Nothing was sent."
    );
    const market = createMarketplacesPage(page());
    const before = await sentCount();
    await market.gotoConnections(restaurantId);
    await market.openManageMenu();
    await market.goToReview();
    await expect(market.sendMenuButton()).toBeEnabled({ timeout: 20_000 });

    try {
      await e2e("marketplace-menu-fixture", {
        restaurantId,
        variant: "empty",
      });
      await market.sendMenuButton().click();
      const dialog = market.manageDialog();
      await expect(
        dialog.getByText(/changed after this review was made/)
      ).toBeVisible({ timeout: 20_000 });
      await expect(
        dialog.getByText(
          "We could not read your current menu on Uber Eats, so this review can only show what will be sent.",
          { exact: false }
        )
      ).toBeVisible({ timeout: 20_000 });
      await expect(market.sendMenuButton()).toBeDisabled();
      await expect(
        dialog.getByText("Tick the box above first.", { exact: true })
      ).toBeVisible();
    } finally {
      await e2e("marketplace-menu-fixture", { restaurantId });
    }

    await market.dialogButton("Cancel").click();
    await expect(market.manageDialog()).toBeHidden({ timeout: 20_000 });
    expect((await getTakeoverRaw(token, connectionId)).data.takeover).toBe(
      null
    );
    expect(await sentCount(), "nothing was sent").toBe(before);
  });

  test("TC-2394: the takeover: the review lists what comes in, a refusal offers Try again, and the card then says the menu is up to date", async () => {
    requireTakeover();
    await allure.description(
      "Manage my Uber Eats menu → the review says '3 items will be added to your RestauNax menu, sold on " +
        "Uber Eats only', with Beer, Water and Tostada behind See. The first press of 'Replace my Uber Eats " +
        "menu' is answered as Uber refusing it (made in the browser: the fake store accepts every menu): " +
        "Uber's words with Try again. Try again sends for real: the window closes, the card says RestauNax " +
        "now manages the menu and 'Uber Eats menu up to date' (or 'Changes waiting', while the send the " +
        "takeover asks for afterwards waits out the send delay), the store got all six dishes, and the Menu " +
        "page marks the brought-in categories 'Only on Uber Eats'."
    );
    const market = createMarketplacesPage(page());
    const before = await sentCount();
    await market.gotoConnections(restaurantId);
    await market.openManageMenu();
    await market.goToReview();

    await allure.step("The review lists what comes in", async () => {
      const row = market.reviewRow(
        "3 items will be added to your RestauNax menu, sold on Uber Eats only"
      );
      await expect(row).toBeVisible();
      const block = row.locator("xpath=ancestor::div[2]");
      await block.getByRole("button", { name: "See", exact: true }).click();
      for (const name of FIXTURE_ONLY_THERE)
        await expect(block.getByText(new RegExp(`^${name} \\(`))).toBeVisible();
    });

    await allure.step(
      "A refused send shows Uber's words and Try again",
      async () => {
        const refusal = "The name of an item is too long";
        const review = (await getTakeoverRaw(token, connectionId)).data
          .takeover;
        expect(review?.status).toBe("DRAFT");
        await page().route(
          "**/menu/takeover/send",
          (route) =>
            route.fulfill({
              status: 200,
              json: {
                takeover: {
                  ...review,
                  status: "REFUSED",
                  refused: { text: refusal },
                },
              },
            }),
          { times: 1 }
        );
        await market.sendMenu();
        const dialog = market.manageDialog();
        await expect(dialog.getByText(refusal, { exact: false })).toBeVisible({
          timeout: 20_000,
        });
        await expect(
          dialog.getByRole("button", { name: "Try again", exact: true })
        ).toBeEnabled();
        expect(await sentCount(), "nothing was sent yet").toBe(before);
        await dialog
          .getByRole("button", { name: "Try again", exact: true })
          .click();
      }
    );

    await allure.step(
      "Try again sends: the card says the menu is managed and up to date",
      async () => {
        await expect(market.manageDialog()).toBeHidden({ timeout: 60_000 });
        await expect(
          page().getByText(
            "RestauNax now manages your Uber Eats menu. Change it here from now on."
          )
        ).toBeVisible({ timeout: 20_000 });
        expect(
          (await takeoverOutcome(token, connectionId))?.status,
          "Uber took the menu"
        ).toBe("ACCEPTED");
        // Once taken, the takeover asks for one more send of its own
        // (takeoverFinish: anything changed during the send goes too), so the
        // card says "Changes waiting" until MARKETPLACE_MENU_SEND_DELAY_MS has
        // passed (two minutes unless the server sets it shorter), then up to
        // date. Either says the menu went out; neither says it was refused.
        await expect(market.syncStatus()).toHaveText(
          /^(Uber Eats menu up to date|Changes waiting)/,
          { timeout: 60_000 }
        );
        await expect(market.sendNowButton()).toBeVisible();
        await expect(market.manageMenuButton()).toHaveCount(0);
        const sent = await menusSentTo(restaurantId);
        expect(sent.length).toBeGreaterThan(before);
        expect(Object.keys(pricesIn(sent[before]!)).sort()).toEqual([
          "Beer",
          "Burger",
          "Fries",
          "Garden Salad",
          "Tostada",
          "Water",
        ]);
      }
    );

    await allure.step(
      "The Menu page marks the brought-in categories",
      async () => {
        await page().goto(
          `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=Menu`,
          { waitUntil: "domcontentloaded" }
        );
        await expect(
          page().getByText("Only on Uber Eats", { exact: true }).first()
        ).toBeVisible({ timeout: 20_000 });
      }
    );
  });

  test("TC-2395: the item editor's 'Where it's sold' saves an own Uber Eats price at once, it is there after a reload, and Send now puts it on Uber Eats", async () => {
    requireTakeover();
    await allure.description(
      "The Burger's editor (step 1) has 'Where it's sold' with an Uber Eats row: Sold, at the rule's " +
        "price. 'Set a different price' → $15.50 → Save price saves at once (PUT /api/marketplace/" +
        "menu-settings, no Save Item), the row says '$15.50 · own price', and so it does after a reload " +
        "and on the server. On the card, Send now: the next menu the store gets has the Burger at $15.50."
    );
    const wizard = createMenuItemWizardPage(page());
    const market = createMarketplacesPage(page());

    await allure.step(
      "The Burger is sold on Uber Eats by the rule",
      async () => {
        await wizard.gotoEdit(restaurantId, mainsId, burgerId);
        await wizard.waitForStep0();
        await expect(
          wizard
            .whereItsSold()
            .getByRole("heading", { name: "Where it's sold" })
        ).toBeVisible({ timeout: 20_000 });
        const row = wizard.marketplaceRow("Uber Eats");
        await expect(row.getByText("Sold", { exact: true })).toBeVisible();
        await expect(
          // An MUI Switch is a checkbox to the accessibility tree.
          row.getByRole("checkbox", { name: "Sold on Uber Eats" })
        ).toBeChecked();
        await expect(wizard.marketplacePriceLine("Uber Eats")).toHaveText(
          /^\$12\.99 · menu price \+ /
        );
      }
    );

    await allure.step(
      "An own price saves at once and is there after a reload",
      async () => {
        expect(await wizard.setMarketplacePrice("Uber Eats", "15.50")).toBe(
          200
        );
        await expect(wizard.marketplacePriceLine("Uber Eats")).toHaveText(
          "$15.50 · own price"
        );
        await page().reload({ waitUntil: "domcontentloaded" });
        await wizard.waitForStep0();
        await expect(wizard.marketplacePriceLine("Uber Eats")).toHaveText(
          "$15.50 · own price",
          { timeout: 20_000 }
        );
        const settings = await menuSettingsRaw(token, restaurantId, burgerId);
        expect(settings.status, JSON.stringify(settings.data)).toBe(200);
        expect(
          settings.data.marketplaces?.find((m) => m.platform === "UBER_EATS")
            ?.item.ownPrice
        ).toBe(15.5);
      }
    );

    await allure.step("Send now puts it on Uber Eats", async () => {
      const before = await sentCount();
      await market.gotoConnections(restaurantId);
      await expect(market.sendNowButton()).toBeEnabled({ timeout: 20_000 });
      await market.sendNowButton().click();
      await expect
        .poll(
          async () => {
            const sent = await menusSentTo(restaurantId);
            return sent.length > before ? pricesIn(sent.at(-1)!).Burger : null;
          },
          { timeout: 60_000, intervals: [1_000] }
        )
        .toBe(1550);
      await expect(market.syncStatus()).toHaveText(
        /^Uber Eats menu up to date/,
        { timeout: 60_000 }
      );
    });
  });

  test("TC-2401: one shared menu: the editor says changes also go to Uber Eats, and Delete asks with that line", async () => {
    requireTakeover();
    await allure.description(
      "Once RestauNax manages the Uber Eats menu, the Burger's editor says 'Changes here also go to " +
        "your Uber Eats menu.' (and no longer the two-menus line). Deleting it (the item page's " +
        "?action=delete, as the Menu panel's 'Delete this item' opens it) asks first, and the question " +
        "adds 'It is also deleted from your Uber Eats menu.'; Cancel deletes nothing."
    );
    const wizard = createMenuItemWizardPage(page());
    await wizard.gotoEdit(restaurantId, mainsId, burgerId);
    await wizard.waitForStep0();
    await expect(wizard.marketplaceEditLines()).toHaveText(
      ["Changes here also go to your Uber Eats menu."],
      { timeout: 20_000 }
    );

    await page().goto(
      `/restaurant/restaurantId/${restaurantId}/groupId/${mainsId}/itemId/${burgerId}?action=delete`,
      { waitUntil: "domcontentloaded" }
    );
    const confirm = page()
      .getByRole("dialog")
      .filter({ hasText: "Delete Burger?" });
    await expect(confirm).toBeVisible({ timeout: 20_000 });
    await expect(
      confirm.getByText("It is also deleted from your Uber Eats menu.", {
        exact: true,
      })
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirm).toBeHidden();
    const still = await menuSettingsRaw(token, restaurantId, burgerId);
    expect(still.status, "the Burger was not deleted").toBe(200);
  });

  test("TC-2402: RestauNax staff see the owner-level buttons greyed out with the reason, and keep Send now", async ({
    adminPage,
  }) => {
    requireTakeover();
    await allure.description(
      "RestauNax staff (ADMIN) open the tenant's Connections. The server says canConnect false, so on " +
        "the managed Uber Eats card 'Stop managing from RestauNax' and 'Disconnect' (and 'Reconnect' " +
        "where it is offered) are disabled, with 'Only the owner or a co-owner can do this.' under " +
        "them. 'Send now' is everyday menu work and stays enabled."
    );
    await adminPage.setViewportSize(DESKTOP);
    const market = createMarketplacesPage(adminPage);
    await market.gotoConnections(restaurantId);
    await expect(market.uberCard()).toHaveCount(1);
    await expect(market.stopManagingButton()).toBeDisabled({
      timeout: 20_000,
    });
    await expect(market.disconnectButton()).toBeDisabled();
    if ((await market.reconnectButton().count()) > 0)
      await expect(market.reconnectButton()).toBeDisabled();
    await expect(market.ownerOnlyReason().first()).toBeVisible();
    await expect(market.sendNowButton()).toBeEnabled();
  });

  test("TC-2403: one shared menu: taking out an option group sold on Uber Eats asks first; Cancel saves nothing, Save takes it off here and there", async () => {
    requireTakeover();
    await allure.description(
      "The takeover matched the Burger to their Burger, whose 'Sauce' group came in with it, so Sauce is " +
        "sold on Uber Eats (unlike our own 'Extras', which their dish does not have: a takeover switches " +
        "that off there, so taking Extras out asks nothing). In the editor, Modifiers → Sauce's bin → " +
        "'Yes, Delete', then Review → Save Item: before anything is saved the dashboard asks 'This also " +
        "changes your Uber Eats menu' ('You took options out of this item. When you save, they are also " +
        "taken off your Uber Eats menu.'). Cancel saves nothing: no save request, the item still has Sauce, " +
        "still sold on Uber Eats, and nothing was sent. Save Item → Save saves: the item no longer has " +
        "Sauce, and the next menu the store gets has the Burger without it (Size still there)."
    );
    const wizard = createMenuItemWizardPage(page());
    const uber = async () => {
      const res = await menuSettingsRaw(token, restaurantId, burgerId);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const m = res.data.marketplaces?.find((x) => x.platform === "UBER_EATS");
      if (!m) throw new Error("the Burger has no Uber Eats row");
      return m;
    };
    /** Sauce on the Burger itself (not a sub-group): sold on Uber Eats or not. */
    const sauceSold = async () =>
      ((await uber()).groups ?? [])
        .filter((g) => g.name === "Sauce" && g.parentModifierId === null)
        .map((g) => g.isSold);

    await allure.step(
      "Before: Sauce is on the Burger and sold on Uber Eats; Extras is not sold there",
      async () => {
        expect(await sauceSold()).toEqual([true]);
        const extras = ((await uber()).groups ?? []).find(
          (g) => g.name === "Extras" && g.parentModifierId === null
        );
        expect(extras?.isSold, "a takeover switches our own group off").toBe(
          false
        );
        const sent = await menusSentTo(restaurantId);
        expect(groupNamesOf(sent.at(-1)!, "Burger")).toContain("Sauce");
      }
    );

    await wizard.gotoEdit(restaurantId, mainsId, burgerId);
    await wizard.waitForStep0();
    await expect(wizard.marketplaceEditLines()).toHaveText(
      ["Changes here also go to your Uber Eats menu."],
      { timeout: 20_000 }
    );
    await wizard.next();
    const sauce = await groupIndexNamed("Sauce");
    await wizard.removeModifierGroup(sauce);
    await wizard.goToReview();

    // Nothing asked for earlier (the takeover's own follow-up send) may land
    // inside this count.
    const sentBefore = await settledMenuSends(
      token,
      restaurantId,
      connectionId
    );
    const saves: string[] = [];
    const onRequest = (r: { method(): string; url(): string }) => {
      if (
        r.method() === "PUT" &&
        /\/menu\/menu-items\/[^/]+\/changes/.test(r.url())
      )
        saves.push(r.url());
    };
    page().on("request", onRequest);
    try {
      await allure.step(
        "Save Item asks first; Cancel saves nothing",
        async () => {
          await wizard.saveItemButton().click();
          const ask = wizard.marketplaceRemovalConfirm("Uber Eats");
          await expect(ask).toBeVisible({ timeout: 20_000 });
          await expect(
            ask.getByText(
              "You took options out of this item. When you save, they are also taken off your Uber Eats menu.",
              { exact: true }
            )
          ).toBeVisible();
          await ask
            .getByRole("button", { name: "Cancel", exact: true })
            .click();
          await expect(ask).toBeHidden();
          expect(saves, "Cancel saved nothing").toEqual([]);
          expect(await sauceSold(), "Sauce is still there and sold").toEqual([
            true,
          ]);
          expect(await sentCount(), "nothing was sent").toBe(sentBefore);
        }
      );
    } finally {
      page().off("request", onRequest);
    }

    await allure.step(
      "Save takes the group off the item and off Uber Eats",
      async () => {
        await wizard.saveItemButton().click();
        const ask = wizard.marketplaceRemovalConfirm("Uber Eats");
        await expect(ask).toBeVisible({ timeout: 20_000 });
        const [res] = await Promise.all([
          page().waitForResponse(
            (r) =>
              r.request().method() === "PUT" &&
              /\/menu\/menu-items\/[^/]+\/changes/.test(r.url()),
            { timeout: 30_000 }
          ),
          ask.getByRole("button", { name: "Save", exact: true }).click(),
        ]);
        expect(res.status()).toBe(200);
        await expect.poll(sauceSold, { timeout: 20_000 }).toEqual([]);
        const menu = await menuSentAfterEdit(
          token,
          restaurantId,
          connectionId,
          sentBefore
        );
        const groups = groupNamesOf(menu, "Burger");
        expect(groups).not.toContain("Sauce");
        expect(groups).toContain("Size");
      }
    );
  });

  test("TC-2405: one shared menu: renaming an option inside a sub-group keeps the sub-group and its options, their Uber Eats price and on/off, and their matches", async () => {
    requireTakeover();
    await allure.description(
      "The takeover brought their Burger's Size group in, and under its Large option the sub-group " +
        "'Extras' with 'Cheese' at Uber's $1.00 (a sub-group is free on our menu, so that is Cheese's own " +
        "price there). In the item editor, Modifiers → the sub-group's 'Cheese' is renamed 'Cheddar' and " +
        "the item saved. Afterwards, over the API: the sub-group and its options keep their ids (before " +
        "RestauNax 370264538 any edit inside a sub-group deleted every sub-group of the option and added " +
        "it back under new ids); Cheddar keeps its own Uber Eats price and is still sold there, and so is " +
        "the sub-group; their match rows still point at the same ids; and the next menu the store gets has " +
        "Cheddar under Large, by the same id, at $1.00."
    );
    const wizard = createMenuItemWizardPage(page());
    const uber = async () => {
      const res = await menuSettingsRaw(token, restaurantId, burgerId);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const m = res.data.marketplaces?.find((x) => x.platform === "UBER_EATS");
      if (!m) throw new Error("the Burger has no Uber Eats row");
      return m;
    };
    /** The sub-groups of the Burger and their options, as Uber Eats sells them. */
    const subTree = async () => {
      const m = await uber();
      const subs = (m.groups ?? []).filter((g) => g.parentModifierId !== null);
      return subs.map((g) => ({
        id: g.modifierGroupId,
        parent: g.parentModifierId,
        name: g.name,
        isSold: g.isSold,
        options: (m.options ?? [])
          .filter((o) => o.modifierGroupId === g.modifierGroupId)
          .map((o) => ({
            id: o.modifierId,
            name: o.name,
            isSold: o.isSold,
            ownPrice: o.ownPrice,
          })),
      }));
    };
    const matchedTo = async (ids: string[]) => {
      const res = await matchesRaw(token, connectionId);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data.entries ?? [])
        .filter((e) => e.ourId !== null && ids.includes(e.ourId))
        .map((e) => `${e.kind}:${e.externalId}->${e.ourId}:${e.state}`)
        .sort();
    };

    const before = await subTree();
    const extras = before.find((g) => g.name === "Extras");
    const cheese = extras?.options.find((o) => o.name === "Cheese");
    await allure.step(
      "Before: Large's sub-group Extras, with Cheese at its own Uber Eats price",
      async () => {
        expect(extras, JSON.stringify(before)).toBeDefined();
        expect(extras!.isSold).toBe(true);
        expect(cheese, JSON.stringify(extras)).toBeDefined();
        expect(cheese!.isSold).toBe(true);
        expect(cheese!.ownPrice, "Uber's $1.00 for Cheese").toBe(1);
      }
    );
    const ids = [
      ...before.map((g) => g.id),
      ...before.flatMap((g) => g.options.map((o) => o.id)),
    ];
    const matchesBefore = await matchedTo(ids);
    expect(
      matchesBefore.some((m) => m.endsWith(`->${cheese!.id}:MATCHED`)),
      `Cheese is matched: ${JSON.stringify(matchesBefore)}`
    ).toBe(true);

    // Nothing asked for earlier (the takeover's own follow-up send) may land
    // inside this count.
    const sentBefore = await settledMenuSends(
      token,
      restaurantId,
      connectionId
    );
    await allure.step(
      "Rename Cheese to Cheddar in the editor and save",
      async () => {
        await wizard.gotoEdit(restaurantId, mainsId, burgerId);
        await wizard.waitForStep0();
        await wizard.next();
        const option = await subOptionInput("Extras", "Cheese");
        // Typed and left with Tab, as an owner does. The name search answers
        // while the field still holds "Cheddar": before RestauNax 0b34ad41f
        // that answer put the old name back, and Tab saved nothing new.
        const searched = page().waitForResponse(
          (r) =>
            /\/menu\/modifier\/search/.test(r.url()) &&
            r.url().endsWith("searchTerm=Cheddar"),
          { timeout: 15_000 }
        );
        await option.click();
        await option.fill("Cheddar");
        await searched;
        await expect(option).toHaveValue("Cheddar");
        await option.press("Tab");
        await expect(option).toHaveValue("Cheddar");

        let body = "";
        const onRequest = (r: {
          method(): string;
          url(): string;
          postData(): string | null;
        }) => {
          if (
            r.method() === "PUT" &&
            /\/menu\/menu-items\/[^/]+\/changes/.test(r.url())
          )
            body = r.postData() ?? "";
        };
        page().on("request", onRequest);
        try {
          const saved = await wizard.finish();
          expect(saved.status).toBe(200);
        } finally {
          page().off("request", onRequest);
        }
        // The save names the option by its id, and touches no group: before
        // 370264538 it deleted the sub-group and added it back.
        const changes = JSON.parse(body) as {
          modifierGroups?: unknown;
          modifiers?: { modified?: { id: string; name?: string }[] };
        };
        expect(changes.modifierGroups, body).toBeUndefined();
        expect(changes.modifiers, body).toEqual({
          modified: [{ id: cheese!.id, name: "Cheddar" }],
        });
      }
    );

    await allure.step(
      "The sub-group and its options keep their ids, Uber Eats price and on/off",
      async () => {
        await expect
          .poll(
            async () =>
              (await subTree())
                .flatMap((g) => g.options)
                .find((o) => o.id === cheese!.id)?.name,
            { timeout: 20_000 }
          )
          .toBe("Cheddar");
        const after = await subTree();
        const renamed = (g: (typeof before)[number]) => ({
          ...g,
          options: g.options.map((o) =>
            o.id === cheese!.id ? { ...o, name: "Cheddar" } : o
          ),
        });
        expect(after).toEqual(before.map(renamed));
      }
    );

    await allure.step("Their match rows survive", async () => {
      expect(await matchedTo(ids)).toEqual(matchesBefore);
    });

    await allure.step(
      "The change went to Uber Eats: Cheddar under Large, by the same id, at $1.00",
      async () => {
        const menu = await menuSentAfterEdit(
          token,
          restaurantId,
          connectionId,
          sentBefore
        );
        const sub = menu.optionGroups?.[extras!.id];
        expect(sub?.name, JSON.stringify(menu.optionGroups)).toBe("Extras");
        expect(sub!.options.map((o) => [o.id, o.name, o.priceCents])).toEqual(
          extras!.options.map((o) => [
            o.id,
            o.id === cheese!.id ? "Cheddar" : o.name,
            o.id === cheese!.id ? 100 : expect.any(Number),
          ])
        );
        const parentGroup = Object.values(menu.optionGroups ?? {}).find((g) =>
          g.options.some((o) => o.id === extras!.parent)
        );
        expect(
          parentGroup?.options.find((o) => o.id === extras!.parent)
            ?.optionGroupIds
        ).toContain(extras!.id);
      }
    );
  });
});
