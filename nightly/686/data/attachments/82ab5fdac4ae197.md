# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer/02-checkout.spec.ts >> Customer — Checkout coupon & delivery >> TC-125: a valid coupon applied at checkout shows the discount, an invalid one is rejected
- Location: tests/customer/02-checkout.spec.ts:432:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText(/^Saving \$\d+\.\d{2}$/)
Expected: visible
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 15000ms
  - waiting for getByText(/^Saving \$\d+\.\d{2}$/)

```

```yaml
- main:
  - button "Back"
  - heading "Checkout" [level=1]
  - paragraph: Boithok Khana Kitchen -
  - heading "Customer Information" [level=3]
  - text: First Name *
  - textbox "John"
  - text: Last Name *
  - textbox "Doe"
  - text: Email Address *
  - textbox "john@example.com"
  - text: Phone Number *
  - textbox "(555) 123-4567"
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
  - heading "Gift Card" [level=4]
  - text: Gift Card Code
  - textbox "Gift Card Code":
    - /placeholder: Enter your gift card number
  - button "Apply" [disabled]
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
  - paragraph: Order now and it will be ready for pickup around 3:08 PM ET, about 20 minutes after you order.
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
  - text: Please fill in all required fields with valid information
  - heading "Order Summary" [level=3]
  - heading "1x Automation Burger" [level=4]
  - text: $12.99
  - button "Remove item"
  - text: AUTO52E3D290
  - button "Remove code"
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
  119 |       .locator('input[name="email"]')
  120 |       .or(page.getByPlaceholder("john@example.com"))
  121 |       .first();
  122 |   const phoneInput = () =>
  123 |     page
  124 |       .locator('input[name="phone"]')
  125 |       .or(page.getByPlaceholder("(555) 123-4567"))
  126 |       .first();
  127 | 
  128 |   const fillCustomerInfo = async (
  129 |     firstName: string,
  130 |     lastName: string,
  131 |     email: string,
  132 |     phone: string
  133 |   ) => {
  134 |     await firstNameInput().fill(firstName);
  135 |     await lastNameInput().fill(lastName);
  136 |     await emailInput().fill(email);
  137 |     await phoneInput().fill(phone);
  138 |   };
  139 | 
  140 |   // ServiceTypeSelector renders Pickup/Delivery as buttons, not radios (a
  141 |   // real deployment change since this was last verified — confirmed live:
  142 |   // getByRole("radio", {name:/pickup/i}) no longer matches anything).
  143 |   // Accessible name includes the prep-time/fee detail text, e.g. "Pickup
  144 |   // 15-20 minutes Free", so this matches by prefix rather than exact.
  145 |   const selectPickup = () =>
  146 |     page.getByRole("button", { name: /^Pickup/i }).click();
  147 | 
  148 |   const proceedToPaymentButton = () =>
  149 |     page.getByRole("button", { name: "Proceed to Payment" });
  150 | 
  151 |   const assertFormVisible = () =>
  152 |     expect(firstNameInput()).toBeVisible({ timeout: 10_000 });
  153 | 
  154 |   const clickProceedToPayment = () => proceedToPaymentButton().click();
  155 | 
  156 |   const assertPaymentSectionVisible = () =>
  157 |     expect(page.getByRole("button", { name: "Complete Order" })).toBeVisible({
  158 |       timeout: 15_000,
  159 |     });
  160 | 
  161 |   const fillStripeCard = async (
  162 |     cardNumber: string = STRIPE_CARDS.VISA_SUCCESS,
  163 |     expiry: string = STRIPE_DEFAULTS.EXPIRY_MM_YY,
  164 |     cvc = STRIPE_DEFAULTS.CVC
  165 |   ) => {
  166 |     await fillStripePaymentElement(page, cardNumber, expiry, cvc);
  167 |   };
  168 | 
  169 |   const completeOrder = () =>
  170 |     page.getByRole("button", { name: "Complete Order" }).click();
  171 | 
  172 |   // On a Stripe decline, PaymentSection renders a "Payment Error" card with
  173 |   // the decline message underneath — the checkout form stays visible so the
  174 |   // customer can retry with a different card.
  175 |   const assertPaymentError = () =>
  176 |     expect(page.getByRole("heading", { name: "Payment Error" })).toBeVisible({
  177 |       timeout: 20_000,
  178 |     });
  179 | 
  180 |   // ── Coupon (CouponSection inside OrderSummary; guest-accessible, visible in
  181 |   // both checkout steps). The input has no name/id/testid — placeholder only.
  182 |   //
  183 |   // Scoped to the box via its "Have a coupon code?" label: the checkout page
  184 |   // also renders a Gift Card box (RewardSection) with its own "Apply" button
  185 |   // right below the customer-info form, so an unscoped getByRole("button",
  186 |   // {name:"Apply"}) strict-mode-violates once both boxes are visible (both
  187 |   // render unconditionally on the same step). .last() picks the innermost
  188 |   // matching div (CouponSection's own root), not an outer page wrapper that
  189 |   // would also contain the gift-card box. The label only exists pre-apply,
  190 |   // which is exactly when these locators are needed.
  191 |   const couponBox = () =>
  192 |     page
  193 |       .locator("div")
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
> 219 |     await expect(saving).toBeVisible({ timeout: 15_000 });
      |                          ^ Error: expect(locator).toBeVisible() failed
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
  294 |     expect(giftCardBox().getByText(/Gift card applied: -\$\d/)).toBeVisible({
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
```