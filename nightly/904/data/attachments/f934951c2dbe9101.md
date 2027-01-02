# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-gift-card-disputes.spec.ts >> Gift card disputes — attributed to the holder (API + UI) >> TC-2049: the owner's Disputes screen shows the gift card and opens it
- Location: tests/dashboard/owner/api-gift-card-disputes.spec.ts:297:9

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.MuiPaper-outlined').filter({ hasText: 'Gift card ****-****-****-WB58' }).filter({ hasNot: locator('.MuiPaper-outlined').filter({ hasText: 'Gift card ****-****-****-WB58' }) })
Expected: visible
Timeout: 30000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 30000ms
  - waiting for locator('.MuiPaper-outlined').filter({ hasText: 'Gift card ****-****-****-WB58' }).filter({ hasNot: locator('.MuiPaper-outlined').filter({ hasText: 'Gift card ****-****-****-WB58' }) })

```

```yaml
- banner:
  - text: LOCATION Automation Owner2 Store 35442981gcdispute — Miami — Billing
  - button "Ask Naxi"
  - paragraph: Automation Owner2 Store 35442981gcdispute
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
  - paragraph: "Managing: Automation Owner2 Store 35442981gcdispute"
  - heading "Subscription Management" [level=4]
  - paragraph: View your subscription details, manage payments, and access billing history
  - heading "No Subscription Assigned" [level=5]
  - paragraph: Your restaurant has not been assigned a subscription plan yet. A subscription plan is required to access all platform features and services.
  - alert: What happens next? Contact your administrator or our support team to set up a subscription plan. Once assigned, you'll be able to complete payment setup and activate all features.
  - button "Contact Support"
