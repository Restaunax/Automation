# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer-lima/22-saved-cards.spec.ts >> Saved cards at checkout — template-lima @saved-cards >> TC-L93: a signed-in customer saves a card and pays the next order with it
- Location: tests/customer-lima/22-saved-cards.spec.ts:129:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByTestId('proceed-to-checkout').or(getByRole('button', { name: /proceed to checkout/i })).first()
Expected: visible
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 20000ms
  - waiting for getByTestId('proceed-to-checkout').or(getByRole('button', { name: /proceed to checkout/i })).first()

```

```yaml
- banner:
  - link "Home":
    - /url: /cards-275fcaa1
  - link "Menu":
    - /url: /cards-275fcaa1/menu
  - link "Account":
    - /url: /cards-275fcaa1/account
  - button "Account menu": AC
  - button "shopping cart with 0 items": "0"
- main:
  - heading "Your Cart is Empty" [level=5]
  - paragraph: Looks like you haven't added any items to your cart yet.
  - button "Browse Menu"
- contentinfo:
  - paragraph: Automation Owner2 Store 275fcaa1cardl
  - paragraph: Powered by
  - link "RestauNax RestauNax":
    - /url: https://www.restaunax.com
    - img "RestauNax"
    - paragraph: RestauNax
  - paragraph: "|"
  - link "Terms":
    - /url: https://www.restaunax.com/website-terms
  - paragraph: "|"
  - link "Privacy":
    - /url: https://www.restaunax.com/privacy-policy
