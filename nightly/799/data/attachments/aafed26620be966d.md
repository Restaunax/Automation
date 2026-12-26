# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/04c-menu-item-editor.spec.ts >> Owner — Menu builder, item wizard & item detail >> TC-305: the card star toggles featured and the Menu tab's Featured accordion reflects it
- Location: tests/dashboard/owner/04c-menu-item-editor.spec.ts:456:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 401
```

# Test source

```ts
  381 |     );
  382 |     const item = await createMenuItemFull(
  383 |       token,
  384 |       groupId,
  385 |       `Detail Nav ${runId}`,
  386 |       4.5,
  387 |       {
  388 |         description: "detail navigation",
  389 |       }
  390 |     );
  391 |     created[item.name] = item.id;
  392 |     const builder = createOwnerMenuPage(ownerPage);
  393 |     const detail = createMenuItemDetailPage(ownerPage);
  394 |     const wizard = createMenuItemWizardPage(ownerPage);
  395 |     await builder.gotoBuilder(restaurantId);
  396 |     await builder.activateCategory(CATEGORY);
  397 |     const builderUrl = ownerPage.url();
  398 | 
  399 |     await allure.step(
  400 |       "Card click opens the detail panel in place",
  401 |       async () => {
  402 |         await builder.openItemPanel(item.name);
  403 |         // No navigation any more — the builder stays underneath.
  404 |         expect(ownerPage.url()).toBe(builderUrl);
  405 |         const panel = builder.itemPanel(item.name);
  406 |         await expect(
  407 |           panel.getByRole("heading", { name: "$4.50", exact: true })
  408 |         ).toBeVisible();
  409 |         await expect(panel.getByText("detail navigation")).toBeVisible();
  410 |         await expect(
  411 |           builder.panelAction(item.name, "Preview as a customer sees it")
  412 |         ).toBeVisible();
  413 |         await expect(
  414 |           builder.panelAction(item.name, "Delete this item")
  415 |         ).toBeVisible();
  416 |       }
  417 |     );
  418 | 
  419 |     await allure.step("Edit Item opens the prefilled edit wizard", async () => {
  420 |       await builder.panelAction(item.name, "Edit Item").click();
  421 |       await expect(ownerPage).toHaveURL(
  422 |         new RegExp(
  423 |           `/groupId/${groupId}/itemId/${item.id}/edit\\?from=builder&cat=${groupId}`
  424 |         )
  425 |       );
  426 |       await wizard.waitForStep0();
  427 |       await expect(wizard.nameInput()).toHaveValue(item.name, {
  428 |         timeout: 15_000,
  429 |       });
  430 |       await ownerPage.goBack();
  431 |       await expect(builder.itemCard(item.name)).toBeVisible({
  432 |         timeout: 20_000,
  433 |       });
  434 |     });
  435 | 
  436 |     await allure.step(
  437 |       "A named panel action opens the full item page on that action",
  438 |       async () => {
  439 |         await builder.activateCategory(CATEGORY);
  440 |         await builder.openItemPanel(item.name);
  441 |         await builder
  442 |           .panelAction(item.name, "Preview as a customer sees it")
  443 |           .click();
  444 |         await expect(ownerPage).toHaveURL(
  445 |           new RegExp(
  446 |             `/groupId/${groupId}/itemId/${item.id}\\?from=builder&cat=${groupId}&action=preview`
  447 |           )
  448 |         );
  449 |         await expect(detail.previewDialog(item.name)).toBeVisible({
  450 |           timeout: 20_000,
  451 |         });
  452 |       }
  453 |     );
  454 |   });
  455 | 
  456 |   test("TC-305: the card star toggles featured and the Menu tab's Featured accordion reflects it", async ({
  457 |     ownerPage,
  458 |   }) => {
  459 |     await allure.description(
  460 |       "Builder card star → PATCH …/featured {featured:true} → 'Featured' badge on the card and the item listed " +
  461 |         "under the Menu tab's 'Featured Items' accordion; star again → badge gone."
  462 |     );
  463 |     const item = await createMenuItemFull(
  464 |       token,
  465 |       groupId,
  466 |       `Card Star ${runId}`,
  467 |       4.5
  468 |     );
  469 |     created[item.name] = item.id;
  470 |     const builder = createOwnerMenuPage(ownerPage);
  471 |     await builder.gotoBuilder(restaurantId);
  472 |     await builder.activateCategory(CATEGORY);
  473 |     const [on] = await Promise.all([
  474 |       ownerPage.waitForResponse(
  475 |         (r) =>
  476 |           /\/menu\/menu-items\/[^/]+\/featured/.test(r.url()) &&
  477 |           r.request().method() === "PATCH"
  478 |       ),
  479 |       builder.cardFeaturedButton(item.name).click(),
  480 |     ]);
> 481 |     expect(on.status()).toBe(200);
      |                         ^ Error: expect(received).toBe(expected) // Object.is equality
  482 |     await expect(builder.cardBadge(item.name, "Featured")).toBeVisible({
  483 |       timeout: 10_000,
  484 |     });
  485 | 
  486 |     const tab = createMenuAvailabilityPage(ownerPage);
  487 |     await tab.goto(restaurantId);
  488 |     await tab.assertLoaded();
  489 |     await expect(tab.featuredRow(item.name)).toBeVisible({ timeout: 15_000 });
  490 | 
  491 |     await builder.gotoBuilder(restaurantId);
  492 |     await builder.activateCategory(CATEGORY);
  493 |     const [off] = await Promise.all([
  494 |       ownerPage.waitForResponse(
  495 |         (r) =>
  496 |           /\/menu\/menu-items\/[^/]+\/featured/.test(r.url()) &&
  497 |           r.request().method() === "PATCH"
  498 |       ),
  499 |       builder.cardFeaturedButton(item.name).click(),
  500 |     ]);
  501 |     expect(off.status()).toBe(200);
  502 |     await expect(builder.cardBadge(item.name, "Featured")).toHaveCount(0);
  503 |   });
  504 | 
  505 |   // ── Item detail page ────────────────────────────────────────────────────
  506 | 
  507 |   test("TC-301: item detail Upload / Remove Image round-trip", async ({
  508 |     ownerPage,
  509 |   }) => {
  510 |     await allure.description(
  511 |       "Detail page 'Upload' → hidden file input → POST /upload/menu/item/picture/:id → 'Remove Image' shown; " +
  512 |         "'Remove Image' → confirm 'Yes, Remove' → DELETE …/picture → back to the upload-only overlay; " +
  513 |         "GET /menu/itemId/:id imageUrls goes truthy then null."
  514 |     );
  515 |     const item = await createMenuItemFull(
  516 |       token,
  517 |       groupId,
  518 |       `Detail Image ${runId}`,
  519 |       4.5
  520 |     );
  521 |     created[item.name] = item.id;
  522 |     const detail = createMenuItemDetailPage(ownerPage);
  523 |     await detail.goto(restaurantId, groupId, item.id);
  524 |     await expect(detail.title(item.name)).toBeVisible({ timeout: 20_000 });
  525 |     await expect(detail.uploadButton()).toBeVisible();
  526 | 
  527 |     const up = await detail.uploadImage(PNG_FIXTURE);
  528 |     expect(up).toBeLessThan(300);
  529 |     await expect(detail.removeImageButton()).toBeVisible({ timeout: 15_000 });
  530 |     expect((await getMenuItemApi(token, item.id)).imageUrls).toBeTruthy();
  531 | 
  532 |     const del = await detail.removeImage();
  533 |     expect(del).toBe(200);
  534 |     await expect(detail.removeImageButton()).toHaveCount(0, {
  535 |       timeout: 15_000,
  536 |     });
  537 |     await expect(detail.uploadButton()).toBeVisible();
  538 |     expect((await getMenuItemApi(token, item.id)).imageUrls ?? null).toBeNull();
  539 |   });
  540 | 
  541 |   test("TC-302: Delete on the detail page soft-deletes — card badged, hidden from the menu read, detail shows the inactive banner", async ({
  542 |     ownerPage,
  543 |   }) => {
  544 |     await allure.description(
  545 |       "Detail 'Delete' → confirm → DELETE /menu/menuItemId/:id (soft: isActive=false) → the builder card gets " +
  546 |         "the 'No longer available' badge, the merged-menu read (Menu tab / storefront) hides it, and opening " +
  547 |         "the detail URL directly shows 'This item is no longer available. All actions are disabled.' Skips " +
  548 |         "with a reason if this owner lacks the Delete button (DELETE_MENU_ITEM)."
  549 |     );
  550 |     const item = await createMenuItemFull(
  551 |       token,
  552 |       groupId,
  553 |       `Detail Delete ${runId}`,
  554 |       4.5
  555 |     );
  556 |     created[item.name] = item.id;
  557 |     const detail = createMenuItemDetailPage(ownerPage);
  558 |     const builder = createOwnerMenuPage(ownerPage);
  559 |     await detail.goto(restaurantId, groupId, item.id);
  560 |     await expect(detail.title(item.name)).toBeVisible({ timeout: 20_000 });
  561 |     if (
  562 |       !(await detail
  563 |         .deleteButton()
  564 |         .isVisible()
  565 |         .catch(() => false))
  566 |     ) {
  567 |       test.skip(
  568 |         true,
  569 |         "Owner has no Delete button on the item detail page (DELETE_MENU_ITEM not held)"
  570 |       );
  571 |     }
  572 |     const status = await detail.deleteItem(item.name);
  573 |     expect(status).toBe(200);
  574 |     expect((await getMenuItemRaw(token, item.id)).data.item?.isActive).toBe(
  575 |       false
  576 |     );
  577 | 
  578 |     await builder.gotoBuilder(restaurantId);
  579 |     await builder.activateCategory(CATEGORY);
  580 |     // The builder reads /restaurant/restaurantId/:id (inactive items included)
  581 |     // and marks the card "No longer available"; the merged-menu read hides it.
```