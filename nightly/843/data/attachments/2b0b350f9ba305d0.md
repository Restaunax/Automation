# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/admin/supply-shop.spec.ts >> Admin — Supply shop >> TC-464: finalise refuses to move money without a final price, to comp without a reason, with a line in no package, and to invoice a tenant with no credit
- Location: tests/dashboard/admin/supply-shop.spec.ts:862:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "NEXT_INVOICE"
Received: "IMMEDIATE"
```

# Test source

```ts
  857  |     expect(batch!.status).toBe("EXPORTED");
  858  |     expect(batch!.exportCount).toBeGreaterThanOrEqual(1);
  859  |     expect(batch!.counts).toMatchObject({ inactive: 100, active: 0 });
  860  |   });
  861  | 
  862  |   test("TC-464: finalise refuses to move money without a final price, to comp without a reason, with a line in no package, and to invoice a tenant with no credit", async () => {
  863  |     await allure.description(
  864  |       "Both doors HQ has — POST /finalise (the dialog's) and the old per-line /fulfil, which now delegates " +
  865  |         "to finalise — refuse a charged line with no final price (400 FINAL_PRICE_REQUIRED) and a comp with no " +
  866  |         "reason (400 COMP_REASON_REQUIRED); finalise also refuses a set whose packages do not hold every line " +
  867  |         "exactly once (400 PACKAGE_MISMATCH). Nothing moves: the line stays PROOF_READY with no charge. " +
  868  |         "Invoicing a tenant with no credit is refused at placement (409 TERM_UNAVAILABLE)."
  869  |     );
  870  |     const owner = await ownerApi();
  871  |     const { order: orderF, checkout } = await placeSupplyOrderViaCart(
  872  |       owner,
  873  |       restaurantId,
  874  |       { variantId, quantity: 100, message: `negatives ${runId}` }
  875  |     );
  876  |     toCancel.push(orderF.id);
  877  |     const upload = await uploadSupplyArtworkRaw(
  878  |       adminToken,
  879  |       orderF.id,
  880  |       giftCardPassingPdf()
  881  |     );
  882  |     await sendSupplyProofRaw(
  883  |       adminToken,
  884  |       orderF.id,
  885  |       upload.data.data!.versionId
  886  |     );
  887  | 
  888  |     const draft = await getFinaliseDraftRaw(adminToken, {
  889  |       checkoutId: checkout.id,
  890  |     });
  891  |     expect(draft.status, JSON.stringify(draft.data)).toBe(200);
  892  |     const good = finaliseBodyFromDraft(draft.data.data, {
  893  |       unitPrice: 1.95,
  894  |       unitCost: 1.1,
  895  |       vendor: "Automation Vendor",
  896  |       vendorShipping: 12,
  897  |     });
  898  | 
  899  |     await allure.step("POST /finalise", async () => {
  900  |       const noPrice = await finaliseSupplyLinesRaw(adminToken, {
  901  |         ...good,
  902  |         lines: good.lines.map((l) => ({ ...l, unitPrice: null })),
  903  |       });
  904  |       expect(noPrice.status, JSON.stringify(noPrice.data)).toBe(400);
  905  |       expect(noPrice.data.code).toBe("FINAL_PRICE_REQUIRED");
  906  | 
  907  |       const noReason = await finaliseSupplyLinesRaw(adminToken, {
  908  |         ...good,
  909  |         lines: good.lines.map((l) => ({ ...l, comp: { reason: " " } })),
  910  |       });
  911  |       expect(noReason.status, JSON.stringify(noReason.data)).toBe(400);
  912  |       expect(noReason.data.code).toBe("COMP_REASON_REQUIRED");
  913  | 
  914  |       const strayLine = await finaliseSupplyLinesRaw(adminToken, {
  915  |         ...good,
  916  |         packages: good.packages.map((p) => ({ ...p, orderIds: [] })),
  917  |       });
  918  |       expect(strayLine.status, JSON.stringify(strayLine.data)).toBe(400);
  919  |       expect(strayLine.data.code).toBe("PACKAGE_MISMATCH");
  920  |     });
  921  | 
  922  |     await allure.step("The old per-line /fulfil", async () => {
  923  |       const noPrice = await fulfilSupplyOrderRaw(adminToken, orderF.id, {
  924  |         route: "PRINT_ORDER",
  925  |         vendor: "Automation Vendor",
  926  |         unitCost: 1.1,
  927  |       });
  928  |       expect(noPrice.status, JSON.stringify(noPrice.data)).toBe(400);
  929  |       expect(noPrice.data.code).toBe("FINAL_PRICE_REQUIRED");
  930  | 
  931  |       const noReason = await fulfilSupplyOrderRaw(adminToken, orderF.id, {
  932  |         route: "PRINT_ORDER",
  933  |         vendor: "Automation Vendor",
  934  |         unitCost: 1.1,
  935  |         comp: true,
  936  |       });
  937  |       expect(noReason.status, JSON.stringify(noReason.data)).toBe(400);
  938  |       expect(noReason.data.code).toBe("COMP_REASON_REQUIRED");
  939  |     });
  940  | 
  941  |     const untouched = await adminOrder(orderF.id);
  942  |     expect(untouched.status).toBe("PROOF_READY");
  943  |     expect(untouched.chargeId ?? null).toBeNull();
  944  |     expect(untouched.priceFinalizedAt ?? null).toBeNull();
  945  | 
  946  |     const invoice = await createSupplyOrderOnBehalfRaw(adminToken, {
  947  |       restaurantId,
  948  |       variantId,
  949  |       quantity: 100,
  950  |       brief: { message: `invoice ${runId}` },
  951  |       billing: "CHARGE",
  952  |       paymentTerm: "NEXT_INVOICE",
  953  |     });
  954  |     if (invoice.ok) {
  955  |       // QA gave this tenant credit (a subscribed OWNER2) — that is a valid world too.
  956  |       toCancel.push(invoice.data.data.id);
> 957  |       expect(invoice.data.data.paymentTerm).toBe("NEXT_INVOICE");
       |                                             ^ Error: expect(received).toBe(expected) // Object.is equality
  958  |     } else {
  959  |       // Not the caller's mistake but the tenant's state (no credit extended),
  960  |       // so the admin controller answers 409, not 400 (BAD_REQUEST_CODES).
  961  |       expect(invoice.status, JSON.stringify(invoice.data)).toBe(409);
  962  |       expect(invoice.data.code).toBe("TERM_UNAVAILABLE");
  963  |     }
  964  |   });
  965  | 
  966  |   test("TC-465: an owner can never comp their own order, and cannot claim the free tier on a $207 run — neither at the cart's checkout nor through the old commit", async () => {
  967  |     const owner = await ownerApi();
  968  |     const design = await createSupplyDesignOwnerRaw(owner, restaurantId, {
  969  |       variantId,
  970  |       name: `terms ${runId}`,
  971  |       brief: { message: `terms ${runId}` },
  972  |     });
  973  |     const draft = await createSupplyOrderOwnerRaw(owner, restaurantId, {
  974  |       variantId,
  975  |       quantity: 100,
  976  |       designId: design.data.data.id,
  977  |     });
  978  |     expect(draft.status, JSON.stringify(draft.data)).toBe(201);
  979  |     toCancel.push(draft.data.data.id);
  980  | 
  981  |     const comp = await commitSupplyOrderOwnerRaw(
  982  |       owner,
  983  |       restaurantId,
  984  |       draft.data.data.id,
  985  |       "COMP"
  986  |     );
  987  |     expect(comp.status, JSON.stringify(comp.data)).toBe(400);
  988  |     const free = await commitSupplyOrderOwnerRaw(
  989  |       owner,
  990  |       restaurantId,
  991  |       draft.data.data.id,
  992  |       "FREE_TIER"
  993  |     );
  994  |     // COMP is refused up front as a bad request (400); FREE_TIER reaches the
  995  |     // service, which refuses a $207 run as a state conflict (409).
  996  |     expect(free.status, JSON.stringify(free.data)).toBe(409);
  997  |     expect((free.data as { code?: string }).code).toBe("FREE_TIER_UNAVAILABLE");
  998  |     const still = await listSupplyOrdersOwnerRaw(owner, restaurantId);
  999  |     expect(
  1000 |       still.data.data.find((o) => o.id === draft.data.data.id)?.status
  1001 |     ).toBe("DRAFT");
  1002 | 
  1003 |     await allure.step(
  1004 |       "The cart's Place order takes only IMMEDIATE or NEXT_INVOICE",
  1005 |       async () => {
  1006 |         const added = await addSupplyCartItemRaw(owner, restaurantId, {
  1007 |           variantId,
  1008 |           quantity: 100,
  1009 |           designId: design.data.data.id,
  1010 |         });
  1011 |         expect(added.ok, JSON.stringify(added.data)).toBeTruthy();
  1012 |         for (const term of ["COMP", "FREE_TIER"] as const) {
  1013 |           const refused = await checkoutSupplyCartRaw(
  1014 |             owner,
  1015 |             restaurantId,
  1016 |             term
  1017 |           );
  1018 |           expect(
  1019 |             refused.status,
  1020 |             `${term}: ${JSON.stringify(refused.data)}`
  1021 |           ).toBe(400);
  1022 |         }
  1023 |         // Nothing was placed: the line is still in the cart.
  1024 |         const cart = await getSupplyCartRaw(owner, restaurantId);
  1025 |         expect(cart.data.data.lines).toHaveLength(1);
  1026 |         await emptySupplyCart(owner, restaurantId);
  1027 |       }
  1028 |     );
  1029 |   });
  1030 | 
  1031 |   test("TC-466: finalising an order twice mints nothing twice — one batch per order, by either door", async () => {
  1032 |     const draft = await getFinaliseDraftRaw(adminToken, { orderId: orderE.id });
  1033 |     const viaFinalise = draft.ok
  1034 |       ? await finaliseSupplyLinesRaw(
  1035 |           adminToken,
  1036 |           finaliseBodyFromDraft(draft.data.data, {
  1037 |             unitPrice: 1.95,
  1038 |             unitCost: 1.1,
  1039 |             vendor: "Continental BizMag",
  1040 |             vendorShipping: 12,
  1041 |           })
  1042 |         )
  1043 |       : draft;
  1044 |     expect(viaFinalise.ok, JSON.stringify(viaFinalise.data)).toBe(false);
  1045 |     const viaFulfil = await fulfilSupplyOrderRaw(adminToken, orderE.id, {
  1046 |       route: "PRINT_ORDER",
  1047 |       vendor: "Continental BizMag",
  1048 |       unitCost: 1.1,
  1049 |     });
  1050 |     expect(viaFulfil.status, JSON.stringify(viaFulfil.data)).toBe(409);
  1051 |     expect(viaFulfil.data.code).toBe("ALREADY_FULFILLED");
  1052 | 
  1053 |     const batches = await listGiftCardBatchesRaw(adminToken, restaurantId);
  1054 |     const forE = batches.data.data.filter(
  1055 |       (b) => b.supplyOrder?.orderNumber === orderE.orderNumber
  1056 |     );
  1057 |     expect(forE).toHaveLength(1);
```