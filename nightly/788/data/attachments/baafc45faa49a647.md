# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: pos/22-reservation-deposits.spec.ts >> POS — Reservation deposits (phase 4) @reservations-phase4 >> TC-1268: without the add-on — rule reads answer readOnly, every write and staff route refuses
- Location: tests/pos/22-reservation-deposits.spec.ts:515:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 403
Received: 404
```

# Test source

```ts
  450 |       )
  451 |     );
  452 |     expect(quote).toEqual({
  453 |       depositsEnabled: false,
  454 |       amountCents: null,
  455 |       ruleId: null,
  456 |       refundWindowHours: 24,
  457 |     });
  458 |   });
  459 | 
  460 |   test("TC-1267: settings are validated; switching on needs a Stripe account that can take charges", async () => {
  461 |     const notReady = await putReservationSettingsOwnerRaw(
  462 |       ns.token,
  463 |       ns.restaurantId,
  464 |       {
  465 |         depositsEnabled: true,
  466 |       }
  467 |     );
  468 |     expect(notReady.status).toBe(400);
  469 |     expect(errorCode(notReady.data)).toBe("DEPOSIT_STRIPE_NOT_READY");
  470 | 
  471 |     for (const bad of [
  472 |       { depositRefundWindowHours: -1 },
  473 |       { depositRefundWindowHours: 721 },
  474 |       { depositRefundWindowHours: 2.5 },
  475 |       { depositPolicyNote: "x".repeat(501) },
  476 |       { depositPolicyNote: 5 },
  477 |       { depositUnpaidHoldMinutes: 4 },
  478 |       { depositUnpaidHoldMinutes: 61 },
  479 |       { depositPhoneBookingPayHours: 0 },
  480 |       { depositPhoneBookingPayHours: 169 },
  481 |     ]) {
  482 |       const res = await putReservationSettingsOwnerRaw(
  483 |         m.token,
  484 |         m.restaurantId,
  485 |         bad
  486 |       );
  487 |       expect(res.status, JSON.stringify(bad).slice(0, 60)).toBe(400);
  488 |       expect(errorCode(res.data)).toBe("RESERVATION_SETTINGS_INVALID_RANGE");
  489 |     }
  490 |     const ok = await putReservationSettingsOwnerRaw(m.token, m.restaurantId, {
  491 |       depositRefundWindowHours: 0,
  492 |       depositPolicyNote: "  ",
  493 |       depositUnpaidHoldMinutes: 60,
  494 |       depositPhoneBookingPayHours: 168,
  495 |     });
  496 |     expect(ok.status, msg(ok.data)).toBe(200);
  497 |     const s = unwrap(ok);
  498 |     expect(s.depositRefundWindowHours).toBe(0);
  499 |     expect(s.depositUnpaidHoldMinutes).toBe(60);
  500 |     expect(s.depositPhoneBookingPayHours).toBe(168);
  501 |     expect(s.depositsEnabled).toBe(true);
  502 |     const cleared = await putReservationSettingsOwnerRaw(
  503 |       m.token,
  504 |       m.restaurantId,
  505 |       {
  506 |         depositRefundWindowHours: 24,
  507 |         depositPolicyNote: "",
  508 |         depositUnpaidHoldMinutes: 15,
  509 |         depositPhoneBookingPayHours: null,
  510 |       }
  511 |     );
  512 |     expect(unwrap(cleared).depositPolicyNote).toBeNull();
  513 |   });
  514 | 
  515 |   test("TC-1268: without the add-on — rule reads answer readOnly, every write and staff route refuses", async () => {
  516 |     const read = await listDepositRulesRaw(bare.token, bare.restaurantId);
  517 |     expect(read.status).toBe(200);
  518 |     expect((read.data as any).readOnly).toBe(true);
  519 |     const write = await createDepositRuleRaw(
  520 |       bare.token,
  521 |       bare.restaurantId,
  522 |       BASE_RULE
  523 |     );
  524 |     expect(write.status).toBe(403);
  525 |     expect(errorCode(write.data)).toBe("RESERVATIONS_NOT_ENABLED");
  526 |     const at = new Date(Date.now() + 72 * HOUR).toISOString();
  527 |     const quote = await depositQuoteOwnerRaw(
  528 |       bare.token,
  529 |       bare.restaurantId,
  530 |       at,
  531 |       2
  532 |     );
  533 |     expect(quote.status).toBe(403);
  534 |     const posQuote = await depositQuoteTabletRaw(
  535 |       bare.tabletToken,
  536 |       bare.managerSession,
  537 |       at,
  538 |       2
  539 |     );
  540 |     expect(posQuote.status).toBe(403);
  541 |     const fake = "00000000-0000-4000-8000-000000000000";
  542 |     const refund = await refundDepositOwnerRaw(
  543 |       bare.token,
  544 |       bare.restaurantId,
  545 |       fake,
  546 |       {
  547 |         reason: "x",
  548 |       }
  549 |     );
> 550 |     expect(refund.status).toBe(403);
      |                           ^ Error: expect(received).toBe(expected) // Object.is equality
  551 |     const posRefund = await refundDepositTabletRaw(
  552 |       bare.tabletToken,
  553 |       bare.managerSession,
  554 |       fake,
  555 |       { reason: "x" }
  556 |     );
  557 |     expect(posRefund.status).toBe(403);
  558 |     const link = await sendDepositLinkOwnerRaw(
  559 |       bare.token,
  560 |       bare.restaurantId,
  561 |       fake
  562 |     );
  563 |     expect(link.status).toBe(403);
  564 |     const posSearch = await searchReservationsTabletRaw(
  565 |       bare.tabletToken,
  566 |       bare.managerSession,
  567 |       "anna"
  568 |     );
  569 |     expect(posSearch.status).toBe(403);
  570 |     const search = await searchReservationsOwnerRaw(
  571 |       bare.token,
  572 |       bare.restaurantId,
  573 |       "anna"
  574 |     );
  575 |     expect(search.status, msg(search.data)).toBe(200);
  576 |     expect((search.data as any).readOnly).toBe(true);
  577 |   });
  578 | 
  579 |   test("TC-1269: rules CRUD — create, list oldest first, partial update, delete, 404", async () => {
  580 |     const rid = m.restaurantId;
  581 |     const a = await createDepositRuleRaw(m.token, rid, {
  582 |       name: "Weekend",
  583 |       amountCents: 2500,
  584 |       amountType: "PER_BOOKING",
  585 |       minPartySize: 2,
  586 |       maxPartySize: 6,
  587 |       daysOfWeek: [5, 6],
  588 |       startTime: "17:00",
  589 |       endTime: "22:00",
  590 |     });
  591 |     expect(a.status, msg(a.data)).toBe(201);
  592 |     const rule = unwrap(a);
  593 |     expect(rule).toMatchObject({
  594 |       name: "Weekend",
  595 |       amountCents: 2500,
  596 |       amountType: "PER_BOOKING",
  597 |       minPartySize: 2,
  598 |       maxPartySize: 6,
  599 |       daysOfWeek: [5, 6],
  600 |       startTime: "17:00",
  601 |       endTime: "22:00",
  602 |       specificDates: [],
  603 |       active: true,
  604 |     });
  605 |     const b = unwrap(
  606 |       await createDepositRuleRaw(m.token, rid, { amountCents: 100 })
  607 |     );
  608 |     expect(b.amountType).toBe("PER_GUEST");
  609 |     expect(b.name).toBeNull();
  610 | 
  611 |     const list = unwrap(await listDepositRulesRaw(m.token, rid)) as any[];
  612 |     expect(list.map((r) => r.id)).toEqual([rule.id, b.id]);
  613 | 
  614 |     const updated = await updateDepositRuleRaw(m.token, rid, rule.id, {
  615 |       amountCents: 3000,
  616 |       active: false,
  617 |     });
  618 |     expect(updated.status, msg(updated.data)).toBe(200);
  619 |     expect(unwrap(updated).amountCents).toBe(3000);
  620 |     expect(unwrap(updated).active).toBe(false);
  621 |     expect(unwrap(updated).startTime).toBe("17:00");
  622 | 
  623 |     const missing = "00000000-0000-4000-8000-000000000000";
  624 |     for (const res of [
  625 |       await updateDepositRuleRaw(m.token, rid, missing, { amountCents: 500 }),
  626 |       await deleteDepositRuleRaw(m.token, rid, missing),
  627 |     ]) {
  628 |       expect(res.status).toBe(404);
  629 |       expect(errorCode(res.data)).toBe("DEPOSIT_RULE_NOT_FOUND");
  630 |     }
  631 |     // Another restaurant's rule is not mine to touch.
  632 |     const foreign = await updateDepositRuleRaw(
  633 |       t.token,
  634 |       t.restaurantId,
  635 |       rule.id,
  636 |       {
  637 |         amountCents: 500,
  638 |       }
  639 |     );
  640 |     expect(foreign.status).toBe(404);
  641 | 
  642 |     for (const id of [rule.id, b.id]) {
  643 |       const del = await deleteDepositRuleRaw(m.token, rid, id);
  644 |       expect(del.status, msg(del.data)).toBe(200);
  645 |     }
  646 |     expect(unwrap(await listDepositRulesRaw(m.token, rid))).toEqual([]);
  647 |   });
  648 | 
  649 |   test("TC-1270: bad rules name the field that's wrong", async () => {
  650 |     const cases: [Record<string, unknown>, string][] = [
```