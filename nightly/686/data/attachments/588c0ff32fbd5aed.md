# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer/03-order-placement.spec.ts >> Customer — Order Placement >> TC-64: a declined card shows a payment error and does not place the order
- Location: tests/customer/03-order-placement.spec.ts:102:7

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Proceed to Payment' })

```

# Page snapshot

```yaml
- generic [ref=e1]:
  - main [ref=e2]:
    - generic [ref=e3]:
      - generic [ref=e6]:
        - button "Back" [ref=e7] [cursor=pointer]:
          - img [ref=e8]
          - generic [ref=e10]: Back
        - generic [ref=e11]:
          - heading "Checkout" [level=1] [ref=e12]
          - paragraph [ref=e13]: Boithok Khana Kitchen -
      - generic [ref=e18]:
        - generic [ref=e20]:
          - generic [ref=e21]:
            - generic [ref=e22]:
              - generic [ref=e24]:
                - img [ref=e25]
                - heading "Customer Information" [level=3] [ref=e28]
              - generic [ref=e29]:
                - generic [ref=e30]:
                  - generic [ref=e31]:
                    - generic [ref=e32]: First Name *
                    - generic [ref=e33]:
                      - img [ref=e34]
                      - textbox "John" [ref=e37]: Jane
                  - generic [ref=e38]:
                    - generic [ref=e39]: Last Name *
                    - generic [ref=e40]:
                      - img [ref=e41]
                      - textbox "Doe" [ref=e44]: Tester
                - generic [ref=e45]:
                  - generic [ref=e46]:
                    - generic [ref=e47]: Email Address *
                    - generic [ref=e48]:
                      - img [ref=e49]
                      - textbox "john@example.com" [ref=e52]: autouser_windpay_82f1a8bb@demomailtrap.co
                  - generic [ref=e53]:
                    - generic [ref=e54]: Phone Number *
                    - generic [ref=e55]:
                      - img [ref=e56]
                      - textbox "(555) 123-4567" [ref=e58]: (555) 299-6095
                - paragraph [ref=e60]: "* Required fields"
            - generic [ref=e61]:
              - generic [ref=e62] [cursor=pointer]:
                - checkbox "Enroll into promotional emails from Boithok Khana Kitchen -" [checked] [ref=e63]
                - generic [ref=e64]: Enroll into promotional emails from Boithok Khana Kitchen -
              - generic [ref=e65] [cursor=pointer]:
                - checkbox "Get promotional texts from Boithok Khana Kitchen -" [checked] [ref=e66]
                - generic [ref=e67]: Get promotional texts from Boithok Khana Kitchen -
              - paragraph [ref=e68]:
                - text: By signing up, you agree to receive email marketing communications from Boithok Khana Kitchen - and our technology partner
                - link "RestauNax" [ref=e69] [cursor=pointer]:
                  - /url: https://www.restaunax.com
                - text: and consent to our
                - link "Terms and policies" [ref=e70] [cursor=pointer]:
                  - /url: /terms
                - text: . You may receive email or SMS notifications from us for order updates and account access and can opt out any time.
          - generic [ref=e72]:
            - generic [ref=e73]:
              - img [ref=e75]
              - heading "Join Our Rewards Program!" [level=3] [ref=e78]
              - paragraph [ref=e79]:
                - text: Earn
                - generic [ref=e80]: +12 points
                - text: from this order
              - paragraph [ref=e81]: Points never expire - Exclusive member benefits
            - generic [ref=e82]:
              - button "Sign In to Existing Account" [ref=e83] [cursor=pointer]
              - button "Join Rewards Program (Free)" [ref=e84] [cursor=pointer]
              - button "Continue without rewards" [ref=e85] [cursor=pointer]
          - generic [ref=e86]:
            - generic [ref=e87]:
              - img [ref=e88]
              - heading "Gift Card" [level=4] [ref=e92]
            - generic [ref=e94]:
              - generic [ref=e95]:
                - generic [ref=e96]: Gift Card Code
                - textbox "Gift Card Code" [ref=e97]:
                  - /placeholder: Enter your gift card number
              - button "Apply" [disabled] [ref=e98]
          - generic [ref=e99]:
            - generic [ref=e100]:
              - img [ref=e101]
              - heading "Service Type" [level=3] [ref=e106]
            - generic [ref=e108]:
              - img [ref=e109]
              - generic [ref=e111]:
                - paragraph [ref=e112]: Delivery Coverage
                - paragraph [ref=e113]: Enter your address and we'll check whether we can deliver to you.
            - generic [ref=e114]:
              - button "Pickup About 20 minutes Free" [active] [ref=e115] [cursor=pointer]:
                - generic [ref=e116]:
                  - img [ref=e117]
                  - generic [ref=e121]:
                    - heading "Pickup" [level=4] [ref=e122]
                    - paragraph [ref=e123]: About 20 minutes
                    - generic [ref=e124]:
                      - img [ref=e125]
                      - generic [ref=e127]: Free
              - button "Delivery $0.00" [ref=e128] [cursor=pointer]:
                - generic [ref=e129]:
                  - img [ref=e130]
                  - generic [ref=e135]:
                    - heading "Delivery" [level=4] [ref=e136]
                    - generic [ref=e137]:
                      - img [ref=e138]
                      - generic [ref=e140]: $0.00
            - generic [ref=e141]:
              - generic [ref=e142]:
                - img [ref=e143]
                - heading "Pickup Location" [level=4] [ref=e147]
              - paragraph [ref=e148]:
                - strong [ref=e149]: Boithok Khana Kitchen -
              - paragraph [ref=e150]: 1102 Liberty Avenue, Brooklyn, New York 11208
              - paragraph [ref=e151]: Order now and it will be ready for pickup around 3:08 PM ET, about 20 minutes after you order.
          - generic [ref=e152]:
            - generic [ref=e153]:
              - img [ref=e154]
              - generic [ref=e157]:
                - heading "When do you want your order?" [level=3] [ref=e158]
                - paragraph [ref=e159]: Choose to receive your order as soon as possible or schedule for a specific time.
            - generic [ref=e160]:
              - generic [ref=e161] [cursor=pointer]:
                - radio "As soon as possible Selected Your order will be prepared immediately" [checked] [ref=e162]
                - generic [ref=e163]:
                  - generic [ref=e164]:
                    - generic [ref=e165]: As soon as possible
                    - generic [ref=e166]: Selected
                  - paragraph [ref=e167]: Your order will be prepared immediately
              - generic [ref=e168] [cursor=pointer]:
                - radio "Schedule for later Choose a specific date and time" [ref=e169]
                - generic [ref=e170]:
                  - generic [ref=e172]: Schedule for later
                  - paragraph [ref=e173]: Choose a specific date and time
          - generic [ref=e174]:
            - generic [ref=e175]:
              - img [ref=e176]
              - heading "Add a Tip" [level=3] [ref=e178]
              - generic [ref=e179]: (Optional)
            - paragraph [ref=e180]: Support our team with a tip. 100% goes to the staff.
            - generic [ref=e181]:
              - button "15% $1.95" [ref=e182] [cursor=pointer]:
                - generic [ref=e183]: 15%
                - generic [ref=e184]: $1.95
              - button "18% $2.34" [ref=e185] [cursor=pointer]:
                - generic [ref=e186]: 18%
                - generic [ref=e187]: $2.34
              - button "20% $2.60" [ref=e188] [cursor=pointer]:
                - generic [ref=e189]: 20%
                - generic [ref=e190]: $2.60
              - button "25% $3.25" [ref=e191] [cursor=pointer]:
                - generic [ref=e192]: 25%
                - generic [ref=e193]: $3.25
            - generic [ref=e194]:
              - generic [ref=e195]: Custom Amount
              - generic [ref=e196]:
                - img [ref=e197]
                - textbox "0.00" [ref=e199]
            - generic [ref=e200]:
              - generic [ref=e201]: "Total Tip:"
              - generic [ref=e202]: $1.95
          - generic [ref=e203]:
            - generic [ref=e204]:
              - img [ref=e205]
              - heading "Special Instructions" [level=3] [ref=e207]
              - generic [ref=e208]: (Optional)
            - textbox "Any special requests or instructions for your order..." [ref=e209]
            - generic [ref=e210]:
              - paragraph [ref=e211]: Let us know about allergies, preferences, or special requests
              - generic [ref=e212]: 0/500
          - generic [ref=e213]:
            - alert [ref=e214]:
              - paragraph [ref=e215]: One of the items in your cart is no longer available.
              - paragraph [ref=e216]: Remove it from your order summary, or change your order, to continue.
            - generic [ref=e217]:
              - generic [ref=e218]:
                - heading "Ready to Order?" [level=3] [ref=e219]
                - paragraph [ref=e220]: Review your order and proceed to payment
              - button "Couldn't price order" [disabled] [ref=e221]
        - generic [ref=e223]:
          - generic [ref=e224]:
            - img [ref=e225]
            - heading "Order Summary" [level=3] [ref=e228]
          - generic [ref=e231]:
            - heading "1x Automation Burger" [level=4] [ref=e233]
            - generic [ref=e234]:
              - generic [ref=e235]: $12.99
              - button "Remove item" [ref=e236] [cursor=pointer]:
                - img [ref=e237]
          - generic [ref=e242]:
            - generic [ref=e243]: Have a coupon code?
            - generic [ref=e244]:
              - generic [ref=e245]:
                - generic:
                  - img
                - textbox "Enter code" [ref=e246]
              - button "Apply" [disabled] [ref=e247]:
                - generic [ref=e248]: Apply
          - generic [ref=e249]:
            - generic [ref=e250]:
              - generic [ref=e251]: Subtotal
              - generic [ref=e252]: $12.99
            - generic [ref=e253]:
              - generic [ref=e254]: Tax
              - generic [ref=e255]: —
            - generic [ref=e256]:
              - generic [ref=e257]: Tip
              - generic [ref=e258]: $1.95
            - generic [ref=e259]:
              - generic [ref=e260]:
                - img [ref=e261]
                - text: Total
              - generic [ref=e264]: —
  - contentinfo [ref=e265]:
    - generic [ref=e266]:
      - generic [ref=e267]:
        - generic [ref=e268]: Powered by
        - link "RestauNax RestauNax" [ref=e269] [cursor=pointer]:
          - /url: https://www.restaunax.com
          - img "RestauNax" [ref=e270]
          - generic [ref=e271]: RestauNax
      - generic [ref=e272]: "|"
      - generic [ref=e273]:
        - link "Terms" [ref=e274] [cursor=pointer]:
          - /url: https://www.restaunax.com/website-terms
        - generic [ref=e275]: "|"
        - link "Privacy" [ref=e276] [cursor=pointer]:
          - /url: https://www.restaunax.com/privacy-policy
  - alert [ref=e277]
