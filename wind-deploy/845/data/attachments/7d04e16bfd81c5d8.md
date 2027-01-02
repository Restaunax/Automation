# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: customer/20-saved-cards.spec.ts >> Saved cards at checkout @saved-cards >> on template-wind >> TC-2490: a saved debit card drops the card fee before it is charged
- Location: tests/customer/20-saved-cards.spec.ts:213:9

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/order-confirmation\/9ef2c1af-86eb-45b5-921c-605ba3b7cb52$/
Received string:  "https://wind.restaunax.com/checkout"
Timeout: 60000ms

Call log:
  - Expect "toHaveURL" with timeout 60000ms
    123 × unexpected value "https://wind.restaunax.com/checkout"

```

```yaml
- main:
  - button "Back"
  - heading "Checkout" [level=1]
  - paragraph: Automation Owner2 Store 79bea78bcardw
  - heading "Payment Information" [level=3]
  - iframe
  - paragraph: We keep the card used for this order so Automation Owner2 Store 79bea78bcardw can settle changes to it.
  - button "Complete Order"
  - paragraph: Your payment information is encrypted and secure. Powered by Stripe.
  - heading "Order Summary" [level=3]
  - heading "1x Burger" [level=4]
  - text: $20.00
  - paragraph: To change your order, press Back.
  - text: Subtotal $20.00 Tip $3.00 Total $23.00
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
  22  |   /** Fill the contact form (a guest), then on to the card form. */
  23  |   toPayment(page: Page, guest?: CheckoutCustomer): Promise<void>;
  24  |   /** The two halves of `toPayment`, for an order that is not a pickup. */
  25  |   fillGuest(page: Page, guest: CheckoutCustomer): Promise<void>;
  26  |   proceed(page: Page): Promise<void>;
  27  |   proceedButton(page: Page): Locator;
  28  |   /** Where a delivery order goes. */
  29  |   address: {
  30  |     /** Choose Delivery and show the address form (again). */
  31  |     open(page: Page): Promise<void>;
  32  |     box(page: Page): Locator;
  33  |     /** A suggestion (its street) or a saved address (its label), by its text. */
  34  |     choice(page: Page, text: string): Locator;
  35  |     /** Back to where the order is paid. */
  36  |     leave(page: Page): Promise<void>;
  37  |     /** What stands where Pay was, on an order without an address. */
  38  |     payBlocked(page: Page): Locator;
  39  |   };
  40  |   /** Press the button that pays. Does not wait for an outcome. */
  41  |   pay(page: Page): Promise<void>;
  42  |   /** "This card isn't charged the processing fee", with the new total. */
  43  |   feeRemovedNotice(page: Page): Locator;
  44  |   readTotal(page: Page): Promise<number>;
  45  |   expectProcessingFee(page: Page, shown: boolean): Promise<void>;
  46  |   expectConfirmed(page: Page, orderId: string): Promise<void>;
  47  | }
  48  | 
  49  | const fillWindGuest = (page: Page, guest: CheckoutCustomer) =>
  50  |   createCustomerCheckoutPage(page).fillCustomerInfo(
  51  |     guest.firstName,
  52  |     guest.lastName,
  53  |     guest.email,
  54  |     guest.phone
  55  |   );
  56  | 
  57  | const proceedOnWind = async (page: Page): Promise<void> => {
  58  |   const checkout = createCustomerCheckoutPage(page);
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
> 122 |     await expect(page).toHaveURL(
      |                        ^ Error: expect(page).toHaveURL(expected) failed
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
  159 |     await expect(checkout.proceedToCheckoutButton()).toBeVisible({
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