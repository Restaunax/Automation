# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/22-promotion-send-spacing.spec.ts >> Owner — Promotion sends and the email spacing rule >> TC-2134: the send screen lists a recent RestauNax email and an upcoming holiday email beside the owner's own sends
- Location: tests/dashboard/owner/22-promotion-send-spacing.spec.ts:494:9

# Error details

```
TypeError: expect(received).toMatch(expected)

Matcher error: received value must be a string

Received has value: undefined
```

# Page snapshot

```yaml
- generic [ref=e2]:
  - banner [ref=e3]:
    - generic [ref=e5]:
      - generic [ref=e6]:
        - img [ref=e8] [cursor=pointer]
        - button "Affiliate Partner" [ref=e70] [cursor=pointer]
      - generic [ref=e71]:
        - button "Book a Demo" [ref=e72] [cursor=pointer]
        - button "Account settings" [ref=e74] [cursor=pointer]:
          - generic [ref=e75]: A
        - button "Select Language" [ref=e77] [cursor=pointer]:
          - img [ref=e79]
          - text: EN
        - button [ref=e85] [cursor=pointer]:
          - img [ref=e86]
  - generic [ref=e91]:
    - generic [ref=e92]:
      - heading "Welcome back, Auto" [level=1] [ref=e93]
      - paragraph [ref=e94]: What would you like to do today?
    - generic [ref=e95]:
      - button "My Restaurants View and manage your restaurant stores" [ref=e98] [cursor=pointer]:
        - generic [ref=e100]:
          - img [ref=e102]
          - generic [ref=e104]:
            - heading "My Restaurants" [level=2] [ref=e105]
            - paragraph [ref=e106]: View and manage your restaurant stores
      - button "Affiliate Program Join our affiliate partner program" [ref=e109] [cursor=pointer]:
        - generic [ref=e111]:
          - img [ref=e113]
          - generic [ref=e115]:
            - heading "Affiliate Program" [level=2] [ref=e116]
            - paragraph [ref=e117]: Join our affiliate partner program
    - generic [ref=e119]:
      - generic [ref=e120]:
        - heading "Need help getting started?" [level=6] [ref=e121]
        - paragraph [ref=e122]: Schedule a demo with our team to learn how to maximize your platform
      - button "Book a Demo" [ref=e123] [cursor=pointer]
```

# Test source

