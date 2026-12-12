# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/journey/05-payroll-out.spec.ts >> Journey 5 — the owner takes the week to payroll >> TC-1026: the Gusto file carries the same hours; the RestauNax file downloads again unchanged
- Location: tests/dashboard/journey/05-payroll-out.spec.ts:435:7

# Error details

```
TimeoutError: page.waitForEvent: Timeout 15000ms exceeded while waiting for event "download"
=========================== logs ===========================
waiting for event "download"
============================================================
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - generic [ref=e4]:
    - banner [ref=e5]:
      - generic [ref=e7]:
        - generic [ref=e8]:
          - generic [ref=e9]:
            - img [ref=e10]
            - generic [ref=e12]: LOCATION
          - generic [ref=e13]: Automation Owner2 Store cd3bce1f — Miami — Restaurant Staff
        - button [ref=e15] [cursor=pointer]: Ask Sizzle
        - generic [ref=e20]:
          - generic [ref=e22]:
            - img [ref=e23]
            - generic [ref=e25]:
              - paragraph [ref=e26]: Automation Owner2 Store cd3bce1f
              - generic [ref=e27]: Miami, FL
          - button [ref=e29] [cursor=pointer]:
            - generic [ref=e30]: A
          - button [ref=e32] [cursor=pointer]:
            - img [ref=e34]
            - text: EN
          - button [ref=e40] [cursor=pointer]:
            - img [ref=e41]
    - navigation [ref=e43]:
      - generic [ref=e45]:
        - button [ref=e47] [cursor=pointer]:
          - img [ref=e48]
        - generic [ref=e51]:
          - button [ref=e52] [cursor=pointer]:
            - img [ref=e54]
            - paragraph [ref=e56]: Today
          - button [ref=e57] [cursor=pointer]:
            - img [ref=e59]
            - paragraph [ref=e61]: Analytics
          - button [ref=e62] [cursor=pointer]:
            - img [ref=e64]
            - paragraph [ref=e66]: Orders
          - button [ref=e67] [cursor=pointer]:
            - img [ref=e69]
            - paragraph [ref=e71]: Menu
          - button [ref=e72] [cursor=pointer]:
            - img [ref=e74]
            - paragraph [ref=e76]: Customers
          - button [ref=e77] [cursor=pointer]:
            - img [ref=e79]
            - paragraph [ref=e81]: Billing
          - button [ref=e82] [cursor=pointer]:
            - img [ref=e84]
            - paragraph [ref=e86]: Image Library
          - button [ref=e87] [cursor=pointer]:
            - img [ref=e89]
            - paragraph [ref=e91]: Store Settings
          - button [ref=e93] [cursor=pointer]:
            - img [ref=e95]
            - paragraph [ref=e97]: Store Operations
            - img [ref=e99]
          - button [ref=e101] [cursor=pointer]:
            - img [ref=e103]
            - paragraph [ref=e105]: Job Applications
          - button [ref=e106] [cursor=pointer]:
            - img [ref=e108]
            - paragraph [ref=e110]: Menu TVs
            - img [ref=e112]:
              - img [ref=e113]
          - button [ref=e115] [cursor=pointer]:
            - img [ref=e117]
            - paragraph [ref=e119]: Restaurant Staff
          - button [ref=e120] [cursor=pointer]:
            - img [ref=e122]
            - paragraph [ref=e124]: Books & taxes
          - button [ref=e125] [cursor=pointer]:
            - img [ref=e127]
            - paragraph [ref=e130]: RestauNax Voice
            - img [ref=e132]:
              - img [ref=e133]
          - button [ref=e135] [cursor=pointer]:
            - img [ref=e137]
            - paragraph [ref=e139]: Google reviews
          - button [ref=e141] [cursor=pointer]:
            - img [ref=e143]
            - paragraph [ref=e145]: Promotions
            - img [ref=e147]
          - button [ref=e149] [cursor=pointer]:
            - img [ref=e151]
            - paragraph [ref=e153]: Gift cards
          - button [ref=e154] [cursor=pointer]:
            - img [ref=e156]
            - paragraph [ref=e158]: Supply Shop
          - button [ref=e160] [cursor=pointer]:
            - img [ref=e162]
            - paragraph [ref=e164]: Social Media
            - img [ref=e166]
          - button [ref=e168] [cursor=pointer]:
            - img [ref=e170]
            - paragraph [ref=e172]: RestauNax Products
        - button [ref=e175] [cursor=pointer]:
          - img [ref=e177]
          - paragraph [ref=e180]: Owner Settings
    - main [ref=e181]:
      - generic [ref=e183]:
        - img [ref=e184]
        - paragraph [ref=e186]:
          - generic [ref=e187]: "Managing:"
          - text: Automation Owner2 Store cd3bce1f
      - generic [ref=e189]:
        - paragraph [ref=e191]: "The end of a pay period, step by step: fix what's flagged, check tips, approve, run payroll."
        - tablist [ref=e195]:
          - tab [ref=e196] [cursor=pointer]: People
          - tab [ref=e197] [cursor=pointer]: Schedule
          - tab [selected] [ref=e198] [cursor=pointer]: Payday
          - tab [ref=e199] [cursor=pointer]: Tips
          - tab [ref=e200] [cursor=pointer]: Settings
        - tablist [ref=e204]:
          - tab [ref=e205] [cursor=pointer]: Timecards
          - tab [selected] [ref=e206] [cursor=pointer]: Payday
          - tab [ref=e207] [cursor=pointer]: Labor
        - generic [ref=e208]:
          - generic [ref=e209]:
            - generic [ref=e210]:
              - heading [level=6] [ref=e211]: Set up your back office
              - paragraph [ref=e212]: 6 of 8 done. Each step ticks itself when it's done.
              - progressbar [ref=e213]
            - button [ref=e215] [cursor=pointer]:
              - img [ref=e216]
          - generic [ref=e218]:
            - paragraph [ref=e219]: Answer 5 quick questions and we'll set up pay periods, overtime, tips and payroll for you.
            - button [ref=e220] [cursor=pointer]: Answer 5 questions
          - list [ref=e221]:
            - listitem [ref=e222]:
              - img [ref=e223]
              - paragraph [ref=e226]: Publish your first schedule
              - button [ref=e227] [cursor=pointer]: Go there
          - button [ref=e229] [cursor=pointer]: Show all steps
        - generic [ref=e230]:
          - generic [ref=e231]:
            - generic [ref=e232]:
              - generic [ref=e233]: Pay period
              - generic [ref=e234]:
                - combobox [ref=e235] [cursor=pointer]: Sun, Nov 22 – Sat, Nov 28
                - textbox: 2026-11-22
                - img
                - group
            - button [ref=e236] [cursor=pointer]: See all timecards
          - alert [ref=e237]:
            - img [ref=e239]
            - generic [ref=e241]: Approved, and the payroll file is downloaded. Upload it to your payroll provider if you haven't yet.
          - generic [ref=e242]:
            - button [ref=e244] [cursor=pointer]:
              - generic [ref=e245]:
                - img [ref=e247]
                - generic [ref=e249]:
                  - generic [ref=e250]: Fix flagged shifts
                  - text: Nothing flagged
            - button [ref=e254] [cursor=pointer]:
              - generic [ref=e255]:
                - img [ref=e257]
                - generic [ref=e259]:
                  - generic [ref=e260]: Check tips
                  - text: Nothing to look at
            - button [ref=e264] [cursor=pointer]:
              - generic [ref=e265]:
                - img [ref=e267]
                - generic [ref=e269]:
                  - generic [ref=e270]: Approve the hours
                  - text: Approved
            - generic [ref=e273]:
              - button [ref=e274] [cursor=pointer]:
                - generic [ref=e275]:
                  - img [ref=e277]
                  - generic [ref=e279]:
                    - generic [ref=e280]: Run payroll
                    - text: File downloaded
              - generic [ref=e285]:
                - paragraph [ref=e286]: Download the payroll file and upload it to your payroll provider (Gusto, ADP RUN, Paychex or your accountant).
                - button [ref=e288] [cursor=pointer]: Export for payroll
                - alert [ref=e289]:
                  - img [ref=e291]
                  - generic [ref=e293]: The payroll file was downloaded. Upload it to your provider if you haven't yet.
                - button [ref=e295] [cursor=pointer]: Mark as paid
  - dialog [ref=e299]:
    - heading [level=2] [ref=e300]: Export for payroll
    - generic [ref=e302]:
      - paragraph [ref=e303]: Download this approved pay period to upload into your payroll provider. The file comes from the approved timecards, so downloading again gives the same file.
      - generic [ref=e304]:
        - generic [ref=e305]: Format
        - generic [ref=e306]:
          - combobox [expanded] [ref=e307] [cursor=pointer]: RestauNax CSV (any provider)
          - textbox: RESTAUNAX
          - img
          - group
        - generic [ref=e308]: "One row per person per job: hours, pay, and tips split into paid-in-paycheck and already-paid cash. Opens in Excel; works with any provider or for manual entry (e.g. QuickBooks)."
      - alert [ref=e309]:
        - img [ref=e311]
        - generic [ref=e313]:
          - paragraph [ref=e314]: "Check these before you upload:"
          - list [ref=e315]:
            - listitem [ref=e316]:
              - paragraph [ref=e317]: Ben Pay has no payroll ID, so the provider can't match them. Add it in People → Edit.
    - generic [ref=e318]:
      - button [ref=e319] [cursor=pointer]: Cancel
      - button [ref=e320] [cursor=pointer]: Download
  - listbox [ref=e323]:
    - option "RestauNax CSV (any provider)" [selected] [ref=e324] [cursor=pointer]
    - option "Gusto" [active] [ref=e325] [cursor=pointer]
    - option "ADP RUN" [ref=e326] [cursor=pointer]
    - option "Paychex Flex" [ref=e327] [cursor=pointer]
```

