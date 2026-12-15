/**
 * 46-marketplace-menu.spec.ts — RestauNax runs a restaurant's Uber Eats menu,
 * in the dashboard (TC-2376 → TC-2379, TC-2384 → TC-2387; RestauNax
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
 * TC-2376 Matching: the panel reads their menu on request, shows the headline
 *         ("We found 6 items on your Uber Eats menu. …") and "Nothing here is
 *         sent to Uber Eats."; confirming the suggested Salad lowers the "To
 *         check" count by one, and the store was sent nothing.
 * TC-2377 Their menu changes between the review and the send: the server's
 *         words ("…changed after this review was made…") and the review again,
 *         now saying their menu can't be read, with the send off until the box
 *         is ticked. Cancel closes it; nothing was sent.
 * TC-2378 The takeover: the review lists the dishes coming in as "sold on Uber
 *         Eats only". A send that Uber refuses shows its words with Try again
 *         (the fake store takes every menu, so that one answer is made in the
 *         browser: the real review with status REFUSED); Try again sends for
 *         real. The card then says RestauNax manages the menu and "Uber Eats
 *         menu up to date", the store got the six dishes, and the Menu page
 *         marks the categories brought in "Only on Uber Eats".
 * TC-2379 The item editor's "Where it's sold": the Burger is sold on Uber
 *         Eats at the rule's price; an own price of $15.50 saves at once
 *         (without Save Item) and is still there after a reload; Send now on
 *         the card puts $15.50 on Uber Eats.
 * TC-2384 Two menus (before the hand-over): the matched Burger's editor says
 *         "Changes here don't reach Uber Eats. Change it there too."
 * TC-2385 One shared menu: the Burger's editor says "Changes here also go to
 *         your Uber Eats menu.", and Delete asks with "It is also deleted
 *         from your Uber Eats menu." (Cancel deletes nothing).
 * TC-2386 RestauNax staff: Stop managing, Disconnect (and Reconnect) are
 *         greyed out with "Only the owner or a co-owner can do this.";
 *         Send now stays enabled.
 * TC-2387 One shared menu: taking the Burger's "Extras" group out and
 *         pressing Save Item asks "This also changes your Uber Eats menu"
 *         first; Cancel saves nothing (the group is still on the item), Save
 *         saves and the group is gone.
 *
 * Deploy gates: `RELEASED_ON_QA.marketplaceMenu` (backend) and
 * `marketplaceMenuDashboard` (the screens), both off until RestauNax
 * feat/marketplace-menu-stage is on QA. Where the server does not offer the
 * menu tools to the tenant (`menu.offered` false) the tests skip and say so
 * until `marketplaceMenu` is flipped; then they fail with that reason.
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
  getMenuItemApi,
} from "../../../utils/apiHelper";
import {
  FIXTURE_ONLY_THERE,
  freshMarketplaceMenu,
  getTakeoverRaw,
  leaveMarketplace,
  menuSettingsRaw,
  menusSentTo,
  pricesIn,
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
  let mainsId = "";
  let burgerId = "";
  let session: UiLoginSession | undefined;

  const page = (): Page => {
    if (!session) throw new Error("no browser session");
    return session.page;
  };
  const sentCount = async () => (await menusSentTo(restaurantId)).length;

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
    // An option group sold on Uber Eats after the takeover, for TC-2387 to
    // take out of a shared menu.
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
    offered =
      (await uberConnectionOf(token, restaurantId))?.menu?.offered === true;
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

  test("TC-2376: the matching panel reads their menu, says nothing is sent, and confirming a suggestion lowers the count", async () => {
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

  test("TC-2384: two menus: a matched item's editor says changes don't reach Uber Eats", async () => {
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

  test("TC-2377: their menu changes between the review and the send: the server's words and the review again", async () => {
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

  test("TC-2378: the takeover: the review lists what comes in, a refusal offers Try again, and the card then says the menu is up to date", async () => {
    await allure.description(
      "Manage my Uber Eats menu → the review says '3 items will be added to your RestauNax menu, sold on " +
        "Uber Eats only', with Beer, Water and Tostada behind See. The first press of 'Replace my Uber Eats " +
        "menu' is answered as Uber refusing it (made in the browser: the fake store accepts every menu): " +
        "Uber's words with Try again. Try again sends for real: the window closes, the card says RestauNax " +
        "now manages the menu and 'Uber Eats menu up to date', the store got all six dishes, and the Menu " +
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
        await expect(market.syncStatus()).toHaveText(
          /^Uber Eats menu up to date/,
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

  test("TC-2379: the item editor's 'Where it's sold' saves an own Uber Eats price at once, it is there after a reload, and Send now puts it on Uber Eats", async () => {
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

  test("TC-2385: one shared menu: the editor says changes also go to Uber Eats, and Delete asks with that line", async () => {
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

  test("TC-2386: RestauNax staff see the owner-level buttons greyed out with the reason, and keep Send now", async ({
    adminPage,
  }) => {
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

  test("TC-2387: one shared menu: taking an option group out asks first; Cancel saves nothing, Save takes it off", async () => {
    await allure.description(
      "The Burger's 'Extras' group is sold on Uber Eats since the takeover. In its editor, Modifiers → " +
        "the group's bin → 'Yes, Delete', then Review → Save Item: before anything is saved the dashboard " +
        "asks 'This also changes your Uber Eats menu' ('You took options out of this item. When you save, " +
        "they are also taken off your Uber Eats menu.'). Cancel saves nothing and the item still has " +
        "Extras; Save Item → Save saves, and the item no longer has it."
    );
    const wizard = createMenuItemWizardPage(page());
    const groupNames = async () =>
      ((await getMenuItemApi(token, burgerId)).modifierGroups ?? []).map(
        (g) => g.name
      );
    expect(await groupNames()).toContain("Extras");

    await wizard.gotoEdit(restaurantId, mainsId, burgerId);
    await wizard.waitForStep0();
    await expect(wizard.marketplaceEditLines()).toHaveText(
      ["Changes here also go to your Uber Eats menu."],
      { timeout: 20_000 }
    );
    await wizard.next();
    await expect(wizard.groupNameInput(0)).toHaveValue("Extras");
    await wizard.removeModifierGroup(0);
    await wizard.goToReview();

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
          expect(await groupNames()).toContain("Extras");
        }
      );
    } finally {
      page().off("request", onRequest);
    }

    await allure.step("Save takes the group off", async () => {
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
      await expect
        .poll(groupNames, { timeout: 20_000 })
        .not.toContain("Extras");
    });
  });
});
