/**
 * mobile-menu-ui.spec.ts — the HQ left menu on a phone (TC-2486).
 *
 * On a small phone an open section used to be squashed: its rows were painted
 * over the sections below it. The menu is SidebarFlyoutSection, shared with
 * the owner and chain portals; HQ is where it broke, because its menu is the
 * one laid out as a flex column.
 *
 * HQ is the admin login (adminPage). Read-only.
 */
import type { Page } from "@playwright/test";
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { requireEnv } from "../../../utils/envGate";

/** iPhone SE: short enough that two open sections don't fit. */
const SMALL_PHONE = { width: 375, height: 667 };

/** Labels of menu rows that start above the bottom of the row before them. */
const overlappingRows = (page: Page): Promise<string[]> =>
  page.locator(".MuiDrawer-paper:visible button").evaluateAll((rows) =>
    rows
      .filter((row, i) => {
        const previous = rows[i - 1];
        return (
          previous !== undefined &&
          row.getBoundingClientRect().top <
            previous.getBoundingClientRect().bottom - 1
        );
      })
      .map((row) => row.textContent ?? "")
  );

test.describe("HQ — left menu on a phone (UI)", () => {
  requireEnv(["ADMIN_EMAIL", "ADMIN_PASSWORD"], "HQ is the admin login");

  test("TC-2486: open sections never cover each other, and an opened section scrolls into view", async ({
    adminPage: page,
  }) => {
    await allure.label("feature", "HQ — left menu");
    await allure.label("severity", "normal");

    await page.setViewportSize(SMALL_PHONE);
    await page.goto("/admin?tab=people&section=user", {
      waitUntil: "domcontentloaded",
    });
    const openMenu = page.getByRole("button", { name: "open drawer" });
    await openMenu.click();

    const menu = page.locator(".MuiDrawer-paper:visible");
    const section = (name: string) =>
      menu.getByRole("button", { name, exact: true });

    await test.step("the section you are in starts open", async () => {
      await expect(section("People")).toHaveAttribute("aria-expanded", "true");
      await expect(section("Owner")).toBeVisible();
    });

    await test.step("a second open section covers nothing", async () => {
      await section("Operations").click();
      await expect(section("App Versions")).toBeInViewport({ ratio: 1 });
      expect(await overlappingRows(page)).toEqual([]);
    });

    await test.step("after picking a page, only its section is open", async () => {
      await section("Chargebacks").click();
      await expect(page).toHaveURL(/section=disputes/);
      await expect(menu).toBeHidden();
      await openMenu.click();
      await expect(section("Operations")).toHaveAttribute(
        "aria-expanded",
        "true"
      );
      await expect(section("People")).toHaveAttribute("aria-expanded", "false");
    });
  });
});
