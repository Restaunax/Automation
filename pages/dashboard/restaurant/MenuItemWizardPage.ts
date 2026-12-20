import { type Page, type Locator, expect } from "@playwright/test";

/**
 * Dashboard — the 5-step menu item wizard (`AddCategoryItem.tsx`):
 *   create  …/restaurant/restaurantId/:rid/groupId/:gid   (+ ?cloneFrom=:iid, ?ownerOnly=1)
 *   edit    …/restaurant/restaurantId/:rid/groupId/:gid/itemId/:iid/edit
 *   chain   /chain/:groupId/groupId/:gid[/itemId/:iid/edit]
 * Steps: Basic Information → Modifiers → Allergens → Image Upload → Review.
 * "Next" never saves (RestauNax feat/marketplace-menu-stage, Task 19: before
 * it, the Next button turned into Save Item under the click and Review
 * submitted itself). The Review step shows, "Save Item" stays off for 0.7 s
 * after it opens (a double click on Next is not a save), and only a press on
 * it saves. `finish()` does exactly that, and fails if anything saved first.
 *
 * ROLE-AGNOSTIC (owner / employee / admin reach the same screen). Selectors
 * verified on QA 2026-08-16:
 *  - step-0 fields by placeholder (RHF onBlur validation → press Tab after fill)
 *  - modifier groups are RHF field arrays: `input[name="modifierGroups.<g>.minSelections"]`,
 *    `…maxSelections`, `…modifiers.<m>.price`; group / option NAMES are free-solo
 *    Autocomplete comboboxes found by placeholder within the group panel;
 *    pricing is an MUI Select (combobox showing "Free / Included" | "Adds to
 *    Price (+$)" | "Sets Final Price"); "Default Selected" / "Allow Multiples"
 *    are checkboxes next to a label span (the same-named BUTTON is an info
 *    popover — never click it, it aria-hides the page).
 *  - image step: hidden `input[type=file]` (multiple, images only) — use setInputFiles.
 *  - "Where it's sold" (step 0, data-testid where-its-sold): shown for a
 *    saved item at a location whose marketplace menu RestauNax manages, or
 *    for an item sold on marketplaces only. Its changes save at once, apart
 *    from the item's own Save.
 */
export type PricingModeLabel =
  | "Free / Included"
  | "Adds to Price (+$)"
  | "Sets Final Price";

export interface WizardOption {
  name: string;
  price?: number | string;
  isDefault?: boolean;
  allowMultiples?: boolean;
}
export interface WizardModifierGroup {
  name: string;
  pricing: PricingModeLabel;
  min?: number;
  max?: number;
  options: WizardOption[];
}

