import { type Locator, type Page, expect } from "@playwright/test";

/**
 * The sold-out sheet (RestauNax `RestaurantManagement/soldOut/SoldOutSheet`)
 * and the two places options have their own switch: the Options view of the
 * Menu tab (`?tab=Menu&view=options`) and an item's View Details.
 *
 * The sheet opens from any switch-off and lists every place the same food is
 * in: same name ticked, similar names not. Switching something back on opens
 * it only when the food is still off somewhere else.
 */
export const createSoldOutSheet = (page: Page) => {
  const sheet = () => page.getByTestId("unavailable-scope-dialog");
  const confirmButton = () => sheet().getByTestId("unavailable-scope-confirm");
  const scope = (name: "Everywhere" | "Online orders" | "In-person orders") =>
    sheet().getByRole("radio", { name: new RegExp(`^${name}`) });

  /** The "same name" list has loaded. */
  const waitForPlaces = async () => {
    await expect(sheet()).toBeVisible();
    await expect(sheet().getByTestId("sold-out-same")).toBeVisible();
  };
  const row = (list: Locator, itemName: string) =>
    list.getByTestId("sold-out-row").filter({
      has: page.getByText(itemName, { exact: true }),
    });
  const same = (itemName: string) =>
    row(sheet().getByTestId("sold-out-same"), itemName);
  const similar = (itemName: string) =>
    row(sheet().getByTestId("sold-out-similar"), itemName);
  const box = (r: Locator) => r.getByRole("checkbox").first();

  /** Confirm, and give back what was sent and how it was answered. */
  const confirm = async () => {
    const [res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          /\/menu\/restaurants\/[^/]+\/sold-out$/.test(r.url()) &&
          r.request().method() === "POST",
        { timeout: 20_000 }
      ),
      confirmButton().click(),
    ]);
    await expect(sheet()).toBeHidden();
    return {
      status: res.status(),
      body: res.request().postDataJSON() as {
        action: string;
        unavailableChannels: string[];
        itemIds: string[];
        modifierIds: string[];
      },
    };
  };

  // ── The Options view ───────────────────────────────────────────────────
  const gotoOptions = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=Menu&view=options`,
      { waitUntil: "domcontentloaded" }
    );
    await expect(page.getByTestId("options-view")).toBeVisible({
      timeout: 20_000,
    });
  };
  const optionRow = (name: string) =>
    page.getByTestId("option-row").filter({
      has: page.getByText(name, { exact: true }),
    });
  const optionSwitch = (name: string) =>
    page.getByRole("switch", { name: `${name} available`, exact: true });

  // ── An item's View Details ─────────────────────────────────────────────
  const detailOptionRow = (name: string) =>
    page.getByTestId("item-option-row").filter({
      has: page.getByText(name),
    });

  return {
    sheet,
    confirmButton,
    scope,
    waitForPlaces,
    same,
    similar,
    box,
    confirm,
    gotoOptions,
    optionRow,
    optionSwitch,
    detailOptionRow,
  };
};
