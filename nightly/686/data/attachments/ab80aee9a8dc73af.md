# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer/02-checkout.spec.ts >> Customer — Checkout gift card >> TC-178: a gift card that partially covers the order still requires Stripe payment for the remainder
- Location: tests/customer/02-checkout.spec.ts:820:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'Gift Card', exact: true }).locator('xpath=ancestor::div[2]').getByText(/Gift card applied: -\$\d/)
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 15000ms
  - waiting for getByRole('heading', { name: 'Gift Card', exact: true }).locator('xpath=ancestor::div[2]').getByText(/Gift card applied: -\$\d/)

```

```yaml
- main:
  - button "Back"
  - heading "Checkout" [level=1]
  - paragraph: Boithok Khana Kitchen -
  - heading "Customer Information" [level=3]
  - text: First Name *
  - textbox "John": Jane
  - text: Last Name *
  - textbox "Doe": Tester
  - text: Email Address *
  - textbox "john@example.com": autouser_windpay_365b7791@demomailtrap.co
  - text: Phone Number *
  - textbox "(555) 123-4567": (555) 227-4481
  - paragraph: "* Required fields"
  - checkbox "Enroll into promotional emails from Boithok Khana Kitchen -" [checked]
  - text: Enroll into promotional emails from Boithok Khana Kitchen -
  - checkbox "Get promotional texts from Boithok Khana Kitchen -" [checked]
  - text: Get promotional texts from Boithok Khana Kitchen -
  - paragraph:
    - text: By signing up, you agree to receive email marketing communications from Boithok Khana Kitchen - and our technology partner
    - link "RestauNax":
      - /url: https://www.restaunax.com
    - text: and consent to our
    - link "Terms and policies":
      - /url: /terms
    - text: . You may receive email or SMS notifications from us for order updates and account access and can opt out any time.
  - heading "Join Our Rewards Program!" [level=3]
  - paragraph: Earn +12 points from this order
  - paragraph: Points never expire - Exclusive member benefits
  - button "Sign In to Existing Account"
  - button "Join Rewards Program (Free)"
  - button "Continue without rewards"
  - heading "Gift Card" [level=4]
  - paragraph: Gift card ****************XJWL added
  - button "Remove"
  - heading "Service Type" [level=3]
  - paragraph: Delivery Coverage
  - paragraph: Enter your address and we'll check whether we can deliver to you.
  - button "Pickup About 20 minutes Free":
    - heading "Pickup" [level=4]
    - paragraph: About 20 minutes
    - text: Free
  - button "Delivery $0.00":
    - heading "Delivery" [level=4]
    - text: $0.00
  - heading "Pickup Location" [level=4]
  - paragraph:
    - strong: Boithok Khana Kitchen -
  - paragraph: 1102 Liberty Avenue, Brooklyn, New York 11208
  - paragraph: Order now and it will be ready for pickup around 3:11 PM ET, about 20 minutes after you order.
  - heading "When do you want your order?" [level=3]
  - paragraph: Choose to receive your order as soon as possible or schedule for a specific time.
  - radio "As soon as possible Selected Your order will be prepared immediately" [checked]
  - text: As soon as possible Selected
  - paragraph: Your order will be prepared immediately
  - radio "Schedule for later Choose a specific date and time"
  - text: Schedule for later
  - paragraph: Choose a specific date and time
  - heading "Add a Tip" [level=3]
  - text: (Optional)
  - paragraph: Support our team with a tip. 100% goes to the staff.
  - button "15% $1.95"
  - button "18% $2.34"
  - button "20% $2.60"
  - button "25% $3.25"
  - text: Custom Amount
  - textbox "0.00"
  - text: "Total Tip: $1.95"
  - heading "Special Instructions" [level=3]
  - text: (Optional)
  - textbox "Any special requests or instructions for your order..."
  - paragraph: Let us know about allergies, preferences, or special requests
  - text: 0/500
  - alert:
    - paragraph: One of the items in your cart is no longer available.
    - paragraph: Remove it from your order summary, or change your order, to continue.
  - heading "Ready to Order?" [level=3]
  - paragraph: Review your order and proceed to payment
  - button "Couldn't price order" [disabled]
  - heading "Order Summary" [level=3]
  - heading "1x Automation Burger" [level=4]
  - text: $12.99
  - button "Remove item"
  - text: Have a coupon code?
  - textbox "Enter code"
  - button "Apply" [disabled]
  - text: Subtotal $12.99 Tax — Tip $1.95 Total —