```

# Test source

```ts
  54  |             deals: [],
  55  |             subtotal,
  56  |             tax: 0,
  57  |             total: subtotal,
  58  |             deliveryFee: 0,
  59  |             tip: 0,
  60  |             coupon: null,
  61  |             restaurantId: rid,
  62  |           })
  63  |         );
  64  |       },
  65  |       { rid: restaurantId, seedItems: items }
  66  |     );
  67  |     await page.goto(`${TEMPLATE_WIND_URL}/menu?restaurantId=${restaurantId}`, {
  68  |       waitUntil: "domcontentloaded",
  69  |     });
  70  |     // Same ?restaurantId= QA override as /menu — without it a multi-location
  71  |     // deployment shows the location picker instead of the checkout form.
  72  |     await page.goto(
  73  |       `${TEMPLATE_WIND_URL}/checkout?restaurantId=${restaurantId}`,
  74  |       { waitUntil: "domcontentloaded" }
  75  |     );
  76  |     await firstNameInput().waitFor({ state: "visible", timeout: 15_000 });
  77  |   };
  78  | 
  79  |   const seedCart = (
  80  |     restaurantId: string,
  81  |     menuItemId: string,
  82  |     menuItemName: string,
  83  |     menuItemPrice: number
  84  |   ) =>
  85  |     seedCartItems(restaurantId, [
  86  |       { menuItemId, name: menuItemName, price: menuItemPrice },
  87  |     ]);
  88  | 
  89  |   // /checkout with nothing in sessionStorage renders the EmptyCartMessage
  90  |   // instead of the form — no addInitScript, a fresh context has no cart.
  91  |   const gotoCheckoutEmpty = async (restaurantId: string) => {
  92  |     await page.goto(
  93  |       `${TEMPLATE_WIND_URL}/checkout?restaurantId=${restaurantId}`,
  94  |       { waitUntil: "domcontentloaded" }
  95  |     );
  96  |   };
  97  | 
  98  |   const assertEmptyCart = () =>
  99  |     expect(
  100 |       page.getByRole("heading", { name: "Your Cart is Empty" })
  101 |     ).toBeVisible({ timeout: 15_000 });
  102 | 
  103 |   // name-attribute-first with placeholder fallback (TEST_PLAN → "Locator
  104 |   // strategy"): CustomerInfoForm's inputs carry stable name attributes in
  105 |   // source; placeholders ("John", "Doe") are display copy that changes
  106 |   // without warning. Both branches are the same node, so .or() stays strict.
  107 |   const firstNameInput = () =>
  108 |     page
  109 |       .locator('input[name="firstName"]')
  110 |       .or(page.getByPlaceholder("John"))
  111 |       .first();
  112 |   const lastNameInput = () =>
  113 |     page
  114 |       .locator('input[name="lastName"]')
  115 |       .or(page.getByPlaceholder("Doe"))
  116 |       .first();
  117 |   const emailInput = () =>
  118 |     page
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
> 154 |   const clickProceedToPayment = () => proceedToPaymentButton().click();
      |                                                                ^ TimeoutError: locator.click: Timeout 15000ms exceeded.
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
```