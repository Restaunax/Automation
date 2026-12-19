import { type Page, expect } from "@playwright/test";

export const createOwnerMenuPage = (page: Page) => {
  // Navigate to the menu editor at /restaurant/restaurantId/:id (not the sidebar
  // "Menu" item, which goes to Menu Availability Management — a read-only view).
  const navigateToMenuTab = async () => {
    const currentUrl = page.url();
    const match = currentUrl.match(/restaurantId\/([^/]+)/);
    if (!match)
      throw new Error(`Cannot extract restaurantId from URL: ${currentUrl}`);
    await page.goto(`/restaurant/restaurantId/${match[1]}`);
    await page
      .getByRole("button", { name: "New Category" })
      .waitFor({ state: "visible", timeout: 20_000 });
  };

  const addCategoryButton = () =>
    page.getByRole("button", { name: "New Category" });

  // Categories are rendered as scrollable Tabs — match by tab role + label.
  const assertCategoryVisible = (name: string) =>
    expect(page.getByRole("tab", { name, exact: true })).toBeVisible({
      timeout: 10_000,
    });

  // Open "New Category" dialog, fill name, save.
  const createCategory = async (name: string) => {
    await addCategoryButton().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible", timeout: 10_000 });
    await page
      .getByPlaceholder("appetizer, Main Course, Dessert...")
      .fill(name);
    await page.getByRole("button", { name: "Save changes" }).click();
    // Wait for the dialog to disappear before querying the tab — MUI Dialog sets
    // aria-hidden on the rest of the page while the dialog is open, which hides
    // tab roles from Playwright's accessibility tree.
    await dialog.waitFor({ state: "hidden", timeout: 15_000 });
    await page
      .getByRole("tab", { name, exact: true })
      .waitFor({ state: "visible", timeout: 10_000 });
  };

  // The "Add Item" button label uses capitalizeFirstLetter from the frontend:
  // first char upper, rest lower — e.g. "Test Starters" → "Add Test starters Item".
  const capitalizeFirst = (s: string) =>
    s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

  const addItemButton = (categoryName: string) =>
    page.getByRole("button", {
      name: `Add ${capitalizeFirst(categoryName)} Item`,
    });

  // Click "Add [Category] Item" → navigates to 5-step add-item wizard.
  // Step 0: name + price (required) + description (optional) → Next
  // Step 1: Modifiers → Next (skip)
  // Step 2: Allergens → Next (skip)
  // Step 3: Image Upload → Next (skip)
  // Step 4: Review → Save Item (Next never saves) → back to /restaurant/restaurantId/:id
  const createMenuItem = async (
    categoryName: string,
    itemName: string,
    price: string,
    description: string
  ) => {
    await addItemButton(categoryName).click();

    // Step 0 — Basic Information
    // Press Tab after each field to fire blur events: RHF mode "onBlur" only
    // sets isValid=true after fields are validated, which requires blur.
    await page
      .getByPlaceholder("Enter the menu item name")
      .waitFor({ state: "visible", timeout: 15_000 });
    await page.getByPlaceholder("Enter the menu item name").fill(itemName);
    await page.getByPlaceholder("Enter the menu item name").press("Tab");
    await page.getByPlaceholder("Enter the base price").fill(price);
    await page.getByPlaceholder("Enter the base price").press("Tab");
    await page
      .getByPlaceholder("Enter a detailed description of the item")
      .fill(description);
    await page
      .getByPlaceholder("Enter a detailed description of the item")
      .press("Tab");
    await page.getByRole("button", { name: "Next" }).click();

    // Step 1 — Modifiers (skip)
    await page
      .getByRole("button", { name: "Next" })
      .waitFor({ state: "visible", timeout: 10_000 });
    await page.getByRole("button", { name: "Next" }).click();

    // Step 2 — Allergens (skip)
    await page
      .getByRole("button", { name: "Next" })
      .waitFor({ state: "visible", timeout: 10_000 });
    await page.getByRole("button", { name: "Next" }).click();

    // Step 3 — Image Upload (skip)
    await page
      .getByRole("button", { name: "Next" })
      .waitFor({ state: "visible", timeout: 10_000 });
    await page.getByRole("button", { name: "Next" }).click();

    // Step 4 — Review. Nothing is saved until Save Item is pressed (since
    // RestauNax feat/marketplace-menu-stage; before it, entering Review
    // submitted the form). Save Item is off for 0.7 s after Review opens, so
    // wait for it to come on rather than for a fixed time.
    await saveOnReview();
  };

  // The Review step, then "Save Item": shared by the add and edit wizards.
  const saveOnReview = async () => {
    await expect(
      page.getByRole("heading", { name: "Review and Save", level: 2 })
    ).toBeVisible({ timeout: 15_000 });
    const saveItemButton = page.getByRole("button", { name: "Save Item" });
    await expect(saveItemButton).toBeEnabled({ timeout: 10_000 });
    await saveItemButton.click();
  };

  // Opens the Add Item wizard and stops at Step 0 (Basic Information) —
  // caller drives the fields/assertions from there.
  const openAddItemWizard = async (categoryName: string) => {
    await addItemButton(categoryName).click();
    await page
      .getByPlaceholder("Enter the menu item name")
      .waitFor({ state: "visible", timeout: 15_000 });
  };

  const nextButton = () => page.getByRole("button", { name: "Next" });

  const fieldErrors = () => page.locator(".MuiFormHelperText-root");

  const assertMenuItemSuccessToast = () =>
    expect(page.getByText("Menu item created successfully!")).toBeVisible({
      timeout: 10_000,
    });

  // After save, page navigates back to /restaurant/restaurantId/:id.
  // Item name appears as a card in the category section. Activate the category
  // tab first (non-active panels may be unmounted) — see activateCategory.
  // .first(): the name can render in more than one node inside the card.
  const assertItemVisible = (_categoryName: string, itemName: string) =>
    expect(page.getByText(itemName).first()).toBeVisible({ timeout: 15_000 });

  // Activate a category tab so its item cards are rendered in the DOM.
  const activateCategory = (categoryName: string) =>
    page.getByRole("tab", { name: categoryName, exact: true }).click();

  // "Delete" category button only appears when the category has no items.
  // Scoped to the MuiPaper-root for that category — each category section
  // renders exactly one Paper; the tab section Paper has no headings inside it,
  // so this filter uniquely identifies the category content panel.
  const deleteCategory = async (categoryName: string) => {
    const categoryPanel = page
      .locator(".MuiPaper-root")
      .filter({
        has: page.getByRole("heading", { name: categoryName, exact: true }),
      })
      .filter({
        has: page.getByRole("button", { name: "Delete", exact: true }),
      })
      .first();
    await categoryPanel
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    // Confirmation dialog — click the "Delete" button to confirm.
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible", timeout: 5_000 });
    await dialog.getByRole("button", { name: "Delete" }).click();
  };

  const assertCategoryDeleted = (categoryName: string) =>
    expect(
      page.getByRole("tab", { name: categoryName, exact: true })
    ).toBeHidden({ timeout: 10_000 });

  // Inverse of deleteCategory: a category that still HAS items must NOT be
  // deletable — the UI hides the "Delete" button until the category is emptied,
  // so the owner can't wipe out all its items in one click. Positive control
  // first (the item card is present in the scoped panel) so the zero-Delete
  // assertion can't false-pass on a mis-scoped or empty locator. Scoped with
  // .last() (innermost Paper carrying the heading = the tightest category panel)
  // to avoid matching a parent Paper that could hold another category's button.
  const assertCategoryNotDeletable = async (
    categoryName: string,
    itemName: string
  ) => {
    await activateCategory(categoryName);
    const categoryPanel = page
      .locator(".MuiPaper-root")
      .filter({
        has: page.getByRole("heading", { name: categoryName, exact: true }),
      })
      .last();
    await expect(categoryPanel.getByText(itemName).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      categoryPanel.getByRole("button", { name: "Delete", exact: true })
    ).toHaveCount(0);
  };

  // Find item card by name, click its Edit button.
  // Locator is testid-first with a legacy fallback (see TEST_PLAN → "Locator
  // strategy"): [data-testid=menu-item-edit] exists in frontend source but may
  // not be on the QA deployment yet; until it is, fall back to the positional
  // 2nd CardActions button (order: featured, edit, clone). Post-deploy both
  // branches resolve to the SAME node, so .or() stays strict-mode safe.
  // The response-wait for the wizard's item fetch (/menu/itemId/:id) is
  // registered BEFORE the click that triggers it — subscribing after
  // navigation races the fetch and times out when the response lands first.
  const clickEditItem = async (itemName: string) => {
    const card = page
      .getByTestId("menu-item-card")
      .filter({ hasText: itemName })
      .or(page.locator(".MuiCard-root").filter({ hasText: itemName }))
      .first();
    await card.waitFor({ state: "visible", timeout: 10_000 });
    const editButton = card
      .getByTestId("menu-item-edit")
      .or(card.locator(".MuiCardActions-root button").nth(1));
    await Promise.all([
      page.waitForResponse(
        (r) => /\/menu\/itemId\/[^/?]+/.test(r.url()) && r.status() === 200,
        { timeout: 20_000 }
      ),
      editButton.click(),
    ]);
  };

  // In the edit wizard, overwrite name and price in Step 0 then save.
  // The wizard's useEffect fetches item data from /menu/itemId/:id and calls
  // reset() with the API data (awaited in clickEditItem). Waiting for the name
  // input to hold a non-empty value confirms reset() has run, so our fills
  // can't be wiped by a late reset.
  //
  // Next walks Basic Information → Modifiers → Allergens → Image → Review;
  // the edit is saved only by Save Item on the Review step.
  const editItemInWizard = async (newName: string, newPrice: string) => {
    const nameInput = page.getByPlaceholder("Enter the menu item name");
    await nameInput.waitFor({ state: "visible", timeout: 15_000 });
    await expect(nameInput).not.toHaveValue("", { timeout: 15_000 });

    await nameInput.fill(newName);
    await nameInput.press("Tab");
    const priceInput = page.getByPlaceholder("Enter the base price");
    await priceInput.fill(newPrice);
    await priceInput.press("Tab");

    const nextBtn = page.getByRole("button", { name: "Next" });
    await nextBtn.click();
    await nextBtn.waitFor({ state: "visible", timeout: 10_000 });
    await nextBtn.click();
    await nextBtn.waitFor({ state: "visible", timeout: 10_000 });
    await nextBtn.click();
    await nextBtn.waitFor({ state: "visible", timeout: 10_000 });
    await nextBtn.click();
    await saveOnReview();
  };

  const assertEditSuccessToast = () =>
    expect(page.getByText("Menu item updated successfully!")).toBeVisible({
      timeout: 10_000,
    });

  // Wizard step-0 inputs, exposed for specs that assert blur-validation
  // behavior directly (e.g. required-field errors on empty blur).
  const itemNameInput = () => page.getByPlaceholder("Enter the menu item name");
  const basePriceInput = () => page.getByPlaceholder("Enter the base price");

  // ── Builder header / dialogs (MenuGroupDisplay) ─────────────────────────
  const gotoBuilder = (restaurantId: string) =>
    page.goto(`/restaurant/restaurantId/${restaurantId}`, {
      waitUntil: "domcontentloaded",
    });
  const gotoChainBuilder = (groupId: string) =>
    page.goto(`/chain/${groupId}`, { waitUntil: "domcontentloaded" });
  const builderHeading = () =>
    page.getByRole("heading", { name: "Menu Categories" });
  const cloneMenuButton = () =>
    page.getByRole("button", { name: "Clone Menu" });
  const generateMenuButton = () =>
    page.getByRole("button", { name: "Generate Menu" });
  const generateImagesButton = () =>
    page.getByRole("button", { name: "Generate Images" });
  const categoryTabs = () =>
    page.getByRole("tablist", { name: "menu categories tabs" });
  const emptyState = () => page.getByText("No categories yet");

  /** "New Category" dialog pieces. */
  const categoryDialog = () =>
    page.getByRole("dialog").filter({ hasText: "Add Category" });
  const categoryPreset = (name: string) =>
    categoryDialog().getByRole("button", { name, exact: true });
  const categoryNameInput = () =>
    page.getByPlaceholder("appetizer, Main Course, Dessert...");
  const categorySaveButton = () =>
    page.getByRole("button", { name: "Save changes" });
  const categoryScopeRadio = (scope: "this" | "all") =>
    categoryDialog().getByRole("radio", {
      name: scope === "this" ? /Just this store/ : /All my stores/,
    });
  const openCategoryDialog = async () => {
    await addCategoryButton().click();
    await categoryDialog().waitFor({ state: "visible", timeout: 10_000 });
  };

  /** Category chips + heading in the builder's category section. */
  const categorySection = (categoryName: string) =>
    page
      .locator(".MuiPaper-root")
      .filter({
        has: page.getByRole("heading", { name: categoryName, exact: true }),
      })
      .last();
  /**
   * Rename a category in place (InlineEditableName next to its heading):
   * "Rename category" pencil → the heading is REPLACED by a textbox labelled
   * the same (so the section can no longer be found by its heading, and only
   * one such textbox exists at a time) → Enter commits. Resolves once the
   * heading shows the new name.
   */
  const renameCategory = async (oldName: string, newName: string) => {
    await categorySection(oldName)
      .getByRole("button", { name: "Rename category" })
      .click();
    const input = page.getByRole("textbox", { name: "Rename category" });
    await expect(input).toHaveValue(oldName, { timeout: 10_000 });
    await input.fill(newName);
    await input.press("Enter");
    await expect(input).toBeHidden({ timeout: 15_000 });
    await expect(
      page.getByRole("heading", { name: newName, exact: true })
    ).toBeVisible({ timeout: 15_000 });
  };

  const categoryChip = (categoryName: string, kind: "shared" | "local") =>
    categorySection(categoryName).getByText(
      kind === "shared" ? /Shared · all \d+ locations/ : "Only at this location"
    );

  // ── Item cards (MenuItemCard: data-testid menu-item-card / -edit / -clone) ─
  const itemCard = (itemName: string) =>
    page
      .getByTestId("menu-item-card")
      .filter({ hasText: itemName })
      .or(page.locator(".MuiCard-root").filter({ hasText: itemName }))
      .first();
  // ── Item detail PANEL (MenuItemDetailSheet over the builder) ───────────
  // Since RestauNax e85a3d3fe (2026-09-14) clicking a card no longer navigates
  // to the full item page — it opens a side panel in place (a MUI Drawer,
  // role=dialog, header = item name) with the photo tools, price, modifiers,
  // "More you can do" (named actions that open the full page with ?action=)
  // and an "Edit Item" footer button that opens the edit wizard.
  const itemPanel = (itemName: string) =>
    page.getByRole("dialog").filter({ hasText: itemName });
  const openItemPanel = async (itemName: string) => {
    const card = itemCard(itemName);
    await card.waitFor({ state: "visible", timeout: 15_000 });
    // "View Details" and the card body (photo/price button) share one handler
    // (MenuItemCard.handleItemClick). The labelled button is used because the
    // photo button sits right under the sticky category strip while the
    // builder's smooth scroll-to-category settles, which made body clicks land
    // nowhere.
    await card.getByRole("button", { name: "View Details" }).click();
    await expect(itemPanel(itemName)).toBeVisible({ timeout: 15_000 });
  };
  const panelAction = (
    itemName: string,
    action:
      | "Preview as a customer sees it"
      | "Send a photo from your phone"
      | "Reorder options"
      | "Delete this item"
      | "Edit Item"
  ) => itemPanel(itemName).getByRole("button", { name: action, exact: true });
  const cloneItemButton = (itemName: string) =>
    itemCard(itemName)
      .getByTestId("menu-item-clone")
      .or(itemCard(itemName).locator(".MuiCardActions-root button").nth(2));
  // testid (MenuItemCard `menu-item-featured`). It was the FIRST CardActions
  // button until "View Details" took that slot (RestauNax e85a3d3fe), so the
  // old positional locator now opened the detail panel instead.
  const cardFeaturedButton = (itemName: string) =>
    itemCard(itemName).getByTestId("menu-item-featured");
  // The status CHIP on the card photo ("Featured" / "No longer available").
  // Scoped to MUI Chip labels: the featured toggle button now also reads
  // "Featured" once an item is featured, so plain text matching hits both.
  const cardBadge = (itemName: string, badge: string) =>
    itemCard(itemName)
      .locator(".MuiChip-label")
      .getByText(badge, { exact: true });

  /** "Who is this item for?" (chain owner adding to a shared category). */
  const scopeDialog = () =>
    page.getByRole("dialog", { name: "Who is this item for?" });
  const chooseItemScope = (scope: "all" | "this") =>
    scopeDialog()
      .getByRole("button", {
        name: scope === "all" ? /All my stores/ : /Just this store/,
      })
      .click();

  // ── Chain scope bar (MenuScopeBar) ──────────────────────────────────────
  const scopeBarEditingFor = () => page.getByText("Editing menu for:");
  const scopeBarSwitchToShared = () =>
    page
      .getByRole("button", { name: /Switch to all \d+ locations/ })
      .or(page.getByRole("link", { name: /Switch to all \d+ locations/ }));
  const scopeBarSharedTitle = () => page.getByText("EDITING SHARED MENU");
  const scopeBarBackToLocation = () =>
    page
      .getByRole("button", { name: /Back to .* only/ })
      .or(page.getByRole("link", { name: /Back to .* only/ }));

  // ── Clone Menu dialog ───────────────────────────────────────────────────
  const cloneMenuDialog = () =>
    page.getByRole("dialog").filter({ hasText: "Clone Menu Items" });

  return {
    navigateToMenuTab,
    renameCategory,
    gotoBuilder,
    gotoChainBuilder,
    builderHeading,
    cloneMenuButton,
    generateMenuButton,
    generateImagesButton,
    categoryTabs,
    emptyState,
    categoryDialog,
    categoryPreset,
    categoryNameInput,
    categorySaveButton,
    categoryScopeRadio,
    openCategoryDialog,
    categorySection,
    categoryChip,
    itemCard,
    itemPanel,
    openItemPanel,
    panelAction,
    cloneItemButton,
    cardFeaturedButton,
    cardBadge,
    scopeDialog,
    chooseItemScope,
    scopeBarEditingFor,
    scopeBarSwitchToShared,
    scopeBarSharedTitle,
    scopeBarBackToLocation,
    cloneMenuDialog,
    addCategoryButton,
    itemNameInput,
    basePriceInput,
    assertCategoryVisible,
    createCategory,
    addItemButton,
    openAddItemWizard,
    nextButton,
    fieldErrors,
    createMenuItem,
    assertMenuItemSuccessToast,
    assertItemVisible,
    activateCategory,
    deleteCategory,
    assertCategoryDeleted,
    assertCategoryNotDeletable,
    clickEditItem,
    editItemInWizard,
    assertEditSuccessToast,
  };
};

export type OwnerMenuPage = ReturnType<typeof createOwnerMenuPage>;
