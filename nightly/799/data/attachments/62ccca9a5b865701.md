# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/admin/affiliate-commission.spec.ts >> HQ — Affiliate commission plan >> TC-1109: program defaults save and pre-fill the next approval
- Location: tests/dashboard/admin/affiliate-commission.spec.ts:222:9

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('dialog').filter({ hasText: 'Status and commission plan' })
Expected: visible
Timeout: 10000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 10000ms
  - waiting for getByRole('dialog').filter({ hasText: 'Status and commission plan' })

```

```yaml
- banner:
  - img
  - button "Restaurant"
  - button "Affiliate Partner"
  - button "Book a Demo"
  - button "Account settings": R
  - button "Select Language":
    - img
    - text: EN
  - button
- button "People":
  - paragraph: People
- button "Restaurant":
  - paragraph: Restaurant
- button "Finance":
  - paragraph: Finance
- button "Marketing":
  - paragraph: Marketing
- button "Analytics":
  - paragraph: Analytics
- button "Cards & Codes":
  - paragraph: Cards & Codes
- button "Operations":
  - paragraph: Operations
- button "System":
  - paragraph: System
- tabpanel:
  - heading "Affiliate Management" [level=1]
  - paragraph: Manage affiliate partners, payments, and commission tracking
  - button "Export"
  - button "Refresh"
  - separator
  - heading "Affiliate Overview" [level=6]
  - paragraph: Total Affiliates
  - heading "115" [level=4]
  - paragraph: Pending Applications
  - heading "55" [level=4]
  - heading "Payment Overview" [level=6]
  - paragraph: Total Paid
  - heading "$0.00" [level=4]
  - paragraph: Unpaid commission
  - heading "$0.00" [level=4]
  - tablist:
    - tab "Affiliate Management" [selected]
    - tab "Pending Payments"
    - tab "Payment History"
    - tab "Analytics"
    - tab "Program defaults"
  - heading "Total Affiliates" [level=6]
  - heading "115" [level=3]
  - paragraph: 55 pending applications
  - heading "Active Affiliates" [level=6]
  - heading "8" [level=3]
  - paragraph: 7% of total
  - heading "Commission earned" [level=6]
  - heading "$679.80" [level=3]
  - paragraph: $0.00 paid out
  - heading "Total Referrals" [level=6]
  - heading "3" [level=3]
  - paragraph: 0.0 avg per affiliate
  - textbox "Search by name, email, or tag...": auto-commission-feb4c4c3
  - button
  - combobox "All"
  - table:
    - rowgroup:
      - row "Name Email Referral Tag Status Referrals Earned Actions":
        - columnheader "Name":
          - button "Name"
        - columnheader "Email"
        - columnheader "Referral Tag"
        - columnheader "Status":
          - button "Status"
        - columnheader "Referrals":
          - button "Referrals"
        - columnheader "Earned"
        - columnheader "Actions"
    - rowgroup:
      - row "Auto Commission feb4c4c3 auto-commission-feb4c4c3@demomailtrap.co auto-commission-feb4c4c3 Pending 0 $0.00 View Details Edit Status & Commission":
        - cell "Auto Commission feb4c4c3"
        - cell "auto-commission-feb4c4c3@demomailtrap.co"
        - cell "auto-commission-feb4c4c3"
        - cell "Pending"
        - cell "0"
        - cell "$0.00"
        - cell "View Details Edit Status & Commission":
          - button "View Details"
          - button "Edit Status & Commission"
  - paragraph: "Rows per page:"
  - 'combobox "Rows per page: 10"': "10"
  - paragraph: 1–1 of 1
  - button "Go to previous page" [disabled]
  - button "Go to next page" [disabled]
