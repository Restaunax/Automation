# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/06b-orders-journey.spec.ts >> Owner — Orders journey (customer → owner) >> TC-253 @stripe: a customer's Stripe order reaches the owner with the same receipt, items, total and contact, and the owner works it to Picked Up
- Location: tests/dashboard/owner/06b-orders-journey.spec.ts:103:7

# Error details

```
Error: expect(received).not.toBeNaN()

Received: NaN

Call Log:
- Timeout 20000ms exceeded while waiting on the predicate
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
                      - textbox "John" [ref=e37]: Journey
                  - generic [ref=e38]:
                    - generic [ref=e39]: Last Name *
                    - generic [ref=e40]:
                      - img [ref=e41]
                      - textbox "Doe" [ref=e44]: Seed70059dc5
                - generic [ref=e45]:
                  - generic [ref=e46]:
                    - generic [ref=e47]: Email Address *
                    - generic [ref=e48]:
                      - img [ref=e49]
                      - textbox "john@example.com" [ref=e52]: journey_70059dc5@restaunax-test.com
                  - generic [ref=e53]:
                    - generic [ref=e54]: Phone Number *
                    - generic [ref=e55]:
                      - img [ref=e56]
                      - textbox "(555) 123-4567" [ref=e58]: (555) 262-9550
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
              - paragraph [ref=e151]: Order now and it will be ready for pickup around 2:36 PM ET, about 20 minutes after you order.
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
  1   | /**
  2   |  * 06b-orders-journey.spec.ts — the customer → owner through-lines (Layer 3).
  3   |  *
  4   |  * These are the only Orders tests that need a real Stripe checkout: one
  5   |  * browser context is an anonymous customer on Template Wind (`page`), the
  6   |  * other is the restored owner session (`ownerPage`), in the SAME test. They
  7   |  * prove the hand-off — "did the order the customer placed actually reach the
  8   |  * owner, with the same receipt / items / total / contact?" — which no amount
  9   |  * of API-seeded Orders-tab testing (06-orders.spec.ts) can prove.
  10  |  *
  11  |  * Kept in their own file so a Stripe/storefront hiccup fails here, not the
  12  |  * 30-test owner-UI file. Tagged @stripe in the title for targeted runs.
  13  |  */
  14  | 
  15  | import * as allure from "allure-js-commons";
  16  | import { test, expect } from "../../../fixtures/base";
  17  | import { createOwnerOrdersPage } from "../../../pages/dashboard/owner/OwnerOrdersPage";
  18  | import { createCustomerCheckoutPage } from "../../../pages/customer/CustomerCheckoutPage";
  19  | import {
  20  |   readSharedState,
  21  |   generateRunId,
  22  |   generateSeedPhone,
  23  |   generateSeedSurname,
  24  |   TEMPLATE_WIND_URL,
  25  | } from "../../../utils/testData";
  26  | import {
  27  |   apiLogin,
  28  |   refundOrderRaw,
  29  |   BACKEND_URL,
  30  | } from "../../../utils/apiHelper";
  31  | import { STRIPE_CARDS } from "../../../utils/stripeCards";
  32  | import { waitForEmail } from "../../../utils/emailHelper";
  33  | 
  34  | const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
  35  | const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";
  36  | const MAILPIT_BASE_URL = process.env.MAILPIT_BASE_URL ?? "";
  37  | 
  38  | const usd = (n: number) =>
  39  |   new Intl.NumberFormat("en-US", {
  40  |     style: "currency",
  41  |     currency: "USD",
  42  |     minimumFractionDigits: 2,
  43  |   }).format(n);
  44  | 
  45  | test.describe("Owner — Orders journey (customer → owner)", () => {
  46  |   test.skip(
  47  |     !OWNER_EMAIL || !OWNER_PASSWORD,
  48  |     "OWNER_EMAIL / OWNER_PASSWORD not set in .env"
  49  |   );
  50  |   test.skip(!TEMPLATE_WIND_URL, "TEMPLATE_WIND_URL not set");
  51  | 
  52  |   test.beforeEach(async () => {
  53  |     await allure.label("feature", "Owner Orders");
  54  |     await allure.label("severity", "critical");
  55  |   });
  56  | 
  57  |   /**
  58  |    * Guest pickup checkout on Template Wind with a real Stripe test card.
  59  |    * Returns the order id (from the confirmation URL) and the checkout total
  60  |    * as displayed to the customer right before paying.
  61  |    */
  62  |   const placeStripePickupOrder = async (
  63  |     page: import("@playwright/test").Page,
  64  |     customer: {
  65  |       firstName: string;
  66  |       lastName: string;
  67  |       email: string;
  68  |       phone: string;
  69  |     }
  70  |   ) => {
  71  |     const { restaurantId, menuItemId, menuItemName, menuItemPrice } =
  72  |       readSharedState();
  73  |     const checkoutPage = createCustomerCheckoutPage(page);
  74  |     await checkoutPage.seedCart(
  75  |       restaurantId,
  76  |       menuItemId,
  77  |       menuItemName,
  78  |       menuItemPrice
  79  |     );
  80  |     await checkoutPage.fillCustomerInfo(
  81  |       customer.firstName,
  82  |       customer.lastName,
  83  |       customer.email,
  84  |       customer.phone
  85  |     );
  86  |     await checkoutPage.selectPickup();
  87  |     await expect
  88  |       .poll(() => checkoutPage.readOrderTotal(), { timeout: 20_000 })
> 89  |       .not.toBeNaN();
      |            ^ Error: expect(received).not.toBeNaN()
  90  |     const checkoutTotal = await checkoutPage.readOrderTotal();
  91  |     await checkoutPage.clickProceedToPayment();
  92  |     await checkoutPage.assertPaymentSectionVisible();
  93  |     await checkoutPage.fillStripeCard(STRIPE_CARDS.VISA_SUCCESS);
  94  |     await checkoutPage.completeOrder();
  95  |     await page
  96  |       .getByRole("heading", { name: "Order Confirmed!" })
  97  |       .waitFor({ state: "visible", timeout: 30_000 });
  98  |     const orderId = page.url().match(/order-confirmation\/([^/?]+)/)?.[1] ?? "";
  99  |     expect(orderId).toBeTruthy();
  100 |     return { orderId, checkoutTotal, restaurantId, menuItemName };
  101 |   };
  102 | 
  103 |   test("TC-253 @stripe: a customer's Stripe order reaches the owner with the same receipt, items, total and contact, and the owner works it to Picked Up", async ({
  104 |     page,
  105 |     ownerPage,
  106 |   }) => {
  107 |     await allure.description(
  108 |       "THE through-line. Guest places a real pickup order on Template Wind (`page`); the owner " +
  109 |         "(`ownerPage`) opens it by id — same receipt #, 'Customer paid' equals the checkout total, " +
  110 |         "the item is listed, Customer Info shows the name/phone the customer typed — then finds it " +
  111 |         "in the grid by the customer's surname (exactly one row) and marks it Confirmed → Preparing → " +
  112 |         "Ready → Picked Up. Never searches by the confirmation page's 'Order #' — that is the DAILY " +
  113 |         "order number, not the permanent receipt."
  114 |     );
  115 |     const runId = generateRunId();
  116 |     const surname = generateSeedSurname(runId);
  117 |     const customer = {
  118 |       firstName: "Journey",
  119 |       lastName: surname,
  120 |       email: `journey_${runId}@restaunax-test.com`,
  121 |       phone: generateSeedPhone(),
  122 |     };
  123 | 
  124 |     const placed = await allure.step(
  125 |       "Customer completes a real Stripe pickup checkout",
  126 |       () => placeStripePickupOrder(page, customer)
  127 |     );
  128 |     await allure.parameter("orderId", placed.orderId);
  129 |     await allure.parameter("checkoutTotal", String(placed.checkoutTotal));
  130 | 
  131 |     const ordersPage = createOwnerOrdersPage(ownerPage);
  132 |     let receipt = "";
  133 | 
  134 |     await allure.step(
  135 |       "Owner opens the order — same money/items/contact",
  136 |       async () => {
  137 |         await ordersPage.gotoOrderDetail(placed.restaurantId, placed.orderId);
  138 |         receipt = await ordersPage.sheetReceiptNumber();
  139 |         expect(receipt).toBeTruthy();
  140 |         await allure.parameter("receiptNumber", receipt);
  141 |         // The detail sheet renders the server breakdown (RestauNax #999): a
  142 |         // card-paid order with no tender ends on "Total" ("Customer paid" is gone).
  143 |         await expect(ordersPage.moneyRow("Total")).toHaveText(
  144 |           usd(placed.checkoutTotal)
  145 |         );
  146 |         await expect(ordersPage.itemRow(placed.menuItemName)).toBeVisible();
  147 |         await expect(ordersPage.orderInfoValue("Payment Status:")).toHaveText(
  148 |           /COMPLETED/i
  149 |         );
  150 |         await ordersPage.openTab("Customer Info");
  151 |         await expect(ordersPage.customerInfoValue("Customer Name")).toHaveText(
  152 |           `${customer.firstName} ${customer.lastName}`
  153 |         );
  154 |         await expect(
  155 |           ordersPage.customerInfoValue("Phone Number")
  156 |         ).toContainText(customer.phone);
  157 |         await expect(ordersPage.customerInfoValue("Email Address")).toHaveText(
  158 |           customer.email
  159 |         );
  160 |         await ordersPage.closeOrderDetail();
  161 |       }
  162 |     );
  163 | 
  164 |     await allure.step("Owner finds it in the grid by surname", async () => {
  165 |       const { json } = await ordersPage.waitForManagementResponse(
  166 |         () => ordersPage.searchOrders(surname),
  167 |         (q) => q.get("search") === surname
  168 |       );
  169 |       expect(json.totalCount).toBe(1);
  170 |       expect(json.orders[0]?.id).toBe(placed.orderId);
  171 |       expect(json.orders[0]?.paymentStatus).toBe("COMPLETED");
  172 |       await expect(ordersPage.rowByReceipt(receipt)).toBeVisible({
  173 |         timeout: 15_000,
  174 |       });
  175 |     });
  176 | 
  177 |     await allure.step("Owner works the order to Picked Up", async () => {
  178 |       await ordersPage.gotoOrderDetail(placed.restaurantId, placed.orderId);
  179 |       for (const step of [
  180 |         { button: "Confirmed", status: "CONFIRMED" },
  181 |         { button: "Preparing", status: "PREPARING" },
  182 |         { button: "Ready", status: "READY" },
  183 |         { button: "Picked Up", status: "PICKED_UP" },
  184 |       ]) {
  185 |         await expect(ordersPage.markAsNextButton()).toHaveText(
  186 |           `Mark as ${step.button}`
  187 |         );
  188 |         const body = await ordersPage.waitForStatusPut(() =>
  189 |           ordersPage.clickMarkAsNext()
```