export const createMenuItemWizardPage = (page: Page) => {
  const gotoCreate = (restaurantId: string, groupId: string, q = "") =>
    page.goto(
      `/restaurant/restaurantId/${restaurantId}/groupId/${groupId}${q}`,
      {
        waitUntil: "domcontentloaded",
      }
    );
  const gotoEdit = (restaurantId: string, groupId: string, itemId: string) =>
    page.goto(
      `/restaurant/restaurantId/${restaurantId}/groupId/${groupId}/itemId/${itemId}/edit`,
      { waitUntil: "domcontentloaded" }
    );

  // ── Chrome ────────────────────────────────────────────────────────────────
  const stepHeading = (name: string) =>
    page.getByRole("heading", { name, level: 2 });
  const nextButton = () => page.getByRole("button", { name: "Next" });
  const backButton = () => page.getByRole("button", { name: "Back" });
  const saveItemButton = () => page.getByRole("button", { name: "Save Item" });
  const previewButton = () =>
    page.getByRole("button", { name: /^Preview( Item)?$/ });
  const fieldErrors = () => page.locator(".MuiFormHelperText-root");
  const errorBadge = () => page.getByText(/\d+ error\(s\) found/);

  const assertOnStep = (step: 0 | 1 | 2 | 3 | 4) =>
    expect(
      stepHeading(
        [
          "Basic Information",
          "Modifiers Configuration",
          "Allergens & food safety",
          "Menu Item Image",
          "Review and Save",
        ][step]!
      )
    ).toBeVisible({ timeout: 15_000 });

  // ── Step 0 — Basic Information ─────────────────────────────────────────
  const nameInput = () => page.getByPlaceholder("Enter the menu item name");
  const priceInput = () => page.getByPlaceholder("Enter the base price");
  const descriptionInput = () =>
    page.getByPlaceholder("Enter a detailed description of the item");
  const weightInput = () => page.getByPlaceholder("e.g., 8");

  const waitForStep0 = () =>
    nameInput().waitFor({ state: "visible", timeout: 20_000 });

  /** Fill + blur (RHF mode "onBlur"). Pass "" to clear a field. */
  const fillBasics = async (basics: {
    name?: string;
    price?: string;
    description?: string;
    weightOz?: string;
  }) => {
    if (basics.name !== undefined) {
      await nameInput().fill(basics.name);
      await nameInput().press("Tab");
    }
    if (basics.price !== undefined) {
      await priceInput().fill(basics.price);
      await priceInput().press("Tab");
    }
    if (basics.description !== undefined) {
      await descriptionInput().fill(basics.description);
      await descriptionInput().press("Tab");
    }
    if (basics.weightOz !== undefined) {
      await weightInput().fill(basics.weightOz);
      await weightInput().press("Tab");
    }
  };

  const pasteTextButton = () =>
    page.getByRole("button", { name: "Paste Text" });
  const browseTemplatesButton = () =>
    page.getByRole("button", { name: "Browse Templates" });

  // ── Step 1 — Modifiers ─────────────────────────────────────────────────
  const addModifierGroupButton = () =>
    page.getByRole("button", { name: "Add Modifier Group" });

  /** The g-th group panel — the closest card holding its RHF min-selections input. */
  const groupPanel = (g: number): Locator =>
    page
      .locator(".MuiPaper-root, .MuiCard-root")
      .filter({
        has: page.locator(`input[name="modifierGroups.${g}.minSelections"]`),
      })
      .last();
  const groupNameInput = (g: number) =>
    groupPanel(g).getByPlaceholder("e.g., Size, Toppings, Sides");
  const groupPricingSelect = (g: number) =>
    groupPanel(g)
      .getByRole("combobox")
      .filter({
        hasText: /Free \/ Included|Adds to Price|Sets Final Price/,
      });
  const groupMinInput = (g: number) =>
    page.locator(`input[name="modifierGroups.${g}.minSelections"]`);
  const groupMaxInput = (g: number) =>
    page.locator(`input[name="modifierGroups.${g}.maxSelections"]`);
  const optionNameInput = (g: number, m: number) =>
    groupPanel(g)
      .getByPlaceholder("Option name (e.g., Large, Extra Cheese)")
      .nth(m);
  const optionPriceInput = (g: number, m: number) =>
    page.locator(`input[name="modifierGroups.${g}.modifiers.${m}.price"]`);
  /** The checkbox beside the "<label>" span of option m in group g. */
  const optionCheckbox = (
    g: number,
    m: number,
    label: "Default Selected" | "Allow Multiples"
  ) =>
    // The label span's PARENT div wraps exactly one checkbox + the span + the
    // info-popover button; go up one level, never search from an outer div.
    groupPanel(g)
      .locator(`span:text-is("${label}")`)
      .nth(m)
      .locator("xpath=..")
      .locator("input[type=checkbox]");
  const addOptionButton = (g: number) =>
    groupPanel(g).getByRole("button", { name: /^Add (First )?Option$/ });
  /** Remove group g: the bin in its header, then "Yes, Delete" in "Delete
   *  Modifier Group?". The bin has no accessible name, and MUI drops an
   *  icon's `data-testid` ("DeleteIcon") from a production build, so on QA
   *  it is found by place: the last button of the header row, the row that
   *  holds the group's "Collapse group" / "Expand group" button (the
   *  chevron sits in a tooltip <span> whose parent is that row). */
  const removeModifierGroup = async (g: number) => {
    await groupPanel(g)
      .getByRole("button", { name: /^(Collapse|Expand) group$/ })
      .first()
      .locator("xpath=ancestor::span[1]/parent::*")
      .getByRole("button")
      .last()
      .click();
    const ask = page
      .getByRole("dialog")
      .filter({ hasText: "Delete Modifier Group?" });
    await ask.getByRole("button", { name: "Yes, Delete", exact: true }).click();
    await expect(ask).toBeHidden();
  };

  const selectPricing = async (g: number, mode: PricingModeLabel) => {
    await groupPricingSelect(g).click();
    await page.getByRole("option", { name: mode }).click();
    await expect(groupPricingSelect(g)).toContainText(mode.split(" (")[0]!);
  };

  /** Add one complete modifier group (appends as group index g = current count). */
  const addModifierGroup = async (group: WizardModifierGroup) => {
    const g = await page.locator('input[name$=".minSelections"]').count();
    await addModifierGroupButton().click();
    await groupNameInput(g).waitFor({ state: "visible", timeout: 10_000 });
    await groupNameInput(g).fill(group.name);
    await groupNameInput(g).press("Tab");
    await selectPricing(g, group.pricing);
    if (group.min !== undefined) await groupMinInput(g).fill(String(group.min));
    if (group.max !== undefined) await groupMaxInput(g).fill(String(group.max));
    for (const [m, opt] of group.options.entries()) {
      await addOptionButton(g).click();
      await optionNameInput(g, m).waitFor({
        state: "visible",
        timeout: 10_000,
      });
      await optionNameInput(g, m).fill(opt.name);
      await optionNameInput(g, m).press("Tab");
      if (opt.price !== undefined && group.pricing !== "Free / Included") {
        await optionPriceInput(g, m).fill(String(opt.price));
      }
      if (opt.isDefault) await optionCheckbox(g, m, "Default Selected").check();
      if (opt.allowMultiples)
        await optionCheckbox(g, m, "Allow Multiples").check();
    }
    return g;
  };

  // ── Step 2 — Image ─────────────────────────────────────────────────────
  const fileInput = () => page.locator('input[type="file"]').first();
  const uploadImage = async (absPath: string) => {
    await fileInput().setInputFiles(absPath);
    await expect(
      page
        .getByRole("button", {
          name: /^(View image|Remove image|Replace Image)$/,
        })
        .first()
    ).toBeVisible({ timeout: 10_000 });
  };
  const replaceImageButton = () =>
    page.getByRole("button", { name: "Replace Image" });

  // ── Navigation / finish ────────────────────────────────────────────────
  const STEPS = [
    "Basic Information",
    "Modifiers Configuration",
    "Allergens & food safety",
    "Menu Item Image",
    "Review and Save",
  ] as const;
  const currentStep = async (): Promise<number> => {
    for (const [i, name] of STEPS.entries())
      if (await stepHeading(name).isVisible()) return i;
    return -1;
  };

  /** Next until the Review step shows (Next never saves). */
  const goToReview = async () => {
    for (let i = 0; i < STEPS.length - 1; i++) {
      if (await stepHeading("Review and Save").isVisible()) break;
      await next();
    }
    await expect(stepHeading("Review and Save")).toBeVisible({
      timeout: 15_000,
    });
    await expect(saveItemButton()).toBeEnabled({ timeout: 10_000 });
  };

  /** Next, and wait for the step after this one. */
  const next = async () => {
    const from = await currentStep();
    await nextButton().click();
    if (from >= 0 && from < STEPS.length - 1)
      await expect(stepHeading(STEPS[from + 1]!)).toBeVisible({
        timeout: 15_000,
      });
  };

  const isItemSave = (method: string, url: string) =>
    (method === "POST" && /\/menu\/item\/new/.test(url)) ||
    (method === "PUT" && /\/menu\/menu-items\/[^/]+\/changes/.test(url));

  /**
   * Drive from the current step to Review, then press "Save Item" (off for
   * 0.7 s after Review opens). Resolves with the create/update response
   * (POST /menu/item/new | PUT …/changes) so the caller can grab the item id.
   * Fails if the item was saved before Save Item was pressed: Next must never
   * save.
   *
   * `answerFanOut`: a shared chain item edited at a location opens the
   * "Heads up — chain-wide change" dialog on the Save Item press, and the save
   * waits for Continue. Waited for from that press, against the save itself,
   * so the steps before it never eat into the time.
   */
  const finish = async (
    opts: { answerFanOut?: boolean } = {}
  ): Promise<{ status: number; itemId?: string }> => {
    const early: string[] = [];
    const onRequest = (r: { method(): string; url(): string }) => {
      if (isItemSave(r.method(), r.url())) early.push(r.url());
    };
    page.on("request", onRequest);
    try {
      for (let i = 0; i < STEPS.length - 1; i++) {
        if (await stepHeading("Review and Save").isVisible()) break;
        await next();
      }
      await expect(stepHeading("Review and Save")).toBeVisible({
        timeout: 15_000,
      });
      await expect(saveItemButton()).toBeEnabled({ timeout: 10_000 });
    } finally {
      page.off("request", onRequest);
    }
    expect(early, "the item was saved before Save Item was pressed").toEqual(
      []
    );
    const saved = page.waitForResponse(
      (r) => isItemSave(r.request().method(), r.url()),
      { timeout: 30_000 }
    );
    await saveItemButton().click();
    if (opts.answerFanOut) {
      const dialog = fanOutDialog();
      const first = await Promise.race([
        dialog
          .waitFor({ state: "visible", timeout: 30_000 })
          .then(() => "dialog" as const)
          .catch(() => "none" as const),
        saved.then(() => "saved" as const),
      ]);
      if (first === "dialog") {
        await dialog.getByRole("button", { name: "Continue" }).click();
      }
    }
    const res = await saved;
    let itemId: string | undefined;
    if (res.request().method() === "POST") {
      const json = (await res.json().catch(() => ({}))) as {
        menuItem?: { id?: string };
      };
      itemId = json.menuItem?.id;
    } else {
      itemId = /menu-items\/([^/]+)\/changes/.exec(res.url())?.[1];
    }
    return { status: res.status(), itemId };
  };

  const successToast = (kind: "created" | "updated") =>
    page.getByText(`Menu item ${kind} successfully!`);

  // ── "Where it's sold" (step 0) ─────────────────────────────────────────
  const whereItsSold = (): Locator => page.getByTestId("where-its-sold");
  /** A marketplace's own row: "Uber Eats", Sold / Not sold, its price line. */
  const marketplaceRow = (marketplace: string): Locator =>
    whereItsSold()
      .getByTestId("sold-row-item")
      .filter({ has: page.getByText(marketplace, { exact: true }) });
  /** The row's price line, e.g. "$15.50 · own price". */
  const marketplacePriceLine = (marketplace: string): Locator =>
    marketplaceRow(marketplace).getByText(/^\$\d[\d,]*\.\d{2} · /);
  /** Set the item's own price on a marketplace; saved at once, apart from Save Item. */
  const setMarketplacePrice = async (marketplace: string, price: string) => {
    const row = marketplaceRow(marketplace);
    await row
      .getByRole("button", {
        name: new RegExp(
          `^(Set a different price|Change price): Price on ${marketplace}$`
        ),
      })
      .click();
    const field = row.getByLabel(`Price on ${marketplace}`, { exact: true });
    await field.fill(price);
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "PUT" &&
          /\/api\/marketplace\/menu-settings(\?|$)/.test(r.url()),
        { timeout: 20_000 }
      ),
      row.getByRole("button", { name: "Save price", exact: true }).click(),
    ]);
    return res.status();
  };

  // ── Chain banners ──────────────────────────────────────────────────────
  /** The editor's line(s) about where an edit goes on a marketplace (D5),
   *  above the form on every step: "Changes here don't reach Uber Eats.
   *  Change it there too." (two menus) or "Changes here also go to your Uber
   *  Eats menu." (one shared menu). */
  const marketplaceEditLines = (): Locator =>
    page.getByTestId("marketplace-edit-line");
  /** Save Item's question before options leave a shared marketplace menu
   *  (D5): "This also changes your <platform> menu", Save / Cancel. */
  const marketplaceRemovalConfirm = (platform: string): Locator =>
    page
      .getByRole("dialog")
      .filter({ hasText: `This also changes your ${platform} menu` });

  const sharedItemBanner = () =>
    page.getByText(/This item is shared with the chain: a change to its name/);
  const locationOnlyBanner = () =>
    page.getByText(/This item is for this location only/);
  const fanOutDialog = () =>
    page.getByRole("dialog", { name: /Heads up — chain-wide change/ });

  return {
    gotoCreate,
    gotoEdit,
    stepHeading,
    assertOnStep,
    nextButton,
    backButton,
    saveItemButton,
    previewButton,
    fieldErrors,
    errorBadge,
    nameInput,
    priceInput,
    descriptionInput,
    weightInput,
    waitForStep0,
    fillBasics,
    pasteTextButton,
    browseTemplatesButton,
    addModifierGroupButton,
    groupPanel,
    groupNameInput,
    groupPricingSelect,
    groupMinInput,
    groupMaxInput,
    optionNameInput,
    optionPriceInput,
    optionCheckbox,
    addOptionButton,
    removeModifierGroup,
    selectPricing,
    addModifierGroup,
    fileInput,
    uploadImage,
    replaceImageButton,
    next,
    goToReview,
    finish,
    successToast,
    whereItsSold,
    marketplaceRow,
    marketplacePriceLine,
    setMarketplacePrice,
    marketplaceEditLines,
    marketplaceRemovalConfirm,
    sharedItemBanner,
    locationOnlyBanner,
    fanOutDialog,
  };
};

export type MenuItemWizardPage = ReturnType<typeof createMenuItemWizardPage>;
