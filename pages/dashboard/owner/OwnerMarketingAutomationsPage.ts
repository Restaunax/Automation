import { type Page, expect } from "@playwright/test";

/**
 * Owner — "Offers that send on their own" tab
 * (/restaurant/restaurantId/:id/restaurantManagement?tab=marketing-automations).
 * Until RestauNax #1222 (2026-12) the screen was titled "Automated Marketing".
 *
 * The owner-side controls for the offers RestauNax sends for the restaurant
 * (win-back, welcome, VIP): one master switch plus a switch per offer.
 *
 * Locator strategy: the section has no test ids. Each switch carries an
 * accessible name: the master switch is named after the section title, an
 * offer's switch after the offer's row label (see `ownerProgramLabel`). MUI
 * exposes the switch input with the checkbox role on this screen.
 */

const SECTION_TITLE = "Offers that send on their own";

/** The owner's words for the three built-in offers (coupons.json → lifecycleAutomations.names). */
const OWNER_PROGRAM_LABELS: Record<string, string> = {
  WIN_BACK: "We miss you",
  WELCOME: "Welcome",
  VIP: "Thank you",
};

/**
 * What the owner screen calls an offer: "We miss you" / "Welcome" /
 * "Thank you" for the three built-in types, the API's own `name` for any
 * other (a custom one). HQ admin screens keep the API name for all of them.
 */
export const ownerProgramLabel = (automation: {
  type: string;
  name: string;
}): string => OWNER_PROGRAM_LABELS[automation.type] ?? automation.name;

export const createOwnerMarketingAutomationsPage = (page: Page) => {
  const goto = async (restaurantId: string) => {
    await page.goto(
      `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=marketing-automations`,
      { waitUntil: "domcontentloaded" }
    );
    await expect(sectionTitle()).toBeVisible({ timeout: 15_000 });
  };

  const sectionTitle = () =>
    page.getByRole("heading", { name: SECTION_TITLE, exact: true });

  /** A switch by its accessible name (never its label text: see CLAUDE.md → "Toggling a switch"). */
  const switchNamed = (name: string) =>
    page.getByRole("checkbox", { name, exact: true });

  const masterSwitch = () => switchNamed(SECTION_TITLE);

  /** An offer's row label; pass `ownerProgramLabel(automation)`. */
  const programName = (label: string) =>
    page.getByRole("heading", { name: label, exact: true });

  const programSwitch = (label: string) => switchNamed(label);

  return { goto, sectionTitle, masterSwitch, programSwitch, programName };
};

export type OwnerMarketingAutomationsPage = ReturnType<
  typeof createOwnerMarketingAutomationsPage
>;