```

# Test source

```ts
  59  |   await expect(checkout.proceedToPaymentButton()).toBeEnabled({
  60  |     timeout: 30_000,
  61  |   });
  62  |   await checkout.clickProceedToPayment();
  63  |   await checkout.assertPaymentSectionVisible();
  64  | };
  65  | 
  66  | /** template-wind, pinned to the tenant's restaurant. */
  67  | export const windSite = (tenant: () => CheckoutTenant): CheckoutSite => ({
  68  |   gate: "savedCardsWind",
  69  |   open: async (page, token) => {
  70  |     const { restaurantId, item } = tenant();
  71  |     await pinWind(page, { restaurantId }, { token });
  72  |     await seedWindCartOnce(page, restaurantId, item);
  73  |     await page.goto(windUrl("/checkout"), { waitUntil: "domcontentloaded" });
  74  |     // The customer form's pencil button: there exactly while someone is signed
  75  |     // in, whichever face the form opened with. "Logged In" shows only in the
  76  |     // read-only face, which a session restored after the form mounted never
  77  |     // gets; "Welcome back, …" is on the page twice (rewards section).
  78  |     if (token)
  79  |       await expect(
  80  |         page.getByTitle(/^(Edit information|Save changes)$/)
  81  |       ).toBeVisible({ timeout: 30_000 });
  82  |   },
  83  |   toPayment: async (page, guest) => {
  84  |     if (guest) await fillWindGuest(page, guest);
  85  |     await createCustomerCheckoutPage(page).selectPickup();
  86  |     await proceedOnWind(page);
  87  |   },
  88  |   fillGuest: fillWindGuest,
  89  |   proceed: proceedOnWind,
  90  |   proceedButton: (page) =>
  91  |     createCustomerCheckoutPage(page).proceedToPaymentButton(),
  92  |   // The form is part of the page, open while Delivery is chosen.
  93  |   address: {
  94  |     open: async (page) => {
  95  |       const checkout = createCustomerCheckoutPage(page);
  96  |       if (!(await checkout.deliveryAddressInput().isVisible()))
  97  |         await checkout.selectDelivery();
  98  |       await expect(checkout.deliveryAddressInput()).toBeVisible();
  99  |     },
  100 |     box: (page) => createCustomerCheckoutPage(page).deliveryAddressInput(),
  101 |     choice: (page, text) => page.getByText(text, { exact: true }),
  102 |     leave: async () => {},
  103 |     payBlocked: (page) =>
  104 |       page.getByRole("button", { name: "Enter Delivery Address", exact: true }),
  105 |   },
  106 |   pay: (page) => createCustomerCheckoutPage(page).completeOrder(),
  107 |   feeRemovedNotice: (page) => page.getByTestId("card-fee-notice"),
  108 |   readTotal: async (page) => {
  109 |     const checkout = createCustomerCheckoutPage(page);
  110 |     await expect
  111 |       .poll(() => checkout.readOrderTotal(), { timeout: 20_000 })
  112 |       .toBeGreaterThan(0);
  113 |     return checkout.readOrderTotal();
  114 |   },
  115 |   expectProcessingFee: (page, shown) => {
  116 |     const checkout = createCustomerCheckoutPage(page);
  117 |     return shown
  118 |       ? checkout.assertProcessingFeeVisible()
  119 |       : checkout.assertNoProcessingFee();
  120 |   },
  121 |   expectConfirmed: async (page, orderId) => {
  122 |     await expect(page).toHaveURL(
  123 |       new RegExp(`/order-confirmation/${orderId}$`),
  124 |       {
  125 |         timeout: 60_000,
  126 |       }
  127 |     );
  128 |     await expect(
  129 |       page.getByRole("heading", { name: "Order Confirmed!" })
  130 |     ).toBeVisible({ timeout: 20_000 });
  131 |   },
  132 | });
  133 | 
  134 | const proceedOnLima = async (page: Page): Promise<void> => {
  135 |   const checkout = createLimaCheckoutPage(page);
  136 |   await expect(checkout.proceedToPaymentButton()).toBeEnabled({
  137 |     timeout: 30_000,
  138 |   });
  139 |   await checkout.proceedToPayment();
  140 | };
  141 | 
  142 | /** template-lima on the ordering host, under the tenant's own slug. */
  143 | export const limaSite = (
  144 |   tenant: () => CheckoutTenant,
  145 |   slug: () => string
  146 | ): CheckoutSite => ({
  147 |   gate: "savedCardsLima",
  148 |   open: async (page, token) => {
  149 |     const { restaurantId, item } = tenant();
  150 |     const lima = createLimaStorefrontPage(page);
  151 |     const checkout = createLimaCheckoutPage(page);
  152 |     if (token) await seedLimaSession(page, restaurantId, token);
  153 |     await lima.gotoMenu(slug());
  154 |     await lima.openItemModal(item.name);
  155 |     await lima.clickAddToCart();
  156 |     await page.goto(limaUrl(slug(), "/cart"), {
  157 |       waitUntil: "domcontentloaded",
  158 |     });
> 159 |     await expect(checkout.proceedToCheckoutButton()).toBeVisible({
      |                                                      ^ Error: expect(locator).toBeVisible() failed
  160 |       timeout: 20_000,
  161 |     });
  162 |     await checkout.goToCheckout();
  163 |     await checkout.assertPickupSelected();
  164 |   },
  165 |   toPayment: async (page, guest) => {
  166 |     if (guest) await createLimaCheckoutPage(page).fillCustomerInfo(guest);
  167 |     await proceedOnLima(page);
  168 |   },
  169 |   fillGuest: (page, guest) =>
  170 |     createLimaCheckoutPage(page).fillCustomerInfo(guest),
  171 |   proceed: proceedOnLima,
  172 |   proceedButton: (page) =>
  173 |     createLimaCheckoutPage(page).proceedToPaymentButton(),
  174 |   // The form is a dialog over the page.
  175 |   address: {
  176 |     open: async (page) => {
  177 |       const checkout = createLimaCheckoutPage(page);
  178 |       await checkout.deliveryCard().click();
  179 |       await expect(checkout.deliveryAddressInput()).toBeVisible();
  180 |     },
  181 |     box: (page) => createLimaCheckoutPage(page).deliveryAddressInput(),
  182 |     choice: (page, text) =>
  183 |       createLimaCheckoutPage(page)
  184 |         .serviceDialog()
  185 |         .getByText(text, { exact: true }),
  186 |     leave: async (page) => {
  187 |       await page.keyboard.press("Escape");
  188 |       await expect(createLimaCheckoutPage(page).serviceDialog()).toBeHidden();
  189 |     },
  190 |     payBlocked: (page) =>
  191 |       page.getByText("Complete Your Information", { exact: true }),
  192 |   },
  193 |   pay: (page) => createLimaCheckoutPage(page).placeOrderReachingStripe(),
  194 |   feeRemovedNotice: (page) => page.getByTestId("fee-removed-notice"),
  195 |   readTotal: async (page) =>
  196 |     (await createLimaCheckoutPage(page).readTotal()) ?? NaN,
  197 |   expectProcessingFee: async (page, shown) => {
  198 |     const line = page.getByText(/^Processing fee/i).first();
  199 |     if (shown) await expect(line).toBeVisible({ timeout: 20_000 });
  200 |     else await expect(line).toHaveCount(0);
  201 |   },
  202 |   expectConfirmed: async (page, orderId) => {
  203 |     await expect(page).toHaveURL(
  204 |       new RegExp(`/${slug()}/order-confirmation/${orderId}$`),
  205 |       { timeout: 60_000 }
  206 |     );
  207 |     await expect(
  208 |       page.getByRole("heading", { name: "Thank You for Your Order!" })
  209 |     ).toBeVisible({ timeout: 20_000 });
  210 |   },
  211 | });
  212 | 
```