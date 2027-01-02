# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard/owner/social-connect-ui.spec.ts >> Owner — Social accounts: connect and disconnect through the fake Meta (UI) >> TC-2393: owner sees both Connect buttons, goes through the fake consent page, picks an account, sees it connected, then disconnects it
- Location: tests/dashboard/owner/social-connect-ui.spec.ts:48:7

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByText('Fake IG 1')
Expected: 0
Received: 1
Timeout:  10000ms

Call log:
  - Expect "toHaveCount" with timeout 10000ms
  - waiting for getByText('Fake IG 1')
    24 × locator resolved to 1 element
       - unexpected value "1"

```

# Test source

```ts
  20  |   disconnectFakeAccounts,
  21  |   isRealMetaLogin,
  22  |   REAL_META_SKIP,
  23  | } from "../../../utils/socialConnectApi";
  24  | 
  25  | test.describe("Owner — Social accounts: connect and disconnect through the fake Meta (UI)", () => {
  26  |   requireEnv(["OWNER_EMAIL", "OWNER_PASSWORD"], "the seed owner connects");
  27  | 
  28  |   const tokenOf = async () =>
  29  |     (
  30  |       await apiLogin(
  31  |         process.env.OWNER_EMAIL ?? "",
  32  |         process.env.OWNER_PASSWORD ?? ""
  33  |       )
  34  |     ).accessToken;
  35  | 
  36  |   let releaseLock: (() => void) | undefined;
  37  |   // Same fake ids on the same restaurant as api-social-connect.spec.ts.
  38  |   test.beforeAll(async () => {
  39  |     releaseLock = await acquireSuiteLock("social-connect-seed");
  40  |   });
  41  | 
  42  |   test.afterAll(async () => {
  43  |     const { restaurantId } = readSharedState();
  44  |     await disconnectFakeAccounts(await tokenOf(), restaurantId).catch(() => {});
  45  |     releaseLock?.();
  46  |   });
  47  | 
  48  |   test("TC-2393: owner sees both Connect buttons, goes through the fake consent page, picks an account, sees it connected, then disconnects it", async ({
  49  |     ownerPage: page,
  50  |   }) => {
  51  |     await allure.label("feature", "Social accounts connect (two doors)");
  52  |     await allure.label("severity", "critical");
  53  |     const { restaurantId } = readSharedState();
  54  |     test.skip(
  55  |       await isRealMetaLogin(await tokenOf(), restaurantId),
  56  |       REAL_META_SKIP
  57  |     );
  58  |     await disconnectFakeAccounts(await tokenOf(), restaurantId);
  59  | 
  60  |     await allure.step(
  61  |       "Open Social accounts on the seed restaurant",
  62  |       async () => {
  63  |         await page.goto(
  64  |           `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=social-accounts`,
  65  |           { waitUntil: "domcontentloaded" }
  66  |         );
  67  |         await expect(
  68  |           page.getByRole("button", { name: "Connect with Facebook" })
  69  |         ).toBeVisible({ timeout: 30_000 });
  70  |         await expect(
  71  |           page.getByRole("button", { name: "Connect with Instagram" })
  72  |         ).toBeVisible();
  73  |       }
  74  |     );
  75  | 
  76  |     await allure.step("Instagram door → fake Meta dialog", async () => {
  77  |       await page
  78  |         .getByRole("button", { name: "Connect with Instagram" })
  79  |         .click();
  80  |       await page.waitForURL(/\/api\/social-media\/fake-consent/);
  81  |       await expect(
  82  |         page.getByRole("heading", { name: /Fake instagram login/i })
  83  |       ).toBeVisible();
  84  |       await page.getByRole("link", { name: "pageWithInstagram" }).click();
  85  |     });
  86  | 
  87  |     await allure.step("Back on the tab: pick the account", async () => {
  88  |       // The dashboard strips ?connect= from the URL once it has read it.
  89  |       const dialog = page.getByRole("dialog");
  90  |       await expect(dialog.getByText("Choose what to connect")).toBeVisible({
  91  |         timeout: 30_000,
  92  |       });
  93  |       await expect(dialog.getByText("Fake IG 1")).toBeVisible();
  94  |       await dialog.getByRole("checkbox", { name: /Fake IG 1/ }).check();
  95  |       await dialog
  96  |         .getByRole("button", { name: "Connect selected (1)" })
  97  |         .click();
  98  |     });
  99  | 
  100 |     await allure.step("The account shows as connected", async () => {
  101 |       await expect(page.getByText("Connected 1 account.")).toBeVisible({
  102 |         timeout: 30_000,
  103 |       });
  104 |       await expect(page.getByText("Fake IG 1")).toBeVisible();
  105 |       await expect(
  106 |         page.getByText("Connected with Instagram login")
  107 |       ).toBeVisible();
  108 |       // The result params are cleared so a refresh does not reopen the dialog.
  109 |       await expect(page).not.toHaveURL(/connect=/);
  110 |     });
  111 | 
  112 |     await allure.step("Disconnect it", async () => {
  113 |       await page.getByRole("button", { name: "Disconnect" }).first().click();
  114 |       const confirm = page.getByRole("dialog");
  115 |       await expect(confirm.getByText("Disconnect this account?")).toBeVisible();
  116 |       await confirm.getByRole("button", { name: "Disconnect" }).click();
  117 |       await expect(page.getByText("Account disconnected.")).toBeVisible({
  118 |         timeout: 30_000,
  119 |       });
> 120 |       await expect(page.getByText("Fake IG 1")).toHaveCount(0);
      |                                                 ^ Error: expect(locator).toHaveCount(expected) failed
  121 |     });
  122 |   });
  123 | });
  124 | 
```