import { type Page, type Locator, expect } from "@playwright/test";

/**
 * Template Lima — cart and checkout.
 *
 * Locators are written against Lima's own MUI markup and visible copy, not
 * ported from pages/customer/*. Wind is Next + Tailwind with different
 * components, roles and labels; a shared locator set across two UI frameworks
 * is how a suite becomes brittle. The JOURNEY is what the two have in common,
 * and that is worth extracting only once both suites exist.
 */
export const createLimaCheckoutPage = (page: Page) => {
  // ── Cart ──────────────────────────────────────────────────────────────────

  const proceedToCheckoutButton = (): Locator =>
    page
      .getByTestId("proceed-to-checkout")
      .or(page.getByRole("button", { name: /proceed to checkout/i }))
      .first();

  const emptyCartMessage = (): Locator =>
    page.getByText(/cart is empty|no items/i).first();

  // The coupon box lives on the CART page (ShoppingCart.tsx), not on
  // checkout — checkout only carries the gift-card and rewards inputs.
  const couponInput = (): Locator =>
    page.getByPlaceholder(/enter code/i).first();

  /** The cart's "Estimated Total:" figure, for proving a coupon moved nothing. */
  const readCartTotal = async (): Promise<number | null> => {
    const label = page.getByRole("heading", { name: /^estimated total/i });
    if ((await label.count()) === 0) return null;
    const text = await label
      .first()
      .locator("xpath=..")
      .innerText()
      .catch(() => "");
    const match = /\$\s?([\d,]+\.\d{2})/.exec(text);
    return match?.[1] ? parseFloat(match[1].replace(/,/g, "")) : null;
  };

  /**
   * The cart's applied-code chip ("Coupon: <CODE>" + Remove). The cart has no
   * quote, so under it Lima says "Savings shown at checkout"; the code box
   * itself is gone while a code is applied.
   */
  const appliedCodeChip = (code: string): Locator =>
    page.getByText(`Coupon: ${code}`, { exact: true });

  const applyCouponButton = (): Locator =>
    page.getByRole("button", { name: /^apply$/i }).first();

  const applyCoupon = async (code: string): Promise<void> => {
    await couponInput().fill(code);
    await applyCouponButton().click();
  };

  const goToCheckout = async (): Promise<void> => {
    await proceedToCheckoutButton().click();
    await expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });
  };

  // ── Checkout ──────────────────────────────────────────────────────────────

  /**
   * Scoped to the "Customer Information" section: checkout ALSO renders an
   * "Already A Member? — Phone Number" rewards sign-in box above it, so an
   * unscoped getByLabel(/phone/) fills the sign-in instead of the order's
   * phone, the form never validates, and the payment step never unlocks.
   */
  const customerInfoSection = (): Locator =>
    page
      .getByRole("heading", { name: "Customer Information" })
      .locator("xpath=..");

  const field = (label: RegExp): Locator =>
    customerInfoSection().getByRole("textbox", { name: label }).first();

  const fillCustomerInfo = async (info: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
  }): Promise<void> => {
    await field(/first name/i).fill(info.firstName);
    await field(/last name/i).fill(info.lastName);
    await field(/email/i).fill(info.email);
    await field(/phone/i).fill(info.phone);
  };

  const serviceTypeButton = (type: "PICKUP" | "DELIVERY"): Locator =>
    page
      .getByTestId("service-type-button")
      .filter({ hasText: type === "PICKUP" ? /pickup/i : /delivery/i })
      .or(
        page.getByRole("heading", {
          name: type === "PICKUP" ? "Pickup" : "Delivery",
          exact: true,
        })
      )
      .first();

  /**
   * The order is a pickup: checkout renders the "Pickup Information" block
   * (store name + address) only when serviceTypeInfo.orderType is PICKUP. The
   * service slice defaults to PICKUP in a fresh context; the tiles above are
   * not buttons and route through a schedule dialog, so assert the state
   * rather than re-clicking it.
   */
  const assertPickupSelected = () =>
    expect(
      page.getByRole("heading", { name: "Pickup Information" })
    ).toBeVisible({ timeout: 20_000 });

  /** The "Delivery" card on checkout. Pressing it opens the service dialog. */
  const deliveryCard = (): Locator =>
    page
      .getByTestId("service-type-button")
      .first()
      .getByText("Delivery", { exact: true });

  /** "Order Information": the address, its price and the order time. */
  const serviceDialog = (): Locator =>
    page.getByRole("dialog").filter({
      has: page.getByRole("heading", { name: "Order Information" }),
    });

  /**
   * The order's address box. What is typed is not the order's address: a
   * suggestion has to be picked, and typing over it takes it off the order.
   */
  const deliveryAddressInput = (): Locator =>
    serviceDialog().getByPlaceholder("Enter your delivery address").last();

  /**
   * Checkout is two-step: once the form is valid, "Proceed to Payment"
   * initialises the order + PaymentIntent, and only then is the Stripe
   * Payment Element mounted (StripeCheckoutForm → PaymentSection).
   */
  const proceedToPaymentButton = (): Locator =>
    page.getByRole("button", { name: /^proceed to payment$/i });

  const proceedToPayment = async (): Promise<void> => {
    await proceedToPaymentButton().click();
    await expect(
      page.getByRole("heading", { name: "Payment Method" })
    ).toBeVisible({ timeout: 30_000 });
  };

  // Checkout's GiftCardSection: FormLabel "Gift Card Code" (or "Or enter a
  // code" once a member has linked cards), placeholder "Enter your gift card
  // number". Errors render as a caption + aria-invalid on the input — there
  // is no role=alert for a rejected gift card.
  const giftCardInput = (): Locator =>
    page
      .getByRole("textbox", { name: /^(gift card code|or enter a code)$/i })
      .or(page.getByPlaceholder(/enter your gift card number/i))
      .first();

  const giftCardAppliedBanner = (): Locator =>
    page.getByText(/^gift card applied/i);

  /**
   * The submit button. Lima labels it "Order Now" — the same words the embed
   * button uses, which is deliberate on their side and a locator hazard on
   * ours, so scope it to the payment form rather than the whole page.
   */
  const placeOrderButton = (): Locator =>
    page
      .getByTestId("place-order")
      .or(page.getByRole("button", { name: /^order now$/i }))
      .last();

  /**
   * Submit the payment form. Focus leaves the Stripe iframe FIRST: blurring a
   * completed card makes the Payment Element expand its Link "save my info"
   * panel, which pushes Order Now down the page. Clicking straight from the
   * last card field lands the mouse-up where the button USED to be and the
   * submit is silently lost (observed on QA: no /payment_methods call until a
   * second click). Focusing the button settles the layout before the click.
   */
  const placeOrder = async (): Promise<void> => {
    const button = placeOrderButton();
    await expect(button).toBeEnabled({ timeout: 20_000 });
    await button.focus();
    await button.click();
  };

  /**
   * Submit and land on the confirmation, re-pressing Order Now ONLY when the
   * previous press never reached Stripe. placeOrder's focus step does not
   * always win the race with the Link panel's expansion (observed on QA
   * 2026-10-20: one press, no Stripe call, 60 s on /checkout). A press that
   * was lost sent nothing, so pressing again cannot double-charge; once any
   * Stripe payment call has gone out we only wait.
   */
  const placeOrderAndConfirm = async (): Promise<void> => {
    let submitted = false;
    const onRequest = (r: { url: () => string; method: () => string }) => {
      if (
        r.method() === "POST" &&
        /api\.stripe\.com\/v1\/(payment_methods|payment_intents|confirmation_tokens)/.test(
          r.url()
        )
      )
        submitted = true;
    };
    page.on("request", onRequest);
    try {
      await expect(async () => {
        if (!submitted) await placeOrder();
        await expect(page).toHaveURL(/\/order-confirmation\//, {
          timeout: 15_000,
        });
      }).toPass({ timeout: 90_000 });
    } finally {
      page.off("request", onRequest);
    }
  };

  /**
   * Press Order Now until the press reaches Stripe, then return (no wait for
   * an outcome: the caller expects a bank check, a decline, a fee notice or a
   * cut connection). Lima's Link panel can swallow a press (see above); a lost
   * press sent nothing, so pressing again cannot pay twice.
   */
  const placeOrderReachingStripe = async (): Promise<void> => {
    let submitted = false;
    const onRequest = (r: { url: () => string; method: () => string }) => {
      if (
        r.method() === "POST" &&
        /api\.stripe\.com\/v1\/(payment_methods|payment_intents|confirmation_tokens)/.test(
          r.url()
        )
      )
        submitted = true;
    };
    page.on("request", onRequest);
    try {
      await expect(async () => {
        if (!submitted) await placeOrder();
        expect(submitted, "Order Now reached Stripe").toBe(true);
      }).toPass({ timeout: 60_000, intervals: [3_000, 5_000, 5_000] });
    } finally {
      page.off("request", onRequest);
    }
  };

  /** Total as rendered, for asserting a discount actually moved it. */
  const readTotal = async (): Promise<number | null> => {
    // OrderSummary's "Total" heading + amount. Wait for the server quote to
    // land (the row shows no amount while it is pending) — reading early
    // returns null and turns a "total unchanged" check vacuous.
    const row = page
      .getByRole("heading", { name: "Total", exact: true })
      .locator("xpath=..");
    await expect(row).toContainText(/\$\s?[\d,]+\.\d{2}/, { timeout: 20_000 });
    const text = await row.innerText();
    const match = /\$\s?([\d,]+\.\d{2})/.exec(text);
    return match?.[1] ? parseFloat(match[1].replace(/,/g, "")) : null;
  };

  // ── Order summary: promotions + upgrade build-up ──────────────────────────
  // Since lima 9b80bee (2026-10-19, "totals from the server quote breakdown")
  // every summary line is a `breakdown-<section>-<KIND>` box: the label sits
  // in a nested box and the amount (U+2212 minus, "−$4.50") in its sibling, so
  // a label's parent no longer holds the amount. The entered code still
  // renders as "Code <CODE>" with "Saving $x.xx" under it.

  /** A breakdown line box of the given kind (e.g. PROMOTION, SUBTOTAL). */
  const breakdownLine = (kind: string): Locator =>
    page.locator(`[data-testid^="breakdown-"][data-testid$="-${kind}"]`);

  /** The food promotion row, found by its title (the server's). */
  const promotionLine = (title: string): Locator =>
    breakdownLine("PROMOTION").filter({
      has: page.getByText(title, { exact: true }),
    });

  /** The entered code's row: "Code <CODE>" + the server's outcome line. */
  const codeRow = (code: string): Locator =>
    page.getByText(`Code ${code}`, { exact: true }).locator("xpath=../..");

  // UpgradeBuildup (shown when a deal carries upgrades): Items, Upgrades, the
  // itemised upgrade line, then Subtotal — the same testids on cart and
  // checkout.
  const summaryItemsRow = (): Locator => page.getByTestId("summary-items");
  const summaryUpgradesRow = (): Locator =>
    page.getByTestId("summary-upgrades");
  const summaryUpgradeDetails = (): Locator =>
    page.getByTestId("summary-upgrade-details");
  const summarySubtotalRow = (): Locator =>
    page.getByTestId("summary-subtotal");

  /**
   * The breakdown's SUBTOTAL line when there is no upgrade build-up, else the
   * build-up's summary-subtotal row (which the SUBTOTAL box then wraps, with
   * Items and Upgrades — hence the :not(:has()) so the first $ is the subtotal).
   */
  const subtotalRow = (): Locator =>
    page
      .getByTestId("summary-subtotal")
      .or(
        page.locator(
          '[data-testid^="breakdown-"][data-testid$="-SUBTOTAL"]:not(:has([data-testid="summary-subtotal"]))'
        )
      )
      .first();

  /**
   * The deal-savings line: the breakdown's info line "You saved $x.xx with
   * <deal>" (lima 9b80bee), or the pre-breakdown "You're saving | $x.xx" row.
   */
  const youAreSavingRow = (): Locator =>
    page
      .getByText(/^You saved \$[\d,]+\.\d{2} with /)
      .or(
        page.getByText("You're saving", { exact: true }).locator("xpath=../..")
      )
      .first();

  /** "You've earned a free <item> — Add it" (the quote's freeItemOffer). */
  const freeItemOfferButton = (): Locator =>
    page.getByRole("button", { name: /^You've earned a free / });

  /** The first $ amount inside a row. */
  const readMoney = async (row: Locator): Promise<number> => {
    await expect(row).toContainText(/\$\s?[\d,]+\.\d{2}/, { timeout: 15_000 });
    const match = /\$\s?([\d,]+\.\d{2})/.exec(await row.innerText());
    if (!match?.[1])
      throw new Error(`no $ amount in "${await row.innerText()}"`);
    return parseFloat(match[1].replace(/,/g, ""));
  };

  const errorAlert = (): Locator =>
    page.getByRole("alert").filter({ hasText: /.+/ }).first();

  const assertOnCheckout = () =>
    expect(page).toHaveURL(/\/checkout/, { timeout: 20_000 });

  const assertOrderConfirmed = () =>
    expect(page).toHaveURL(/\/order-confirmation\//, { timeout: 60_000 });

  return {
    proceedToCheckoutButton,
    emptyCartMessage,
    couponInput,
    readCartTotal,
    appliedCodeChip,
    applyCouponButton,
    applyCoupon,
    goToCheckout,
    fillCustomerInfo,
    serviceTypeButton,
    assertPickupSelected,
    deliveryCard,
    serviceDialog,
    deliveryAddressInput,
    proceedToPaymentButton,
    proceedToPayment,
    giftCardInput,
    giftCardAppliedBanner,
    placeOrderButton,
    placeOrder,
    placeOrderAndConfirm,
    placeOrderReachingStripe,
    readTotal,
    promotionLine,
    codeRow,
    summaryItemsRow,
    summaryUpgradesRow,
    summaryUpgradeDetails,
    summarySubtotalRow,
    subtotalRow,
    youAreSavingRow,
    freeItemOfferButton,
    readMoney,
    errorAlert,
    assertOnCheckout,
    assertOrderConfirmed,
  };
};

export type LimaCheckoutPage = ReturnType<typeof createLimaCheckoutPage>;
