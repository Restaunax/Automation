# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/journey/06-the-books.spec.ts >> Journey 6 — the books (partner restaurants, read-only) >> TC-1032: New Restaurant — Overview names the Xero company; recent days are posted to Xero, balanced
- Location: tests/dashboard/journey/06-the-books.spec.ts:382:7

# Error details

```
Error: 2026-12-24: null

expect(received).toBe(expected) // Object.is equality

Expected: "POSTED"
Received: "READY"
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
          - generic "New Restaurant — Tampa — Books & taxes" [ref=e13]
        - button "Ask Sizzle" [ref=e15] [cursor=pointer]:
          - img [ref=e16]
          - text: Ask Sizzle
        - generic [ref=e39]:
          - generic [ref=e42]:
            - combobox [ref=e43] [cursor=pointer]:
              - generic [ref=e44]:
                - img [ref=e45]
                - paragraph [ref=e47]: New Restaurant — Tampa, Florida
            - textbox: 94c7f5e9-e650-4673-a443-71e779468b94
            - img
            - group
          - button "Account settings" [ref=e49] [cursor=pointer]:
            - generic [ref=e50]: R
          - button "Select Language" [ref=e52] [cursor=pointer]:
            - img [ref=e54]
            - text: EN
          - button [ref=e60] [cursor=pointer]:
            - img [ref=e61]
    - navigation "mailbox folders" [ref=e63]:
      - generic [ref=e65]:
        - button "Collapse sidebar" [ref=e67] [cursor=pointer]:
          - img [ref=e68]
        - generic [ref=e71]:
          - button "Today" [ref=e72] [cursor=pointer]:
            - img [ref=e74]
            - paragraph [ref=e76]: Today
          - button "Analytics" [ref=e77] [cursor=pointer]:
            - img [ref=e79]
            - paragraph [ref=e81]: Analytics
          - button "Orders" [ref=e82] [cursor=pointer]:
            - img [ref=e84]
            - paragraph [ref=e86]: Orders
          - button "Menu" [ref=e87] [cursor=pointer]:
            - img [ref=e89]
            - paragraph [ref=e91]: Menu
          - button "Customers" [ref=e92] [cursor=pointer]:
            - img [ref=e94]
            - paragraph [ref=e96]: Customers
          - button "Billing" [ref=e97] [cursor=pointer]:
            - img [ref=e99]
            - paragraph [ref=e101]: Billing
          - button "Image Library" [ref=e102] [cursor=pointer]:
            - img [ref=e104]
            - paragraph [ref=e106]: Image Library
          - button "Store Settings" [ref=e107] [cursor=pointer]:
            - img [ref=e109]
            - paragraph [ref=e111]: Store Settings
          - button "Store Operations" [ref=e113] [cursor=pointer]:
            - img [ref=e115]
            - paragraph [ref=e117]: Store Operations
            - img [ref=e119]
          - button "Job Applications" [ref=e121] [cursor=pointer]:
            - img [ref=e123]
            - paragraph [ref=e125]: Job Applications
          - 'button "Menu TVs Add-on: TV menu boards from your menu" [ref=e126] [cursor=pointer]':
            - img [ref=e128]
            - paragraph [ref=e130]: Menu TVs
            - 'img "Add-on: TV menu boards from your menu" [ref=e132]':
              - img [ref=e133]
          - button "Restaurant Staff" [ref=e135] [cursor=pointer]:
            - img [ref=e137]
            - paragraph [ref=e139]: Restaurant Staff
          - button "Books & taxes" [ref=e140] [cursor=pointer]:
            - img [ref=e142]
            - paragraph [ref=e144]: Books & taxes
          - 'button "RestauNax Voice Add-on: AI answers your phone" [ref=e145] [cursor=pointer]':
            - img [ref=e147]
            - paragraph [ref=e150]: RestauNax Voice
            - 'img "Add-on: AI answers your phone" [ref=e152]':
              - img [ref=e153]
          - button "Google reviews" [ref=e155] [cursor=pointer]:
            - img [ref=e157]
            - paragraph [ref=e159]: Google reviews
          - button "Promotions" [ref=e161] [cursor=pointer]:
            - img [ref=e163]
            - paragraph [ref=e165]: Promotions
            - img [ref=e167]
          - button "Gift cards" [ref=e169] [cursor=pointer]:
            - img [ref=e171]
            - paragraph [ref=e173]: Gift cards
          - button "Supply Shop" [ref=e174] [cursor=pointer]:
            - img [ref=e176]
            - paragraph [ref=e178]: Supply Shop
          - button "Social Media" [ref=e180] [cursor=pointer]:
            - img [ref=e182]
            - paragraph [ref=e184]: Social Media
            - img [ref=e186]
          - button "RestauNax Products" [ref=e188] [cursor=pointer]:
            - img [ref=e190]
            - paragraph [ref=e192]: RestauNax Products
        - button "Owner Settings" [ref=e195] [cursor=pointer]:
          - img [ref=e197]
          - paragraph [ref=e200]: Owner Settings
    - main [ref=e201]:
      - generic [ref=e203]:
        - img [ref=e204]
        - paragraph [ref=e206]:
          - generic [ref=e207]: "Managing:"
          - text: New Restaurant
      - generic [ref=e209]:
        - heading "Books & taxes" [level=5] [ref=e210]
        - paragraph [ref=e211]: Your daily sales go to your books by themselves. We tell you only when something needs you.
        - generic [ref=e212]:
          - generic:
            - img
          - tablist [ref=e215]:
            - tab "Overview" [selected] [ref=e216] [cursor=pointer]:
              - img [ref=e217]
              - text: Overview
            - tab "Package for your accountant" [ref=e219] [cursor=pointer]:
              - img [ref=e220]
              - text: Package for your accountant
            - tab "Sales summary" [ref=e222] [cursor=pointer]:
              - img [ref=e223]
              - text: Sales summary
            - tab "Sales tax" [ref=e225] [cursor=pointer]:
              - img [ref=e226]
              - text: Sales tax
            - tab "Payouts" [ref=e229] [cursor=pointer]:
              - img [ref=e230]
              - text: Payouts
            - tab "Your accountant" [ref=e232] [cursor=pointer]:
              - img [ref=e233]
              - text: Your accountant
            - tab "Books" [ref=e235] [cursor=pointer]:
              - img [ref=e236]
              - text: Books
            - tab "Card deposits" [ref=e238] [cursor=pointer]:
              - img [ref=e239]
              - text: Card deposits
            - tab "Monthly send" [ref=e241] [cursor=pointer]:
              - img [ref=e242]
              - text: Monthly send
            - tab "Year end" [ref=e244] [cursor=pointer]:
              - img [ref=e245]
              - text: Year end
            - tab "Tax calendar" [ref=e248] [cursor=pointer]:
              - img [ref=e249]
              - text: Tax calendar
          - img [ref=e252] [cursor=pointer]
        - generic [ref=e254]:
          - generic [ref=e255]:
            - generic [ref=e259]:
              - generic [ref=e260]:
                - generic [ref=e261]:
                  - img [ref=e262]
                  - heading "Books" [level=6] [ref=e264]
                - generic [ref=e267]: Stopped
              - paragraph [ref=e268]: Posted through Thursday, Dec 10 to Demo Company (US).
              - alert [ref=e269]:
                - img [ref=e271]
                - generic [ref=e273]:
                  - paragraph [ref=e274]: Xero disconnected
                  - paragraph [ref=e275]: Xero stopped accepting our connection, so your days can't post. Reconnect once and every day that waited is posted.
              - generic [ref=e276]:
                - generic [ref=e277]: Last worked 15 days ago
                - generic [ref=e278]: "Next: After the day is closed (a day nobody closes posts as provisional the next afternoon)"
              - button "Reconnect Xero" [ref=e280] [cursor=pointer]
            - generic [ref=e284]:
              - generic [ref=e285]:
                - generic [ref=e286]:
                  - img [ref=e287]
                  - heading "Card deposits" [level=6] [ref=e289]
                - generic [ref=e292]: Stopped
              - paragraph [ref=e293]: Waiting for Xero to be reconnected.
              - alert [ref=e294]:
                - img [ref=e296]
                - generic [ref=e298]:
                  - paragraph [ref=e299]: Card deposits are waiting
                  - paragraph [ref=e300]: Deposits post again once Xero is reconnected. Nothing else to do.
              - generic [ref=e302]: Last worked 16 days ago
            - generic [ref=e306]:
              - generic [ref=e308]:
                - img [ref=e309]
                - heading "Sales tax" [level=6] [ref=e312]
              - paragraph [ref=e313]: You file it yourself.
              - button "Change" [ref=e315] [cursor=pointer]
            - generic [ref=e319]:
              - generic [ref=e320]:
                - generic [ref=e321]:
                  - img [ref=e322]
                  - heading "Payroll" [level=6] [ref=e324]
                - generic [ref=e327]: "Off"
              - paragraph [ref=e328]: No payroll provider connected. Download the payroll file each pay period from Payroll.
          - generic [ref=e330]:
            - heading "This week" [level=6] [ref=e331]
            - generic [ref=e332]:
              - generic [ref=e333]:
                - heading "7" [level=5] [ref=e334]
                - text: days closed
              - generic [ref=e335]:
                - heading "0" [level=5] [ref=e336]
                - text: days posted
              - generic [ref=e337]:
                - heading "7" [level=5] [ref=e338]
                - text: days waiting
              - generic [ref=e339]:
                - heading "0" [level=5] [ref=e340]
                - text: deposits matched
            - button "See the days" [ref=e341] [cursor=pointer]
          - generic [ref=e343]:
            - generic [ref=e344]:
              - heading "Coming up" [level=6] [ref=e345]
              - button "Set up the tax calendar" [ref=e346] [cursor=pointer]
            - list [ref=e347]:
              - listitem [ref=e348]:
                - generic [ref=e349]:
                  - generic [ref=e350]: Year-end package for 2026 is ready
                  - paragraph [ref=e351]: Jan 11, 2027
                - generic [ref=e353]: RestauNax
              - listitem [ref=e354]:
                - generic [ref=e355]:
                  - generic [ref=e356]: Estimated tax payment 4 for 2026
                  - paragraph [ref=e357]: Jan 15, 2027
                - generic [ref=e359]: You
              - listitem [ref=e360]:
                - generic [ref=e361]:
                  - generic [ref=e362]: Your 1099-K for 2026 is available
                  - paragraph [ref=e363]: Feb 1, 2027
                - generic [ref=e365]: RestauNax, through Stripe
          - generic [ref=e367]:
            - generic [ref=e368]:
              - heading "What happens by itself" [level=6] [ref=e369]
              - button "Change answers" [ref=e371] [cursor=pointer]
            - list [ref=e372]:
              - listitem [ref=e373]:
                - img [ref=e375]
                - generic [ref=e378]: Each day posts to Xero (Demo Company (US)) after it's closed.
              - listitem [ref=e379]:
                - img [ref=e381]
                - generic [ref=e384]: A day that doesn't add up waits for you instead of posting wrong numbers.
              - listitem [ref=e385]:
                - img [ref=e387]
                - generic [ref=e390]: Each card deposit is posted to Xero with its fees, so it matches your bank line in one click.
              - listitem [ref=e391]:
                - img [ref=e393]
                - generic [ref=e396]: You file your sales tax. Your sales tax report by day and rate is in Store Settings → Sales tax.
              - listitem [ref=e397]:
                - img [ref=e399]
                - generic [ref=e402]: Your payroll file is ready to download each pay period.
              - listitem [ref=e403]:
                - img [ref=e405]
                - generic [ref=e408]: If something needs you, we send one email and one notification, never one per retry.
            - text: RestauNax never files a tax return and never holds tax money. Your filing service, your accountant or you do that.
          - generic [ref=e410]:
            - heading "Show more in Books & taxes" [level=6] [ref=e411]
            - paragraph [ref=e412]: Turn on the parts you use. They appear as their own tabs.
            - generic [ref=e413]:
              - generic [ref=e414]:
                - switch "Card deposits Each card deposit with its fees, posted to your books." [checked] [ref=e417] [cursor=pointer]
                - generic [ref=e421]:
                  - text: Card deposits
                  - generic [ref=e422]: Each card deposit with its fees, posted to your books.
              - generic [ref=e423]:
                - switch "Tax calendar Filing dates and reminders before each one." [checked] [ref=e426] [cursor=pointer]
                - generic [ref=e430]:
                  - text: Tax calendar
                  - generic [ref=e431]: Filing dates and reminders before each one.
              - generic [ref=e432]:
                - switch "Year-end package The year's figures for your tax return, in one download." [checked] [ref=e435] [cursor=pointer]
                - generic [ref=e439]:
                  - text: Year-end package
                  - generic [ref=e440]: The year's figures for your tax return, in one download.
  - generic "Ask Sizzle"
```

