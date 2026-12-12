# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/36-reservations-day-view-ui.spec.ts >> Owner — Reservations day view + settings (audit fixes) >> TC-1145: the date picker opens a chosen day; its rows show the red Allergy chip only on the allergy booking, with guest and staff notes visible @reservations-audit
- Location: tests/dashboard/owner/36-reservations-day-view-ui.spec.ts:305:7

# Error details

```
Error: locator.click: Error: strict mode violation: getByRole('dialog').getByRole('gridcell', { name: '2', exact: true }) resolved to 2 elements:
    1) <button tabindex="-1" type="button" role="gridcell" aria-colindex="4" aria-selected="false" data-timestamp="1796169600000" class="MuiButtonBase-root MuiPickersDay-root MuiPickersDay-dayWithMargin css-1tnyty0">2</button> aka getByRole('gridcell', { name: '2' }).first()
    2) <button tabindex="-1" type="button" role="gridcell" aria-colindex="2" aria-selected="false" data-timestamp="1793577600000" class="MuiButtonBase-root MuiPickersDay-root MuiPickersDay-dayWithMargin css-1tnyty0">2</button> aka getByRole('gridcell', { name: '2', exact: true }).nth(1)

Call log:
  - waiting for getByRole('dialog').getByRole('gridcell', { name: '2', exact: true })

```

# Page snapshot

