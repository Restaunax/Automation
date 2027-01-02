/**
 * hq-expense-import.spec.ts — HQ > Finance > Expenses: the Add Expense menu,
 * records added from a file, and saved files in Edit (RestauNax
 * fix/expense-edit-show-files, docs/features/HQ_RECORD_IMPORT.md).
 * TC-2570 → TC-2577. Tag `@expense-import`.
 *
 *   TC-2570  one Add Expense menu: each of its six ways opens the right screen
 *   TC-2571  expenses from a file: the template itself adds nothing, blanks
 *            are filled in, only the ticked year is saved, the receipt goes to
 *            its row, and the same file again adds nothing
 *   TC-2572  bills with several items: lines become one bill, with a discount,
 *            part quantities, and paid on the bill's own date
 *   TC-2573  print orders from a file
 *   TC-2574  the API: a number saved in one tab is refused in the others, a
 *            maybe-repeat needs a yes, a bad row saves nothing, one vendor
 *            however its name is typed
 *   TC-2575  Edit shows the saved files, and can delete one
 *   TC-2576  monthly expense: unticking a month clears its amount
 *   TC-2577  only HQ: an owner gets 403, no token 401
 *
 * These records count in HQ's own finance numbers, so every one of them has
 * this run's id in its number, notes or description and is deleted at the end;
 * what an interrupted run left is deleted by a later one. All runs share one
 * vendor name, because vendors can't be deleted.
 *
 * Gated: RELEASED_ON_QA.expenseImport.
 */
import { readFile } from "node:fs/promises";

import * as allure from "allure-js-commons";
import {
  test,
  expect,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";

import {
  adminCreateUser,
  apiLogin,
  apiRequestRaw,
} from "../../../utils/apiHelper";
import { loginViaUi, type UiLoginSession } from "../../../utils/auth";
import { probeExpenseImport, requireRelease } from "../../../utils/releaseGate";
import { oldEnoughToSweep } from "../../../utils/sweepAge";
import { generateRunId, recordUserForCleanup } from "../../../utils/testData";

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const SCREEN = "/admin?tab=finance&section=expenses";
const VENDOR = "Automation Expense Test";

type Tab = "expenses" | "print-orders" | "vendor-invoices";
const TABS: Tab[] = ["expenses", "print-orders", "vendor-invoices"];

interface Saved {
  id: string;
  createdAt: string;
  vendor: string;
  notes?: string | null;
  description?: string;
  // Expenses
  amount?: number;
  taxAmount?: number | null;
  expenseDate?: string;
  reference?: string | null;
  // Print orders
  totalCost?: number;
  shippingCost?: number | null;
  taxCost?: number | null;
  vendorOrderRef?: string | null;
  // Bills
  invoiceNumber?: string;
  invoiceDate?: string;
  totalAmount?: number;
  paidAmount?: number;
  status?: string;
  lines?: { lineType: string; quantity: number }[];
  payments?: { paymentDate: string; amount: number }[];
  documents?: { originalName: string; url: string }[];
}

const run = generateRunId();
/** Different in every run, so two runs at once never look like a repeat. */
const baseCents = 2_000 + Math.floor(Math.random() * 90_000);
const dollars = (cents: number) => (cents / 100).toFixed(2);
const shown = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

const csvFile = (name: string, lines: string[]) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(lines.join("\n")),
});
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

