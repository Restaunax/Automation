# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-marketplace-order.spec.ts >> Owner — an Uber Eats order, accepted and handed over, and its eater never a customer (UI + API) @marketplace-orders >> TC-2396: an Uber Eats order arrives with its badge, is accepted with 15 minutes (the marketplace is told), and goes Preparing → Ready → Picked Up
- Location: tests/dashboard/owner/api-marketplace-order.spec.ts:252:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('row').filter({ has: locator('.MuiChip-label').filter({ hasText: /^Uber Eats$/ }) }).first().locator('.MuiChip-label').filter({ hasText: /^Dish not matched$/ })
Expected: visible
Timeout: 10000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 10000ms
  - waiting for getByRole('row').filter({ has: locator('.MuiChip-label').filter({ hasText: /^Uber Eats$/ }) }).first().locator('.MuiChip-label').filter({ hasText: /^Dish not matched$/ })

```

```yaml
- banner:
  - text: LOCATION Automation Owner2 Store 3e560283 — Miami — Orders
  - button "Ask Sizzle"
  - paragraph: Automation Owner2 Store 3e560283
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
  - paragraph: "Managing: Automation Owner2 Store 3e560283"
  - heading "Order Dashboard" [level=1]
  - button "Last 7 days"
  - button "Update Stats"
  - text: Total Orders
  - button "More info"
  - text: "2"
  - paragraph: "For period: Last 7 days"
  - text: Net Sales
  - button "More info"
  - text: $38.24
  - paragraph: "Avg. order: $19.12"
  - button "More info"
  - text: Delivery Orders
  - button "More info"
  - text: 0 (0%)
  - paragraph: Of total orders
  - text: Pickup Orders
  - button "More info"
  - text: 2 (100%)
  - paragraph: Of total orders
  - heading "Order Summary by Status" [level=6]
  - separator
  - heading "1" [level=5]
  - paragraph: Pending
  - button "More info"
  - heading "1" [level=5]
  - paragraph: Confirmed
  - button "More info"
  - heading "0" [level=5]
  - paragraph: Preparing
  - button "More info"
  - heading "0" [level=5]
  - paragraph: Ready
  - button "More info"
  - heading "Top Selling Items" [level=6]
  - separator
  - heading "1" [level=5]
  - paragraph: House Salad
  - text: $9.50
  - heading "1" [level=5]
  - paragraph: Big Apple Burger
  - text: $16.74
  - heading "1" [level=5]
  - paragraph: Burger
  - text: $12.00
  - 'textbox "Search by name, phone, email, order #, receipt #, card last 4 or amount"'
  - button "Filters"
  - combobox: Newest First
  - button
  - button "Export Orders"
  - toolbar:
    - button "Columns"
    - separator
    - button "Export"
    - separator
    - button "Search"
    - searchbox "Search…"
  - grid:
    - 'row "Receipt # Date & Time Customer Type Source Status Items Total Actions"':
      - 'columnheader "Receipt #"'
      - columnheader "Date & Time"
      - columnheader "Customer"
      - columnheader "Type"
      - columnheader "Source"
      - columnheader "Status"
      - columnheader "Items"
      - columnheader "Total"
      - columnheader "Actions"
    - rowgroup:
      - 'row "#1001 Order #2 Dec 25, 2026 6:57 AM Control Hollyhock 5552295750 Pickup Web Confirmed 1 $12.96 View Details"':
        - 'gridcell "#1001 Order #2"':
          - paragraph: "#1001"
          - text: "Order #2"
        - gridcell "Dec 25, 2026 6:57 AM":
          - paragraph: Dec 25, 2026 6:57 AM
        - gridcell "Control Hollyhock 5552295750":
          - paragraph: Control Hollyhock
          - text: "5552295750"
        - gridcell "Pickup"
        - gridcell "Web"
        - gridcell "Confirmed"
        - gridcell "1"
        - gridcell "$12.96":
          - paragraph: $12.96
        - gridcell "View Details":
          - button "View Details"
      - 'row "#1000 Order #1 Dec 25, 2026 6:57 AM E2E Tester N/A Pickup Uber Eats Pending 2 $26.24 View Details"':
        - 'gridcell "#1000 Order #1"':
          - paragraph: "#1000"
          - text: "Order #1"
        - gridcell "Dec 25, 2026 6:57 AM":
          - paragraph: Dec 25, 2026 6:57 AM
        - gridcell "E2E Tester N/A":
          - paragraph: E2E Tester
          - text: N/A
        - gridcell "Pickup"
        - gridcell "Uber Eats"
        - gridcell "Pending"
        - gridcell "2"
        - gridcell "$26.24":
          - paragraph: $26.24
        - gridcell "View Details":
          - button "View Details"
  - paragraph: "Rows per page:"
  - 'combobox "Rows per page: 10"': "10"
  - paragraph: 1–2 of 2
  - button "Go to previous page" [disabled]
  - button "Go to next page" [disabled]
