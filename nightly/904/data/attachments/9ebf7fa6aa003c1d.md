# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/25-promotion-scenarios.spec.ts >> Owner — promotion scenarios (dashboard → lima + wind) >> TC-867: @scenario S5 Day-of-week combo — valid only on another day it is not offered (lima, wind, public list); moved to today it is orderable
- Location: tests/dashboard/owner/25-promotion-scenarios.spec.ts:1382:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Deal not found', { exact: true })
Expected: visible
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 20000ms
  - waiting for getByText('Deal not found', { exact: true })

```

```yaml
- main:
  - navigation:
    - img "Boithok Khana Kitchen -"
    - button "Menu"
    - button "Catering"
    - button "Our Story"
    - button "Loyalty"
    - button "Events"
    - button "Gallery"
    - button "Contact"
    - button "More"
    - button "Log in"
    - button
  - button "Back to Menu"
  - heading "AUTO Scn Today combo e3181f67" [level=1]
  - text: Save 13% $15.99 $13.99 You save $2.00 Sat · From Jan 1
  - paragraph: Available Saturday at 12:00 AM
  - button "Schedule for later"
  - paragraph: Everything below is included.
  - group "AUTO Scn Rice Bowl e3181f67":
    - heading "AUTO Scn Rice Bowl e3181f67" [level=2]
    - text: ✓ Included
    - paragraph: AUTO Scn Rice Bowl e3181f67
    - paragraph: Automation promotion scenario item
  - group "AUTO Scn Fries e3181f67":
    - heading "AUTO Scn Fries e3181f67" [level=2]
    - text: ✓ Included
    - paragraph: AUTO Scn Fries e3181f67
    - paragraph: Automation promotion scenario item
  - paragraph: All set
  - paragraph: $13.99
  - button "Add deal to cart · $13.99" [disabled]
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
  1417 |       "SUNDAY",
  1418 |       "MONDAY",
  1419 |       "TUESDAY",
  1420 |       "WEDNESDAY",
  1421 |       "THURSDAY",
  1422 |       "FRIDAY",
  1423 |       "SATURDAY",
  1424 |     ];
  1425 |     const otherDay = DAYS[(DAYS.indexOf(today) + 1) % 7]!;
  1426 |     await allure.parameter(
  1427 |       "restaurant day",
  1428 |       `${today} ${now.hour}:${now.minute} ${tz}; first ${otherDay}, then ${today}`
  1429 |     );
  1430 | 
  1431 |     /** The page's own public deal list for the restaurant. */
  1432 |     const activeDeals = (r: Parameters<typeof isQuoteResponse>[0]) =>
  1433 |       r.request().method() === "GET" &&
  1434 |       new URL(r.url()).pathname ===
  1435 |         `/api/deals/restaurant/${restaurantId}/active` &&
  1436 |       r.status() === 200;
  1437 |     const listedIn = async (
  1438 |       res: Awaited<ReturnType<Page["waitForResponse"]>>
  1439 |     ) =>
  1440 |       (((await res.json()) as { deals?: { id: string }[] }).deals ?? []).map(
  1441 |         (d) => d.id
  1442 |       );
  1443 | 
  1444 |     try {
  1445 |       await allure.step(
  1446 |         `build it in the dashboard (${otherDay} only)`,
  1447 |         async () => {
  1448 |           await create.goto(restaurantId);
  1449 |           await create.pickCard("Combo price");
  1450 |           await create.pickItems(group, [riceBowl.name, fries.name]);
  1451 |           await create.setAmount("Combo price", "13.99");
  1452 |           await create.openRule("When?");
  1453 |           await create.dayChip(otherDay).click();
  1454 |           for (const d of DAYS)
  1455 |             await expect(create.dayChip(d)).toHaveAttribute(
  1456 |               "aria-pressed",
  1457 |               d === otherDay ? "true" : "false"
  1458 |             );
  1459 |           await create.setName(name);
  1460 |           await create.turnOnDealWhenSlotFree(() =>
  1461 |             waitForFreeDealSlot(token, restaurantId)
  1462 |           );
  1463 |           await create.expectSaved();
  1464 |         }
  1465 |       );
  1466 | 
  1467 |       const dealId = await allure.step("read back", async () => {
  1468 |         const deal = await savedDeal(name);
  1469 |         expect(deal.status).toBe("ACTIVE");
  1470 |         expect(deal.dealPrice).toBe(13.99);
  1471 |         expect(linesOf(deal)).toEqual([fixed(riceBowl), fixed(fries)]);
  1472 |         expect(deal.validDays).toEqual([otherDay]);
  1473 |         expect(deal.validTimeStart ?? null).toBeNull();
  1474 |         expect(deal.validTimeEnd ?? null).toBeNull();
  1475 |         return deal.id;
  1476 |       });
  1477 | 
  1478 |       await allure.step(
  1479 |         `not today: not offered on the public list, lima or wind`,
  1480 |         async () => {
  1481 |           const res = await getActiveDealsPublic(restaurantId, { v2: true });
  1482 |           expect(res.ok, JSON.stringify(res.data)).toBe(true);
  1483 |           expect(
  1484 |             (res.data.deals ?? []).map((d) => d.id),
  1485 |             "a deal valid on another day only is not listed"
  1486 |           ).not.toContain(dealId);
  1487 | 
  1488 |           const lima = createLimaStorefrontPage(page);
  1489 |           const limaDeals = createLimaDealPage(page);
  1490 |           const [limaList] = await Promise.all([
  1491 |             page.waitForResponse(activeDeals, { timeout: 30_000 }),
  1492 |             lima.gotoMenu(slug),
  1493 |           ]);
  1494 |           expect(await listedIn(limaList)).not.toContain(dealId);
  1495 |           // Positive control: the menu rendered after the list arrived.
  1496 |           await expect(lima.itemCard(riceBowl.name)).toBeVisible({
  1497 |             timeout: 30_000,
  1498 |           });
  1499 |           await expect(limaDeals.dealCard(name)).toHaveCount(0);
  1500 |           await limaDeals.gotoBuilder(slug, dealId);
  1501 |           await expect(page.getByText("Deal not found")).toBeVisible({
  1502 |             timeout: 20_000,
  1503 |           });
  1504 | 
  1505 |           const windMenu = createCustomerMenuPage(page);
  1506 |           const windDeals = createCustomerDealPage(page);
  1507 |           const [windList] = await Promise.all([
  1508 |             page.waitForResponse(activeDeals, { timeout: 30_000 }),
  1509 |             windMenu.goto(restaurantId),
  1510 |           ]);
  1511 |           expect(await listedIn(windList)).not.toContain(dealId);
  1512 |           await expect(windMenu.itemCard(riceBowl.name)).toBeVisible({
  1513 |             timeout: 30_000,
  1514 |           });
  1515 |           await expect(windDeals.dealCard(name)).toHaveCount(0);
  1516 |           await windDeals.gotoBuilder(restaurantId, dealId);
> 1517 |           await expect(windDeals.dealNotFound()).toBeVisible({
       |                                                  ^ Error: expect(locator).toBeVisible() failed
  1518 |             timeout: 20_000,
  1519 |           });
  1520 |         }
  1521 |       );
  1522 | 
  1523 |       await allure.step(`edit: ${today} only`, async () => {
  1524 |         const edit = await openEdit(ownerPage, name);
  1525 |         await edit.openRule("When?");
  1526 |         await edit.dayChip(otherDay).click();
  1527 |         await edit.dayChip(today).click();
  1528 |         await expect(edit.dayChip(today)).toHaveAttribute(
  1529 |           "aria-pressed",
  1530 |           "true"
  1531 |         );
  1532 |         await expect(edit.dayChip(otherDay)).toHaveAttribute(
  1533 |           "aria-pressed",
  1534 |           "false"
  1535 |         );
  1536 |         await saveEdit(ownerPage);
  1537 |         const deal = await getDealApi(token, dealId);
  1538 |         expect(deal.validDays).toEqual([today]);
  1539 |         const res = await getActiveDealsPublic(restaurantId, { v2: true });
  1540 |         expect(res.data.deals?.find((d) => d.id === dealId)?.availableNow).toBe(
  1541 |           true
  1542 |         );
  1543 |       });
  1544 | 
  1545 |       const want: ExpectedDealCheckout = {
  1546 |         dealId,
  1547 |         dealPrice: 13.99,
  1548 |         upcharge: 0,
  1549 |         regular: riceBowl.price + fries.price,
  1550 |       };
  1551 | 
  1552 |       await allure.step("lima: offered today → checkout", async () => {
  1553 |         const deals = await limaOpenDeal(page, name);
  1554 |         await expect(page.getByTestId("deal-availability-label")).toHaveCount(
  1555 |           0
  1556 |         );
  1557 |         await deals.completeFixedSteps();
  1558 |         await limaKeepShoppingToCheckout(page, quotes, name, want);
  1559 |       });
  1560 | 
  1561 |       await allure.step("wind: offered today → checkout", async () => {
  1562 |         const deals = await windOpenDeal(page, name);
  1563 |         await expect(deals.builderAvailabilityLabel()).toHaveCount(0);
  1564 |         await deals.completeFixedSteps();
  1565 |         await windKeepShoppingToCheckout(page, quotes, name, want);
  1566 |       });
  1567 |     } finally {
  1568 |       await cleanup(name);
  1569 |     }
  1570 |   });
  1571 | 
  1572 |   test("TC-870: @scenario S8 Chain combo built in the chain shell — the fan-out confirm, then the member location's lima and wind offer and price it", async ({
  1573 |     ownerPage,
  1574 |     page,
  1575 |   }) => {
  1576 |     test.setTimeout(SCENARIO_TEST_TIMEOUT_MS);
  1577 |     const state = readSharedState();
  1578 |     const chainGroupId = state.chainGroupId ?? "";
  1579 |     const locA = state.chainLocationAId ?? "";
  1580 |     const locAName = state.chainLocationAName ?? "";
  1581 |     // Lima addresses a chain by the CHAIN's slug and a location picker (a
  1582 |     // member's own slug does not resolve while the member is unpublished).
  1583 |     const chainSlug = state.chainSlug ?? "";
  1584 |     test.skip(
  1585 |       !chainGroupId || !locA || !locAName || !chainSlug,
  1586 |       "Automation Chain fixture (or its ordering slug) not available"
  1587 |     );
  1588 |     test.skip(
  1589 |       !ADMIN_EMAIL || !ADMIN_PASSWORD,
  1590 |       "ADMIN_EMAIL / ADMIN_PASSWORD needed (publish location A for lima, hard-delete the chain items)"
  1591 |     );
  1592 |     let admin = "";
  1593 |     const adminToken = () => admin;
  1594 |     admin = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
  1595 |     await allure.description(
  1596 |       "Chain menu: a per-run chain category with Wrap ($9) and Drink ($3). Build in the chain shell: Create promotion → Combo price → Wrap + Drink, $10.49 → Save and turn on asks 'Heads up — chain-wide change … This will affect all N locations' → Continue. Read back (chain list + deal): owned by the chain group, the two lines, $10.49. Edit in the chain shell: price → $10.99 (the confirm again). Location A on lima (the chain's slug → the location picker → Order here at A) and wind (?restaurantId=A) list it in Today's Deals; building it prices $10.99 at checkout, You're saving = $12 − $10.99."
  1597 |     );
  1598 |     await allure.parameter(
  1599 |       "location A",
  1600 |       `${locAName} ${locA} (lima: ${chainSlug} → pick the location)`
  1601 |     );
  1602 |     const name = promoName("Chain combo");
  1603 |     const group = "What's in the combo?";
  1604 |     const promos = createOwnerPromotionsPage(ownerPage);
  1605 |     const create = createOwnerCreatePromotionPage(ownerPage);
  1606 |     const quotes = trackQuotes(page);
  1607 |     const chainItems: Item[] = [];
  1608 |     let chainCategory = "";
  1609 |     const fanOut = ownerPage
  1610 |       .getByRole("dialog")
  1611 |       .filter({ hasText: "Heads up — chain-wide change" });
  1612 |     /** Clears "Don't ask again" for the fan-out confirm (session scoped). */
  1613 |     const resetFanOutConfirm = () =>
  1614 |       ownerPage.evaluate(() => {
  1615 |         for (const k of Object.keys(sessionStorage))
  1616 |           if (k.startsWith("restaunax:fanOutConfirm"))
  1617 |             sessionStorage.removeItem(k);
```