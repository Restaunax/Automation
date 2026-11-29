import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createOwnerRestaurantManagementPage } from "../../../pages/dashboard/owner/OwnerRestaurantManagementPage";
import { createOwnerMenuPage } from "../../../pages/dashboard/owner/OwnerMenuPage";
import { readSharedState, generateRunId } from "../../../utils/testData";
import { apiLogin, deleteAutomationMenuGroups } from "../../../utils/apiHelper";

const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";

const RUN_ID = generateRunId();
// RUN_ID (uuid-based) keeps names unique per run AND per retry — retries run
// in a fresh worker, so the module re-evaluates and a failed first attempt's
// category can't collide with the retry's. The file deletes its own
// categories in afterAll; if it is killed first, a later run's globalTeardown
// sweeps "Test Starters *"/"TC45 Delete *" once they are older than the sweep
// window (utils/sweepAge.ts).
const TEST_CATEGORY_NAME = `Test Starters ${RUN_ID}`;
const TEST_ITEM_NAME = `Automation Bruschetta ${RUN_ID}`;
const TEST_ITEM_PRICE = "9.99";
const TEST_ITEM_DESCRIPTION = "Test item created by Playwright automation";
const DELETE_CATEGORY_NAME = `TC45 Delete ${RUN_ID}`;
// Both names match the teardown sweep ("Test Starters *") in case TC-42 dies
// before its own delete step.
const RENAME_FROM_NAME = `Test Starters ${RUN_ID} Rename`;
const RENAME_TO_NAME = `Test Starters ${RUN_ID} Renamed`;

