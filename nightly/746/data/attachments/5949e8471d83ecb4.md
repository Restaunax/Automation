# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/api-addon-billing.spec.ts >> Add-on billing — Add-ons page, requests, refusals, RestauNax Team, payroll headcount (API) >> TC-896: the owner requests Menu TVs; HQ attaches it with 'Start the free trial'; it's on, the request is DONE and the owner is emailed
- Location: tests/dashboard/owner/api-addon-billing.spec.ts:713:7

# Error details

```
Error: expect(received).toMatchObject(expected)

- Expected  - 1
+ Received  + 1

  Object {
-   "canRequestAdd": true,
+   "canRequestAdd": false,
    "source": null,
  }
```

# Test source

```ts
  627 |           adminToken,
  628 |           "POST",
  629 |           `/requests/${id}/${action}`,
  630 |           {}
  631 |         );
  632 |         expect(r.status, `${action} on a waiting request`).toBe(409);
  633 |         expect(r.data.message).toBe(MSG.waitingForAccount);
  634 |       }
  635 |       expect(await hqFind("WAITING", id)).toMatchObject({ status: "WAITING" });
  636 |       expect(
  637 |         (await ownerAddonRequestCancelRaw(ownerToken, restaurantId, id)).status
  638 |       ).toBe(200);
  639 |       return;
  640 |     }
  641 |     const restaurantName = String(
  642 |       ((await hqFind("OPEN", id))?.restaurant as Rec).name
  643 |     );
  644 | 
  645 |     // No subscription on a throwaway restaurant: Attach is refused in words,
  646 |     // nothing is charged, and the request goes back to OPEN.
  647 |     const attach = await adminAddonsRaw(
  648 |       adminToken,
  649 |       "POST",
  650 |       `/requests/${id}/fulfil`,
  651 |       {
  652 |         offerTrial: true,
  653 |       }
  654 |     );
  655 |     expect(attach.status, JSON.stringify(attach.data)).toBe(400);
  656 |     expect(attach.data.message).toBe(MSG.noSubscription);
  657 |     expect(await hqFind("OPEN", id)).toMatchObject({
  658 |       status: "OPEN",
  659 |       handledAt: null,
  660 |     });
  661 |     expect(row(await rows(), "PAYROLL")).toMatchObject({
  662 |       source: null,
  663 |       pendingAdd: { id },
  664 |     });
  665 | 
  666 |     const done = await adminAddonsRaw(
  667 |       adminToken,
  668 |       "POST",
  669 |       `/requests/${id}/done`
  670 |     );
  671 |     expect(done.status, JSON.stringify(done.data)).toBe(200);
  672 |     expect(done.data).toMatchObject({
  673 |       data: { id, status: "DONE" },
  674 |       message: MSG.hqHandled,
  675 |     });
  676 |     const closed = await hqFind("CLOSED", id);
  677 |     expect(closed).toMatchObject({ status: "DONE" });
  678 |     expect(closed?.handledAt).toBeTruthy();
  679 |     expect(closed?.handledBy).not.toBeNull();
  680 |     expect(row(await rows(), "PAYROLL")).toMatchObject({
  681 |       source: null,
  682 |       pendingAdd: null,
  683 |     });
  684 |     // Handled once: a second Mark done is refused.
  685 |     expect(
  686 |       (await adminAddonsRaw(adminToken, "POST", `/requests/${id}/done`)).status
  687 |     ).toBe(409);
  688 | 
  689 |     if (!MAILPIT) {
  690 |       test.info().annotations.push({
  691 |         type: "skipped-assertion",
  692 |         description:
  693 |           "MAILPIT_BASE_URL not set — support alert and owner email not checked",
  694 |       });
  695 |       return;
  696 |     }
  697 |     const alert = await waitForEmail(SUPPORT_EMAIL, {
  698 |       subjectPattern: new RegExp(
  699 |         `^Add-on request: ${escapeRe(restaurantName)} wants `
  700 |       ),
  701 |       notBefore: asked,
  702 |       timeoutMs: 60_000,
  703 |     });
  704 |     expect(alert.subject).not.toMatch(/remove/);
  705 |     const mail = await waitForEmail(ownerEmail, {
  706 |       subjectPattern: DONE_SUBJECT,
  707 |       notBefore: asked,
  708 |       timeoutMs: 60_000,
  709 |     });
  710 |     expect(mail.html_body + mail.text_body).toContain(restaurantName);
  711 |   });
  712 | 
  713 |   test("TC-896: the owner requests Menu TVs; HQ attaches it with 'Start the free trial'; it's on, the request is DONE and the owner is emailed", async () => {
  714 |     requireAddonRequests(live);
  715 |     test.skip(
  716 |       !seedToken || !seedId,
  717 |       "OWNER_EMAIL / OWNER_PASSWORD not set (the seed restaurant)"
  718 |     );
  719 |     test.setTimeout(120_000);
  720 |     const before = await rows(seedToken, seedId);
  721 |     expect(
  722 |       before.subscriptionStatus,
  723 |       "the seed restaurant's subscription"
  724 |     ).toBe("ACTIVE");
  725 |     const tv = row(before, "MENU_TVS");
  726 |     expect(tv, "the seed restaurant has a Menu TVs row").toBeTruthy();
> 727 |     expect(tv).toMatchObject({ source: null, canRequestAdd: true });
      |                ^ Error: expect(received).toMatchObject(expected)
  728 |     const offer = tv!.offer as Rec;
  729 |     const addonId = String(offer.addonId);
  730 |     expect(await featuresOf(seedToken, seedId)).not.toContain("MENU_TVS");
  731 | 
  732 |     const sent = await request(seedToken, seedId, addonId, "ADD");
  733 |     expect(sent.status).toBe(201);
  734 |     const id = String(sent.data.id);
  735 |     const asked = new Date();
  736 |     const result = await fulfil(id, { offerTrial: true });
  737 |     expect(result).toMatchObject({
  738 |       id,
  739 |       status: "DONE",
  740 |       outcome: "added",
  741 |       endsAt: null,
  742 |     });
  743 |     // G4: the trial applies only when the add-on has one and this restaurant
  744 |     // hasn't used it for the feature (QA's catalog has no trialDays today).
  745 |     if (offer.trialDays && offer.trialEligible) {
  746 |       expect(result.trialEndsAt).toBeTruthy();
  747 |       expect(Date.parse(String(result.trialEndsAt))).toBeGreaterThan(
  748 |         Date.now()
  749 |       );
  750 |     } else {
  751 |       expect(result.trialEndsAt).toBeNull();
  752 |     }
  753 | 
  754 |     expect(await featuresOf(seedToken, seedId)).toContain("MENU_TVS");
  755 |     const after = row(await rows(seedToken, seedId), "MENU_TVS");
  756 |     expect(after).toMatchObject({
  757 |       source: "ADDON",
  758 |       activeAddonId: addonId,
  759 |       canRequestAdd: false,
  760 |       canRequestRemove: true,
  761 |       pendingAdd: null,
  762 |       endsAt: null,
  763 |     });
  764 |     expect(after?.activeInstanceId).toBeTruthy();
  765 |     expect(await hqFind("CLOSED", id)).toMatchObject({ status: "DONE" });
  766 |     // Already on: another ADD request is refused, not queued.
  767 |     const dup = await ownerAddonRequestRaw(seedToken, seedId, {
  768 |       addonId,
  769 |       kind: "ADD",
  770 |     });
  771 |     expect(dup.status).toBe(400);
  772 | 
  773 |     if (MAILPIT) {
  774 |       const mail = await waitForEmail(OWNER_EMAIL, {
  775 |         subjectPattern: DONE_SUBJECT,
  776 |         notBefore: asked,
  777 |         timeoutMs: 60_000,
  778 |       });
  779 |       expect(mail.subject).toMatch(/Menu TV|men[uú]/i);
  780 |     }
  781 |   });
  782 | 
  783 |   test("TC-786: a removal request keeps the add-on until the paid period ends; asking to keep it undoes the removal", async () => {
  784 |     requireAddonRequests(live);
  785 |     test.skip(
  786 |       !seedToken || !seedId,
  787 |       "OWNER_EMAIL / OWNER_PASSWORD not set (the seed restaurant)"
  788 |     );
  789 |     test.setTimeout(120_000);
  790 |     const tv = row(await rows(seedToken, seedId), "MENU_TVS");
  791 |     expect(tv, "TC-896 left Menu TVs on").toMatchObject({ source: "ADDON" });
  792 |     const addonId = String(tv!.activeAddonId);
  793 |     const inTrial = !!tv!.trialEndsAt;
  794 | 
  795 |     const sent = await request(seedToken, seedId, addonId, "REMOVE");
  796 |     expect(sent.status).toBe(201);
  797 |     const id = String(sent.data.id);
  798 |     expect(row(await rows(seedToken, seedId), "MENU_TVS")).toMatchObject({
  799 |       pendingRemove: { id },
  800 |       // Nothing changes until HQ does it.
  801 |       source: "ADDON",
  802 |       endsAt: null,
  803 |     });
  804 | 
  805 |     const asked = new Date();
  806 |     const removed = await fulfil(id);
  807 |     if (inTrial) {
  808 |       // In its free trial it goes now and nothing is charged.
  809 |       expect(removed).toMatchObject({ outcome: "removedNow", endsAt: null });
  810 |       expect(await featuresOf(seedToken, seedId)).not.toContain("MENU_TVS");
  811 |       test.info().annotations.push({
  812 |         type: "trial",
  813 |         description:
  814 |           "Menu TVs was in its trial, so the period-end removal and Keep weren't exercised",
  815 |       });
  816 |       return;
  817 |     }
  818 |     expect(removed).toMatchObject({
  819 |       outcome: "removalScheduled",
  820 |       status: "DONE",
  821 |     });
  822 |     const endsAt = String(removed.endsAt);
  823 |     expect(Date.parse(endsAt)).toBeGreaterThan(Date.now());
  824 |     // G5: still working until the end of the month already paid for.
  825 |     expect(await featuresOf(seedToken, seedId)).toContain("MENU_TVS");
  826 |     expect(row(await rows(seedToken, seedId), "MENU_TVS")).toMatchObject({
  827 |       source: "ADDON",
```