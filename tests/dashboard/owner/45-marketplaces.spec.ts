/**
 * 45-marketplaces.spec.ts — Uber Eats on the Connections card and on the
 * publish checklist (TC-2367, TC-2368; RestauNax feat/marketplace-stage-1).
 *
 * A restaurant's Uber Eats orders can arrive in RestauNax instead of on
 * Uber's own tablet. Whether a restaurant may connect is decided by the
 * server (`uberEats.available` on `GET /api/marketplace/connections`: one
 * release check, live everywhere but production, plus Uber's credentials;
 * RestauNax marketplaceRelease.ts), so the card has two honest states and
 * this file passes in either:
 *
 *   - Connect not offered: the Uber Eats card reads "Not connected" and asks
 *     the owner to ask us ("Want Uber Eats orders on your POS? Ask us to set
 *     it up.") with an "Email support" link, and offers no Connect button. No
 *     rollout words ("coming soon", "early access") anywhere on the card. The
 *     publish checklist has no marketplace row.
 *   - Connect offered: the card describes the product, reads "Not connected"
 *     and offers Connect, enabled for the owner (`canConnect`); the checklist
 *     gains the optional "Receive marketplace orders" row, never red, with a
 *     Set up button that lands on this same card.
 *
 * The expectation in each case comes from the server's own answer, read with
 * the owner's token, so the screen is checked against what it was told, and a
 * screen that ignores the answer fails in one state or the other.
 *
 * Read-only: nothing is connected, paused or created here, and the Connect
 * wizard (which needs Uber's sign-in) is never opened. The seed restaurant is
 * used, as it has no marketplace connection; if it ever gets one the tests
 * skip with that reason rather than assert a state they did not set up.
 *
 * TC-2367 Connections card: heading, what a marketplace is and how it differs
 *         from Uber Direct, and the Uber Eats card in whichever state the
 *         server says.
 * TC-2368 Publish checklist (company staff see this page): the optional row
 *         is there exactly when the server says Uber Eats is open, optional
 *         and not red, and Set up opens the Connections card.
 *
 * Deploy gates: `RELEASED_ON_QA.marketplaceOrders` (backend) and
 * `marketplaceOrdersDashboard` (the checklist row), both off until RestauNax
 * feat/marketplace-stage-1 is merged and deployed to QA. `@marketplace-orders`.
 * TC-2367's "Not connected" / ask-us / owner-level / no-rollout-words checks
 * ship with feat/marketplace-menu-stage, not stage 1: they run only where the
 * dashboard has that copy (`probeMarketplaceAskUsDashboard`), so stage 1
 * reaching QA on its own (still "Coming soon") can't turn TC-2367 red.
 */
import * as allure from "allure-js-commons";
import { test, expect } from "../../../fixtures/base";
import { createMarketplacesPage } from "../../../pages/dashboard/owner/MarketplacesPage";
import { apiLogin, apiRequestRaw } from "../../../utils/apiHelper";
import { readSharedState } from "../../../utils/testData";
import {
  probeMarketplaceAskUsDashboard,
  probeMarketplaceOrders,
  probeMarketplaceOrdersDashboard,
  requireRelease,
} from "../../../utils/releaseGate";

const OWNER_EMAIL = process.env.OWNER_EMAIL ?? "";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD ?? "";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const EMPLOYEE_EMAIL = process.env.EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_PASSWORD = process.env.EMPLOYEE_PASSWORD ?? "";

interface ConnectionsAnswer {
  connections: Array<{ platform: string; status: string }>;
  uberEats?: { available?: boolean };
  canConnect?: boolean;
}