```ts
  466 | 
  467 |       if (MAILPIT_BASE_URL) {
  468 |         // A's group email was coupon 1 ("$3.00 off…"); this one is coupon 2.
  469 |         const email = await waitForEmail(custA.email, {
  470 |           notBefore: sentAt,
  471 |           subjectPattern: /10% off/,
  472 |           timeoutMs: 60_000,
  473 |         });
  474 |         expect(`${email.html_body}\n${email.text_body}`).toContain(
  475 |           coupon2.code
  476 |         );
  477 |       } else {
  478 |         test.info().annotations.push({
  479 |           type: "skipped-step",
  480 |           description: "MAILPIT_BASE_URL not set — email step skipped.",
  481 |         });
  482 |       }
  483 | 
  484 |       const preview = await audiencePreviewRaw(
  485 |         ownerToken,
  486 |         tenant.restaurantId,
  487 |         "all"
  488 |       );
  489 |       expect(preview.data.count).toBe(0);
  490 |       expect(preview.data.recentlyContactedCount).toBe(3);
  491 |       expect(preview.data.nextSendDate).toBe(nextSendDate);
  492 |     });
  493 | 
  494 |     test("TC-2134: the send screen lists a recent RestauNax email and an upcoming holiday email beside the owner's own sends", async () => {
  495 |       test.setTimeout(180_000);
  496 |       await allure.description(
  497 |         "HQ sends a holiday offer now and schedules another in 5 days, both offered only at this restaurant. A fourth customer gets the holiday email; the three the owner emailed are left out of it. The send screen's Recently sent to your customers shows the holiday email as RestauNax, for you and the owner's two sends as You, each with its people count; Coming up shows the scheduled holiday offer with its day."
  498 |       );
  499 |       const templateId = await anyMarketingTemplateId(adminToken);
  500 |       await addOptedInCustomer(ownerToken, tenant, `d_${runId}`);
  501 | 
  502 |       await allure.step("HQ sends one holiday offer now", async () => {
  503 |         const res = await createHolidayOfferRaw(adminToken, {
  504 |           name: holidayNow.name,
  505 |           code: holidayNow.code,
  506 |           restaurantIds: [tenant.restaurantId],
  507 |           templateId,
  508 |           sendNow: true,
  509 |         });
  510 |         holidayNow.eventId = res.data.event?.id ?? "";
  511 |         holidayNow.couponId = res.data.event?.couponId ?? "";
  512 |         expect(res.status, JSON.stringify(res.data)).toBe(201);
  513 |         expect(res.data.campaignError).toBeFalsy();
  514 |         holidayCampaignId = res.data.campaign?.id ?? "";
  515 |         expect(holidayCampaignId).toBeTruthy();
  516 | 
  517 |         await expect
  518 |           .poll(
  519 |             async () =>
  520 |               (await holidayCampaignRaw(adminToken, holidayCampaignId)).data
  521 |                 .campaign?.status,
  522 |             { timeout: 60_000, intervals: [2_000] }
  523 |           )
  524 |           .toBe("COMPLETED");
  525 |         const done = (await holidayCampaignRaw(adminToken, holidayCampaignId))
  526 |           .data.campaign;
  527 |         expect(done?.resultReason ?? null).toBeNull();
  528 |         expect(done?.totalEmailsSent).toBe(1);
  529 |         // The owner's three customers were inside the window.
  530 |         await expectHistoryRow(`h:${holidayCampaignId}`, {
  531 |           reached: 1,
  532 |           leftOut: 3,
  533 |           sentBy: "RestauNax, for you",
  534 |         });
  535 |       });
  536 | 
  537 |       await allure.step("HQ schedules another in 5 days", async () => {
  538 |         const res = await createHolidayOfferRaw(adminToken, {
  539 |           name: holidaySoon.name,
  540 |           code: holidaySoon.code,
  541 |           restaurantIds: [tenant.restaurantId],
  542 |           templateId,
  543 |           scheduledSendTime: new Date(
  544 |             Date.now() + 5 * 86_400_000
  545 |           ).toISOString(),
  546 |         });
  547 |         holidaySoon.eventId = res.data.event?.id ?? "";
  548 |         holidaySoon.couponId = res.data.event?.couponId ?? "";
  549 |         expect(res.status, JSON.stringify(res.data)).toBe(201);
  550 |       });
  551 | 
  552 |       const activity = (await customerEmailsRaw(ownerToken, scope())).data.data;
  553 |       expect(activity, "customer-emails").toBeTruthy();
  554 |       const recent = activity?.recent ?? [];
  555 |       const holidayRow = recent.find((r) => r.sendId === holidayCampaignId);
  556 |       expect(holidayRow?.sentBy).toBe("RESTAUNAX");
  557 |       expect(holidayRow?.sentByLabel).toBe("RestauNax, for you");
  558 |       expect(holidayRow?.recipients).toBe(1);
  559 |       const ownRows = recent.filter((r) => r.sentBy === "YOU");
  560 |       expect(ownRows.map((r) => r.sendId).sort()).toEqual(
  561 |         [send1Id, send2Id].sort()
  562 |       );
  563 |       const upcoming = activity?.upcoming.find(
  564 |         (u) => u.eventId === holidaySoon.eventId
  565 |       );
> 566 |       expect(upcoming?.sendDay).toMatch(DAY);
      |                                 ^ TypeError: expect(received).toMatch(expected)
  567 |       expect(upcoming?.sentByLabel).toBe("RestauNax, for you");
  568 | 
  569 |       const send = createOwnerSendToCustomersPage(page());
  570 |       await send.goto(tenant.restaurantId);
  571 |       await allure.step("Recently sent to your customers", async () => {
  572 |         // A row's title is the email's subject line.
  573 |         await expect(send.recentRow(holidayNow.name)).toContainText(
  574 |           `RestauNax, for you · ${people(1)}`
  575 |         );
  576 |         for (const row of ownRows) {
  577 |           await expect(send.recentRow(row.title)).toContainText(
  578 |             `You · ${people(row.recipients)}`
  579 |           );
  580 |         }
  581 |         await expect(
  582 |           send.recentRow(/./),
  583 |           "one row per send, nothing else"
  584 |         ).toHaveCount(3);
  585 |       });
  586 |       await allure.step("Coming up", async () => {
  587 |         await expect(send.upcomingRow(holidaySoon.name)).toContainText(
  588 |           `${holidaySoon.name} 15% off`
  589 |         );
  590 |         await expect(send.upcomingRow(holidaySoon.name)).toContainText(
  591 |           `${longDay(upcoming?.sendDay ?? "")} · RestauNax, for you`
  592 |         );
  593 |       });
  594 |     });
  595 | 
  596 |     test("TC-2135: the send screen shows how many will and won't get the send, and blocks when nobody is left", async () => {
  597 |       await allure.description(
  598 |         "All four customers are inside the window: This send reads 4 customers picked, 0 will get it, 4 won't get this one, with the warning naming the next send date, and Send is off. A fifth customer orders; after Refresh it reads 5 picked, 1 will get it, 4 won't, the warning is gone and Send to 1 customer is on."
  599 |       );
  600 |       const send = createOwnerSendToCustomersPage(page());
  601 |       await send.goto(tenant.restaurantId);
  602 |       await send.pickPromotion(deal.name);
  603 |       await send.pickSegment("All customers");
  604 | 
  605 |       await allure.step("nobody is left: the send is blocked", async () => {
  606 |         await send.expectPlan({
  607 |           picked: 4,
  608 |           willGet: 0,
  609 |           wontGet: 4,
  610 |           spacingDays,
  611 |         });
  612 |         await expect(send.blockedAlert()).toHaveText(
  613 |           `All of these customers got an email from you in the last ${spacingDays} days. You can send this from ${longDay(nextSendDate)}.`
  614 |         );
  615 |         await send.expectSendButton({ reach: 0, enabled: false });
  616 |       });
  617 | 
  618 |       await allure.step("one new customer: the send is open", async () => {
  619 |         await addOptedInCustomer(ownerToken, tenant, `e_${runId}`);
  620 |         await send.refreshAudience();
  621 |         await send.expectPlan({
  622 |           picked: 5,
  623 |           willGet: 1,
  624 |           wontGet: 4,
  625 |           spacingDays,
  626 |         });
  627 |         await expect(send.blockedAlert()).toHaveCount(0);
  628 |         await send.expectSendButton({ reach: 1, enabled: true });
  629 |       });
  630 |     });
  631 | 
  632 |     test("TC-2136: after a send the screen says it was sent and the Send button is off", async () => {
  633 |       await allure.description(
  634 |         "The owner sends the deal to All customers from the screen. The confirmation names the 1 customer who gets it and the 4 who won't. After Send: Sent to 1 customer at <time>, the 4 left out, and (on a test server) the test-environment note; the button reads Sent and is off; Recently sent to your customers gains the send as You."
  635 |       );
  636 |       const send = createOwnerSendToCustomersPage(page());
  637 |       await send.goto(tenant.restaurantId);
  638 |       await send.pickPromotion(deal.name);
  639 |       await send.pickSegment("All customers");
  640 |       await send.expectPlan({ picked: 5, willGet: 1, wontGet: 4, spacingDays });
  641 | 
  642 |       const wontGet = `4 won't get this one: they got an email from you in the last ${spacingDays} days`;
  643 |       const res = await send.send([
  644 |         "1 customer will get an email.",
  645 |         wontGet,
  646 |         "You can't unsend it.",
  647 |       ]);
  648 |       expect(res.status, JSON.stringify(res.body)).toBe(200);
  649 |       expect(res.body?.totalQueued).toBe(1);
  650 |       expect(res.body?.totalSkippedRecent).toBe(4);
  651 |       screenSendId = res.body?.campaignId ?? "";
  652 |       expect(screenSendId).toBeTruthy();
  653 | 
  654 |       await expect(send.sentAlert()).toContainText(
  655 |         /Sent to 1 customer at \d{1,2}:\d{2} (AM|PM)\./
  656 |       );
  657 |       await expect(send.sentAlert()).toContainText(wontGet);
  658 |       // QA is a test server; production shows no such note.
  659 |       const testNote =
  660 |         "Test environment: only the first 2 customers get the email. The others can be sent to again.";
  661 |       if (res.body?.isDevMode) {
  662 |         await expect(send.sentAlert()).toContainText(testNote);
  663 |       } else {
  664 |         await expect(send.sentAlert()).not.toContainText(testNote);
  665 |       }
  666 |       await send.expectSendButton("sent");
```