```

# Test source

```ts
  216 |       await deactivateTabletDevice(adminToken, restaurantId, deviceId).catch(
  217 |         () => {}
  218 |       );
  219 |       await deleteTestRestaurant(adminToken, restaurantId).catch(() => {});
  220 |     });
  221 | 
  222 |     test.beforeEach(async () => {
  223 |       await allure.label("feature", "Owner gift cards");
  224 |       await allure.label("severity", "critical");
  225 |     });
  226 | 
  227 |     test("TC-2047: a stolen-card gift card purchase lands on the restaurant that holds the card", async () => {
  228 |       gate();
  229 |       expect(dispute.id, "dispute row has an id").toBeTruthy();
  230 |       const gc = dispute.giftCard as Rec;
  231 |       expect(gc.id).toBe(card.id);
  232 |       expect(isMaskedCode(String(gc.maskedCode)), String(gc.maskedCode)).toBe(
  233 |         true
  234 |       );
  235 | 
  236 |       const one = await apiRequestRaw<Rec>(
  237 |         "GET",
  238 |         `/api/disputes/${dispute.id}`,
  239 |         undefined,
  240 |         owner,
  241 |         { "X-Restaurant-Id": rid }
  242 |       );
  243 |       expect(one.status, JSON.stringify(one.data)).toBe(200);
  244 |       expect(dataOf(one.data).giftCard).toEqual(gc);
  245 |       expect(JSON.stringify(one.data)).not.toContain(card.code);
  246 | 
  247 |       const detail = await asOwner("GET", `/cards/${card.id}`);
  248 |       expect(detail.status, JSON.stringify(detail.data)).toBe(200);
  249 |       const d = dataOf(detail.data);
  250 |       expect(d.status).toBe("FROZEN");
  251 |       expect(d.freeze).toMatchObject({
  252 |         origin: "SYSTEM",
  253 |         reason: "FUNDING_DISPUTED",
  254 |         canLift: false,
  255 |       });
  256 |       const reasonText = String((d.freeze as Rec).reasonText ?? "");
  257 |       expect(reasonText).not.toBe("");
  258 |       expect(reasonText).not.toBe("FUNDING_DISPUTED");
  259 |       expect(looksLikeKey(reasonText), reasonText).toBe(false);
  260 |       expect(JSON.stringify(detail.data)).not.toContain(card.code);
  261 |     });
  262 | 
  263 |     test("TC-2048: the disputed money is on hold, not owed, and only RestauNax lifts it", async () => {
  264 |       gate();
  265 |       const s = await asOwner("GET", "/reports/summary");
  266 |       expect(s.status, JSON.stringify(s.data)).toBe(200);
  267 |       const sum = dataOf(s.data);
  268 |       // The restaurant sold this one card, so the figures are exact.
  269 |       const onHold = sum.onHold as Rec;
  270 |       expect(Number(onHold.amount)).toBe(60);
  271 |       expect(Number(onHold.count)).toBe(1);
  272 |       // Frozen by the system: held, not spendable.
  273 |       const card1 = dataOf((await asOwner("GET", `/cards/${card.id}`)).data);
  274 |       expect(card1.status).toBe("FROZEN");
  275 | 
  276 |       const lift = await asOwner("POST", `/cards/${card.id}/unfreeze`);
  277 |       expect(lift.status, JSON.stringify(lift.data)).toBe(403);
  278 |       expect(lift.data.code).toBe("FREEZE_NOT_LIFTABLE");
  279 |       expect(
  280 |         looksLikeKey(String(lift.data.error)),
  281 |         String(lift.data.error)
  282 |       ).toBe(false);
  283 |       const after = await asOwner("GET", `/cards/${card.id}`);
  284 |       expect(dataOf(after.data).status).toBe("FROZEN");
  285 | 
  286 |       // A freeze moves no money: the books still tie.
  287 |       // No month: the backend defaults to the restaurant's local month.
  288 |       const rf = await asOwner("GET", "/reports/roll-forward");
  289 |       expect(rf.status, JSON.stringify(rf.data)).toBe(200);
  290 |       expect(
  291 |         rollForwardTies(
  292 |           dataOf(rf.data) as Parameters<typeof rollForwardTies>[0]
  293 |         )
  294 |       ).toBe(true);
  295 |     });
  296 | 
  297 |     test("TC-2049: the owner's Disputes screen shows the gift card and opens it", async ({
  298 |       browser,
  299 |     }) => {
  300 |       gate();
  301 |       test.setTimeout(120_000);
  302 |       const { context, page } = await loginViaUi(
  303 |         browser,
  304 |         tenant!.ownerEmail,
  305 |         tenant!.ownerPassword
  306 |       );
  307 |       try {
  308 |         // The portal's Billing → Chargebacks: each dispute is a card (no rows,
  309 |         // no detail dialog); a gift card dispute names the masked card and,
  310 |         // in the portal, opens it in the Gift cards drawer.
  311 |         const gc = createOwnerGiftCardsPage(page);
  312 |         const masked = String((dispute.giftCard as Rec).maskedCode);
  313 |         const last4 = masked.slice(-4);
  314 |         await gc.gotoDisputes(rid);
  315 |         const disputeCard = gc.disputeCard(masked);
> 316 |         await expect(disputeCard).toBeVisible({ timeout: 30_000 });
      |                                   ^ Error: expect(locator).toBeVisible() failed
  317 |         await expect(disputeCard).toContainText("$60.00");
  318 |         await expect(disputeCard).not.toContainText(/order\s*#/i);
  319 |         // The server says the card is frozen: the "we froze it" line shows.
  320 |         await expect(disputeCard).toContainText(
  321 |           "We froze this card so its balance can't be spent while the bank decides."
  322 |         );
  323 |         expect(await page.content()).not.toContain(card.code);
  324 | 
  325 |         await gc.disputeOpenCard(masked).click();
  326 |         await expect(page).toHaveURL(/[?&]tab=gift-cards(&|$)/);
  327 |         await expect(page).toHaveURL(new RegExp(`[?&]card=${card.id}(&|$)`));
  328 |         await expect(gc.drawerCode()).toContainText(last4, { timeout: 15_000 });
  329 |         await expect(gc.freezeBanner()).toBeVisible();
  330 |         await expect(gc.unfreezeButton()).toBeHidden();
  331 |         await expect(gc.unfreezeBlocked()).toHaveText(
  332 |           "The bank flagged the payment that bought this card. RestauNax lifts this hold if the bank sides with you."
  333 |         );
  334 |       } finally {
  335 |         await context.close();
  336 |       }
  337 |     });
  338 |   }
  339 | );
  340 | 
```