test.describe("Owner — Uber Eats on the Connections card and the publish checklist (UI) @marketplace-orders", () => {
  test.skip(
    !OWNER_EMAIL || !OWNER_PASSWORD || !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "OWNER_* and ADMIN_* credentials are needed (the gate probe is an admin read)"
  );

  let backendPresent = false;
  let dashboardPresent = false;
  /** The ask-us card copy (menu-stage follow-up) is on this dashboard. */
  let askUsCopyPresent = false;
  let restaurantId = "";
  /** What the server told the screen for the seed restaurant. */
  let answer: ConnectionsAnswer;

  test.beforeAll(async () => {
    if (!OWNER_EMAIL || !ADMIN_EMAIL) return;
    const admin = await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD);
    backendPresent = await probeMarketplaceOrders(admin.accessToken);
    dashboardPresent = await probeMarketplaceOrdersDashboard();
    askUsCopyPresent = await probeMarketplaceAskUsDashboard();
    if (!backendPresent || !dashboardPresent) return;
    restaurantId = readSharedState().restaurantId;
    const owner = await apiLogin(OWNER_EMAIL, OWNER_PASSWORD);
    const res = await apiRequestRaw<ConnectionsAnswer>(
      "GET",
      `/api/marketplace/connections?restaurantId=${restaurantId}`,
      undefined,
      owner.accessToken
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    answer = res.data;
  });

  test.beforeEach(async () => {
    requireRelease("marketplaceOrders", backendPresent);
    requireRelease("marketplaceOrdersDashboard", dashboardPresent);
    await allure.label("feature", "Marketplace orders — Connections");
    await allure.label("severity", "normal");
    test.skip(
      answer.connections.some((c) => c.platform === "UBER_EATS"),
      "The seed restaurant has an Uber Eats connection; these cases cover a restaurant with none"
    );
  });

  test("TC-2367: the Connections card explains marketplaces and shows Uber Eats with Connect, or asks the owner to ask us, as the server says", async ({
    ownerPage,
  }) => {
    await allure.description(
      "Store Settings → Connections opens on 'Marketplaces' with its plain explanation and the note " +
        "that this is not Uber Direct. The Uber Eats card reads 'Not connected' and follows " +
        "`uberEats.available` from the server: false → 'Want Uber Eats orders on your POS? Ask us to " +
        "set it up.' with an 'Email support' mailto link and no Connect button; true → the product " +
        "description and a Connect button, enabled for the owner. Never a rollout word on the card."
    );
    const market = createMarketplacesPage(ownerPage);

    await market.gotoConnections(restaurantId);
    await expect(
      ownerPage.getByText(
        "Connect Uber Eats or DoorDash so their orders — delivery and pickup alike — arrive on this restaurant's POS instead of a separate tablet.",
        { exact: false }
      )
    ).toBeVisible();
    await expect(
      ownerPage.getByText("Not Uber Direct.", { exact: false })
    ).toBeVisible();

    const card = market.uberCard();
    await expect(card).toHaveCount(1);
    if (!askUsCopyPresent) {
      // Stage 1 without the menu-stage follow-up: the card's words are not
      // the ones below yet. What stage 1 itself owns was checked above.
      test.info().annotations.push({
        type: "note",
        description:
          "The Uber Eats card's ask-us copy (RestauNax feat/marketplace-menu-stage) is not on this dashboard yet: locales/en/restaurant.json has no settings.marketplaces.uberAskUs",
      });
      return;
    }
    // No connection at all: "Not connected", never "Disconnected" (which
    // would say the owner once connected) and never "Coming soon".
    await expect(market.uberCardChip("Not connected")).toBeVisible();
    await expect(market.uberCardChip("Disconnected")).toHaveCount(0);
    if (answer.uberEats?.available === true) {
      await expect(
        card.getByText(
          "Receive Uber Eats orders — delivery and pickup — directly on your POS. No extra tablet needed."
        )
      ).toBeVisible();
      await expect(market.connectButton()).toBeVisible();
      // The seed owner is the owner: the server says so, and the button is live.
      expect(answer.canConnect).toBe(true);
      await expect(market.connectButton()).toBeEnabled();
      await expect(market.ownerOnlyReason()).toHaveCount(0);
      await expect(market.askUsNotice()).toHaveCount(0);
    } else {
      await expect(market.askUsNotice()).toBeVisible();
      await expect(market.emailSupportLink()).toHaveAttribute(
        "href",
        /^mailto:.+\?subject=Uber%20Eats%20setup$/
      );
      await expect(market.connectButton()).toHaveCount(0);
    }
    // Owners never learn where we are in building it.
    await expect(
      card.getByText(/coming soon|early access|early list|beta/i)
    ).toHaveCount(0);
  });

  test("TC-2368: the publish checklist has the optional 'Receive marketplace orders' row only when Uber Eats is open, and Set up opens the card", async ({
    employeePage,
  }) => {
    test.skip(
      !EMPLOYEE_EMAIL || !EMPLOYEE_PASSWORD,
      "EMPLOYEE_EMAIL / EMPLOYEE_PASSWORD not set (the publish page is company staff only)"
    );
    await allure.description(
      "The publish page lists 'Receive marketplace orders' only for a restaurant where the server says " +
        "Uber Eats is open. It is optional: described as such, never marked red, and its Set up button " +
        "opens Store Settings → Connections on the Marketplaces card."
    );
    const market = createMarketplacesPage(employeePage);

    await market.gotoPublish(restaurantId);
    // The list has loaded when an always-present row is on screen; only then
    // is "no marketplace row" a finding rather than an unfinished load.
    await expect(
      employeePage.getByText("Menu Setup", { exact: true })
    ).toBeVisible({ timeout: 20_000 });
    const row = market.checklistRow();
    if (answer.uberEats?.available === true) {
      await expect(
        employeePage.getByText(market.CHECKLIST_TITLE, { exact: true })
      ).toBeVisible();
      await expect(
        row.getByText(
          "Optional. Orders from Uber Eats arrive on your POS and print in your kitchen."
        )
      ).toBeVisible();
      // Optional and not done is grey, never the red of a missing requirement.
      await expect(row.locator(".MuiSvgIcon-colorError")).toHaveCount(0);
      await expect(row.locator(".MuiSvgIcon-colorDisabled")).toBeVisible();
      await row.getByRole("button", { name: "Set up", exact: true }).click();
      await expect(employeePage).toHaveURL(/settingsTab=connections/);
      await expect(
        employeePage.getByRole("heading", {
          name: "Marketplaces",
          exact: true,
        })
      ).toBeVisible({ timeout: 20_000 });
      await expect(market.uberCard()).toHaveCount(1);
    } else {
      await expect(
        employeePage.getByText(market.CHECKLIST_TITLE, { exact: true })
      ).toHaveCount(0);
    }
  });
});
