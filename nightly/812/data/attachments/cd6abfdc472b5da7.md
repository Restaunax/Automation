# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/20-supply-shop.spec.ts >> Owner — Print Shop (supply shop) >> TC-447: the brief form quotes a RANGE and adds to the cart; the cart repeats it, holds the payment choice, and offers the invoice only when credit is extended
- Location: tests/dashboard/owner/20-supply-shop.spec.ts:321:7

# Error details

```
Error: expect(locator).toBeChecked() failed

Locator: getByRole('radio', { name: 'Charge the card on file' })
Expected: checked
Timeout: 10000ms
Error: element(s) not found

Call log:
  - Expect "toBeChecked" with timeout 10000ms
  - waiting for getByRole('radio', { name: 'Charge the card on file' })

```

```yaml
- banner:
  - text: LOCATION Automation Owner2 Store 8ef3d7d3 — Miami — Supply Shop
  - button "Ask Sizzle"
  - paragraph: Automation Owner2 Store 8ef3d7d3
  - text: Miami, FL
  - button "Account settings": A
  - button "Select Language":
    - img
    - text: EN
  - button
- navigation "mailbox folders":
  - button "Collapse sidebar"
  - button "Today":
    - paragraph: Today
  - button "Analytics":
    - paragraph: Analytics
  - button "Orders":
    - paragraph: Orders
  - button "Menu":
    - paragraph: Menu
  - button "Customers":
    - paragraph: Customers
  - button "Billing":
    - paragraph: Billing
  - button "Image Library":
    - paragraph: Image Library
  - button "Store Settings":
    - paragraph: Store Settings
  - button "Store Operations":
    - paragraph: Store Operations
  - button "Job Applications":
    - paragraph: Job Applications
  - 'button "Menu TVs Add-on: TV menu boards from your menu"':
    - paragraph: Menu TVs
    - 'img "Add-on: TV menu boards from your menu"'
  - button "Restaurant Staff":
    - paragraph: Restaurant Staff
  - button "Books & taxes":
    - paragraph: Books & taxes
  - 'button "RestauNax Voice Add-on: AI answers your phone"':
    - paragraph: RestauNax Voice
    - 'img "Add-on: AI answers your phone"'
  - button "Google reviews":
    - paragraph: Google reviews
  - button "Promotions":
    - paragraph: Promotions
  - button "Gift cards":
    - paragraph: Gift cards
  - button "Supply Shop":
    - paragraph: Supply Shop
  - button "Social Media":
    - paragraph: Social Media
  - button "RestauNax Products":
    - paragraph: RestauNax Products
  - button "Owner Settings":
    - paragraph: Owner Settings
- main:
  - paragraph: "Managing: Automation Owner2 Store 8ef3d7d3"
  - button "Back to the shop"
  - heading "Your cart" [level=5]
  - img "Physical gift card"
  - heading "Physical gift card" [level=6]
  - paragraph: Plastic card (3.375 x 2.125 in)
  - paragraph: "Quantity: 100"
  - heading "$207.00 – $258.75" [level=6]
  - button "Remove"
  - separator
  - paragraph: Items
  - paragraph: $195.00 – $243.75
  - paragraph: Shipping (arrives in 1 package)
  - paragraph: $12.00 – $15.00
  - text: Worked out when we place your order.
  - heading "Estimated total" [level=6]
  - heading "$207.00 – $258.75" [level=6]
  - alert: You won't be charged now. You'll get one final invoice when we place your order.
  - paragraph: Paid with the payment method on file for your RestauNax account.
  - button "Place order"
```

# Test source

