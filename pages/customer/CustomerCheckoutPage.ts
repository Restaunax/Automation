import { type Page, expect } from "@playwright/test";
import { fillStripePaymentElement } from "../../utils/stripeHelper";
import { STRIPE_CARDS, STRIPE_DEFAULTS } from "../../utils/stripeCards";

// Single source of truth for the storefront host (defaults to the QA Template
// Wind storefront, wind.restaunax.com — NOT qa.restaunax.com, the marketing site).
import { TEMPLATE_WIND_URL } from "../../utils/testData";

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const createCustomerCheckoutPage = (page: Page) => {
  // Navigate to menu first to establish the domain, then seed cart via sessionStorage.
  //
  // Uses page.addInitScript rather than a post-load page.evaluate: CartContext
  // auto-saves its in-memory state (items/coupon/tip/...) back to
  // sessionStorage on every mount/state change. A post-load evaluate() races
  // that autosave — navigating to /menu first remounts CartContext, which
  // reads whatever coupon/etc. is CURRENTLY in sessionStorage (e.g. left over
  // from a coupon applied earlier in the same test) into React state, and its
  // autosave effect can re-persist that stale value to sessionStorage *after*
  // our evaluate() already overwrote it — so a second seedCart() call within
  // one test intermittently fails to actually clear a previously-applied
  // coupon/gift-card. addInitScript runs before any of the app's own scripts
  // on every subsequent navigation in this page, so CartContext's very first
  // read already sees the fresh payload — there's nothing stale to reload.
  const seedCartItems = async (
    restaurantId: string,
    items: Array<{
      menuItemId: string;
      name: string;
      price: number;
      quantity?: number;
    }>
  ) => {
    await page.addInitScript(
      ({ rid, seedItems }) => {
        const cartItems = seedItems.map((it, i) => ({
          cartId: `auto-test-${i + 1}`,
          menuItemId: it.menuItemId,
          name: it.name,
          price: it.price,
          quantity: it.quantity ?? 1,
          selectedModifiers: [],
          modifiersPrice: 0,
        }));
        const subtotal = cartItems.reduce(
          (sum, it) => sum + it.price * it.quantity,
          0
        );
        sessionStorage.setItem(
          "cart",
          JSON.stringify({
            items: cartItems,
            deals: [],
            subtotal,
            tax: 0,
            total: subtotal,
            deliveryFee: 0,
            tip: 0,
            coupon: null,
            restaurantId: rid,
          })
        );
      },
      { rid: restaurantId, seedItems: items }
    );
    await page.goto(`${TEMPLATE_WIND_URL}/menu?restaurantId=${restaurantId}`, {
      waitUntil: "domcontentloaded",
    });
    // Same ?restaurantId= QA override as /menu — without it a multi-location
    // deployment shows the location picker instead of the checkout form.
    await page.goto(
      `${TEMPLATE_WIND_URL}/checkout?restaurantId=${restaurantId}`,
      { waitUntil: "domcontentloaded" }
    );
    await firstNameInput().waitFor({ state: "visible", timeout: 15_000 });
  };

  const seedCart = (
    restaurantId: string,
    menuItemId: string,
    menuItemName: string,
    menuItemPrice: number
  ) =>
    seedCartItems(restaurantId, [
      { menuItemId, name: menuItemName, price: menuItemPrice },
    ]);

  // /checkout with nothing in sessionStorage renders the EmptyCartMessage
  // instead of the form — no addInitScript, a fresh context has no cart.
  const gotoCheckoutEmpty = async (restaurantId: string) => {
    await page.goto(
      `${TEMPLATE_WIND_URL}/checkout?restaurantId=${restaurantId}`,
      { waitUntil: "domcontentloaded" }
    );
  };

  const assertEmptyCart = () =>
    expect(
      page.getByRole("heading", { name: "Your Cart is Empty" })
    ).toBeVisible({ timeout: 15_000 });

  // name-attribute-first with placeholder fallback (TEST_PLAN → "Locator
  // strategy"): CustomerInfoForm's inputs carry stable name attributes in
  // source; placeholders ("John", "Doe") are display copy that changes
  // without warning. Both branches are the same node, so .or() stays strict.
  const firstNameInput = () =>
    page
      .locator('input[name="firstName"]')
      .or(page.getByPlaceholder("John"))
      .first();
  const lastNameInput = () =>
    page
      .locator('input[name="lastName"]')
      .or(page.getByPlaceholder("Doe"))
      .first();
  const emailInput = () =>
    page
      .locator('input[name="email"]')
      .or(page.getByPlaceholder("john@example.com"))
      .first();
  const phoneInput = () =>
    page
      .locator('input[name="phone"]')
      .or(page.getByPlaceholder("(555) 123-4567"))
      .first();

  const fillCustomerInfo = async (
    firstName: string,
    lastName: string,
    email: string,
    phone: string
  ) => {
    await firstNameInput().fill(firstName);
    await lastNameInput().fill(lastName);
    await emailInput().fill(email);
    await phoneInput().fill(phone);
  };

  // ServiceTypeSelector renders Pickup/Delivery as buttons, not radios (a
  // real deployment change since this was last verified — confirmed live:
  // getByRole("radio", {name:/pickup/i}) no longer matches anything).
  // Accessible name includes the prep-time/fee detail text, e.g. "Pickup
  // 15-20 minutes Free", so this matches by prefix rather than exact.
  const selectPickup = () =>
    page.getByRole("button", { name: /^Pickup/i }).click();

  const proceedToPaymentButton = () =>
    page.getByRole("button", { name: "Proceed to Payment" });

  const assertFormVisible = () =>
    expect(firstNameInput()).toBeVisible({ timeout: 10_000 });

  const clickProceedToPayment = () => proceedToPaymentButton().click();

  const assertPaymentSectionVisible = () =>
    expect(page.getByRole("button", { name: "Complete Order" })).toBeVisible({
      timeout: 15_000,
    });

  const fillStripeCard = async (
    cardNumber: string = STRIPE_CARDS.VISA_SUCCESS,
    expiry: string = STRIPE_DEFAULTS.EXPIRY_MM_YY,
    cvc = STRIPE_DEFAULTS.CVC
  ) => {
    await fillStripePaymentElement(page, cardNumber, expiry, cvc);
  };

  /**
   * Press Complete Order once the mouse is really on it. Coming from Stripe's
   * card form, click() scrolls the page and presses about 10 ms later; the
   * browser can still give that spot to Stripe's iframe, which was there
   * before the scroll, and the press is lost: no "Processing...", no request,
   * and the test waits on /checkout (QA 2026-12-26, TC-2490). The button
   * matches :hover only when the page itself gets the mouse. Lima has the same
   * race, see LimaCheckoutPage.placeOrderReachingStripe.
   */
  const completeOrder = async () => {
    const button = page.getByRole("button", { name: "Complete Order" });
    await expect(async () => {
      await button.hover({ timeout: 5_000 });
      expect(
        await button.evaluate((el) => el.matches(":hover")),
        "the mouse is on Complete Order"
      ).toBe(true);
    }).toPass({ timeout: 20_000 });
    await button.click();
  };

  // On a Stripe decline, PaymentSection renders a "Payment Error" card with
  // the decline message underneath — the checkout form stays visible so the
  // customer can retry with a different card.
  const assertPaymentError = () =>
    expect(page.getByRole("heading", { name: "Payment Error" })).toBeVisible({
      timeout: 20_000,
    });

  // ── Coupon (CouponSection inside OrderSummary; guest-accessible). Use it
  // BEFORE clickProceedToPayment: since template-wind
  // feat/saved-cards-checkout the summary beside an open payment has no code
  // box, Remove, Edit deal or free-item button ("To change your order, press
  // Back."). The input has no name/id/testid — placeholder only.
  //
  // Scoped to the box via its "Have a coupon code?" label: the checkout page
  // also renders a Gift Card box (RewardSection) with its own "Apply" button
  // right below the customer-info form, so an unscoped getByRole("button",
  // {name:"Apply"}) strict-mode-violates once both boxes are visible (both
  // render unconditionally on the same step). .last() picks the innermost
  // matching div (CouponSection's own root), not an outer page wrapper that
  // would also contain the gift-card box. The label only exists pre-apply,
  // which is exactly when these locators are needed.
  const couponBox = () =>
    page
      .locator("div")
      .filter({ has: page.getByText("Have a coupon code?", { exact: true }) })
      .last();
  const couponCodeInput = () => couponBox().getByPlaceholder("Enter code");
  const applyCouponButton = () =>
    couponBox().getByRole("button", { name: "Apply", exact: true });

  const applyCoupon = async (code: string) => {
    await couponCodeInput().waitFor({ state: "visible", timeout: 15_000 });
    await couponCodeInput().fill(code);
    await applyCouponButton().click();
  };

  // Success swaps the input for a green applied-code pill (the code) with
  // "Saving $X.XX" under it, and OrderSummary shows the server's promotion
  // line: `appliedPromotion.title` from /quote and "−$X.XX". Since wind #135
  // (2026-10-19) the summary renders the server breakdown, whose signed
  // amounts use U+2212 MINUS SIGN ("−$2.60"), not a hyphen — both accepted.
  // spec: PROMOTIONS.md "Clients as built (plan 3)" → Storefronts — the old
  // client-built "Coupon (CODE)" line is gone; promotion lines come from
  // /quote, and the code box shows a saving only for the code's own line.
  // So: the pill proves the code was taken, "Saving" proves the code is the
  // promotion the server applied, and the summary row with the same amount
  // ties the summary discount to that code (what "Coupon (CODE)" proved).
  const assertCouponApplied = async (code: string, promotionTitle: string) => {
    const saving = page.getByText(/^Saving \$\d+\.\d{2}$/);
    await expect(saving).toBeVisible({ timeout: 15_000 });
    const amount = /\$(\d+\.\d{2})/.exec(
      (await saving.textContent()) ?? ""
    )?.[1];
    expect(amount, "Saving line carries an amount").toBeTruthy();
    await expect(
      page.getByText(new RegExp(`^${escapeRegExp(code)}$`, "i"))
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page
        .locator("div")
        .filter({
          hasText: new RegExp(
            `^${escapeRegExp(promotionTitle)}[−-]\\$${escapeRegExp(amount!)}$`
          ),
        })
        .last()
    ).toBeVisible({ timeout: 10_000 });
  };

  // Invalid code → red error box; the input stays (no applied block). The
  // backend's rejection copy was humanized 2026-07-19 (RestauNax #506 wave):
  // a nonexistent code now says "We couldn't find that code. Double-check and
  // try again." and a FREE_DELIVERY code on pickup says "That coupon only
  // applies to delivery orders." — the old "Coupon Not Found" phrasing is
  // kept in the regex for resilience. Pass `pattern` to assert a SPECIFIC
  // rejection reason (e.g. the delivery-only message) instead of any.
  const assertCouponRejected = async (pattern?: RegExp) => {
    await expect(
      page
        .getByText(
          pattern ??
            /not valid|invalid|error|not found|couldn't find|only applies to delivery|expired/i
        )
        .first()
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Saving \$\d/)).toHaveCount(0);
  };

  // ── Gift card (RewardSection's "Gift Card" box; guest-accessible, renders
  // unconditionally right after the customer-info form regardless of the
  // restaurant's gift-card config — see couponBox() comment above for why
  // this needs scoping). The "Gift Card" h4 heading is present in both the
  // pre-apply (code input) and post-apply (applied summary) states, unlike
  // the coupon box's label, so this locator works for both apply and remove.
  //
  // Scoped by walking up from the heading two ancestor <div>s (heading's own
  // wrapper, then the box's root — matches RewardSection's exact JSX
  // nesting), not a div:has(heading) + .last() filter chain: that pattern
  // proved unreliable here too (same issue found on the gift-cards purchase
  // page's balance-check box — see CustomerGiftCardPage.ts).
  const giftCardBox = () =>
    page
      .getByRole("heading", { name: "Gift Card", exact: true })
      .locator("xpath=ancestor::div[2]");
  const giftCardCodeInput = () =>
    giftCardBox().getByPlaceholder("Enter your gift card number");
  const applyGiftCardButton = () =>
    giftCardBox().getByRole("button", { name: "Apply", exact: true });
  const removeGiftCardButton = () =>
    giftCardBox().getByRole("button", { name: "Remove", exact: true });

  const applyGiftCard = async (code: string) => {
    await giftCardCodeInput().waitFor({ state: "visible", timeout: 15_000 });
    await giftCardCodeInput().fill(code);
    await applyGiftCardButton().click();
  };

  const removeGiftCard = () => removeGiftCardButton().click();

  // Success swaps the box for a green "Gift card applied: -$X.XX" summary
  // (and, if the card's balance exceeds what was applied, a "Remaining
  // balance: $X.XX" line — see checkout/page.tsx's full-balance-application
  // behavior, appliedGiftCard always equals the card's full current balance).
  const assertGiftCardApplied = () =>
    expect(giftCardBox().getByText(/Gift card applied: -\$\d/)).toBeVisible({
      timeout: 15_000,
    });

  const assertGiftCardRemoved = () =>
    expect(giftCardBox().getByText(/Gift card applied: -\$\d/)).toHaveCount(0);

  // Invalid/inactive/depleted code → red error text inside the box; no
  // applied summary appears.
  const assertGiftCardRejected = async () => {
    await expect(giftCardBox().locator("p.text-red-500")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      giftCardBox().getByText(/Gift card applied: -\$\d/)
    ).toHaveCount(0);
  };

  // ── Tip (TipSection — "Add a Tip" box with 15/18/20/25% preset buttons and a
  // "Custom Amount" input; default 15%). Scoped from the heading exactly like
  // giftCardBox: heading → its flex wrapper → the box root.
  const tipBox = () =>
    page
      .getByRole("heading", { name: "Add a Tip" })
      .locator("xpath=ancestor::div[2]");
  // Accessible name is "18% $2.34" (percent + computed amount) — prefix match.
  const tipPresetButton = (percent: number) =>
    tipBox().getByRole("button", { name: new RegExp(`^${percent}%`) });
  const customTipInput = () => tipBox().getByPlaceholder("0.00");
  const totalTipValue = () =>
    tipBox().getByText("Total Tip:").locator("xpath=following-sibling::span");

  const selectTipPreset = (percent: number) => tipPresetButton(percent).click();
  // The input is cents-based: every typed digit shifts left (e.g. "500" →
  // $5.00), so pass raw digits, not a decimal string.
  const fillCustomTip = (digits: string) => customTipInput().fill(digits);
  const assertTipTotal = (amount: string) =>
    expect(totalTipValue()).toHaveText(`$${amount}`, { timeout: 10_000 });

  // ── Order summary total — the server-quoted amountToCharge (OrderSummary's
  // Total row; a pulsing skeleton while the quote is in flight). The amount
  // span's text-xl font-bold classes are its only stable hook — it's the only
  // such span on the page.
  const orderTotalAmount = () => page.locator("span.text-xl.font-bold").first();

  // ── Processing Fee line (OrderSummary; renders ONLY when the restaurant
  // passes the payment-processing fee to the customer, sitting after the Tax
  // row). Server-authoritative — driven by the restaurant's
  // passProcessingFeeToCustomer setting, so it appears/disappears purely from
  // that flag. Text-only hook (the row has no id/testid), same style as the
  // promotion-line assertion in assertCouponApplied above.
  //
  // Since template-wind c15fb89 (2026-08-28) the label reads
  // "Processing Fee (credit cards)": surcharging debit/prepaid is barred, the
  // server drops the fee at charge time for non-credit cards, and the summary
  // must disclose that BEFORE the card is entered. The visible check pins the
  // full disclosure; the absence check matches any "Processing Fee…" label so
  // a future re-wording can't turn it into a check that always passes (the
  // old exact "Processing Fee" match had silently become one).
  //
  // Since template-wind #135 (2026-10-19) the summary renders the server
  // breakdown, whose label is "Processing fee" (lower-case f) with the
  // "(credit cards)" suffix after an &nbsp;. Both matchers are
  // case-insensitive: the old case-sensitive absence check silently passed
  // against the new label, so it proved nothing.
  const processingFeeLabel = () => page.getByText(/^Processing fee\b/i);
  const assertProcessingFeeVisible = () =>
    expect(page.getByText(/^Processing fee\s*\(credit cards\)$/i)).toBeVisible({
      timeout: 20_000,
    });
  const assertNoProcessingFee = () =>
    expect(processingFeeLabel()).toHaveCount(0);

  // NaN while the quote skeleton is showing — poll with expect.poll.
  const readOrderTotal = async (): Promise<number> => {
    const text = (
      await orderTotalAmount()
        .innerText()
        .catch(() => "")
    ).trim();
    const amount = text.match(/\$([\d.]+)/)?.[1];
    return amount ? parseFloat(amount) : NaN;
  };

  // ── Cart line removal at checkout (OrderSummary rows only have a Remove
  // button — no quantity steppers). Not on the payment step, see Coupon.
  const removeFirstCartItem = () =>
    page.getByRole("button", { name: "Remove item" }).first().click();

  // ── Stripe minimum — a quoted total in (0, $0.50) disables the proceed
  // button (label swaps to "Minimum $0.50 Required") and shows an amber
  // explainer banner. No order is ever created in this state.
  const assertBelowStripeMinimum = async () => {
    // The quote's own refusal; the button then names no amount (PAY_BLOCKED_LABEL).
    await expect(
      page.getByText(/Card payments must be at least \$0\.50\./)
    ).toBeVisible({ timeout: 15_000 });
    // Said once: wind's own banner stays out of the way.
    await expect(page.getByText(/below the \$0\.50 minimum/i)).toHaveCount(0);
    const blockedButton = page.getByRole("button", {
      name: "Review your order",
    });
    await expect(blockedButton).toBeVisible({ timeout: 10_000 });
    await expect(blockedButton).toBeDisabled();
  };

  // ── Delivery (ServiceTypeSelector — buttons, not radios; Delivery hidden on
  // pickup-only/ship-only restaurants).
  const deliveryButton = () => page.getByRole("button", { name: /delivery/i });
  const deliveryAddressInput = () =>
    page.getByPlaceholder(/Enter your (delivery|shipping) address/i);

  const isDeliveryAvailable = async () => (await deliveryButton().count()) > 0;

  const selectDelivery = () => deliveryButton().first().click();

  // The address field is template-wind's own autocomplete
  // (GooglePlacesAutocomplete.tsx): typing calls the backend geo proxy
  // (GET /api/public/geo/autocomplete) and each prediction renders as a
  // <button> showing its street ("350 5th Ave") over its area. There is no
  // Google SDK on the page any more, so the old `.pac-item` locator matched
  // nothing and every delivery test skipped as "no suggestion".
  //
  // Typing does not put an address on the order: pick firstAddressSuggestion
  // afterwards. Text typed over a picked address takes it off the order and
  // blocks Pay (template-wind feat/saved-cards-checkout, TC-2511).
  let lastAddressQuery = "";
  const fillDeliveryAddress = async (query: string) => {
    lastAddressQuery = query;
    await deliveryAddressInput().waitFor({ state: "visible", timeout: 10_000 });
    await deliveryAddressInput().click();
    await deliveryAddressInput().pressSequentially(query, { delay: 100 });
  };

  /** The first prediction for the street last typed into the address field. */
  const firstAddressSuggestion = () => {
    const street = lastAddressQuery.split(",")[0]!.trim();
    return page
      .getByRole("button")
      .filter({ hasText: street })
      .filter({ hasNot: page.getByRole("textbox") })
      .first();
  };

  // Either outcome proves the address → /api/delivery/quote round-trip fired:
  // the green "Delivery Available" fee box or the red "Not Available" box.
  const assertDeliveryQuoteResolved = () =>
    expect(
      page
        .getByText(/Delivery Available/i)
        .or(page.getByText(/Delivery Not Available/i))
        .first()
    ).toBeVisible({ timeout: 20_000 });

  /**
   * Seed a COMPLETE deal (+ optional plain items) into the cart and land on
   * /checkout — the cart shape template-wind persists (src/types/cart.ts:
   * CartItem.dealItemId links a line to its slot; CartDeal.selectedItems). Used
   * when the builder can't add the deal (it isn't available now). Callers
   * prove the seed was understood: N× "Part of deal" and no "Complete Deals
   * to Continue".
   */
  const seedCartWithDeal = async (
    restaurantId: string,
    deal: {
      id: string;
      name: string;
      dealPrice: number;
      originalPrice: number;
      slots: {
        dealItemId: string;
        menuItemId: string;
        name: string;
        price: number;
      }[];
    },
    extras: { menuItemId: string; name: string; price: number }[] = []
  ) => {
    await page.addInitScript(
      ({ rid, d, plain }) => {
        const items = [
          ...d.slots.map((s, i) => ({
            cartId: `auto-deal-${i + 1}`,
            menuItemId: s.menuItemId,
            name: s.name,
            price: s.price,
            quantity: 1,
            selectedModifiers: [],
            modifiersPrice: 0,
            dealItemId: s.dealItemId,
          })),
          ...plain.map((p, i) => ({
            cartId: `auto-extra-${i + 1}`,
            menuItemId: p.menuItemId,
            name: p.name,
            price: p.price,
            quantity: 1,
            selectedModifiers: [],
            modifiersPrice: 0,
          })),
        ];
        const subtotal = d.dealPrice + plain.reduce((s, p) => s + p.price, 0);
        sessionStorage.setItem(
          "cart",
          JSON.stringify({
            items,
            deals: [
              {
                cartId: "auto-deal",
                dealId: d.id,
                name: d.name,
                dealPrice: d.dealPrice,
                originalPrice: d.originalPrice,
                quantity: 1,
                selectedItems: d.slots.map((s) => ({
                  dealItemId: s.dealItemId,
                  menuItemId: s.menuItemId,
                  menuItemName: s.name,
                  menuItemPrice: s.price,
                  quantity: 1,
                })),
              },
            ],
            subtotal,
            tax: 0,
            total: subtotal,
            deliveryFee: 0,
            tip: 0,
            coupon: null,
            restaurantId: rid,
          })
        );
      },
      { rid: restaurantId, d: deal, plain: extras }
    );
    await page.goto(`${TEMPLATE_WIND_URL}/menu?restaurantId=${restaurantId}`, {
      waitUntil: "domcontentloaded",
    });
    await page.goto(
      `${TEMPLATE_WIND_URL}/checkout?restaurantId=${restaurantId}`,
      {
        waitUntil: "domcontentloaded",
      }
    );
    await firstNameInput().waitFor({ state: "visible", timeout: 15_000 });
  };

  // ── Order time (ASAP vs scheduled; option values are the exact ISO instants) ─
  const asapOption = () =>
    page.locator('input[name="orderTimeType"][value="asap"]');
  const scheduledOption = () =>
    page.locator('input[name="orderTimeType"][value="scheduled"]');
  const scheduleDateSelect = () =>
    page.locator("select").filter({
      has: page.locator("option", { hasText: "Choose a date..." }),
    });
  const scheduleTimeSelect = () =>
    page.locator("select").filter({
      has: page.locator("option", {
        hasText: /^(Choose a time|Select date first)\.\.\.$/,
      }),
    });
  const optionValues = (select: ReturnType<typeof page.locator>) =>
    select
      .locator("option")
      .evaluateAll((os) =>
        os.map((o) => (o as HTMLOptionElement).value).filter(Boolean)
      );

  /** Pick the first offered slot (over the first `maxDates` dates) that `accept`s; returns its instant or null. */
  const chooseScheduledSlot = async (
    accept: (instantIso: string) => boolean,
    maxDates = 3
  ): Promise<string | null> => {
    if (!(await scheduledOption().isChecked())) await scheduledOption().check();
    // The date and time lists fill in after the page computes the slots;
    // reading them on the first frame can see only the placeholder. Wait for
    // a real option (bounded) — a store with no slot at all stays empty.
    const firstReal = (select: ReturnType<typeof page.locator>) =>
      select
        .locator('option:not([value=""])')
        .first()
        .waitFor({ state: "attached", timeout: 15_000 })
        .catch(() => {});
    await firstReal(scheduleDateSelect());
    const dates = (await optionValues(scheduleDateSelect())).slice(0, maxDates);
    for (const date of dates) {
      await scheduleDateSelect().selectOption(date);
      await expect(scheduleTimeSelect()).toBeEnabled();
      await firstReal(scheduleTimeSelect());
      const hit = (await optionValues(scheduleTimeSelect())).find(accept);
      if (hit) {
        await scheduleTimeSelect().selectOption(hit);
        return hit;
      }
    }
    return null;
  };

  /** Checkout's DEAL_NOT_AVAILABLE_AT_TIME panel (Plan 4). */
  const dealTimeError = () => page.getByTestId("deal-time-error");
  const removeDealButton = () =>
    dealTimeError().getByRole("button", { name: "Remove deal" });
  const changeTimeButton = () =>
    dealTimeError().getByRole("button", { name: "Change time" });
  /** The page's own POST /quote. */
  const isQuote = (r: { url(): string; request(): { method(): string } }) =>
    /\/api\/order\/[^/]+\/quote$/.test(r.url()) &&
    r.request().method() === "POST";

  // ── Promotions in the OrderSummary (spec: PROMOTIONS.md "Clients as built
  // (plan 3)" → Storefronts). All server money: from the page's /quote.
  /** "You've earned a free <item> — Add it" (quote.freeItemOffer). */
  const freeItemOfferButton = () =>
    page.getByRole("button", { name: /^You've earned a free / });
  /** The summary row for a promotion (its title + "−$X.XX"; U+2212 since the
   *  breakdown summary, wind #135 — a hyphen is accepted too). */
  const promotionLine = (title: string) =>
    page
      .locator("div")
      .filter({
        hasText: new RegExp(`^${escapeRegExp(title)}[−-]\\$\\d+\\.\\d{2}$`),
      })
      .last();
  /** Deal upgrades build-up: Items / Upgrades / itemised detail (summary-* testids). */
  const summaryItemsRow = () => page.getByTestId("summary-items");
  const summaryUpgradesRow = () => page.getByTestId("summary-upgrades");
  const summaryUpgradeDetails = () =>
    page.getByTestId("summary-upgrade-details");
  const subtotalRow = () =>
    page.getByText("Subtotal", { exact: true }).locator("..");
  /** The first "$X.XX" in a row, as a number (NaN when absent). */
  const readMoney = async (row: ReturnType<typeof page.locator>) => {
    const m = /\$(\d+(?:,\d{3})*\.\d{2})/.exec((await row.textContent()) ?? "");
    return m ? parseFloat(m[1]!.replace(/,/g, "")) : NaN;
  };
  /** The CODE-only-deal refusal sentence (backend api.json codeRequired). */
  const dealNeedsCodeMessage = () => page.getByText(/This deal needs its code/);
  /** Pay blocked by a quote ERROR issue. */
  const reviewYourOrderButton = () =>
    page.getByRole("button", { name: "Review your order", exact: true });

  return {
    freeItemOfferButton,
    promotionLine,
    summaryItemsRow,
    summaryUpgradesRow,
    summaryUpgradeDetails,
    subtotalRow,
    readMoney,
    dealNeedsCodeMessage,
    reviewYourOrderButton,
    seedCart,
    seedCartItems,
    seedCartWithDeal,
    asapOption,
    scheduledOption,
    scheduleDateSelect,
    scheduleTimeSelect,
    chooseScheduledSlot,
    dealTimeError,
    removeDealButton,
    changeTimeButton,
    isQuote,
    gotoCheckoutEmpty,
    assertEmptyCart,
    selectTipPreset,
    fillCustomTip,
    assertTipTotal,
    readOrderTotal,
    assertProcessingFeeVisible,
    assertNoProcessingFee,
    removeFirstCartItem,
    assertBelowStripeMinimum,
    fillCustomerInfo,
    selectPickup,
    proceedToPaymentButton,
    assertFormVisible,
    clickProceedToPayment,
    assertPaymentSectionVisible,
    fillStripeCard,
    completeOrder,
    assertPaymentError,
    couponCodeInput,
    applyCoupon,
    assertCouponApplied,
    assertCouponRejected,
    giftCardCodeInput,
    applyGiftCardButton,
    removeGiftCardButton,
    applyGiftCard,
    removeGiftCard,
    assertGiftCardApplied,
    assertGiftCardRemoved,
    assertGiftCardRejected,
    deliveryButton,
    deliveryAddressInput,
    isDeliveryAvailable,
    selectDelivery,
    fillDeliveryAddress,
    firstAddressSuggestion,
    assertDeliveryQuoteResolved,
  };
};
