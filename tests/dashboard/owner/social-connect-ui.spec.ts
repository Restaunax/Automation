/**
 * social-connect-ui.spec.ts — the owner connects and disconnects a Social
 * account through the dashboard, against QA's FAKE Meta
 * (META_SOCIAL_PROVIDER=fake; the API-level matrix is api-social-connect.spec.ts).
 *
 * Seed restaurant → Social accounts: both doors are there ("Connect with
 * Facebook", "Connect with Instagram"); the Instagram door leaves for the fake
 * Meta dialog, a pick sends the owner back with the "Choose what to connect"
 * dialog, ticking the account and "Connect selected" connects it, and
 * Disconnect on its row removes it and no other account. The fake rows are removed in afterAll even if
 * the test stops half way (only platformAccountId "fake-…").
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { requireEnv } from "../../../utils/envGate";
import { acquireSuiteLock } from "../../../utils/suiteLock";
import { readSharedState } from "../../../utils/testData";
import { apiLogin } from "../../../utils/apiHelper";
import {
  confirmSession,
  connectVia,
  disconnectFakeAccounts,
  isRealMetaLogin,
  listAccounts,
  REAL_META_SKIP,
} from "../../../utils/socialConnectApi";

test.describe("Owner — Social accounts: connect and disconnect through the fake Meta (UI)", () => {
  requireEnv(["OWNER_EMAIL", "OWNER_PASSWORD"], "the seed owner connects");

  const tokenOf = async () =>
    (
      await apiLogin(
        process.env.OWNER_EMAIL ?? "",
        process.env.OWNER_PASSWORD ?? ""
      )
    ).accessToken;

  let releaseLock: (() => void) | undefined;
  // Same fake ids on the same restaurant as api-social-connect.spec.ts.
  test.beforeAll(async () => {
    releaseLock = await acquireSuiteLock("social-connect-seed");
  });

  test.afterAll(async () => {
    const { restaurantId } = readSharedState();
    await disconnectFakeAccounts(await tokenOf(), restaurantId).catch(() => {});
    releaseLock?.();
  });

  test("TC-2393: owner sees both Connect buttons, goes through the fake consent page, picks an account, sees it connected, then disconnects it", async ({
    ownerPage: page,
  }) => {
    await allure.label("feature", "Social accounts connect (two doors)");
    await allure.label("severity", "critical");
    const { restaurantId } = readSharedState();
    test.skip(
      await isRealMetaLogin(await tokenOf(), restaurantId),
      REAL_META_SKIP
    );
    const token = await tokenOf();
    await disconnectFakeAccounts(token, restaurantId);
    // Another account is there first: the restaurant can also have a real one,
    // and Disconnect must only ever be pressed on this test's own.
    const other = await connectVia(
      token,
      "facebook",
      restaurantId,
      "severalPages"
    );
    const added = await confirmSession(token, other.connect ?? "", {
      keys: ["page:fake-page-3"],
    });
    expect(added.status).toBe(200);
    const accountIds = async () =>
      ((await listAccounts(token, restaurantId)).data.data ?? [])
        .map((a) => a.platformAccountId)
        .sort();
    const before = await accountIds();
    expect(before).toContain("fake-page-3");

    await allure.step(
      "Open Social accounts on the seed restaurant",
      async () => {
        await page.goto(
          `/restaurant/restaurantId/${restaurantId}/restaurantManagement?tab=social-accounts`,
          { waitUntil: "domcontentloaded" }
        );
        await expect(
          page.getByRole("button", { name: "Connect with Facebook" })
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          page.getByRole("button", { name: "Connect with Instagram" })
        ).toBeVisible();
      }
    );

    await allure.step("Instagram door → fake Meta dialog", async () => {
      await page
        .getByRole("button", { name: "Connect with Instagram" })
        .click();
      await page.waitForURL(/\/api\/social-media\/fake-consent/);
      await expect(
        page.getByRole("heading", { name: /Fake instagram login/i })
      ).toBeVisible();
      await page.getByRole("link", { name: "pageWithInstagram" }).click();
    });

    await allure.step("Back on the tab: pick the account", async () => {
      // The dashboard strips ?connect= from the URL once it has read it.
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText("Choose what to connect")).toBeVisible({
        timeout: 30_000,
      });
      await expect(dialog.getByText("Fake IG 1")).toBeVisible();
      await dialog.getByRole("checkbox", { name: /Fake IG 1/ }).check();
      await dialog
        .getByRole("button", { name: "Connect selected (1)" })
        .click();
    });

    await allure.step("The account shows as connected", async () => {
      await expect(page.getByText("Connected 1 account.")).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText("Fake IG 1")).toBeVisible();
      await expect(
        page.getByText("Connected with Instagram login")
      ).toBeVisible();
      // The result params are cleared so a refresh does not reopen the dialog.
      await expect(page).not.toHaveURL(/connect=/);
    });

    await allure.step("Disconnect it", async () => {
      await page
        .locator(".MuiCard-root")
        .filter({ hasText: "Fake IG 1" })
        .getByRole("button", { name: "Disconnect" })
        .click();
      const confirm = page.getByRole("dialog");
      await expect(confirm.getByText("Disconnect this account?")).toBeVisible();
      await confirm.getByRole("button", { name: "Disconnect" }).click();
      await expect(page.getByText("Account disconnected.")).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText("Fake IG 1")).toHaveCount(0);
      expect(await accountIds(), "every other account stays").toEqual(before);
    });
  });
});