# Test source

```ts
  37  | import { generateRunId, recordUserForCleanup } from "../../../utils/testData";
  38  | import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
  39  | import { csvToObjects } from "../../../utils/csvHelper";
  40  | import {
  41  |   apiLogin,
  42  |   createSecondOwner,
  43  |   deleteTestRestaurant,
  44  |   setFeatureOverrideAdminRaw,
  45  |   putPayrollSettingsRaw,
  46  |   payrollRaw,
  47  |   createStaffJobRaw,
  48  |   setMemberJobsRaw,
  49  |   createTabletDevice,
  50  |   tabletLogin,
  51  |   deactivateTabletDevice,
  52  |   setOwnerPosPin,
  53  |   tabletStaffSignIn,
  54  |   tabletRaw,
  55  |   inviteStaffRaw,
  56  |   registerWithInvite,
  57  |   staffAppRaw,
  58  |   type LooseJson,
  59  | } from "../../../utils/apiHelper";
  60  | import { addDays } from "../../../utils/backOfficeApi";
  61  | import { extractInviteToken, waitForEmail } from "../../../utils/emailHelper";
  62  | import {
  63  |   activeDialog,
  64  |   DESKTOP,
  65  |   expectHumanText,
  66  |   expectSeenByUser,
  67  | } from "../../../utils/humanQa";
  68  | 
  69  | const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
  70  | const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
  71  | const MAILPIT = !!process.env.MAILPIT_BASE_URL;
  72  | const DOMAIN = process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co";
  73  | 
  74  | type Rec = Record<string, LooseJson>;
  75  | 
  76  | const NO_ID = (name: string) =>
  77  |   `${name} has no payroll ID, so the provider can't match them. Add it in People → Edit.`;
  78  | 
  79  | test.describe.configure({ mode: "serial" });
  80  | 
  81  | test.describe("Journey 5 — the owner takes the week to payroll", () => {
  82  |   test.skip(
  83  |     !ADMIN_EMAIL || !ADMIN_PASSWORD,
  84  |     "ADMIN_EMAIL / ADMIN_PASSWORD not set (the file mints its own tenant)"
  85  |   );
  86  | 
  87  |   const runId = generateRunId();
  88  |   let adminToken = "";
  89  |   let ownerEmail = "";
  90  |   let ownerPassword = "";
  91  |   let restaurantId = "";
  92  |   let deviceId = "";
  93  |   let p1 = "";
  94  |   /** Dee's Restaunax Staff token (Mailpit only). */
  95  |   let deeToken = "";
  96  |   /** The first RestauNax file, to compare a second download with. */
  97  |   let firstFile = "";
  98  |   let session: UiLoginSession | undefined;
  99  | 
  100 |   const page = (): Page => {
  101 |     if (!session) throw new Error("no browser session");
  102 |     return session.page;
  103 |   };
  104 |   const portal = (query = "") =>
  105 |     `/restaurant/restaurantId/${restaurantId}/restaurantManagement${query}`;
  106 |   const snackbar = (text: string | RegExp) =>
  107 |     page().locator(".MuiSnackbar-root").filter({ hasText: text });
  108 |   const openPayday = async () => {
  109 |     await page().goto(portal(`?tab=staff&staffTab=payday&period=${p1}`), {
  110 |       waitUntil: "domcontentloaded",
  111 |     });
  112 |     await expect(page().getByTestId("payday-deadline")).toBeVisible({
  113 |       timeout: 25_000,
  114 |     });
  115 |   };
  116 |   const step = (title: string) =>
  117 |     page().getByRole("button", { name: new RegExp(`^${title} `) });
  118 |   const openExport = async () => {
  119 |     const runStep = step("Run payroll");
  120 |     const exportButton = page().getByRole("button", {
  121 |       name: "Export for payroll",
  122 |     });
  123 |     if (!(await exportButton.isVisible())) await runStep.click();
  124 |     await exportButton.click();
  125 |     const dialog = activeDialog(page());
  126 |     await expect(dialog).toHaveAccessibleName("Export for payroll");
  127 |     return dialog;
  128 |   };
  129 |   const pickFormat = async (format: string) => {
  130 |     const dialog = activeDialog(page());
  131 |     await dialog.getByRole("combobox").first().click();
  132 |     await page().getByRole("option", { name: format, exact: true }).click();
  133 |   };
  134 |   const download = async (): Promise<{ file: Download; text: string }> => {
  135 |     const dialog = activeDialog(page());
  136 |     const [file] = await Promise.all([
> 137 |       page().waitForEvent("download"),
      |              ^ TimeoutError: page.waitForEvent: Timeout 15000ms exceeded while waiting for event "download"
  138 |       dialog.getByRole("button", { name: "Download", exact: true }).click(),
  139 |     ]);
  140 |     return { file, text: readFileSync(await file.path(), "utf8") };
  141 |   };
  142 |   const rowsOf = (text: string) =>
  143 |     csvToObjects(text.replace(/^\uFEFF/, "")).rows;
  144 | 
  145 |   test.beforeAll(async ({ browser }) => {
  146 |     test.setTimeout(240_000);
  147 |     if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
  148 |     adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
  149 |     const tenant = await createSecondOwner(adminToken, runId, {
  150 |       alwaysFresh: true,
  151 |     });
  152 |     if (!tenant.restaurantId || !tenant.password)
  153 |       throw new Error("[journey-5] could not mint the throwaway tenant");
  154 |     restaurantId = tenant.restaurantId;
  155 |     ownerEmail = tenant.email;
  156 |     ownerPassword = tenant.password;
  157 |     const owner = tenant.accessToken;
  158 |     // PAYROLL brings Team (schedule, timecards, tips): packaging v3.
  159 |     for (const feature of ["PAYROLL"]) {
  160 |       const granted = await setFeatureOverrideAdminRaw(
  161 |         adminToken,
  162 |         restaurantId,
  163 |         feature,
  164 |         true
  165 |       );
  166 |       if (!granted.ok)
  167 |         throw new Error(
  168 |           `[journey-5] ${feature}: ${JSON.stringify(granted.data)}`
  169 |         );
  170 |     }
  171 |     const saved = await putPayrollSettingsRaw(owner, restaurantId, {
  172 |       payFrequency: "WEEKLY",
  173 |       periodAnchorDate: "2026-01-04",
  174 |       workweekStartDay: 0,
  175 |     });
  176 |     if (!saved.ok)
  177 |       throw new Error(`[journey-5] settings: ${JSON.stringify(saved.data)}`);
  178 |     const periods = await payrollRaw(
  179 |       owner,
  180 |       restaurantId,
  181 |       "GET",
  182 |       "/pay-periods?count=4"
  183 |     );
  184 |     p1 =
  185 |       (((periods.data.data as Rec | undefined)?.periods as Rec[]) ?? [])
  186 |         .filter((p) => p.status === "OPEN")
  187 |         .map((p) => String(p.startDate))
  188 |         .sort()
  189 |         .at(-1) ?? "";
  190 |     if (!p1)
  191 |       throw new Error(
  192 |         `[journey-5] no finished period: ${JSON.stringify(periods.data)}`
  193 |       );
  194 | 
  195 |     const job = async (name: string, cents: number) => {
  196 |       const r = await createStaffJobRaw(owner, restaurantId, {
  197 |         name,
  198 |         defaultHourlyRateCents: cents,
  199 |         isTipped: true,
  200 |       });
  201 |       if (r.status !== 201)
  202 |         throw new Error(`[journey-5] job: ${JSON.stringify(r.data)}`);
  203 |       return String(r.data.data?.id);
  204 |     };
  205 |     const server = await job("Server", 1200);
  206 |     // At least the $11.98 tipped cash wage (W3:C3: $11.00 is refused).
  207 |     const busser = await job("Busser", 1200);
  208 | 
  209 |     const device = await createTabletDevice(
  210 |       adminToken,
  211 |       restaurantId,
  212 |       `auto-pay-${runId}`
  213 |     );
  214 |     deviceId = device.id;
  215 |     const tablet = await tabletLogin(device.name, device.code);
  216 |     const ownerMember = await setOwnerPosPin(owner, restaurantId, "8462");
  217 |     const ownerSession = await tabletStaffSignIn(tablet, ownerMember, "8462");
  218 |     const onPos = async (firstName: string, pin: string) => {
  219 |       const r = await tabletRaw<Rec>(
  220 |         tablet,
  221 |         "POST",
  222 |         "/staff/manage",
  223 |         { firstName, lastName: "Pay", pin },
  224 |         ownerSession
  225 |       );
  226 |       if (r.status !== 201)
  227 |         throw new Error(`[journey-5] staff: ${JSON.stringify(r.data)}`);
  228 |       return String((r.data.data as Rec).id);
  229 |     };
  230 | 
  231 |     // Dee is invited by email when Mailpit can carry it, so she has an
  232 |     // account for Restaunax Staff; otherwise she is a PIN-only person.
  233 |     let dee: string;
  234 |     if (MAILPIT) {
  235 |       const email = `auto-staff-dee-pay-${runId}@${DOMAIN}`;
  236 |       recordUserForCleanup(email);
  237 |       const invited = await inviteStaffRaw(owner, restaurantId, {
```