```ts
  281 |         expect(from, "fromUnitPrice is set").not.toBeNaN();
  282 |         const spread = product!.estimateSpreadPct ?? 0;
  283 |         const high = Math.round(from * (1 + spread / 100) * 100) / 100;
  284 |         const priceLabel =
  285 |           spread > 0
  286 |             ? `$${from.toFixed(2)}–$${high.toFixed(2)} each` // EN DASH
  287 |             : `from $${from.toFixed(2)} each`;
  288 | 
  289 |         await shop.goto(restaurantId);
  290 |         const card = shop.productCard(PRODUCT_NAME).first();
  291 |         await expect(card).toBeVisible();
  292 |         await expect(card).toContainText(priceLabel);
  293 |         await expect(card).toContainText(/~\d+ days/);
  294 |         await expect(card.locator("img")).toHaveAttribute("src", /.+/);
  295 |       }
  296 |     );
  297 | 
  298 |     await allure.step("The admin catalog lists it too", async () => {
  299 |       const admin = await getAdminSupplyCatalogRaw(adminToken);
  300 |       expect(admin.data.data.map((p) => p.slug)).toContain(
  301 |         SUPPLY_GIFT_CARD_PRODUCT_SLUG
  302 |       );
  303 |     });
  304 | 
  305 |     await allure.step(
  306 |       "Switch gift cards on for the rest of the file (presets the amount picker will use)",
  307 |       async () => {
  308 |         const cfg = await putGiftCardConfigAdminRaw(adminToken, restaurantId, {
  309 |           isEnabled: true,
  310 |           presetDenominations: [25, 50],
  311 |           allowCustomAmount: true,
  312 |           minCustomAmount: 5,
  313 |           maxCustomAmount: 500,
  314 |           canCombineWithCoupons: true,
  315 |         });
  316 |         expect(cfg.status, JSON.stringify(cfg.data)).toBe(200);
  317 |       }
  318 |     );
  319 |   });
  320 | 
  321 |   test("TC-447: the brief form quotes a RANGE and adds to the cart; the cart repeats it, holds the payment choice, and offers the invoice only when credit is extended", async () => {
  322 |     await allure.description(
  323 |       "100 cards: $1.95 + $12 shipping = $207.00, +25% spread = $258.75. The brief form's estimate card and " +
  324 |         "'You won't be charged now' notice carry the range (EN DASH) and its button only adds to the cart — " +
  325 |         "no payment choice there (RestauNax #1072). The cart shows the same range as its estimated total, says " +
  326 |         "nothing is charged until the final invoice, and holds the payment choice: 'Charge the card on file' " +
  327 |         "checked, 'Add it to my next RestauNax bill' only when the cart says credit is available — a throwaway " +
  328 |         "tenant has no subscription, so the test branches on the API's answer."
  329 |     );
  330 | 
  331 |     const quote = await quoteSupplyOwnerRaw(ownerToken, restaurantId, {
  332 |       variantId,
  333 |       quantity: 100,
  334 |     });
  335 |     expect(quote.status, JSON.stringify(quote.data)).toBe(200);
  336 |     expect(quote.data.data.estimate).toMatchObject({
  337 |       totalLow: 207,
  338 |       totalHigh: 258.75,
  339 |     });
  340 | 
  341 |     await allure.step(
  342 |       "Brief form: a range, 'not charged now', and Add to cart",
  343 |       async () => {
  344 |         await shop.openProduct(PRODUCT_NAME);
  345 |         await shop.selectQuantity(/^100 — /);
  346 |         await shop.messageInput().fill(`Automation gift card run ${runId}`);
  347 | 
  348 |         await expect(shop.estimateValue("Estimated total")).toHaveText(
  349 |           ESTIMATE
  350 |         );
  351 |         await expect(shop.notChargedNowAlert()).toBeVisible();
  352 |         // How to pay is chosen once, in the cart — never per product.
  353 |         await expect(shop.paymentRadio("Charge the card on file")).toHaveCount(
  354 |           0
  355 |         );
  356 |         await expect(shop.addToCartButton()).toBeEnabled();
  357 |         await shop.addToCart();
  358 |       }
  359 |     );
  360 | 
  361 |     await allure.step(
  362 |       "Cart: the same range, nothing charged, the payment choice",
  363 |       async () => {
  364 |         const cart = await getSupplyCartRaw(ownerToken, restaurantId);
  365 |         expect(cart.status, JSON.stringify(cart.data)).toBe(200);
  366 |         expect(cart.data.data.lines).toHaveLength(1);
  367 |         expect(cart.data.data.lines[0]).toMatchObject({
  368 |           productSlug: SUPPLY_GIFT_CARD_PRODUCT_SLUG,
  369 |           quantity: 100,
  370 |           estimateLow: 207,
  371 |           estimateHigh: 258.75,
  372 |           available: true,
  373 |         });
  374 | 
  375 |         await shop.openCart();
  376 |         await expect(shop.cartLine(PRODUCT_NAME)).toContainText(ESTIMATE);
  377 |         await expect(shop.cartTotal()).toHaveText(ESTIMATE);
  378 |         await expect(shop.cartNotChargedAlert()).toBeVisible();
  379 |         await expect(
  380 |           shop.paymentRadio("Charge the card on file")
> 381 |         ).toBeChecked();
      |           ^ Error: expect(locator).toBeChecked() failed
  382 |         const invoiceRadio = shop.paymentRadio(
  383 |           "Add it to my next RestauNax bill"
  384 |         );
  385 |         if (cart.data.data.terms?.invoiceAvailable) {
  386 |           await expect(invoiceRadio).toBeVisible();
  387 |         } else {
  388 |           await expect(invoiceRadio).toHaveCount(0);
  389 |         }
  390 |         // No price on the button any more: the range is the total above it.
  391 |         await expect(shop.placeButton()).toBeEnabled();
  392 |       }
  393 |     );
  394 |   });
  395 | 
  396 |   test(
  397 |     "TC-448: placing the cart charges nothing — the basket lands in 'We're designing it' with the estimate, and the owner is told so by email",
  398 |     { tag: ["@email"] },
  399 |     async () => {
  400 |       await allure.description(
  401 |         "Place order checks the cart out into a basket (SupplyCheckout, SC-YYYY-NNNN) and commits each line " +
  402 |           "without charging. Every catalog product needs artwork, so the line lands in IN_DESIGN (not PLACED). " +
  403 |           "The line shows the range as an estimate, paymentTerm is IMMEDIATE, the cart is empty, and one " +
  404 |           "'checkoutPlaced' email names the basket and says nothing was charged."
  405 |       );
  406 |       test.setTimeout(150_000);
  407 | 
  408 |       const placed = await shop.placeOrder();
  409 |       expect(placed.data.failed).toEqual([]);
  410 |       const checkout = placed.data.checkout;
  411 |       expect(checkout, "a basket was made").toBeTruthy();
  412 |       checkoutNumber = checkout!.checkoutNumber;
  413 |       expect(checkoutNumber).toMatch(/^SC-\d{4}-\d+$/);
  414 |       await allure.parameter("checkoutNumber", checkoutNumber);
  415 | 
  416 |       orderA = await findOrder((o) => o.checkoutId === checkout!.id);
  417 |       await allure.parameter("orderNumber", orderA.orderNumber);
  418 |       expect(orderA.status).toBe("IN_DESIGN");
  419 |       expect(orderA.quantity).toBe(100);
  420 |       expect(orderA.paymentTerm).toBe("IMMEDIATE");
  421 |       expect(orderA.estimatedTotalLow).toBe(207);
  422 |       expect(orderA.estimatedTotalHigh).toBe(258.75);
  423 |       expect(orderA.paidAt).toBeNull();
  424 |       expect(orderA.chargeId ?? null).toBeNull();
  425 |       const cart = await getSupplyCartRaw(ownerToken, restaurantId);
  426 |       expect(cart.data.data.lines).toHaveLength(0);
  427 | 
  428 |       await expect(
  429 |         session.page.getByText(
  430 |           `Order ${checkoutNumber} placed. You won't be charged until we place it.`
  431 |         )
  432 |       ).toBeVisible();
  433 |       await expect(shop.basket(`Order ${checkoutNumber}`)).toBeVisible();
  434 |       await expect(shop.statusChip(orderA.orderNumber)).toHaveText(
  435 |         "We're designing it"
  436 |       );
  437 |       await expect(shop.orderLine(orderA.orderNumber)).toContainText(
  438 |         `${ESTIMATE} est.`
  439 |       );
  440 | 
  441 |       test.skip(
  442 |         !MAILPIT,
  443 |         "MAILPIT_BASE_URL not set — email assertions skipped"
  444 |       );
  445 |       const mail = await waitForEmail(ownerEmail, {
  446 |         subjectPattern: new RegExp(`^We've got your order ${checkoutNumber}$`),
  447 |         timeoutMs: 60_000,
  448 |       });
  449 |       const html = decodeHtml(mail.html_body);
  450 |       expect(html).toContain(`Order ${checkoutNumber}`);
  451 |       expect(html).toContain("You haven't been charged");
  452 |     }
  453 |   );
  454 | 
  455 |   test(
  456 |     "TC-449: the email's call to action opens the owner's Print Shop, not a dead route",
  457 |     { tag: ["@email"] },
  458 |     async () => {
  459 |       await allure.description(
  460 |         "The CTA used to link /supply-shop/orders/<id>, which was never a route (fixed in RestauNax #678). " +
  461 |           "The basket's 'checkoutPlaced' email (one per basket since RestauNax #1072) must open this " +
  462 |           "restaurant's portal on the Print Shop tab."
  463 |       );
  464 |       test.skip(
  465 |         !MAILPIT,
  466 |         "MAILPIT_BASE_URL not set — email assertions skipped"
  467 |       );
  468 | 
  469 |       const mail = await waitForEmail(ownerEmail, {
  470 |         subjectPattern: new RegExp(`^We've got your order ${checkoutNumber}$`),
  471 |         timeoutMs: 60_000,
  472 |       });
  473 |       const href =
  474 |         /href="([^"]*restaurantManagement\?tab=supply-shop[^"]*)"/.exec(
  475 |           decodeHtml(mail.html_body)
  476 |         )?.[1];
  477 |       expect(href, "CTA href pointing at the Print Shop tab").toBeTruthy();
  478 |       expect(href).toContain(`/restaurant/restaurantId/${restaurantId}/`);
  479 | 
  480 |       await session.page.goto(href!, {
  481 |         waitUntil: "domcontentloaded",
```