```

# Test source

```ts
  1   | import { type Page, expect } from "@playwright/test";
  2   | 
  3   | // People → Affiliates (HQ affiliate management): the list, the "Status and
  4   | // commission plan" dialog (status, plan fields with a hint under each, live
  5   | // example, termination outcome) and the "Program defaults" tab.
  6   | // No data-testids in this feature; locators are role/text-based. The status
  7   | // and cause selects are MUI Selects without an accessible name, so they are
  8   | // picked by position inside the dialog (status first).
  9   | export const createAdminAffiliatesPage = (page: Page) => {
  10  |   const goto = async () => {
  11  |     await page.goto("/admin?tab=affiliate", { waitUntil: "domcontentloaded" });
  12  |     await page
  13  |       .getByRole("heading", { name: "Affiliate Management" })
  14  |       .waitFor({ state: "visible", timeout: 15_000 });
  15  |   };
  16  | 
  17  |   const row = (referralTag: string) =>
  18  |     page.getByRole("row").filter({ hasText: referralTag }).first();
  19  | 
  20  |   const search = async (referralTag: string) => {
  21  |     await page
  22  |       .getByPlaceholder("Search by name, email, or tag...")
  23  |       .fill(referralTag);
  24  |     await row(referralTag).waitFor({ state: "visible", timeout: 15_000 });
  25  |   };
  26  | 
  27  |   const editButton = (referralTag: string) =>
  28  |     row(referralTag).getByRole("button", {
  29  |       name: /Edit Status & Commission|Terminated affiliates cannot be reinstated/,
  30  |     });
  31  | 
  32  |   // ── Status and commission plan dialog ─────────────────────────────────────
  33  |   const dialog = () =>
  34  |     // The title sits in the dialog's banner, not a heading role.
  35  |     page.getByRole("dialog").filter({ hasText: "Status and commission plan" });
  36  | 
  37  |   const openStatusDialog = async (referralTag: string) => {
  38  |     await goto();
  39  |     await search(referralTag);
  40  |     await editButton(referralTag).click();
> 41  |     await expect(dialog()).toBeVisible({ timeout: 10_000 });
      |                            ^ Error: expect(locator).toBeVisible() failed
  42  |   };
  43  | 
  44  |   const chooseStatus = async (
  45  |     status: "Pending" | "Active" | "Suspended" | "Terminated" | "Rejected"
  46  |   ) => {
  47  |     await dialog().getByRole("combobox").first().click();
  48  |     await page.getByRole("option", { name: status, exact: true }).click();
  49  |   };
  50  | 
  51  |   /** The plan section is loaded once its first field is on screen. */
  52  |   const shareInput = () =>
  53  |     dialog().getByRole("spinbutton", { name: "Share (%)" });
  54  |   const afterWindowInput = () =>
  55  |     dialog().getByRole("spinbutton", { name: "After the window (%)" });
  56  | 
  57  |   const waitForPlan = async () => {
  58  |     await expect(shareInput()).toBeVisible({ timeout: 10_000 });
  59  |     // Pre-filled asynchronously from the plan or the program defaults.
  60  |     await expect(shareInput()).not.toHaveValue("", { timeout: 10_000 });
  61  |   };
  62  | 
  63  |   const liveExample = () => dialog().getByText(/^A restaurant paying /);
  64  | 
  65  |   const submitDialog = () =>
  66  |     dialog().getByRole("button", { name: "Update Status" }).click();
  67  | 
  68  |   /** Cancel; an edited form first asks "Discard unsaved changes?". */
  69  |   const cancelDialog = async () => {
  70  |     await dialog().getByRole("button", { name: "Cancel" }).click();
  71  |     const discard = page.getByRole("button", { name: "Discard changes" });
  72  |     const asked = await discard
  73  |       .waitFor({ state: "visible", timeout: 2_000 })
  74  |       .then(() => true)
  75  |       .catch(() => false);
  76  |     if (asked) {
  77  |       await discard.click();
  78  |     }
  79  |     await expect(dialog()).toBeHidden({ timeout: 10_000 });
  80  |   };
  81  | 
  82  |   const reasonInput = () =>
  83  |     dialog().getByRole("textbox", { name: /Reason for Status Change/ });
  84  | 
  85  |   // ── Affiliate details dialog (the eye icon) ──────────────────────────────
  86  |   const detailsDialog = () =>
  87  |     page.getByRole("dialog").filter({ hasText: "Affiliate Details" });
  88  | 
  89  |   const openDetails = async (referralTag: string) => {
  90  |     await goto();
  91  |     await search(referralTag);
  92  |     await row(referralTag)
  93  |       .getByRole("button", { name: "View Details" })
  94  |       .click();
  95  |     await expect(detailsDialog()).toBeVisible({ timeout: 15_000 });
  96  |     await expect(
  97  |       detailsDialog().getByRole("tab", { name: "Payments", exact: true })
  98  |     ).toBeVisible({ timeout: 15_000 });
  99  |   };
  100 | 
  101 |   /** A money card inside the details dialog, by its exact title. */
  102 |   const detailsMoneyCard = (title: string) =>
  103 |     detailsDialog()
  104 |       .locator(".MuiCard-root")
  105 |       .filter({ has: page.getByText(title, { exact: true }) })
  106 |       .first();
  107 | 
  108 |   // ── Program defaults tab ──────────────────────────────────────────────────
  109 |   const openProgramDefaults = async () => {
  110 |     await goto();
  111 |     await page.getByRole("tab", { name: "Program defaults" }).click();
  112 |     await expect(
  113 |       page.getByText(
  114 |         "Used to pre-fill the plan when you approve an affiliate. Changing it does not change anyone already approved."
  115 |       )
  116 |     ).toBeVisible({ timeout: 10_000 });
  117 |   };
  118 | 
  119 |   const defaultsShareInput = () =>
  120 |     page.getByRole("spinbutton", { name: "Share (%)" });
  121 | 
  122 |   const saveDefaults = async (reason: string) => {
  123 |     await page.getByRole("textbox", { name: "Reason (optional)" }).fill(reason);
  124 |     await page.getByRole("button", { name: "Save defaults" }).click();
  125 |     await expect(page.getByText("Program defaults saved.")).toBeVisible({
  126 |       timeout: 10_000,
  127 |     });
  128 |   };
  129 | 
  130 |   return {
  131 |     goto,
  132 |     row,
  133 |     search,
  134 |     editButton,
  135 |     dialog,
  136 |     openStatusDialog,
  137 |     chooseStatus,
  138 |     shareInput,
  139 |     afterWindowInput,
  140 |     waitForPlan,
  141 |     liveExample,
```