```

# Test source

```ts
  175 |     // A new restaurant has no tax rate, and the control order below is priced
  176 |     // by the storefront endpoint, which refuses without one.
  177 |     await ensureTaxRate(ownerToken, restaurantId);
  178 | 
  179 |     // Throws on a 409 or a stack that cannot take the order: a real finding.
  180 |     injected = await e2e<Injected>("marketplace-order", {
  181 |       restaurantId,
  182 |       fulfillment: "PICKUP",
  183 |     });
  184 | 
  185 |     // An ordinary order, from a named customer, for TC-2397's control.
  186 |     const food = await createMenuGroupNamed(ownerToken, `Food ${runId}`, {
  187 |       restaurantId,
  188 |     });
  189 |     const burger = await createMenuItemFull(ownerToken, food.id, "Burger", 12);
  190 |     control = {
  191 |       // Fixed, letters only: none of it can contain "e2e", "tester" or the
  192 |       // eater's digits whatever the run id is (it is hex, so it could).
  193 |       firstName: "Control",
  194 |       lastName: "Hollyhock",
  195 |       email: "control.hollyhock@restaunax-test.com",
  196 |       phone: generateSeedPhone(),
  197 |     };
  198 |     await createSeededOrder(
  199 |       ownerToken,
  200 |       restaurantId,
  201 |       { menuItemId: burger.id, name: "Burger", price: 12 },
  202 |       {
  203 |         firstName: control.firstName,
  204 |         lastName: control.lastName,
  205 |         customerEmail: control.email,
  206 |         customerPhone: control.phone,
  207 |       }
  208 |     );
  209 | 
  210 |     session = await loginViaUi(browser, tenant.email, tenant.password);
  211 |   });
  212 | 
  213 |   test.afterAll(async () => {
  214 |     // Leave nothing connected: disconnect the fake store, then remove the
  215 |     // tenant (which takes the connection and the order with it).
  216 |     if (ownerToken && restaurantId) {
  217 |       await apiRequestRaw<{ connections?: Array<{ id: string }> }>(
  218 |         "GET",
  219 |         `/api/marketplace/connections?restaurantId=${restaurantId}`,
  220 |         undefined,
  221 |         ownerToken
  222 |       )
  223 |         .then(async (res) => {
  224 |           for (const c of res.data?.connections ?? [])
  225 |             await apiRequestRaw(
  226 |               "DELETE",
  227 |               `/api/marketplace/connections/${c.id}`,
  228 |               undefined,
  229 |               ownerToken
  230 |             );
  231 |         })
  232 |         .catch(() => {});
  233 |     }
  234 |     if (adminToken && restaurantId)
  235 |       await deleteTestRestaurant(adminToken, restaurantId).catch((err) =>
  236 |         console.warn(
  237 |           `[marketplace-order] cleanup of restaurant ${restaurantId}:`,
  238 |           err
  239 |         )
  240 |       );
  241 |     if (session) await session.context.close().catch(() => {});
  242 |   });
  243 | 
  244 |   test.beforeEach(async () => {
  245 |     requireRelease("marketplaceOrders", backendPresent);
  246 |     requireRelease("marketplaceOrdersDashboard", dashboardPresent);
  247 |     await allure.label("feature", "Marketplace orders");
  248 |     await allure.label("severity", "critical");
  249 |     await page().setViewportSize(DESKTOP);
  250 |   });
  251 | 
  252 |   test("TC-2396: an Uber Eats order arrives with its badge, is accepted with 15 minutes (the marketplace is told), and goes Preparing → Ready → Picked Up", async () => {
  253 |     requireRelease("pauseAndUberEatsDashboard", launchWordsPresent);
  254 |     await allure.description(
  255 |       "The injected order is in the owner's Orders list with the Uber Eats source badge and the " +
  256 |         "'Dish not matched' mark. Its sheet shows the accept clock, 'From E2E Test Store', the " +
  257 |         "'Match dishes' notice and the 'Ready in' choices with one chosen; Refuse then opens a " +
  258 |         "window of reasons, and Back sends nothing. Accept with 15 min → " +
  259 |         "Confirmed; the fake marketplace got acceptOrder with prepMinutes 15 and no denyOrder. " +
  260 |         "Mark Preparing, then Ready: the Ready question is answered 'Yes, it's ready' " +
  261 |         "(pushOrderStatus READY_FOR_PICKUP reaches the marketplace), then Picked Up; nothing is " +
  262 |         "offered after that."
  263 |     );
  264 |     const market = createMarketplacesPage(page());
  265 |     const orders = createOwnerOrdersPage(page());
  266 | 
  267 |     await allure.step(
  268 |       "The order is in the list with the Uber Eats badge",
  269 |       async () => {
  270 |         await market.gotoOrders(restaurantId);
  271 |         await market.assertHasUberEatsRowBadge();
  272 |         await expect(market.uberEatsRow()).toHaveCount(1);
  273 |         // The e2e items' external ids match no menu item, so ingest sets
  274 |         // hasUnmappedItems and the row carries the "Dish not matched" mark.
> 275 |         await expect(market.dishNotMatchedChip()).toBeVisible();
      |                                                   ^ Error: expect(locator).toBeVisible() failed
  276 |       }
  277 |     );
  278 | 
  279 |     await allure.step(
  280 |       "It opens on a decision, with the choices from the server",
  281 |       async () => {
  282 |         await market.openUberEatsOrder();
  283 |         const sheet = orders.detailSheet();
  284 |         await expect(sheet).toBeVisible({ timeout: 20_000 });
  285 |         await expect(orders.statusChip()).toHaveText("Pending");
  286 |         await expect(sheet.getByText(/^Accept within /)).toBeVisible();
  287 |         await expect(sheet.getByText("From E2E Test Store")).toBeVisible();
  288 |         await expect(market.matchingNotice()).toBeVisible();
  289 |         await expect(market.matchDishesButton()).toBeVisible();
  290 |         // Not clicked: it closes the sheet and leaves for Store Settings →
  291 |         // Connections, which would cut the decision flow below.
  292 |         await expect(market.prepGroup()).toBeVisible();
  293 |         await expect(market.prepChip(15)).toBeVisible();
  294 |         await expect(
  295 |           market.prepGroup().locator('[role="radio"][aria-checked="true"]')
  296 |         ).toHaveCount(1);
  297 |         await expect(market.acceptButton()).toBeEnabled();
  298 |         // Before the decision there is no ordinary "Mark as" step.
  299 |         await expect(orders.markAsNextButton()).toHaveCount(0);
  300 |       }
  301 |     );
  302 | 
  303 |     await allure.step(
  304 |       "Refuse opens a window of reasons; Back sends nothing",
  305 |       async () => {
  306 |         await market.refuseButton().click();
  307 |         await expect(market.refuseDialog()).toBeVisible();
  308 |         await expect(market.refuseReason("Too busy")).toBeEnabled();
  309 |         await expect(market.refuseOrderButton()).toHaveCount(0);
  310 |         await market
  311 |           .refuseDialog()
  312 |           .getByRole("button", { name: "Back", exact: true })
  313 |           .click();
  314 |         await expect(market.refuseDialog()).toHaveCount(0);
  315 |         await expect(market.prepGroup()).toBeVisible();
  316 |         await expect(orders.statusChip()).toHaveText("Pending");
  317 |         expect(
  318 |           (await callsFor(injected.orderId)).filter(
  319 |             (c) => c.method === "denyOrder"
  320 |           )
  321 |         ).toHaveLength(0);
  322 |       }
  323 |     );
  324 | 
  325 |     await allure.step(
  326 |       "Accept with 15 minutes → Confirmed, and the marketplace is told",
  327 |       async () => {
  328 |         await market.prepChip(15).click();
  329 |         await expect(market.prepChip(15)).toHaveAttribute(
  330 |           "aria-checked",
  331 |           "true"
  332 |         );
  333 |         await market.acceptButton().click();
  334 |         await expect(orders.statusChip()).toHaveText("Confirmed", {
  335 |           timeout: 30_000,
  336 |         });
  337 |         await expect(market.acceptButton()).toHaveCount(0);
  338 |         const calls = await callsFor(injected.orderId);
  339 |         const accepts = calls.filter((c) => c.method === "acceptOrder");
  340 |         expect(accepts, JSON.stringify(calls)).toHaveLength(1);
  341 |         expect(accepts[0]?.args.prepMinutes).toBe(15);
  342 |         expect(calls.filter((c) => c.method === "denyOrder")).toHaveLength(0);
  343 |       }
  344 |     );
  345 | 
  346 |     await allure.step(
  347 |       "Preparing, then Ready — the marketplace is told ready for pickup",
  348 |       async () => {
  349 |         await expect(orders.markAsNextButton()).toHaveText("Mark as Preparing");
  350 |         await orders.clickMarkAsNext();
  351 |         await expect(orders.statusChip()).toHaveText("Preparing", {
  352 |           timeout: 30_000,
  353 |         });
  354 |         await expect(orders.markAsNextButton()).toHaveText("Mark as Ready");
  355 |         await orders.clickMarkAsNext();
  356 |         // Uber said nothing about cancelling (the fake answers no
  357 |         // eligibility), so the Ready question is asked (TC-2424 reads its
  358 |         // words).
  359 |         await expect(market.readyDialog()).toBeVisible();
  360 |         await market.readyYesButton().click();
  361 |         await expect(market.readyDialog()).toBeHidden();
  362 |         await expect(orders.statusChip()).toHaveText("Ready", {
  363 |           timeout: 30_000,
  364 |         });
  365 |         // Told in the background after the status is saved.
  366 |         await expect
  367 |           .poll(
  368 |             async () =>
  369 |               (await callsFor(injected.orderId)).filter(
  370 |                 (c) =>
  371 |                   c.method === "pushOrderStatus" &&
  372 |                   c.args.status === "READY_FOR_PICKUP"
  373 |               ).length,
  374 |             { timeout: 30_000 }
  375 |           )
```