test.describe("HQ — expenses from a file @expense-import", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "ADMIN_EMAIL / ADMIN_PASSWORD not set"
  );

  let adminToken = "";
  let released = false;
  let session: UiLoginSession | null = null;

  const openTab = async (browser: Browser, sub = ""): Promise<Page> => {
    session = await loginViaUi(browser, ADMIN_EMAIL, ADMIN_PASSWORD);
    await session.page.goto(SCREEN + sub, { waitUntil: "domcontentloaded" });
    return session.page;
  };

  /** Everything in a tab for our vendor, or for one number. */
  const list = async (tab: Tab, find = VENDOR): Promise<Saved[]> => {
    const key = tab === "vendor-invoices" ? "search" : "vendor";
    const res = await apiRequestRaw<{ data: { items: Saved[] } }>(
      "GET",
      `/api/admin/${tab}?limit=100&${key}=${encodeURIComponent(find)}`,
      undefined,
      adminToken
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.data.items;
  };

  const detail = async (tab: Tab, id: string): Promise<Saved> => {
    const res = await apiRequestRaw<{ data: Saved }>(
      "GET",
      `/api/admin/${tab}/${id}`,
      undefined,
      adminToken
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data.data;
  };

  const post = (path: string, items: unknown, token: string | undefined) =>
    apiRequestRaw<{
      data?: { statuses?: string[]; ids?: string[] };
      statuses?: string[];
      invalidRows?: number[];
    }>("POST", `/api/admin/${path}`, { items }, token);

  const isOurs = (r: Saved) =>
    [
      r.notes,
      r.description,
      r.reference,
      r.vendorOrderRef,
      r.invoiceNumber,
    ].some((text) => text?.includes(run));

  const menuItem = (page: Page, title: string) =>
    page.getByRole("menuitem").filter({
      has: page.getByText(title, { exact: true }),
    });

  const openMenu = async (page: Page) => {
    await page
      .getByRole("button", { name: "Add Expense", exact: true })
      .click({ timeout: 30_000 });
  };

  /** Gives the open import dialog a file. */
  const choose = (
    dialog: Locator,
    file: Parameters<Locator["setInputFiles"]>[0]
  ) => dialog.locator('input[type="file"]').first().setInputFiles(file);

  const addButton = (dialog: Locator) =>
    dialog.getByRole("button", { name: /^Add \d+ records? \(/ });

  test.beforeAll(async () => {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    adminToken = (await apiLogin(ADMIN_EMAIL, ADMIN_PASSWORD)).accessToken;
    released = await probeExpenseImport(adminToken);
  });

  test.afterAll(async () => {
    if (!released) return;
    const left: string[] = [];
    for (const tab of TABS) {
      for (const record of await list(tab)) {
        // Only what these tests made: the vendor name is theirs alone.
        if (record.vendor !== VENDOR) continue;
        if (!isOurs(record) && !oldEnoughToSweep(record.createdAt)) continue;
        const res = await apiRequestRaw(
          "DELETE",
          `/api/admin/${tab}/${record.id}`,
          undefined,
          adminToken
        );
        // 404: another run swept it first.
        if (res.status !== 200 && res.status !== 404)
          left.push(`${tab}/${record.id}: ${res.status}`);
      }
    }
    // Left behind, these would count as real spending in HQ's numbers.
    expect(left).toEqual([]);
  });

  test.beforeEach(async () => {
    requireRelease("expenseImport", released);
    await allure.label("feature", "HQ — Expenses");
    await allure.label("severity", "normal");
  });

  test.afterEach(async () => {
    await session?.context.close();
    session = null;
  });

  test("TC-2570: the Add Expense menu opens each way to add", async ({
    browser,
  }) => {
    const page = await openTab(browser);
    const dialogs: [string, string][] = [
      ["One expense", "Add Expense"],
      ["Several expenses", "Add several expenses"],
      ["Repeats every month", "Add an expense that repeats every month"],
      ["Expenses from a file", "Add expenses from a file"],
    ];
    for (const [choice, title] of dialogs) {
      await allure.step(choice, async () => {
        await openMenu(page);
        await menuItem(page, choice).click();
        const dialog = page.getByRole("dialog");
        await expect(
          dialog.getByRole("heading", { name: title, exact: true })
        ).toBeVisible();
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(dialog).toBeHidden();
      });
    }

    await allure.step("Bills open on the Vendor Invoices tab", async () => {
      await openMenu(page);
      await menuItem(page, "Bills with several items from a file").click();
      const importTitle = page.getByRole("heading", {
        name: "Add bills with several items from a file",
      });
      await expect(importTitle).toBeVisible();
      await expect(page).toHaveURL(/sub=vendor-invoices/);

      await page.goto(SCREEN, { waitUntil: "domcontentloaded" });
      await openMenu(page);
      await menuItem(page, "Bill with several items").click();
      // The empty form offers the file too.
      await page.getByRole("button", { name: "Add from a file" }).click();
      await expect(importTitle).toBeVisible();
    });
  });

  test("TC-2571: expenses from a file, one year of two, with a receipt", async ({
    browser,
  }) => {
    const page = await openTab(browser);
    const first = baseCents;
    const second = baseCents + 111;
    const file = csvFile("expenses.csv", [
      "Vendor,Date,Total paid,Category,Description,Tax included,Invoice number,Notes,Receipt file name",
      `${VENDOR},2025-11-03,${dollars(baseCents + 7)},SOFTWARE,Last year ${run},,E-${run}-0,,`,
      `${VENDOR},2026-02-03,${dollars(first)},,Plan ${run},1.50,E-${run}-1,,receipt-${run}.pdf`,
      `${VENDOR},2026-03-03,${dollars(second)},,Plan ${run},,E-${run}-2,,`,
    ]);

    await openMenu(page);
    await menuItem(page, "Expenses from a file").click();
    const dialog = page.getByRole("dialog");

    await allure.step("The template as downloaded adds nothing", async () => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        dialog.getByRole("button", { name: "Download template" }).click(),
      ]);
      const template = await readFile(await download.path(), "utf8");
      expect(template).toContain("Total paid");
      await choose(dialog, csvFile("template.csv", [template]));
      await expect(dialog.getByRole("alert")).toContainText(
        "There are no rows to add in that file"
      );
    });

    await allure.step("No year is picked for you", async () => {
      await choose(dialog, file);
      await expect(
        dialog.getByText(/records from more than one year: 2025, 2026/)
      ).toBeVisible();
      await expect(addButton(dialog)).toBeDisabled();
      await dialog.getByRole("checkbox", { name: /^2026:/ }).check();
      await expect(dialog.getByText("2 rows need fixing first.")).toBeVisible();
    });

    await allure.step("Fill in the missing category", async () => {
      await dialog.locator("#fill-category").click();
      await page.getByRole("option", { name: "Software" }).click();
      await dialog.getByRole("button", { name: "Fill blanks" }).click();
      await expect(addButton(dialog)).toHaveText(
        `Add 2 records (${shown(first + second)})`
      );
      await expect(addButton(dialog)).toBeEnabled();
    });

    await allure.step("The receipt finds its row, then save", async () => {
      await dialog
        .locator('label:has-text("Add receipts") input[type="file"]')
        .setInputFiles({
          name: `receipt-${run}.pdf`,
          mimeType: "application/pdf",
          buffer: PDF,
        });
      await expect(dialog.getByText("1 of 2 have a receipt")).toBeVisible();
      await addButton(dialog).click();
      await expect(page.getByText("2 records added.")).toBeVisible({
        timeout: 30_000,
      });
      await expect(dialog).toBeHidden();
    });

    await allure.step("Saved on the day it was paid, before tax", async () => {
      const saved = await list("expenses", `E-${run}`);
      expect(saved.map((e) => e.reference).sort()).toEqual([
        `E-${run}-1`,
        `E-${run}-2`,
      ]);
      const plan = saved.find((e) => e.reference === `E-${run}-1`);
      expect(plan).toMatchObject({ category: "SOFTWARE", taxAmount: 1.5 });
      expect(plan?.amount).toBeCloseTo((first - 150) / 100, 2);
      expect(plan?.expenseDate).toContain("2026-02-03");

      const { documents } = await detail("expenses", plan?.id ?? "");
      expect(documents?.map((d) => d.originalName)).toEqual([
        `receipt-${run}.pdf`,
      ]);
      // The file itself is in storage, not only its name.
      const stored = await fetch(documents?.[0]?.url ?? "");
      expect(stored.status).toBe(200);
      expect(Buffer.from(await stored.arrayBuffer()).equals(PDF)).toBe(true);
    });

    await allure.step("The same file again adds nothing", async () => {
      await openMenu(page);
      await menuItem(page, "Expenses from a file").click();
      await choose(dialog, file);
      const year = dialog.getByRole("checkbox", { name: /^2026:/ });
      await year.check();
      await dialog.locator("#fill-category").click();
      await page.getByRole("option", { name: "Software" }).click();
      await dialog.getByRole("button", { name: "Fill blanks" }).click();
      await expect(
        dialog.getByText("Already added", { exact: true })
      ).toHaveCount(2);
      await expect(addButton(dialog)).toBeDisabled();
    });
  });

  test("TC-2572: lines with one invoice number become one bill", async ({
    browser,
  }) => {
    const page = await openTab(browser, "&sub=vendor-invoices");
    const number = `B-${run}`;
    // 2.5 hours, minus a discount, plus tax.
    const total = baseCents - 500 + 83;
    await page
      .getByRole("button", { name: "Upload file" })
      .click({ timeout: 30_000 });
    const dialog = page.getByRole("dialog");
    await choose(
      dialog,
      csvFile("bills.csv", [
        "Vendor,Invoice date,Invoice number,Category,Item,Line type,Quantity,Line total,Paid,Notes,Receipt file name",
        `${VENDOR},2026-04-15,${number},OFFICE,Design hours,ITEM,2.5,${dollars(baseCents)},YES,,`,
        `${VENDOR},2026-04-15,${number},OFFICE,Discount,ITEM,,-5.00,YES,,`,
        `${VENDOR},2026-04-15,${number},OFFICE,Sales tax,TAX,,0.83,YES,,`,
        `${VENDOR},2026-04-16,${number}-OPEN,OFFICE,Paper,ITEM,3,${dollars(baseCents + 9)},NO,,`,
      ])
    );
    await expect(
      dialog.getByText(
        `${VENDOR}, invoice ${number}: 3 lines, ${shown(total)}`,
        { exact: true }
      )
    ).toBeVisible();
    await expect(addButton(dialog)).toHaveText(
      `Add 2 records (${shown(total + baseCents + 9)})`
    );
    await addButton(dialog).click();
    await expect(page.getByText("2 records added.")).toBeVisible();

    const bills = await list("vendor-invoices", number);
    expect(bills).toHaveLength(2);
    const bill = await detail(
      "vendor-invoices",
      bills.find((b) => b.invoiceNumber === number)?.id ?? ""
    );
    expect(bill).toMatchObject({ status: "PAID" });
    expect(bill.totalAmount).toBeCloseTo(total / 100, 2);
    expect(bill.paidAmount).toBeCloseTo(total / 100, 2);
    expect(bill.invoiceDate).toContain("2026-04-15");
    expect(bill.lines).toHaveLength(3);
    expect(bill.lines?.map((l) => Number(l.quantity))).toContain(2.5);
    expect(bill.payments?.[0]?.paymentDate).toContain("2026-04-15");
    expect(
      bills.find((b) => b.invoiceNumber === `${number}-OPEN`)
    ).toMatchObject({ status: "PENDING", paidAmount: 0 });
  });

  test("TC-2573: print orders from a file", async ({ browser }) => {
    const page = await openTab(browser, "&sub=print-orders");
    await page
      .getByRole("button", { name: "Upload file" })
      .click({ timeout: 30_000 });
    const dialog = page.getByRole("dialog");
    await choose(
      dialog,
      csvFile("print.csv", [
        "Vendor,Date,Total paid,Item type,Quantity,Shipping included,Tax included,Invoice number,Status,Notes,Receipt file name",
        `${VENDOR},2026-05-02,${dollars(baseCents)},FLYER,500,6.00,4.00,P-${run},,,`,
      ])
    );
    await expect(addButton(dialog)).toHaveText(
      `Add 1 record (${shown(baseCents)})`
    );
    await addButton(dialog).click();
    await expect(page.getByText("1 record added.")).toBeVisible();

    const [order] = await list("print-orders", `P-${run}`);
    expect(order).toMatchObject({
      quantity: 500,
      shippingCost: 6,
      taxCost: 4,
      status: "DELIVERED",
    });
    expect(order?.totalCost).toBeCloseTo((baseCents - 1_000) / 100, 2);
  });

  test("TC-2574: repeats are caught in every tab, and a bad row saves nothing", async () => {
    const expense = (over: object = {}) => ({
      vendor: VENDOR,
      date: "2026-06-01",
      totalCents: baseCents + 21,
      taxCents: 0,
      category: "SOFTWARE",
      description: `Repeat check ${run}`,
      reference: `R-${run}`,
      ...over,
    });

    await allure.step("One bad row: nothing is saved", async () => {
      const res = await post(
        "expenses/import",
        [expense(), expense({ date: "", reference: `R-${run}-bad` })],
        adminToken
      );
      expect(res.status).toBe(400);
      expect(res.data.invalidRows).toEqual([1]);
      expect(await list("expenses", `R-${run}`)).toHaveLength(0);
    });

    await allure.step("The name typed differently is one vendor", async () => {
      const res = await post(
        "expenses/import",
        [expense({ vendor: VENDOR.toUpperCase() })],
        adminToken
      );
      expect(res.status, JSON.stringify(res.data)).toBe(201);
      const [saved] = await list("expenses", `R-${run}`);
      expect(saved?.vendor).toBe(VENDOR);
    });

    await allure.step("Refused as a bill and as a print order", async () => {
      const bill = await post(
        "vendor-invoices/import/check",
        [
          {
            vendor: VENDOR,
            date: "2026-06-09",
            reference: `r-${run}`,
            category: "OFFICE",
            paid: true,
            lines: [
              {
                lineType: "ITEM",
                description: "Paper",
                quantity: 1,
                totalCents: 900,
              },
            ],
          },
        ],
        adminToken
      );
      expect(bill.data.data?.statuses).toEqual(["DUPLICATE"]);
      const print = await post(
        "print-orders/import/check",
        [
          {
            vendor: VENDOR,
            date: "2026-06-09",
            totalCents: 900,
            itemType: "FLYER",
            quantity: 5,
            status: "DELIVERED",
            reference: `R-${run}`,
          },
        ],
        adminToken
      );
      expect(print.data.data?.statuses).toEqual(["DUPLICATE"]);
    });

    await allure.step("A maybe-repeat is added only with a yes", async () => {
      const maybe = expense({ reference: `R-${run}-other` });
      const refused = await post("expenses/import", [maybe], adminToken);
      expect(refused.status).toBe(409);
      expect(refused.data.statuses).toEqual(["POSSIBLE"]);
      const added = await post(
        "expenses/import",
        [{ ...maybe, allowDuplicate: true }],
        adminToken
      );
      expect(added.status).toBe(201);
    });
  });

  test("TC-2575: Edit shows the saved files and can delete one", async ({
    browser,
  }) => {
    const reference = `F-${run}`;
    const fileName = `saved-${run}.pdf`;
    const page = await openTab(browser);
    const dialog = page.getByRole("dialog");
    const added = await post(
      "expenses/import",
      [
        {
          vendor: VENDOR,
          date: "2026-07-01",
          totalCents: baseCents + 31,
          taxCents: 0,
          category: "OFFICE",
          description: `Saved file ${run}`,
          reference,
        },
      ],
      adminToken
    );
    expect(added.status, JSON.stringify(added.data)).toBe(201);
    const id = added.data.data?.ids?.[0] ?? "";

    const openEdit = async () => {
      await page
        .getByPlaceholder("Search vendor or invoice number...")
        .fill(reference);
      const row = page.locator(".MuiDataGrid-row");
      await expect(row).toHaveCount(1);
      await row.getByRole("button").last().click();
      await page.getByRole("menuitem", { name: "Edit" }).click();
      await expect(
        dialog.getByRole("heading", { name: "Edit Expense" })
      ).toBeVisible();
    };

    await openEdit();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: fileName,
      mimeType: "application/pdf",
      buffer: PDF,
    });
    await dialog.getByRole("button", { name: "Update" }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    await openEdit();
    await expect(dialog.getByText(fileName)).toBeVisible();
    await expect(
      dialog.getByRole("link", { name: "Open file" })
    ).toHaveAttribute("href", /^https?:\/\//);

    await dialog.getByRole("button", { name: "Delete file" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Document deleted")).toBeVisible();
    await expect(dialog.getByText(fileName)).toBeHidden();
    expect((await detail("expenses", id)).documents).toEqual([]);
  });

  test("TC-2576: unticking a month clears its amount", async ({ browser }) => {
    const page = await openTab(browser);
    await openMenu(page);
    await menuItem(page, "Repeats every month").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Default amount before tax ($)").fill("12.50");
    await dialog.getByRole("button", { name: "Every month" }).click();
    await expect(dialog.getByText("12 expenses · total $150.00")).toBeVisible();

    // January: the first month's box and the amount beside it.
    const january = dialog.getByText("Jan", { exact: true }).locator("..");
    await expect(january.getByRole("textbox")).toHaveValue("12.50");
    await january.getByRole("checkbox").uncheck();
    await expect(january.getByRole("textbox")).toHaveValue("");
    await expect(dialog.getByText("11 expenses · total $137.50")).toBeVisible();
  });

  test("TC-2577: only HQ can add from a file", async () => {
    const email = `auto-expense-owner-${run}@${process.env.TEST_EMAIL_DOMAIN ?? "demomailtrap.co"}`;
    const password = `Automation!Owner-${run}`;
    recordUserForCleanup(email);
    await adminCreateUser(adminToken, {
      firstName: "Auto",
      lastName: "ExpenseOwner",
      email,
      password,
      role: "OWNER",
    });
    const ownerToken = (await apiLogin(email, password)).accessToken;
    for (const tab of TABS) {
      for (const path of [`${tab}/import`, `${tab}/import/check`]) {
        expect((await post(path, [{}], ownerToken)).status, path).toBe(403);
        expect((await post(path, [{}], undefined)).status, path).toBe(401);
      }
    }
  });
});
