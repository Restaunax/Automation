import {
  type FrameLocator,
  type Locator,
  type Page,
  expect,
} from "@playwright/test";
import { STRIPE_CARDS, STRIPE_DEFAULTS } from "./stripeCards";

/**
 * Open the "new card" fields. For a guest they are already open. A signed-in
 * customer with the saved-card switch on gets a radio list instead (saved
 * cards, then "Card"), and the fields show only once "Card" is picked.
 */
async function openNewCard(frame: FrameLocator): Promise<void> {
  const number = frame.locator('[placeholder="1234 1234 1234 1234"]');
  const option = frame.getByText("Card", { exact: true }).first();
  await expect(async () => {
    if (await number.isVisible()) return;
    if (await option.isVisible()) await option.click({ timeout: 2_000 });
    await expect(number).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 40_000 });
}

/**
 * Fills the Stripe PaymentElement card fields inside its iframe.
 *
 * Stripe renders card inputs in a sandboxed iframe whose src contains
 * "stripe.com". All callers should use this helper rather than hardcoding
 * iframe selectors so a Stripe SDK update only needs fixing here.
 */
export async function fillStripePaymentElement(
  page: Page,
  cardNumber: string = STRIPE_CARDS.VISA_SUCCESS,
  expiry: string = STRIPE_DEFAULTS.EXPIRY_MM_YY,
  cvc = STRIPE_DEFAULTS.CVC,
  zip = STRIPE_DEFAULTS.ZIP
): Promise<void> {
  const frame = page.frameLocator('iframe[src*="stripe.com"]').first();
  await openNewCard(frame);
  await frame.locator('[placeholder="1234 1234 1234 1234"]').fill(cardNumber);
  await frame.locator('[placeholder="MM / YY"]').fill(expiry);
  await frame.locator('[placeholder="CVC"]').fill(cvc);
  // The Payment Element defaults its billing country from the visitor's IP,
  // and GitHub runners sometimes geolocate outside the US (seen: Canada,
  // whose postal field rejects a US ZIP and has a different placeholder).
  // Pin the country to US so the ZIP below is always valid.
  const countrySelect = frame.locator('select[name="country"]');
  if (await countrySelect.count()) {
    await countrySelect.selectOption("US");
  }
  // Some Payment Element configurations also collect a billing ZIP (e.g. the
  // gift-card purchase page, unlike checkout, doesn't pass billing details
  // separately) — fill it only if present so this stays a no-op elsewhere.
  // Locate it by name: the placeholder is a per-country example format.
  const zipField = frame.locator('input[name="postalCode"]');
  if (await zipField.count()) {
    await zipField.fill(zip);
  }
}

/**
 * The saved cards inside Stripe's payment form (a signed-in customer, HQ's
 * website switch on). Both websites mount the same Payment Element, so this is
 * shared. The markup is Stripe's: the steps were tried against the real form
 * on 2026-12-25, and a Stripe change only needs fixing here.
 */