- contentinfo:
  - text: Powered by
  - link "RestauNax RestauNax":
    - /url: https://www.restaunax.com
    - img "RestauNax"
    - text: RestauNax
  - text: "|"
  - link "Terms":
    - /url: https://www.restaunax.com/website-terms
  - text: "|"
  - link "Privacy":
    - /url: https://www.restaunax.com/privacy-policy
- alert
```

# Test source

```ts
  194 |       .filter({ has: page.getByText("Have a coupon code?", { exact: true }) })
  195 |       .last();
  196 |   const couponCodeInput = () => couponBox().getByPlaceholder("Enter code");
  197 |   const applyCouponButton = () =>
  198 |     couponBox().getByRole("button", { name: "Apply", exact: true });
  199 | 
  200 |   const applyCoupon = async (code: string) => {
  201 |     await couponCodeInput().waitFor({ state: "visible", timeout: 15_000 });
  202 |     await couponCodeInput().fill(code);
  203 |     await applyCouponButton().click();
  204 |   };
  205 | 
  206 |   // Success swaps the input for a green applied-code pill (the code) with
  207 |   // "Saving $X.XX" under it, and OrderSummary shows the server's promotion
  208 |   // line: `appliedPromotion.title` from /quote and "−$X.XX". Since wind #135
  209 |   // (2026-10-19) the summary renders the server breakdown, whose signed
  210 |   // amounts use U+2212 MINUS SIGN ("−$2.60"), not a hyphen — both accepted.
  211 |   // spec: PROMOTIONS.md "Clients as built (plan 3)" → Storefronts — the old
  212 |   // client-built "Coupon (CODE)" line is gone; promotion lines come from
  213 |   // /quote, and the code box shows a saving only for the code's own line.
  214 |   // So: the pill proves the code was taken, "Saving" proves the code is the
  215 |   // promotion the server applied, and the summary row with the same amount
  216 |   // ties the summary discount to that code (what "Coupon (CODE)" proved).
  217 |   const assertCouponApplied = async (code: string, promotionTitle: string) => {
  218 |     const saving = page.getByText(/^Saving \$\d+\.\d{2}$/);
  219 |     await expect(saving).toBeVisible({ timeout: 15_000 });
  220 |     const amount = /\$(\d+\.\d{2})/.exec(
  221 |       (await saving.textContent()) ?? ""
  222 |     )?.[1];
  223 |     expect(amount, "Saving line carries an amount").toBeTruthy();
  224 |     await expect(
  225 |       page.getByText(new RegExp(`^${escapeRegExp(code)}$`, "i"))
  226 |     ).toBeVisible({ timeout: 10_000 });
  227 |     await expect(
  228 |       page
  229 |         .locator("div")
  230 |         .filter({
  231 |           hasText: new RegExp(
  232 |             `^${escapeRegExp(promotionTitle)}[−-]\\$${escapeRegExp(amount!)}$`
  233 |           ),
  234 |         })
  235 |         .last()
  236 |     ).toBeVisible({ timeout: 10_000 });
  237 |   };
  238 | 
  239 |   // Invalid code → red error box; the input stays (no applied block). The
  240 |   // backend's rejection copy was humanized 2026-07-19 (RestauNax #506 wave):
  241 |   // a nonexistent code now says "We couldn't find that code. Double-check and
  242 |   // try again." and a FREE_DELIVERY code on pickup says "That coupon only
  243 |   // applies to delivery orders." — the old "Coupon Not Found" phrasing is
  244 |   // kept in the regex for resilience. Pass `pattern` to assert a SPECIFIC
  245 |   // rejection reason (e.g. the delivery-only message) instead of any.
  246 |   const assertCouponRejected = async (pattern?: RegExp) => {
  247 |     await expect(
  248 |       page
  249 |         .getByText(
  250 |           pattern ??
  251 |             /not valid|invalid|error|not found|couldn't find|only applies to delivery|expired/i
  252 |         )
  253 |         .first()
  254 |     ).toBeVisible({ timeout: 15_000 });
  255 |     await expect(page.getByText(/Saving \$\d/)).toHaveCount(0);
  256 |   };
  257 | 
  258 |   // ── Gift card (RewardSection's "Gift Card" box; guest-accessible, renders
  259 |   // unconditionally right after the customer-info form regardless of the
  260 |   // restaurant's gift-card config — see couponBox() comment above for why
  261 |   // this needs scoping). The "Gift Card" h4 heading is present in both the
  262 |   // pre-apply (code input) and post-apply (applied summary) states, unlike
  263 |   // the coupon box's label, so this locator works for both apply and remove.
  264 |   //
  265 |   // Scoped by walking up from the heading two ancestor <div>s (heading's own
  266 |   // wrapper, then the box's root — matches RewardSection's exact JSX
  267 |   // nesting), not a div:has(heading) + .last() filter chain: that pattern
  268 |   // proved unreliable here too (same issue found on the gift-cards purchase
  269 |   // page's balance-check box — see CustomerGiftCardPage.ts).
  270 |   const giftCardBox = () =>
  271 |     page
  272 |       .getByRole("heading", { name: "Gift Card", exact: true })
  273 |       .locator("xpath=ancestor::div[2]");
  274 |   const giftCardCodeInput = () =>
  275 |     giftCardBox().getByPlaceholder("Enter your gift card number");
  276 |   const applyGiftCardButton = () =>
  277 |     giftCardBox().getByRole("button", { name: "Apply", exact: true });
  278 |   const removeGiftCardButton = () =>
  279 |     giftCardBox().getByRole("button", { name: "Remove", exact: true });
  280 | 
  281 |   const applyGiftCard = async (code: string) => {
  282 |     await giftCardCodeInput().waitFor({ state: "visible", timeout: 15_000 });
  283 |     await giftCardCodeInput().fill(code);
  284 |     await applyGiftCardButton().click();
  285 |   };
  286 | 
  287 |   const removeGiftCard = () => removeGiftCardButton().click();
  288 | 
  289 |   // Success swaps the box for a green "Gift card applied: -$X.XX" summary
  290 |   // (and, if the card's balance exceeds what was applied, a "Remaining
  291 |   // balance: $X.XX" line — see checkout/page.tsx's full-balance-application
  292 |   // behavior, appliedGiftCard always equals the card's full current balance).
  293 |   const assertGiftCardApplied = () =>
