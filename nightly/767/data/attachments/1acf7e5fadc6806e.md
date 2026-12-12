# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-print-builders.spec.ts >> Owner — Print Shop builders API @print-builders >> TC-2332: the logo warning says exactly what happened — too small and left off, small and soft, unreadable, or fine — with the logo's width
- Location: tests/dashboard/owner/api-print-builders.spec.ts:515:7

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 1
+ Received  + 1

  Object {
-   "reason": "TOO_SMALL",
+   "reason": "SMALL",
    "recommendedWidthPx": 300,
    "widthPx": 140,
  }
```

# Test source

```ts
  452 |       );
  453 |       expect(readable.status, JSON.stringify(readable.data)).toBe(201);
  454 |       const unreadable = await uploadGalleryImageRaw(
  455 |         owner,
  456 |         restaurantId,
  457 |         {
  458 |           buffer: unreadablePng(),
  459 |           filename: "unreadable.png",
  460 |           mimeType: "image/png",
  461 |         },
  462 |         `Unreadable ${runId}`
  463 |       );
  464 |       expect(unreadable.status, JSON.stringify(unreadable.data)).toBe(201);
  465 |       const readableId = readable.data.image!.id;
  466 |       const unreadableId = unreadable.data.image!.id;
  467 | 
  468 |       // Both are this restaurant's photos to choose from.
  469 |       const listed = await listPrintPhotosRaw(owner, restaurantId, "gallery");
  470 |       expect(listed.status).toBe(200);
  471 |       expect(listed.data.data.photos.map((p) => p.id)).toEqual(
  472 |         expect.arrayContaining([readableId, unreadableId])
  473 |       );
  474 | 
  475 |       const broken = await postTableCardPreviewRaw(owner, restaurantId, {
  476 |         ...face,
  477 |         photo: { source: "gallery", id: unreadableId },
  478 |       });
  479 |       requireRelease(
  480 |         "cardPhotoUnreadable",
  481 |         broken.status !== 500,
  482 |         `preview → ${broken.status} ${broken.json ? JSON.stringify(broken.json) : ""}`
  483 |       );
  484 |       expect(
  485 |         broken.status,
  486 |         broken.json ? JSON.stringify(broken.json) : ""
  487 |       ).toBe(200);
  488 |       expect(broken.contentType).toContain("image/png");
  489 |       expect(isPng(broken.body)).toBe(true);
  490 |       expect(broken.headers.get("x-photo-quality")).toBe("BLOCK");
  491 | 
  492 |       const proof = await postTableCardsPdfRaw(owner, restaurantId, {
  493 |         ...ONE_SAME_CARD,
  494 |         ...CARD,
  495 |         proof: true,
  496 |         photo: { source: "gallery", id: unreadableId },
  497 |       });
  498 |       expect(proof.status, proof.json ? JSON.stringify(proof.json) : "").toBe(
  499 |         200
  500 |       );
  501 |       expect(isPdf(proof.body)).toBe(true);
  502 | 
  503 |       const fine = await postTableCardPreviewRaw(owner, restaurantId, {
  504 |         ...face,
  505 |         photo: { source: "gallery", id: readableId },
  506 |       });
  507 |       expect(fine.status, fine.json ? JSON.stringify(fine.json) : "").toBe(200);
  508 |       expect(isPng(fine.body)).toBe(true);
  509 |       expect(fine.headers.get("x-photo-quality")).toMatch(
  510 |         /^(OK|WARN_MINOR|WARN_MAJOR)$/
  511 |       );
  512 |     }
  513 |   );
  514 | 
  515 |   test(
  516 |     "TC-2332: the logo warning says exactly what happened — too small and left off, small and soft, unreadable, or fine — with the logo's width",
  517 |     { tag: ["@card-logo"] },
  518 |     async () => {
  519 |       await allure.description(
  520 |         "Production (2026-12): a restaurant's 140×56 px logo looked fine on its website but was left off " +
  521 |           "every table card, and the builder only said 'Your logo may print soft or could not be loaded'. " +
  522 |           "The setup's brandWarnings now carry `logoIssue`: the card prints the logo at least 1 in wide, so " +
  523 |           "300 px is the width to aim for. 140 px → TOO_SMALL (left off), 200 px → SMALL (printed, soft), " +
  524 |           "a file that can't be decoded → UNREADABLE (no width), 600 px → null. `lowResolutionLogo` stays " +
  525 |           "true whenever there is an issue, for older clients. The promo card builder's setup agrees. " +
  526 |           "Gated on `cardLogoIssue`."
  527 |       );
  528 |       test.setTimeout(180_000);
  529 |       const owner = await ownerToken();
  530 |       const setLogo = async (buffer: Buffer) => {
  531 |         const up = await uploadRestaurantLogoRaw(owner, restaurantId, {
  532 |           buffer,
  533 |           filename: "logo.png",
  534 |           mimeType: "image/png",
  535 |         });
  536 |         expect(up.status, JSON.stringify(up.data)).toBe(200);
  537 |       };
  538 |       const warnings = async () => {
  539 |         const res = await getTableCardSetupRaw(owner, restaurantId);
  540 |         expect(res.status, JSON.stringify(res.data)).toBe(200);
  541 |         return res.data.data.brandWarnings;
  542 |       };
  543 | 
  544 |       // A fresh restaurant has no logo: nothing to say about it.
  545 |       const none = await warnings();
  546 |       requireRelease("cardLogoIssue", "logoIssue" in none);
  547 |       expect(none.logoIssue).toBeNull();
  548 | 
  549 |       await setLogo(solidPng(140, 56));
  550 |       const tooSmall = await warnings();
  551 |       expect(tooSmall.lowResolutionLogo).toBe(true);
> 552 |       expect(tooSmall.logoIssue).toEqual({
      |                                  ^ Error: expect(received).toEqual(expected) // deep equality
  553 |         reason: "TOO_SMALL",
  554 |         widthPx: 140,
  555 |         recommendedWidthPx: 300,
  556 |       });
  557 |       const promo = await getPromoCardSetupRaw(owner, restaurantId);
  558 |       expect(promo.status).toBe(200);
  559 |       expect(promo.data.data.brandWarnings).toMatchObject({
  560 |         lowResolutionLogo: true,
  561 |         logoIssue: { reason: "TOO_SMALL", widthPx: 140 },
  562 |       });
  563 | 
  564 |       await setLogo(solidPng(200, 80));
  565 |       expect((await warnings()).logoIssue).toEqual({
  566 |         reason: "SMALL",
  567 |         widthPx: 200,
  568 |         recommendedWidthPx: 300,
  569 |       });
  570 | 
  571 |       await setLogo(unreadablePng(600, 240));
  572 |       const unreadable = await warnings();
  573 |       expect(unreadable.lowResolutionLogo).toBe(true);
  574 |       expect(unreadable.logoIssue).toEqual({
  575 |         reason: "UNREADABLE",
  576 |         widthPx: null,
  577 |         recommendedWidthPx: 300,
  578 |       });
  579 | 
  580 |       await setLogo(solidPng(600, 240));
  581 |       const fine = await warnings();
  582 |       expect(fine.lowResolutionLogo).toBe(false);
  583 |       expect(fine.logoIssue).toBeNull();
  584 |     }
  585 |   );
  586 | 
  587 |   test("TC-1124: the follow-us code always redirects — to the saved profile, else somewhere safe, never an error", async () => {
  588 |     await allure.description(
  589 |       "GET /q/follow/:restaurantId/:platform is printed on table cards, so it must never 4xx/5xx: the " +
  590 |         "restaurant's saved Instagram (TC-1122) is followed exactly, platform case-insensitive; a platform " +
  591 |         "with no link, an unknown platform, an unknown or malformed restaurant, and an unknown promo-card " +
  592 |         "token (/q/:token/follow) all still 302 — and never to the Instagram link of a restaurant that " +
  593 |         "did not ask for it."
  594 |     );
  595 |     for (const platform of ["INSTAGRAM", "instagram"]) {
  596 |       const res = await getRedirectRaw(`/q/follow/${restaurantId}/${platform}`);
  597 |       expect(res.status, platform).toBe(302);
  598 |       expect(res.location, platform).toBe(instagramUrl);
  599 |     }
  600 | 
  601 |     for (const path of [
  602 |       `/q/follow/${restaurantId}/FACEBOOK`,
  603 |       `/q/follow/${restaurantId}/MYSPACE`,
  604 |       `/q/follow/00000000-0000-4000-8000-000000000000/INSTAGRAM`,
  605 |       `/q/follow/not-a-restaurant/INSTAGRAM`,
  606 |       `/q/no-such-token-${runId}/follow`,
  607 |     ]) {
  608 |       const res = await getRedirectRaw(path);
  609 |       expect(res.status, path).toBe(302);
  610 |       expect(res.location, `${path} has somewhere to go`).toMatch(
  611 |         /^https?:\/\//
  612 |       );
  613 |       expect(res.location, path).not.toBe(instagramUrl);
  614 |     }
  615 |   });
  616 | 
  617 |   test("TC-1125: the promo card is a builder offered without the PROMO_CARDS feature, and the generic cart refuses it", async () => {
  618 |     await allure.description(
  619 |       "The catalog lists `promo-card` for a fresh restaurant (no PROMO_CARDS feature) as orderFlow BUILDER " +
  620 |         "/ builder promoCard, so it opens the builder page instead of the brief. Adding it through the " +
  621 |         "generic cart (/api/supply-shop/cart/items) with a design of its own is refused 409 " +
  622 |         "USE_PROMO_CARD_PAGE and the cart is unchanged. While the product is unlaunched on QA the owner's " +
  623 |         "door stops earlier (NOT_LAUNCHED), so the check goes through HQ's door — HQ shopping in the " +
  624 |         "restaurant's shop may order products that are not live yet."
  625 |     );
  626 |     const owner = await ownerToken();
  627 |     const catalog = await getSupplyCatalogOwnerRaw(owner, restaurantId);
  628 |     expect(catalog.status, JSON.stringify(catalog.data)).toBe(200);
  629 |     const promo = (catalog.data.data as unknown as CatalogRow[]).find(
  630 |       (p) => p.slug === PROMO_SLUG
  631 |     );
  632 |     expect(promo, `${PROMO_SLUG} is offered without PROMO_CARDS`).toBeTruthy();
  633 |     expect(promo!.orderFlow).toBe("BUILDER");
  634 |     expect(promo!.builder).toBe("promoCard");
  635 |     const variantId = promo!.variants[0]?.id;
  636 |     expect(variantId, "promo card has a variant").toBeTruthy();
  637 | 
  638 |     // Launched → the owner's own door; not launched → HQ's.
  639 |     const token = promo!.availability === "ORDER" ? owner : adminToken;
  640 |     await allure.parameter(
  641 |       "door",
  642 |       promo!.availability === "ORDER" ? "owner" : "HQ"
  643 |     );
  644 |     const design = await createSupplyDesignOwnerRaw(token, restaurantId, {
  645 |       variantId: variantId!,
  646 |       name: `Automation promo ${runId}`,
  647 |       brief: { message: `promo ${runId}` },
  648 |     });
  649 |     expect(design.ok, JSON.stringify(design.data)).toBe(true);
  650 | 
  651 |     const before = await getSupplyCartRaw(token, restaurantId);
  652 |     expect(before.status).toBe(200);
```