```yaml
- generic [ref=e1]:
  - generic [ref=e3]:
    - generic [ref=e4]:
      - banner [ref=e5]:
        - generic [ref=e7]:
          - generic [ref=e8]:
            - generic [ref=e9]:
              - img [ref=e10]
              - generic [ref=e12]: LOCATION
            - generic "Automation Owner2 Store 3097344f — Miami — Reservations" [ref=e13]
          - generic [ref=e15]:
            - generic [ref=e17]:
              - img [ref=e18]
              - generic [ref=e20]:
                - paragraph [ref=e21]: Automation Owner2 Store 3097344f
                - generic [ref=e22]: Miami, FL
            - button "Account settings" [ref=e24] [cursor=pointer]:
              - generic [ref=e25]: A
            - button "Select Language" [ref=e27] [cursor=pointer]:
              - img [ref=e29]
              - text: EN
            - button [ref=e35] [cursor=pointer]:
              - img [ref=e36]
      - navigation "mailbox folders" [ref=e38]:
        - generic [ref=e40]:
          - button "Collapse sidebar" [ref=e42] [cursor=pointer]:
            - img [ref=e43]
          - generic [ref=e46]:
            - button "Today" [ref=e47] [cursor=pointer]:
              - img [ref=e49]
              - paragraph [ref=e51]: Today
            - button "Analytics" [ref=e52] [cursor=pointer]:
              - img [ref=e54]
              - paragraph [ref=e56]: Analytics
            - button "Orders" [ref=e57] [cursor=pointer]:
              - img [ref=e59]
              - paragraph [ref=e61]: Orders
            - button "Menu" [ref=e62] [cursor=pointer]:
              - img [ref=e64]
              - paragraph [ref=e66]: Menu
            - button "Customers" [ref=e67] [cursor=pointer]:
              - img [ref=e69]
              - paragraph [ref=e71]: Customers
            - button "Billing" [ref=e72] [cursor=pointer]:
              - img [ref=e74]
              - paragraph [ref=e76]: Billing
            - button "Image Library" [ref=e77] [cursor=pointer]:
              - img [ref=e79]
              - paragraph [ref=e81]: Image Library
            - button "Store Settings" [ref=e82] [cursor=pointer]:
              - img [ref=e84]
              - paragraph [ref=e86]: Store Settings
            - button "Store Operations" [ref=e88] [cursor=pointer]:
              - img [ref=e90]
              - paragraph [ref=e92]: Store Operations
              - img [ref=e94]
            - button "Job Applications" [ref=e96] [cursor=pointer]:
              - img [ref=e98]
              - paragraph [ref=e100]: Job Applications
            - 'button "Menu TVs Add-on: TV menu boards from your menu" [ref=e101] [cursor=pointer]':
              - img [ref=e103]
              - paragraph [ref=e105]: Menu TVs
              - 'img "Add-on: TV menu boards from your menu" [ref=e107]':
                - img [ref=e108]
            - button "Restaurant Staff" [ref=e110] [cursor=pointer]:
              - img [ref=e112]
              - paragraph [ref=e114]: Restaurant Staff
            - button "Books & taxes" [ref=e115] [cursor=pointer]:
              - img [ref=e117]
              - paragraph [ref=e119]: Books & taxes
            - 'button "RestauNax Voice Add-on: AI answers your phone" [ref=e120] [cursor=pointer]':
              - img [ref=e122]
              - paragraph [ref=e125]: RestauNax Voice
              - 'img "Add-on: AI answers your phone" [ref=e127]':
                - img [ref=e128]
            - button "Google reviews" [ref=e130] [cursor=pointer]:
              - img [ref=e132]
              - paragraph [ref=e134]: Google reviews
            - button "Promotions" [ref=e136] [cursor=pointer]:
              - img [ref=e138]
              - paragraph [ref=e140]: Promotions
              - img [ref=e142]
            - button "Gift cards" [ref=e144] [cursor=pointer]:
              - img [ref=e146]
              - paragraph [ref=e148]: Gift cards
            - button "Supply Shop" [ref=e149] [cursor=pointer]:
              - img [ref=e151]
              - paragraph [ref=e153]: Supply Shop
            - button "Social Media" [ref=e155] [cursor=pointer]:
              - img [ref=e157]
              - paragraph [ref=e159]: Social Media
              - img [ref=e161]
            - button "RestauNax Products" [ref=e163] [cursor=pointer]:
              - img [ref=e165]
              - paragraph [ref=e167]: RestauNax Products
          - button "Owner Settings" [ref=e170] [cursor=pointer]:
            - img [ref=e172]
            - paragraph [ref=e175]: Owner Settings
      - main [ref=e176]:
        - generic [ref=e178]:
          - img [ref=e179]
          - paragraph [ref=e181]:
            - generic [ref=e182]: "Managing:"
            - text: Automation Owner2 Store 3097344f
        - generic [ref=e184]:
          - generic [ref=e185]:
            - img [ref=e187]
            - heading "Reservations" [level=1] [ref=e189]
          - generic [ref=e190]:
            - tablist [ref=e194]:
              - tab "Bookings" [selected] [ref=e195] [cursor=pointer]
              - tab "Settings" [ref=e196] [cursor=pointer]
              - tab "Insights" [ref=e197] [cursor=pointer]
            - generic [ref=e198]:
              - generic [ref=e199]:
                - generic [ref=e200]:
                  - button "Previous day" [ref=e201] [cursor=pointer]:
                    - img [ref=e202]
                  - generic "Choose a day" [ref=e204]:
                    - group [ref=e205]:
                      - generic [ref=e206]:
                        - generic [ref=e207]:
                          - spinbutton "Week day" [ref=e208]: Sun
                          - text: ","
                        - spinbutton "Month" [ref=e210]: Nov
                        - generic [ref=e211]:
                          - spinbutton "Day" [ref=e212]: "29"
                          - text: ","
                        - spinbutton "Year" [ref=e214]: "2026"
                      - button "Choose date, selected date is Nov 29, 2026" [ref=e216] [cursor=pointer]:
                        - img [ref=e217]
                      - group
                      - textbox [ref=e219]: Sun, Nov 29, 2026
                  - button "Next day" [ref=e220] [cursor=pointer]:
                    - img [ref=e221]
                  - button "Today" [ref=e223] [cursor=pointer]:
                    - img [ref=e225]
                    - text: Today
                - generic [ref=e227]:
                  - button "Print day sheet" [disabled]:
                    - generic:
                      - img
                    - text: Print day sheet
                  - button "Add booking" [ref=e228] [cursor=pointer]:
                    - img [ref=e230]
                    - text: Add booking
              - generic [ref=e233]:
                - generic [ref=e234]:
                  - text: Reservations
                  - heading "0 parties · 0 guests" [level=6] [ref=e235]
                - generic [ref=e236]:
                  - text: Waiting
                  - heading "0" [level=6] [ref=e237]
                - generic [ref=e238]:
                  - text: Allergies
                  - heading "0" [level=6] [ref=e239]
                - generic [ref=e240]:
                  - text: Busiest time
                  - heading "—" [level=6] [ref=e241]
              - generic [ref=e242]:
                - generic [ref=e243]:
                  - generic [ref=e244]: Search this day
                  - generic [ref=e246]:
                    - img [ref=e248]
                    - textbox "Search this day" [ref=e250]:
                      - /placeholder: Guest name or phone
                    - group
                - generic [ref=e251]:
                  - generic [ref=e252]: Search all dates
                  - generic [ref=e254]:
                    - img [ref=e256]
                    - textbox "Search all dates" [ref=e258]:
                      - /placeholder: Name, phone or confirmation code
                    - group
                - generic [ref=e259]:
                  - generic [ref=e260]: Status
                  - generic [ref=e261]:
                    - combobox "All statuses" [ref=e262] [cursor=pointer]
                    - textbox: ALL
                    - img
                    - group
                - generic [ref=e263]:
                  - generic [ref=e264]: Type
                  - generic [ref=e265]:
                    - combobox "All types" [ref=e266] [cursor=pointer]
                    - textbox: ALL
                    - img
                    - group
              - paragraph [ref=e268]: No bookings for this day.
    - button "Open chat" [ref=e269] [cursor=pointer]:
      - img [ref=e270]
  - dialog [ref=e272]:
    - generic [ref=e276]:
      - generic [ref=e277]:
        - generic [ref=e278] [cursor=pointer]:
          - generic [ref=e280]: December 2026
          - button "calendar view is open, switch to year view" [ref=e281]:
            - img [ref=e282]
        - generic [ref=e284]:
          - button "Previous month" [ref=e285] [cursor=pointer]:
            - img [ref=e286]
          - button "Next month" [active] [ref=e289] [cursor=pointer]:
            - img [ref=e290]
      - grid "December 2026" [ref=e294]:
        - row "Sunday Monday Tuesday Wednesday Thursday Friday Saturday" [ref=e295]:
          - columnheader "Sunday" [ref=e296]: S
          - columnheader "Monday" [ref=e297]: M
          - columnheader "Tuesday" [ref=e298]: T
          - columnheader "Wednesday" [ref=e299]: W
          - columnheader "Thursday" [ref=e300]: T
          - columnheader "Friday" [ref=e301]: F
          - columnheader "Saturday" [ref=e302]: S
        - rowgroup [ref=e303]:
          - row "1 2 3 4 5" [ref=e304]:
            - gridcell
            - gridcell
            - gridcell "1" [ref=e305] [cursor=pointer]
            - gridcell "2" [ref=e306] [cursor=pointer]
            - gridcell "3" [ref=e307] [cursor=pointer]
            - gridcell "4" [ref=e308] [cursor=pointer]
            - gridcell "5" [ref=e309] [cursor=pointer]
          - row "6 7 8 9 10 11 12" [ref=e310]:
            - gridcell "6" [ref=e311] [cursor=pointer]
            - gridcell "7" [ref=e312] [cursor=pointer]
            - gridcell "8" [ref=e313] [cursor=pointer]
            - gridcell "9" [ref=e314] [cursor=pointer]
            - gridcell "10" [ref=e315] [cursor=pointer]
            - gridcell "11" [ref=e316] [cursor=pointer]
            - gridcell "12" [ref=e317] [cursor=pointer]
          - row "13 14 15 16 17 18 19" [ref=e318]:
            - gridcell "13" [ref=e319] [cursor=pointer]
            - gridcell "14" [ref=e320] [cursor=pointer]
            - gridcell "15" [ref=e321] [cursor=pointer]
            - gridcell "16" [ref=e322] [cursor=pointer]
            - gridcell "17" [ref=e323] [cursor=pointer]
            - gridcell "18" [ref=e324] [cursor=pointer]
            - gridcell "19" [ref=e325] [cursor=pointer]
          - row "20 21 22 23 24 25 26" [ref=e326]:
            - gridcell "20" [ref=e327] [cursor=pointer]
            - gridcell "21" [ref=e328] [cursor=pointer]
            - gridcell "22" [ref=e329] [cursor=pointer]
            - gridcell "23" [ref=e330] [cursor=pointer]
            - gridcell "24" [ref=e331] [cursor=pointer]
            - gridcell "25" [ref=e332] [cursor=pointer]
            - gridcell "26" [ref=e333] [cursor=pointer]
          - row "27 28 29 30 31" [ref=e334]:
            - gridcell "27" [ref=e335] [cursor=pointer]
            - gridcell "28" [ref=e336] [cursor=pointer]
            - gridcell "29" [ref=e337] [cursor=pointer]
            - gridcell "30" [ref=e338] [cursor=pointer]
            - gridcell "31" [ref=e339] [cursor=pointer]
            - gridcell
            - gridcell
```