> 294 |     expect(giftCardBox().getByText(/Gift card applied: -\$\d/)).toBeVisible({
      |                                                                 ^ Error: expect(locator).toBeVisible() failed
  295 |       timeout: 15_000,
  296 |     });
  297 | 
  298 |   const assertGiftCardRemoved = () =>
  299 |     expect(giftCardBox().getByText(/Gift card applied: -\$\d/)).toHaveCount(0);
  300 | 
  301 |   // Invalid/inactive/depleted code → red error text inside the box; no
  302 |   // applied summary appears.
  303 |   const assertGiftCardRejected = async () => {
  304 |     await expect(giftCardBox().locator("p.text-red-500")).toBeVisible({
  305 |       timeout: 15_000,
  306 |     });
  307 |     await expect(
  308 |       giftCardBox().getByText(/Gift card applied: -\$\d/)
  309 |     ).toHaveCount(0);
  310 |   };
  311 | 
  312 |   // ── Tip (TipSection — "Add a Tip" box with 15/18/20/25% preset buttons and a
  313 |   // "Custom Amount" input; default 15%). Scoped from the heading exactly like
  314 |   // giftCardBox: heading → its flex wrapper → the box root.
  315 |   const tipBox = () =>
  316 |     page
  317 |       .getByRole("heading", { name: "Add a Tip" })
  318 |       .locator("xpath=ancestor::div[2]");
  319 |   // Accessible name is "18% $2.34" (percent + computed amount) — prefix match.
  320 |   const tipPresetButton = (percent: number) =>
  321 |     tipBox().getByRole("button", { name: new RegExp(`^${percent}%`) });
  322 |   const customTipInput = () => tipBox().getByPlaceholder("0.00");
  323 |   const totalTipValue = () =>
  324 |     tipBox().getByText("Total Tip:").locator("xpath=following-sibling::span");
  325 | 
  326 |   const selectTipPreset = (percent: number) => tipPresetButton(percent).click();
  327 |   // The input is cents-based: every typed digit shifts left (e.g. "500" →
  328 |   // $5.00), so pass raw digits, not a decimal string.
  329 |   const fillCustomTip = (digits: string) => customTipInput().fill(digits);
  330 |   const assertTipTotal = (amount: string) =>
  331 |     expect(totalTipValue()).toHaveText(`$${amount}`, { timeout: 10_000 });
  332 | 
  333 |   // ── Order summary total — the server-quoted amountToCharge (OrderSummary's
  334 |   // Total row; a pulsing skeleton while the quote is in flight). The amount
  335 |   // span's text-xl font-bold classes are its only stable hook — it's the only
  336 |   // such span on the page.
  337 |   const orderTotalAmount = () => page.locator("span.text-xl.font-bold").first();
  338 | 
  339 |   // ── Processing Fee line (OrderSummary; renders ONLY when the restaurant
  340 |   // passes the payment-processing fee to the customer, sitting after the Tax
  341 |   // row). Server-authoritative — driven by the restaurant's
  342 |   // passProcessingFeeToCustomer setting, so it appears/disappears purely from
  343 |   // that flag. Text-only hook (the row has no id/testid), same style as the
  344 |   // promotion-line assertion in assertCouponApplied above.
  345 |   //
  346 |   // Since template-wind c15fb89 (2026-08-28) the label reads
  347 |   // "Processing Fee (credit cards)": surcharging debit/prepaid is barred, the
  348 |   // server drops the fee at charge time for non-credit cards, and the summary
  349 |   // must disclose that BEFORE the card is entered. The visible check pins the
  350 |   // full disclosure; the absence check matches any "Processing Fee…" label so
  351 |   // a future re-wording can't turn it into a check that always passes (the
  352 |   // old exact "Processing Fee" match had silently become one).
  353 |   //
  354 |   // Since template-wind #135 (2026-10-19) the summary renders the server
  355 |   // breakdown, whose label is "Processing fee" (lower-case f) with the
  356 |   // "(credit cards)" suffix after an &nbsp;. Both matchers are
  357 |   // case-insensitive: the old case-sensitive absence check silently passed
  358 |   // against the new label, so it proved nothing.
  359 |   const processingFeeLabel = () => page.getByText(/^Processing fee\b/i);
  360 |   const assertProcessingFeeVisible = () =>
  361 |     expect(page.getByText(/^Processing fee\s*\(credit cards\)$/i)).toBeVisible({
  362 |       timeout: 20_000,
  363 |     });
  364 |   const assertNoProcessingFee = () =>
  365 |     expect(processingFeeLabel()).toHaveCount(0);
  366 | 
  367 |   // NaN while the quote skeleton is showing — poll with expect.poll.
  368 |   const readOrderTotal = async (): Promise<number> => {
  369 |     const text = (
  370 |       await orderTotalAmount()
  371 |         .innerText()
  372 |         .catch(() => "")
  373 |     ).trim();
  374 |     const amount = text.match(/\$([\d.]+)/)?.[1];
  375 |     return amount ? parseFloat(amount) : NaN;
  376 |   };
  377 | 
  378 |   // ── Cart line removal at checkout (OrderSummary rows only have a Remove
  379 |   // button — no quantity steppers).
  380 |   const removeFirstCartItem = () =>
  381 |     page.getByRole("button", { name: "Remove item" }).first().click();
  382 | 
  383 |   // ── Stripe minimum — a quoted total in (0, $0.50) disables the proceed
  384 |   // button (label swaps to "Minimum $0.50 Required") and shows an amber
  385 |   // explainer banner. No order is ever created in this state.
  386 |   const assertBelowStripeMinimum = async () => {
  387 |     // The quote's own refusal; the button then names no amount (PAY_BLOCKED_LABEL).
  388 |     await expect(
  389 |       page.getByText(/Card payments must be at least \$0\.50\./)
  390 |     ).toBeVisible({ timeout: 15_000 });
  391 |     // Said once: wind's own banner stays out of the way.
  392 |     await expect(page.getByText(/below the \$0\.50 minimum/i)).toHaveCount(0);
  393 |     const blockedButton = page.getByRole("button", {
  394 |       name: "Review your order",
```