export function savedCardForm(page: Page) {
  const frame = page
    .frameLocator('iframe[title="Secure payment input frame"]')
    .first();
  const number = frame.locator('input[name="number"]');
  const cardOption = frame.getByText("Card", { exact: true }).first();
  /** The row of the saved card ending in `last4`. */
  const row = (last4: string): Locator =>
    frame.getByText(new RegExp(last4)).first();
  /** "Save my payment information" — only with a customer session. */
  const saveBox = () => frame.locator('input[name="savePayment"]');

  /**
   * Stripe Link in the form: its "checkout with Link" line and its own sign-up
   * (email, phone number). Read it once a card number is typed: Stripe opens
   * the sign-up then.
   */
  const link = (): Locator =>
    frame
      .getByText(/checkout with Link/i)
      .or(
        frame.locator(
          'input[name="linkMobilePhone"], input[name="search-linkEmail"]'
        )
      )
      .filter({ visible: true });

  /** The form is on screen and every saved card it holds is listed. */
  const ready = async (): Promise<void> => {
    await expect
      .poll(
        async () =>
          (await number.isVisible()) || (await cardOption.isVisible()),
        { timeout: 40_000, message: "Stripe's payment form is on screen" }
      )
      .toBe(true);
    const more = frame.getByRole("button", { name: /see more|show more/i });
    if (await more.first().isVisible()) await more.first().click();
  };

  /** Last four digits of the cards listed, in order. Call `ready` first. */
  const listed = async (): Promise<string[]> =>
    [
      ...(await frame.locator("body").innerText()).matchAll(/•••• (\d{4})/g),
    ].map((m) => m[1]!);

  const pick = async (last4: string): Promise<void> => {
    await ready();
    await expect(row(last4), `saved card ${last4}`).toBeVisible({
      timeout: 20_000,
    });
    await row(last4).click();
  };

  /** Tick "save this card" under a new card. Fill the card first. */
  const tickSave = async (): Promise<void> => {
    // Stripe draws its own box over the real input, hence force. A forced click
    // does not wait for the form to stop moving after the card fields open, so
    // it can miss. `check` does nothing once the box is ticked.
    await expect(async () => {
      await saveBox().check({ force: true, timeout: 3_000 });
      await expect(saveBox()).toBeChecked({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
  };

  /**
   * Remove a saved card the way the customer does: its "More actions" menu,
   * Remove, then the confirmation Stripe opens (in a frame of its own).
   */
  const remove = async (last4: string): Promise<void> => {
    await ready();
    await expect(row(last4)).toBeVisible({ timeout: 20_000 });
    expect(await listed(), `saved card ${last4} is listed`).toContain(last4);

    /** False, with nothing removed, when the card is gone already. */
    const openMenuAndRemove = async (): Promise<boolean> => {
      const index = (await listed()).indexOf(last4);
      if (index < 0) return false; // nth(-1) would be another card
      await frame
        .getByRole("button", { name: "More actions" })
        .nth(index)
        .click({ timeout: 5_000 });
      // Gone meanwhile (a slow removal): this menu is the next card's.
      if (!(await listed()).includes(last4)) return false;
      await frame
        .locator("button")
        .filter({ hasText: /^Remove$/ })
        .or(frame.locator('button[aria-label^="Remove"]'))
        .nth(index)
        .click({ force: true, timeout: 5_000 });
      return true;
    };
    /**
     * The menu and its Remove are clicked while the list may still be moving,
     * so a click can choose a card instead. Stripe then folds the list to the
     * chosen card with "See more", and the others only look gone. Unfold it
     * first (QA 2026-12-26, TC-L97). Folded means no card has a menu: the
     * words "See more" stay in the page, under the cards, in an open list too.
     */
    const unfold = async (): Promise<void> => {
      const menus = frame.getByRole("button", { name: "More actions" });
      const more = frame.getByText("See more", { exact: true });
      if ((await menus.count()) > 0 || !(await more.isVisible())) return;
      // Stripe's own box lies over the words, hence force.
      await more.click({ force: true, timeout: 3_000 });
      await expect(menus.first()).toBeVisible({ timeout: 3_000 });
    };
    let opened = false;
    let confirmed = false;
    /** Confirm wherever Stripe shows it, if anything asks. */
    const confirm = async (): Promise<void> => {
      for (const f of page.frames()) {
        const button = f
          .locator("button:visible")
          .filter({ hasText: /^(remove|confirm|yes)/i });
        if ((await button.count().catch(() => 0)) > 0) {
          // Before the click: one that throws may still have taken effect.
          confirmed = true;
          await button.last().click({ timeout: 2_000 });
          return;
        }
      }
    };

    // The menu is still opening when "Remove" is pressed, so that forced click
    // can miss and close it. Only then, with nothing ever to confirm, is the
    // menu opened again: once confirmed, the list may shrink at any moment and
    // the same position would be another card.
    await expect(async () => {
      await unfold();
      if (!(await listed()).includes(last4)) return;
      // The confirmation may have come up late, over the menu: that first.
      if (opened) await confirm();
      if (!confirmed) {
        opened = true;
        if (await openMenuAndRemove()) await confirm();
      }
      await unfold();
      await expect(row(last4)).toHaveCount(0, { timeout: 4_000 });
    }).toPass({ timeout: 40_000 });
  };

  return { ready, listed, row, pick, saveBox, link, tickSave, remove };
}
