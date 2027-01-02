# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/37-reservations-phase4-ui.spec.ts >> Owner — Reservations phase 4 UI @reservations-phase4 >> TC-1224: Spanish spot check — cards, preview, chips and dialog
- Location: tests/dashboard/owner/37-reservations-phase4-ui.spec.ts:662:7

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for getByRole('menuitem', { name: 'Español' })
    - locator resolved to <li tabindex="-1" role="menuitem" class="MuiButtonBase-root MuiMenuItem-root MuiMenuItem-gutters MuiMenuItem-root MuiMenuItem-gutters css-4lcqu1">…</li>
  - attempting click action
    2 × waiting for element to be visible, enabled and stable
      - element is not stable
    - retrying click action
    - waiting 20ms
    - waiting for element to be visible, enabled and stable
    - element is visible, enabled and stable
    - scrolling into view if needed
    - done scrolling
    - performing click action
    - <html lang="en" data-mui-color-scheme="light">…</html> intercepts pointer events
  - retrying click action
    - waiting 100ms
    - waiting for element to be visible, enabled and stable
  - element was detached from the DOM, retrying

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - generic [ref=e4]:
    - banner [ref=e5]:
      - generic [ref=e7]:
        - generic [ref=e8]:
          - generic [ref=e9]:
            - img [ref=e10]
            - generic [ref=e12]: LOCATION
          - generic "Automation Owner2 Store 3475a08aui — Miami — Reservations" [ref=e13]
        - button "Ask Sizzle" [ref=e15] [cursor=pointer]:
          - img [ref=e16]
          - text: Ask Sizzle
        - generic [ref=e39]:
          - generic [ref=e41]:
            - img [ref=e42]
            - generic [ref=e44]:
              - paragraph [ref=e45]: Automation Owner2 Store 3475a08aui
              - generic [ref=e46]: Miami, FL
          - button "Account settings" [ref=e48] [cursor=pointer]:
            - generic [ref=e49]: A
          - button "Select Language" [ref=e51] [cursor=pointer]:
            - img [ref=e53]
            - text: EN
          - button [ref=e59] [cursor=pointer]:
            - img [ref=e60]
    - navigation "mailbox folders" [ref=e62]:
      - generic [ref=e64]:
        - button "Collapse sidebar" [ref=e66] [cursor=pointer]:
          - img [ref=e67]
        - generic [ref=e70]:
          - button "Today" [ref=e71] [cursor=pointer]:
            - img [ref=e73]
            - paragraph [ref=e75]: Today
          - button "Analytics" [ref=e76] [cursor=pointer]:
            - img [ref=e78]
            - paragraph [ref=e80]: Analytics
          - button "Orders" [ref=e81] [cursor=pointer]:
            - img [ref=e83]
            - paragraph [ref=e85]: Orders
          - button "Menu" [ref=e86] [cursor=pointer]:
            - img [ref=e88]
            - paragraph [ref=e90]: Menu
          - button "Customers" [ref=e91] [cursor=pointer]:
            - img [ref=e93]
            - paragraph [ref=e95]: Customers
          - button "Billing" [ref=e96] [cursor=pointer]:
            - img [ref=e98]
            - paragraph [ref=e100]: Billing
          - button "Image Library" [ref=e101] [cursor=pointer]:
            - img [ref=e103]
            - paragraph [ref=e105]: Image Library
          - button "Store Settings" [ref=e106] [cursor=pointer]:
            - img [ref=e108]
            - paragraph [ref=e110]: Store Settings
          - button "Store Operations" [ref=e112] [cursor=pointer]:
            - img [ref=e114]
            - paragraph [ref=e116]: Store Operations
            - img [ref=e118]
          - button "Job Applications" [ref=e120] [cursor=pointer]:
            - img [ref=e122]
            - paragraph [ref=e124]: Job Applications
          - 'button "Menu TVs Add-on: TV menu boards from your menu" [ref=e125] [cursor=pointer]':
            - img [ref=e127]
            - paragraph [ref=e129]: Menu TVs
            - 'img "Add-on: TV menu boards from your menu" [ref=e131]':
              - img [ref=e132]
          - button "Restaurant Staff" [ref=e134] [cursor=pointer]:
            - img [ref=e136]
            - paragraph [ref=e138]: Restaurant Staff
          - button "Books & taxes" [ref=e139] [cursor=pointer]:
            - img [ref=e141]
            - paragraph [ref=e143]: Books & taxes
          - 'button "RestauNax Voice Add-on: AI answers your phone" [ref=e144] [cursor=pointer]':
            - img [ref=e146]
            - paragraph [ref=e149]: RestauNax Voice
            - 'img "Add-on: AI answers your phone" [ref=e151]':
              - img [ref=e152]
          - button "Google reviews" [ref=e154] [cursor=pointer]:
            - img [ref=e156]
            - paragraph [ref=e158]: Google reviews
          - button "Promotions" [ref=e160] [cursor=pointer]:
            - img [ref=e162]
            - paragraph [ref=e164]: Promotions
            - img [ref=e166]
          - button "Gift cards" [ref=e168] [cursor=pointer]:
            - img [ref=e170]
            - paragraph [ref=e172]: Gift cards
          - button "Supply Shop" [ref=e173] [cursor=pointer]:
            - img [ref=e175]
            - paragraph [ref=e177]: Supply Shop
          - button "Social Media" [ref=e179] [cursor=pointer]:
            - img [ref=e181]
            - paragraph [ref=e183]: Social Media
            - img [ref=e185]
          - button "RestauNax Products" [ref=e187] [cursor=pointer]:
            - img [ref=e189]
            - paragraph [ref=e191]: RestauNax Products
        - button "Owner Settings" [ref=e194] [cursor=pointer]:
          - img [ref=e196]
          - paragraph [ref=e199]: Owner Settings
    - main [ref=e200]:
      - generic [ref=e202]:
        - img [ref=e203]
        - paragraph [ref=e205]:
          - generic [ref=e206]: "Managing:"
          - text: Automation Owner2 Store 3475a08aui
      - generic [ref=e208]:
        - generic [ref=e209]:
          - img [ref=e211]
          - heading "Reservations" [level=1] [ref=e213]
        - generic [ref=e214]:
          - tablist [ref=e218]:
            - tab "Bookings" [selected] [ref=e219] [cursor=pointer]
            - tab "Settings" [ref=e220] [cursor=pointer]
            - tab "Insights" [ref=e221] [cursor=pointer]
          - generic [ref=e222]:
            - generic [ref=e223]:
              - generic [ref=e224]:
                - button "Previous day" [ref=e225] [cursor=pointer]:
                  - img [ref=e226]
                - generic "Choose a day" [ref=e228]:
                  - group [ref=e229]:
                    - generic [ref=e230]:
                      - generic [ref=e231]:
                        - spinbutton "Week day" [ref=e232]: Mon
                        - text: ","
                      - spinbutton "Month" [ref=e234]: Dec
                      - generic [ref=e235]:
                        - spinbutton "Day" [ref=e236]: "28"
                        - text: ","
                      - spinbutton "Year" [ref=e238]: "2026"
                    - button "Choose date, selected date is Dec 28, 2026" [ref=e240] [cursor=pointer]:
                      - img [ref=e241]
                    - group
                    - textbox [ref=e243]: Mon, Dec 28, 2026
                - button "Next day" [ref=e244] [cursor=pointer]:
                  - img [ref=e245]
                - button "Today" [ref=e247] [cursor=pointer]:
                  - img [ref=e249]
                  - text: Today
              - generic [ref=e251]:
                - link "Watch how" [ref=e252] [cursor=pointer]:
                  - /url: https://qa.restaunax.com/help/reservations/manage-bookings-from-the-portal
                  - img [ref=e253]
                  - text: Watch how
                - button "Close this day" [ref=e255] [cursor=pointer]:
                  - img [ref=e257]
                  - text: Close this day
                - button "Print day sheet" [disabled]:
                  - generic:
                    - img
                  - text: Print day sheet
                - button "Add booking" [ref=e259] [cursor=pointer]:
                  - img [ref=e261]
                  - text: Add booking
            - generic [ref=e264]:
              - generic [ref=e265]:
                - text: Reservations
                - heading "0 parties · 0 guests" [level=6] [ref=e266]
              - generic [ref=e267]:
                - text: Waiting
                - heading "0" [level=6] [ref=e268]
              - generic [ref=e269]:
                - text: Allergies
                - heading "0" [level=6] [ref=e270]
              - generic [ref=e271]:
                - text: Busiest time
                - heading "—" [level=6] [ref=e272]
            - generic [ref=e273]:
              - generic [ref=e274]:
                - generic [ref=e275]: Search this day
                - generic [ref=e277]:
                  - img [ref=e279]
                  - textbox "Search this day" [ref=e281]:
                    - /placeholder: Guest name or phone
                  - group
              - generic [ref=e282]:
                - generic [ref=e283]: Search all dates
                - generic [ref=e285]:
                  - img [ref=e287]
                  - textbox "Search all dates" [ref=e289]:
                    - /placeholder: Name, phone or confirmation code
                  - group
              - generic [ref=e290]:
                - generic [ref=e291]: Status
                - generic [ref=e292]:
                  - combobox "All statuses" [ref=e293] [cursor=pointer]
                  - textbox: ALL
                  - img
                  - group
              - generic [ref=e294]:
                - generic [ref=e295]: Type
                - generic [ref=e296]:
                  - combobox "All types" [ref=e297] [cursor=pointer]
                  - textbox: ALL
                  - img
                  - group
            - paragraph [ref=e299]: No bookings for this day.
  - generic "Ask Sizzle"