# Test source

```ts
  270 |     ]);
  271 |     return res;
  272 |   };
  273 | 
  274 |   const dateOverrideRow = (dateText: string): Locator =>
  275 |     page
  276 |       .getByRole("row")
  277 |       .filter({ has: page.getByText(dateText, { exact: true }) });
  278 | 
  279 |   const rowEditButton = (row: Locator) =>
  280 |     row.getByRole("button", { name: "Edit", exact: true });
  281 |   const rowDeleteButton = (row: Locator, ariaLabel: string) =>
  282 |     row.getByRole("button", { name: ariaLabel, exact: true });
  283 | 
  284 |   // ── Shared ConfirmProvider dialog ─────────────────────────────────────────
  285 |   const confirmDialog = (title: string | RegExp) =>
  286 |     page.getByRole("dialog", { name: title });
  287 |   const confirmDialogButton = (title: string | RegExp, buttonName: string) =>
  288 |     confirmDialog(title).getByRole("button", { name: buttonName, exact: true });
  289 | 
  290 |   // ── Bookings panel (day view) ──────────────────────────────────────────────
  291 |   const addBookingButton = () =>
  292 |     page.getByRole("button", { name: "Add booking", exact: true });
  293 |   const bookingRow = (guestName: string): Locator =>
  294 |     page.getByRole("row").filter({ hasText: guestName });
  295 |   const bookingRowMenuButton = (guestName: string) =>
  296 |     bookingRow(guestName).getByTestId("booking-row-menu");
  297 |   // A row also carries a source chip ("Phone", data-testid booking-row-source)
  298 |   // and table chips before it; the status chip is the row's LAST chip.
  299 |   const bookingRowStatusChip = (guestName: string) =>
  300 |     bookingRow(guestName).locator(".MuiChip-label").last();
  301 | 
  302 |   const openBookingRowMenu = async (guestName: string) => {
  303 |     await bookingRowMenuButton(guestName).click();
  304 |     await page.getByRole("menu").waitFor({ state: "visible", timeout: 5_000 });
  305 |   };
  306 |   const cancelBookingMenuItem = () =>
  307 |     page.getByRole("menuitem", { name: "Cancel booking", exact: true });
  308 |   const confirmedMenuItem = () =>
  309 |     page.getByRole("menuitem", { name: "Guest confirmed", exact: true });
  310 |   const arrivedMenuItem = () =>
  311 |     page.getByRole("menuitem", { name: "Mark arrived", exact: true });
  312 | 
  313 |   /** Runs one of the row menu's one-tap status actions ("Guest confirmed",
  314 |    *  "Mark arrived") and returns the PATCH response. */
  315 |   const rowStatusAction = async (
  316 |     guestName: string,
  317 |     item: "Guest confirmed" | "Mark arrived"
  318 |   ) => {
  319 |     await openBookingRowMenu(guestName);
  320 |     const [res] = await Promise.all([
  321 |       page.waitForResponse(
  322 |         (r) =>
  323 |           /\/reservations\/[^/]+$/.test(r.url()) &&
  324 |           r.request().method() === "PATCH",
  325 |         { timeout: 15_000 }
  326 |       ),
  327 |       page.getByRole("menuitem", { name: item, exact: true }).click(),
  328 |     ]);
  329 |     return res;
  330 |   };
  331 | 
  332 |   // ── Day view extras (audit fixes) ──────────────────────────────────────────
  333 |   /** A row's red "Allergy" chip. */
  334 |   const bookingRowAllergyChip = (guestName: string) =>
  335 |     bookingRow(guestName).getByTestId("booking-row-allergy");
  336 |   const bookingRowGuestNotes = (guestName: string) =>
  337 |     bookingRow(guestName).getByTestId("booking-row-guest-notes");
  338 |   const bookingRowStaffNotes = (guestName: string) =>
  339 |     bookingRow(guestName).getByTestId("booking-row-staff-notes");
  340 |   const daySummary = () => page.getByTestId("booking-day-summary");
  341 |   const summaryValue = (
  342 |     item: "reservations" | "waitlist" | "allergies" | "busiest"
  343 |   ) => page.getByTestId(`booking-summary-${item}`);
  344 |   const searchInput = () => page.locator("#bookings-search");
  345 |   const emptySearchMessage = () =>
  346 |     page.getByText("No bookings on this day match your search.");
  347 |   const printDaySheetButton = () => page.getByTestId("booking-day-print");
  348 |   /** The day navigator's date field (MUI X DatePicker, "ddd, MMM D, YYYY"). */
  349 |   const dayPickerField = () =>
  350 |     page.getByRole("group", { name: "Choose a day" });
  351 |   const dayPickerOpenButton = () =>
  352 |     page.getByRole("button", { name: /Choose date/ });
  353 |   /** Picks `date`'s day from the open calendar (same month as shown —
  354 |    *  callers step months first if needed). */
  355 |   const pickDayInCalendar = async (date: Date) => {
  356 |     await dayPickerOpenButton().click();
  357 |     const dialog = page.getByRole("dialog");
  358 |     await dialog.waitFor({ state: "visible", timeout: 5_000 });
  359 |     const monthLabel = date.toLocaleString("en-US", {
  360 |       month: "long",
  361 |       year: "numeric",
  362 |     });
  363 |     for (let i = 0; i < 12; i++) {
  364 |       if (await dialog.getByText(monthLabel, { exact: true }).isVisible())
  365 |         break;
  366 |       await dialog.getByRole("button", { name: "Next month" }).click();
  367 |     }
  368 |     await dialog
  369 |       .getByRole("gridcell", { name: String(date.getDate()), exact: true })
> 370 |       .click();
      |        ^ Error: locator.click: Error: strict mode violation: getByRole('dialog').getByRole('gridcell', { name: '2', exact: true }) resolved to 2 elements:
  371 |     await dialog.waitFor({ state: "hidden", timeout: 5_000 });
  372 |   };
  373 | 
  374 |   const cancelBookingViaMenu = async (guestName: string) => {
  375 |     await openBookingRowMenu(guestName);
  376 |     await cancelBookingMenuItem().click();
  377 |     await confirmDialog("Cancel this booking?").waitFor({
  378 |       state: "visible",
  379 |       timeout: 5_000,
  380 |     });
  381 |     const [res] = await Promise.all([
  382 |       page.waitForResponse(
  383 |         (r) =>
  384 |           /\/reservations\/[^/]+$/.test(r.url()) &&
  385 |           r.request().method() === "PATCH",
  386 |         { timeout: 15_000 }
  387 |       ),
  388 |       confirmDialogButton("Cancel this booking?", "Cancel booking").click(),
  389 |     ]);
  390 |     return res;
  391 |   };
  392 | 
  393 |   // ── Phone booking dialog (ActionDialog, role=dialog) ───────────────────────
  394 |   const phoneBookingDialog = () =>
  395 |     page.getByRole("dialog", { name: "Add a phone booking" });
  396 |   const phoneBookingKindSelect = () => page.locator("#phone-booking-kind");
  397 |   const phoneBookingPartySizeInput = () =>
  398 |     page.locator("#phone-booking-party-size");
  399 |   const phoneBookingTimeInput = () => page.locator("#phone-booking-time");
  400 |   /** The phone-booking dialog prefills its date with the day the bookings
  401 |    *  list is showing — step the list forward to book a future day. */
  402 |   const nextDayButton = () => page.getByRole("button", { name: "Next day" });
  403 |   const phoneBookingNameInput = () => page.locator("#phone-booking-name");
  404 |   const phoneBookingPhoneInput = () => page.locator("#phone-booking-phone");
  405 |   const phoneBookingEmailInput = () => page.locator("#phone-booking-email");
  406 |   const phoneBookingNotesInput = () => page.locator("#phone-booking-notes");
  407 |   const phoneBookingSubmitButton = () =>
  408 |     page.getByTestId("phone-booking-submit");
  409 |   const phoneBookingDoneButton = () => page.getByTestId("phone-booking-done");
  410 |   const phoneBookingConfirmationCode = () =>
  411 |     page.getByTestId("phone-booking-confirmation-code");
  412 | 
  413 |   const setPhoneBookingDate = async (mmddyyyy: string) => {
  414 |     await dateSectionsFor("Date").click();
  415 |     await page.keyboard.type(mmddyyyy, { delay: 60 });
  416 |   };
  417 | 
  418 |   const submitPhoneBooking = async () => {
  419 |     const [res] = await Promise.all([
  420 |       page.waitForResponse(
  421 |         (r) =>
  422 |           /\/reservations$/.test(r.url()) && r.request().method() === "POST",
  423 |         { timeout: 15_000 }
  424 |       ),
  425 |       phoneBookingSubmitButton().click(),
  426 |     ]);
  427 |     return res;
  428 |   };
  429 | 
  430 |   // ── Snackbars ──────────────────────────────────────────────────────────────
  431 |   // ── Booking hours from business hours (2026-10-08) ─────────────────────────
  432 |   // The "Use my business hours" button only renders while the restaurant has
  433 |   // NO booking windows yet (ServicePeriodsPanel's empty state).
  434 |   const useBusinessHoursButton = () =>
  435 |     page.getByTestId("booking-hours-use-business-hours");
  436 |   const suggestionTable = () => page.getByTestId("booking-hours-suggestion");
  437 |   /** One day's row in the suggestion table, by full day name ("Monday"). */
  438 |   const suggestionRow = (dayName: string) =>
  439 |     suggestionTable()
  440 |       .getByRole("row")
  441 |       .filter({ has: page.getByRole("cell", { name: dayName, exact: true }) });
  442 |   const suggestNameInput = () => page.locator("#suggest-name");
  443 |   const suggestMaxPartiesInput = () => page.locator("#suggest-max-parties");
  444 |   const suggestSaveButton = () =>
  445 |     page.getByTestId("booking-hours-suggest-save");
  446 |   /** The form's advisory "outside your business hours" alert. */
  447 |   const periodHoursWarning = () =>
  448 |     page.getByTestId("period-form-hours-warning");
  449 | 
  450 |   // ── After a check is paid (2026-10-07) ─────────────────────────────────────
  451 |   /** A policy radio, by the start of its visible label (the accessible name
  452 |    *  also carries the help text). */
  453 |   const afterPaymentRadio = (labelStart: string) =>
  454 |     page.getByRole("radio", {
  455 |       name: new RegExp(`^${escapeRegExp(labelStart)}`),
  456 |     });
  457 | 
  458 |   // ── Insights sub-tab ───────────────────────────────────────────────────────
  459 |   const insightsSubTab = () =>
  460 |     page.getByRole("tab", { name: "Insights", exact: true });
  461 |   const insightsHeading = () =>
  462 |     page.getByRole("heading", { name: "How your tables turn" });
  463 |   const insightsRangeButton = (days: 7 | 30 | 90) =>
  464 |     page.getByRole("button", { name: `Last ${days} days`, exact: true });
  465 |   const bookingSourcesBlock = () => page.getByTestId("booking-sources");
  466 | 
  467 |   const gotoInsightsSubTab = async (restaurantId: string) => {
  468 |     await gotoTab(restaurantId);
  469 |     await assertLoaded();
  470 |     await insightsSubTab().click();
```