test.describe("Owner — Menu Management", () => {
  test.skip(
    !OWNER_EMAIL || !OWNER_PASSWORD,
    "OWNER_EMAIL / OWNER_PASSWORD not set in .env"
  );

  test.beforeEach(async () => {
    await allure.label("feature", "Owner Menu Management");
    await allure.label("severity", "normal");
  });

  test("TC-19: owner can navigate to the Menu tab and see the category section @smoke", async ({
    ownerPage,
  }) => {
    await allure.description(
      "From the restaurant management portal, navigating to the menu editor reveals the 'New Category' button."
    );

    const { restaurantId } = readSharedState();
    const mgmtPage = createOwnerRestaurantManagementPage(ownerPage);
    const menuPage = createOwnerMenuPage(ownerPage);

    await allure.step("Navigate to restaurant management portal", async () => {
      await mgmtPage.goto(restaurantId);
    });

    await allure.step("Navigate to the menu editor", async () => {
      await menuPage.navigateToMenuTab();
    });

    await allure.step("Verify New Category button is visible", async () => {
      await expect(menuPage.addCategoryButton()).toBeVisible({
        timeout: 10_000,
      });
      await allure.parameter("restaurantId", restaurantId);
    });
  });

  // ── Category & item CRUD ─────────────────────────────────────────────────
  // Navigation to the menu tab is shared via beforeEach so individual tests
  // focus on their specific assertion rather than repeating setup.
  //
  // Serial: TC-21 needs the category TC-20 created, and TC-43 needs the item
  // TC-21 created. Serial mode makes that dependency explicit — dependents are
  // skipped (not failed confusingly) when a predecessor fails, and the chain
  // survives --grep / retries / future parallelization changes.

  test.describe("Category and item CRUD", () => {
    test.describe.configure({ mode: "serial" });

    let restaurantId: string;
    let mgmtPage: ReturnType<typeof createOwnerRestaurantManagementPage>;
    let menuPage: ReturnType<typeof createOwnerMenuPage>;

    test.beforeEach(async ({ ownerPage }) => {
      ({ restaurantId } = readSharedState());
      mgmtPage = createOwnerRestaurantManagementPage(ownerPage);
      menuPage = createOwnerMenuPage(ownerPage);
      await mgmtPage.goto(restaurantId);
      await menuPage.navigateToMenuTab();
    });

    // This file's own categories (the run id is in every name). The teardown
    // sweep leaves anything younger than its window alone, so the file cleans
    // up after itself.
    test.afterAll(async () => {
      const { restaurantId: rid } = readSharedState();
      const adminEmail = process.env.ADMIN_EMAIL;
      const adminPassword = process.env.ADMIN_PASSWORD;
      try {
        const owner = await apiLogin(OWNER_EMAIL, OWNER_PASSWORD);
        const adminToken =
          adminEmail && adminPassword
            ? (await apiLogin(adminEmail, adminPassword)).accessToken
            : undefined;
        await deleteAutomationMenuGroups(
          owner.accessToken,
          rid,
          adminToken,
          new RegExp(`^(Test Starters|TC45 Delete) ${RUN_ID}`),
          0
        );
      } catch (err) {
        console.warn("[04-menu-management] own-category cleanup failed:", err);
      }
    });

    test("TC-20: owner can create a new menu category", async () => {
      await allure.description(
        "Owner clicks New Category, types a name, saves it, and verifies the new category tab appears."
      );

      await allure.step(`Create category "${TEST_CATEGORY_NAME}"`, async () => {
        await menuPage.createCategory(TEST_CATEGORY_NAME);
        await allure.parameter("Category name", TEST_CATEGORY_NAME);
      });

      await allure.step("Verify category tab is visible", async () => {
        await menuPage.assertCategoryVisible(TEST_CATEGORY_NAME);
      });
    });

    test("TC-21: owner can add a menu item to a category", async ({
      ownerPage,
    }) => {
      await allure.description(
        "Owner clicks 'Add [Category] Item', completes the 5-step wizard, and verifies the item appears on the menu page."
      );

      await allure.step(
        `Verify category "${TEST_CATEGORY_NAME}" exists`,
        async () => {
          await menuPage.assertCategoryVisible(TEST_CATEGORY_NAME);
        }
      );

      await allure.step(
        `Add item "${TEST_ITEM_NAME}" to "${TEST_CATEGORY_NAME}"`,
        async () => {
          await menuPage.createMenuItem(
            TEST_CATEGORY_NAME,
            TEST_ITEM_NAME,
            TEST_ITEM_PRICE,
            TEST_ITEM_DESCRIPTION
          );
          await allure.parameter("Item name", TEST_ITEM_NAME);
          await allure.parameter("Price", TEST_ITEM_PRICE);
          await allure.parameter("Category", TEST_CATEGORY_NAME);
        }
      );

      await allure.step("Verify success toast appears", async () => {
        await menuPage.assertMenuItemSuccessToast();
      });

      await allure.step(
        "Verify the item actually appears on the menu page",
        async () => {
          // Not just the toast: reopen the builder, activate the category tab
          // and confirm the created item card really renders (i.e. the create
          // persisted). Since RestauNax 87557ab70/55a705af9 saving no longer
          // returns to the CreateStore builder — the add-item route carries no
          // ?from= origin, so the wizard lands on the portal's ?tab=Menu — hence
          // the explicit trip back to the builder.
          await expect(ownerPage).toHaveURL(
            /\/restaurantManagement\?tab=(Menu|menu-builder)/,
            { timeout: 15_000 }
          );
          await menuPage.navigateToMenuTab();
          await menuPage.activateCategory(TEST_CATEGORY_NAME);
          await menuPage.assertItemVisible(TEST_CATEGORY_NAME, TEST_ITEM_NAME);
        }
      );
    });

    test("TC-67: owner cannot delete a category that has items", async () => {
      await allure.description(
        "A category that still contains items must not be deletable — the owner-facing menu editor hides the category 'Delete' button until the category is empty, preventing accidental bulk-deletion of its items. (Runs after TC-21, which leaves an item in the category.)"
      );

      await allure.step(
        `Verify "${TEST_CATEGORY_NAME}" (holding "${TEST_ITEM_NAME}") exposes no Delete button`,
        async () => {
          await menuPage.assertCategoryNotDeletable(
            TEST_CATEGORY_NAME,
            TEST_ITEM_NAME
          );
          await allure.parameter("Category", TEST_CATEGORY_NAME);
          await allure.parameter("Item", TEST_ITEM_NAME);
        }
      );
    });

    test("TC-62: menu item wizard blocks Next when name and price are blank", async () => {
      await allure.description(
        "Opening the Add Item wizard and blurring name/price with both left blank shows inline " +
          "required-field errors and keeps the Next button disabled."
      );

      await allure.step("Open Add Item wizard for a category", async () => {
        await menuPage.openAddItemWizard(TEST_CATEGORY_NAME);
      });

      await allure.step(
        "Blur name and price without filling them",
        async () => {
          await menuPage.itemNameInput().press("Tab");
          await menuPage.basePriceInput().press("Tab");
        }
      );

      await allure.step(
        "Verify required-field errors and disabled Next button",
        async () => {
          await expect(menuPage.fieldErrors()).toContainText([
            "Item name is required",
            "Price is required",
          ]);
          await expect(menuPage.nextButton()).toBeDisabled();
        }
      );
    });

    test("TC-42: owner can rename a menu category", async ({ ownerPage }) => {
      await allure.description(
        "Owner creates a category, renames it in place with the 'Rename category' control next to " +
          "its heading, sees the new name on its tab, still sees it after a reload, then deletes it."
      );

      await allure.step(
        `Create empty category "${RENAME_FROM_NAME}"`,
        async () => {
          await menuPage.createCategory(RENAME_FROM_NAME);
        }
      );

      await allure.step(`Rename it to "${RENAME_TO_NAME}"`, async () => {
        await menuPage.renameCategory(RENAME_FROM_NAME, RENAME_TO_NAME);
        await menuPage.assertCategoryVisible(RENAME_TO_NAME);
        await expect(
          ownerPage.getByRole("tab", { name: RENAME_FROM_NAME, exact: true })
        ).toHaveCount(0);
      });

      await allure.step("The new name survives a reload", async () => {
        await menuPage.navigateToMenuTab();
        await menuPage.assertCategoryVisible(RENAME_TO_NAME);
      });

      await allure.step("Clean up: delete the renamed category", async () => {
        await menuPage.deleteCategory(RENAME_TO_NAME);
        await menuPage.assertCategoryDeleted(RENAME_TO_NAME);
      });
    });

    test("TC-43: owner can edit a menu item name and price", async () => {
      await allure.description(
        "Owner clicks Edit Item on an existing menu item, updates name and price in the wizard, and verifies the success toast."
      );

      const EDITED_NAME = `${TEST_ITEM_NAME} Edited`;
      const EDITED_PRICE = "12.99";

      await allure.step(`Click Edit on "${TEST_ITEM_NAME}"`, async () => {
        // Activate the category tab so its items are rendered in the DOM
        // before looking for the card — non-active panels may be unmounted.
        await menuPage.activateCategory(TEST_CATEGORY_NAME);
        await menuPage.clickEditItem(TEST_ITEM_NAME);
        await allure.parameter("Item", TEST_ITEM_NAME);
      });

      await allure.step(
        "Update name and price in wizard, then save",
        async () => {
          await menuPage.editItemInWizard(EDITED_NAME, EDITED_PRICE);
          await allure.parameter("New name", EDITED_NAME);
          await allure.parameter("New price", EDITED_PRICE);
        }
      );

      await allure.step("Verify edit success toast", async () => {
        await menuPage.assertEditSuccessToast();
      });

      await allure.step(
        "Verify the edited name actually appears on the menu page",
        async () => {
          // Not just the toast: the card must now show the edited name.
          await menuPage.activateCategory(TEST_CATEGORY_NAME);
          await menuPage.assertItemVisible(TEST_CATEGORY_NAME, EDITED_NAME);
        }
      );
    });

    test("TC-44: owner can delete a menu item", async () => {
      test.skip(
        true,
        "The menu item CARD has no delete button — only Edit Item and Clone Item. Item deletion lives on the " +
          "item DETAIL page (Delete → soft delete, gated by DELETE_MENU_ITEM) and is covered by TC-302 in " +
          "04c-menu-item-editor.spec.ts (plus the 409 deal-blocker path in TC-303)."
      );
    });

    test("TC-45: owner can delete a menu category", async () => {
      await allure.description(
        "Owner creates an empty category, then deletes it and verifies it no longer appears in the category tabs."
      );

      await allure.step(
        `Create empty category "${DELETE_CATEGORY_NAME}"`,
        async () => {
          await menuPage.createCategory(DELETE_CATEGORY_NAME);
          await allure.parameter("Category", DELETE_CATEGORY_NAME);
        }
      );

      await allure.step(
        `Delete category "${DELETE_CATEGORY_NAME}"`,
        async () => {
          await menuPage.deleteCategory(DELETE_CATEGORY_NAME);
        }
      );

      await allure.step("Verify category tab is gone", async () => {
        await menuPage.assertCategoryDeleted(DELETE_CATEGORY_NAME);
      });
    });
  });
});