```

# Test source

```ts
  567 |     await expect(results).toBeHidden();
  568 |     await page.getByTestId("bookings-cross-search").fill("zzznobody");
  569 |     await expect(page.getByText("No bookings found on any date.")).toBeVisible({
  570 |       timeout: 10_000,
  571 |     });
  572 |     await page.getByTestId("bookings-cross-search").fill("");
  573 |   });
  574 | 
  575 |   test("TC-1223: phone dialog — a matching rule shows the server's amount; with no match, Require deposit ($X) is exactly what the server charges", async () => {
  576 |     await openSeededDay();
  577 |     const page = session.page;
  578 |     // Rule match (party of 2 → $40).
  579 |     await rp.addBookingButton().click();
  580 |     await expect(rp.phoneBookingDialog()).toBeVisible();
  581 |     await expect(
  582 |       rp
  583 |         .phoneBookingDialog()
  584 |         .getByRole("button", { name: "Cancel", exact: true })
  585 |     ).toHaveCount(1);
  586 |     await rp.phoneBookingTimeInput().fill("20:00");
  587 |     await expect(
  588 |       page.getByTestId("phone-booking-deposit-matched")
  589 |     ).toContainText("$40.00");
  590 |     await shot("15-phone-matched");
  591 |     await rp.phoneBookingNameInput().fill(`Phone Match ${runId}`);
  592 |     await rp.phoneBookingPhoneInput().fill(phone());
  593 |     const res = await rp.submitPhoneBooking();
  594 |     expect(res.status()).toBe(201);
  595 |     await expect(page.getByTestId("phone-booking-deposit-due")).toContainText(
  596 |       "$40.00"
  597 |     );
  598 |     await shot("16-phone-deposit-due");
  599 |     await rp.phoneBookingDoneButton().click();
  600 | 
  601 |     // No rule matches: every active rule asks for a bigger party.
  602 |     const rules = unwrap(
  603 |       await listDepositRulesRaw(t.token, t.restaurantId)
  604 |     ) as any[];
  605 |     for (const r of rules)
  606 |       await updateDepositRuleRaw(t.token, t.restaurantId, r.id, {
  607 |         minPartySize: 6,
  608 |       });
  609 |     await createDepositRuleRaw(t.token, t.restaurantId, {
  610 |       amountCents: 7500,
  611 |       amountType: "PER_BOOKING",
  612 |       minPartySize: 12,
  613 |     });
  614 |     // Largest for a party of 2: max($20 × 2, $75 flat) = $75.
  615 |     const at = atSeeded("21:00");
  616 |     const quote = unwrap(
  617 |       await depositQuoteOwnerRaw(t.token, t.restaurantId, at, 2)
  618 |     );
  619 |     expect(quote.amountCents).toBeNull();
  620 | 
  621 |     await rp.addBookingButton().click();
  622 |     await expect(rp.phoneBookingDialog()).toBeVisible();
  623 |     await rp.phoneBookingTimeInput().fill("21:00");
  624 |     const tick = page.getByTestId("phone-booking-require-deposit");
  625 |     await expect(tick).toBeVisible();
  626 |     const label = page.getByText(/Require deposit \(\$[\d.]+\)/);
  627 |     await expect(label).toHaveText("Require deposit ($75.00)");
  628 |     await shot("17-phone-require-deposit");
  629 |     const guest = `Phone Tick ${runId}`;
  630 |     await rp.phoneBookingNameInput().fill(guest);
  631 |     await rp.phoneBookingPhoneInput().fill(phone());
  632 |     await tick.locator("input").check();
  633 |     const created = await rp.submitPhoneBooking();
  634 |     expect(created.status()).toBe(201);
  635 |     const body = await created.json();
  636 |     expect(
  637 |       body.data.deposit.amountCents,
  638 |       "server charge = dashboard's promise"
  639 |     ).toBe(7500);
  640 |     await expect(page.getByTestId("phone-booking-deposit-due")).toContainText(
  641 |       "$75.00"
  642 |     );
  643 |     await rp.phoneBookingDoneButton().click();
  644 | 
  645 |     // Without the tick, nothing is due.
  646 |     await rp.addBookingButton().click();
  647 |     await rp.phoneBookingTimeInput().fill("21:15");
  648 |     await rp.phoneBookingNameInput().fill(`Phone NoTick ${runId}`);
  649 |     await rp.phoneBookingPhoneInput().fill(phone());
  650 |     const plain = await rp.submitPhoneBooking();
  651 |     expect((await plain.json()).data.deposit ?? null).toBeNull();
  652 |     await rp.phoneBookingDoneButton().click();
  653 | 
  654 |     const found = unwrap(
  655 |       await searchReservationsOwnerRaw(t.token, t.restaurantId, guest)
  656 |     );
  657 |     expect(
  658 |       (Array.isArray(found) ? found : found.reservations)[0].deposit.status
  659 |     ).toBe("PENDING");
  660 |   });
  661 | 
  662 |   test("TC-1224: Spanish spot check — cards, preview, chips and dialog", async () => {
  663 |     const page = session.page;
  664 |     // The real selector: the account's saved language wins over localStorage.
  665 |     const pickLanguage = async (current: RegExp, name: string) => {
  666 |       await page.getByRole("button", { name: current }).first().click();
> 667 |       await page.getByRole("menuitem", { name }).click();
      |                                                  ^ TimeoutError: locator.click: Timeout 15000ms exceeded.
  668 |     };
  669 |     await page.goto(
  670 |       `/restaurant/restaurantId/${t.restaurantId}/restaurantManagement?tab=reservations`
  671 |     );
  672 |     await pickLanguage(/language/i, "Español");
  673 |     try {
  674 |       await page.getByRole("tab", { name: "Configuración" }).click();
  675 |       await expect(page.getByTestId("deposits-card")).toContainText(
  676 |         /dep[oó]sito/i
  677 |       );
  678 |       const card = page.getByTestId("deposits-card");
  679 |       expect(await card.innerText()).not.toMatch(
  680 |         /Deposit rules|Add rule|What the guest sees/
  681 |       );
  682 |       expect(
  683 |         await page.getByTestId("online-waitlist-card").innerText()
  684 |       ).not.toMatch(/Let guests join/);
  685 |       expect(
  686 |         await page.getByTestId("server-rotation-card").innerText()
  687 |       ).not.toMatch(/Suggest which server/);
  688 |       await shot("18-spanish-settings");
  689 | 
  690 |       await page.getByRole("tab", { name: "Reservas del día" }).click();
  691 |       await page.getByTestId("bookings-cross-search").fill("Chip");
  692 |       const results = page.getByTestId("bookings-search-results");
  693 |       const chip = results
  694 |         .getByRole("row")
  695 |         .filter({ hasText: "Paid Chip" })
  696 |         .getByTestId("booking-row-deposit");
  697 |       await expect(chip).toBeVisible({ timeout: 10_000 });
  698 |       expect(await chip.innerText()).not.toMatch(/^Paid/);
  699 |       // Longer Spanish labels keep their amount: nothing clipped.
  700 |       const due = results
  701 |         .getByRole("row")
  702 |         .filter({ hasText: "Due Chip" })
  703 |         .getByTestId("booking-row-deposit");
  704 |       await expect(due).toHaveText("Depósito pendiente $40");
  705 |       const clipped = await due
  706 |         .locator(".MuiChip-label")
  707 |         .evaluate((el) => el.scrollWidth > el.clientWidth);
  708 |       expect(clipped).toBe(false);
  709 |       await shot("19-spanish-bookings");
  710 |     } finally {
  711 |       await apiRequestRaw(
  712 |         "PATCH",
  713 |         "/api/users/me/locale",
  714 |         { locale: "en", source: "clear" },
  715 |         t.token
  716 |       );
  717 |       await page.evaluate(() => localStorage.setItem("i18nextLng", "en"));
  718 |       await page.reload();
  719 |     }
  720 |   });
  721 | });
  722 | 
```