# Test source

```ts
  30  |  *   TC-1032 New Restaurant: Overview names the Xero company; recent days are
  31  |  *           posted to Xero, balanced.
  32  |  *   TC-1033 Sally's Pizza: with nothing connected the page invites setup,
  33  |  *           shows no error, and no day failed.
  34  |  */
  35  | import type { Page } from "@playwright/test";
  36  | import * as allure from "allure-js-commons";
  37  | import { test, expect } from "../../../fixtures/base";
  38  | import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
  39  | import {
  40  |   apiLogin,
  41  |   accountingRaw,
  42  |   adminSearchRestaurantsRaw,
  43  |   type LooseJson,
  44  | } from "../../../utils/apiHelper";
  45  | import { addDays } from "../../../utils/backOfficeApi";
  46  | import { DESKTOP, expectHumanText } from "../../../utils/humanQa";
  47  | 
  48  | const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
  49  | const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
  50  | const PARTNER = { tag: ["@partner"] };
  51  | 
  52  | type Rec = Record<string, LooseJson>;
  53  | const list = (v: unknown) => (Array.isArray(v) ? (v as Rec[]) : []);
  54  | 
  55  | /** "Wednesday, Oct 28" — how the health lines name a day. */
  56  | const longDay = (date: string) =>
  57  |   new Intl.DateTimeFormat("en-US", {
  58  |     weekday: "long",
  59  |     month: "short",
  60  |     day: "numeric",
  61  |     timeZone: "UTC",
  62  |   }).format(new Date(`${date}T12:00:00Z`));
  63  | 
  64  | test.describe.configure({ mode: "serial" });
  65  | 
  66  | test.describe("Journey 6 — the books (partner restaurants, read-only)", () => {
  67  |   test.skip(
  68  |     !ADMIN_EMAIL || !ADMIN_PASSWORD,
  69  |     "ADMIN_EMAIL / ADMIN_PASSWORD not set"
  70  |   );
  71  | 
  72  |   let adminToken = "";
  73  |   const ids: Record<string, string> = {};
  74  |   let session: UiLoginSession | undefined;
  75  |   /** Days two or more days old: the simulator's day has had time to post. */
  76  |   const cutoff = addDays(new Date().toISOString().slice(0, 10), -2);
  77  | 
  78  |   const page = (): Page => {
  79  |     if (!session) throw new Error("no browser session");
  80  |     return session.page;
  81  |   };
  82  |   const books = async (name: string) => {
  83  |     const id = ids[name] ?? "";
  84  |     test.skip(!id, `QA has no restaurant named "${name}"`);
  85  |     const r = await accountingRaw(adminToken, id, "GET", "");
  86  |     expect(r.status, JSON.stringify(r.data)).toBe(200);
  87  |     return { id, integration: r.data.data as Rec };
  88  |   };
  89  |   const recentDays = async (id: string, n = 3) => {
  90  |     const r = await accountingRaw(adminToken, id, "GET", "/days");
  91  |     expect(r.status, JSON.stringify(r.data)).toBe(200);
  92  |     const data = r.data.data as Rec | Rec[];
  93  |     return (Array.isArray(data) ? data : list(data.days))
  94  |       .filter((d) => String(d.businessDate ?? d.date) <= cutoff)
  95  |       .slice(0, n);
  96  |   };
  97  |   const dayEntry = async (id: string, date: string) => {
  98  |     const r = await accountingRaw(adminToken, id, "GET", `/days/${date}`);
  99  |     expect(r.status, JSON.stringify(r.data)).toBe(200);
  100 |     return r.data.data as Rec;
  101 |   };
  102 |   const openBooks = async (id: string, section = "") => {
  103 |     await page().goto(
  104 |       `/restaurant/restaurantId/${id}/restaurantManagement?tab=books-taxes${
  105 |         section ? `&section=${section}` : ""
  106 |       }`,
  107 |       { waitUntil: "domcontentloaded" }
  108 |     );
  109 |     await expect(
  110 |       // exact: the Overview also has "Show more in Books & taxes".
  111 |       page().getByRole("heading", { name: "Books & taxes", exact: true })
  112 |     ).toBeVisible({ timeout: 30_000 });
  113 |   };
  114 |   /** A posted day: one balanced entry, numbered RNX-yymmdd-<rid start>. */
  115 |   const expectPosted = async (
  116 |     id: string,
  117 |     date: string,
  118 |     provider: string
  119 |   ): Promise<Rec> => {
  120 |     const day = await dayEntry(id, date);
  121 |     // W2:A3: a day posted under the older journal rules that changed since
  122 |     // waits for the owner (STALE, rulesChanged) instead of being re-posted
  123 |     // behind their back; it is still in the books.
  124 |     if (day.status === "STALE" && day.rulesChanged === true) {
  125 |       test.info().annotations.push({
  126 |         type: "note",
  127 |         description: `${date} posted under older journal rules; waits for a re-send`,
  128 |       });
  129 |     } else {
> 130 |       expect(day.status, `${date}: ${JSON.stringify(day.error)}`).toBe(
      |                                                                   ^ Error: 2026-12-24: null
  131 |         "POSTED"
  132 |       );
  133 |     }
  134 |     expect(day.provider).toBe(provider);
  135 |     expect(day.externalId, `${date} has no id in the books`).toBeTruthy();
  136 |     expect(String(day.docNumber)).toBe(
  137 |       `RNX-${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}-${id.slice(0, 4)}`
  138 |     );
  139 |     const entry = day.entry as Rec;
  140 |     expect(entry.balanced, date).toBe(true);
  141 |     expect(entry.debitCents, date).toBe(entry.creditCents);
  142 |     expect(entry.leftoverCents, date).toBe(0);
  143 |     const lines = list(entry.lines);
  144 |     const side = (s: string) =>
  145 |       lines
  146 |         .filter((l) => l.side === s)
  147 |         .reduce((sum, l) => sum + Number(l.cents), 0);
  148 |     expect(side("DEBIT"), date).toBe(Number(entry.debitCents));
  149 |     expect(side("CREDIT"), date).toBe(Number(entry.creditCents));
  150 |     // Lines come with words, never keys.
  151 |     for (const l of lines) expect(String(l.label)).not.toMatch(/^[a-z_]+:/);
  152 |     return entry;
  153 |   };
  154 | 
  155 |   test.beforeAll(async ({ browser }) => {
  156 |     test.setTimeout(120_000);
  157 |     if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
  158 |     adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
  159 |     for (const name of ["my 2 store", "New Restaurant", "Sally's Pizza"]) {
  160 |       const found = await adminSearchRestaurantsRaw(adminToken, name);
  161 |       ids[name] =
  162 |         (found.data.restaurants ?? []).find((r) => r.name === name)?.id ?? "";
  163 |     }
  164 |     session = await loginViaUi(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
  165 |   });
  166 | 
  167 |   test.afterAll(async () => {
  168 |     if (session) await session.context.close().catch(() => {});
  169 |   });
  170 | 
  171 |   test.beforeEach(async () => {
  172 |     await allure.label("feature", "Journey — the books (partners)");
  173 |     await allure.label("severity", "normal");
  174 |     await page().setViewportSize(DESKTOP);
  175 |   });
  176 | 
  177 |   test(
  178 |     "TC-1028: my 2 store — Overview says each connection is working, in words",
  179 |     PARTNER,
  180 |     async () => {
  181 |       const { id, integration } = await books("my 2 store");
  182 |       test.skip(
  183 |         integration.provider !== "QUICKBOOKS" || integration.connected !== true,
  184 |         `my 2 store is no longer connected to QuickBooks (${String(integration.provider)})`
  185 |       );
  186 |       const company = String(integration.companyName);
  187 |       await openBooks(id);
  188 |       await expect(
  189 |         page().getByText(
  190 |           new RegExp(
  191 |             `^Posted through [A-Z][a-z]+, [A-Z][a-z]{2} \\d{1,2} to ${company}\\.$`
  192 |           )
  193 |         )
  194 |       ).toBeVisible({ timeout: 20_000 });
  195 |       await expect(
  196 |         page().getByText(
  197 |           /^Deposits matched through [A-Z][a-z]+, [A-Z][a-z]{2} \d{1,2}\.$/
  198 |         )
  199 |       ).toBeVisible();
  200 |       const tax = await accountingRaw(adminToken, id, "GET", "/avalara");
  201 |       const last = String((tax.data.data as Rec).lastSentDate ?? "");
  202 |       if (last)
  203 |         await expect(
  204 |           page().getByText(
  205 |             `Days are in Avalara (RestauNax) through ${longDay(last)}.`
  206 |           )
  207 |         ).toBeVisible();
  208 |       await expect(
  209 |         page().getByText("RestauNax Payroll is running.")
  210 |       ).toBeVisible();
  211 |       // Nothing on the page asks for help.
  212 |       await expect(
  213 |         page().getByText(/failed|refused|disconnected/i)
  214 |       ).toHaveCount(0);
  215 |       await expectHumanText(page().getByRole("main"), "Books & taxes");
  216 |     }
  217 |   );
  218 | 
  219 |   test(
  220 |     "TC-1303: my 2 store — every posted day keeps what was posted as a version (history drawer)",
  221 |     PARTNER,
  222 |     async () => {
  223 |       const { id, integration } = await books("my 2 store");
  224 |       test.skip(integration.connected !== true, "my 2 store is not connected");
  225 |       const days = (await recentDays(id)).filter((d) => d.status === "POSTED");
  226 |       test.skip(days.length === 0, "no posted day two or more days back");
  227 |       for (const d of days) {
  228 |         const date = String(d.businessDate ?? d.date);
  229 |         const r = await accountingRaw(
  230 |           adminToken,
```