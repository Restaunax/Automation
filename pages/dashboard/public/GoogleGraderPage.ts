import { type Page, type Response } from "@playwright/test";
import { MARKETING_URL } from "../../../utils/testData";

/**
 * restaunax.com/grader/google on the QA marketing site (restaunax-web
 * app/grader/google/GoogleGrader.tsx). The page has no testids; its controls
 * have stable labels, so they are found by role and label.
 */
export const createGoogleGraderPage = (page: Page) => {
  const nameField = page.locator("#google-grader-name");
  const searchButton = page.getByRole("button", { name: "Search" });
  const mayCheckBox = page.getByRole("checkbox", {
    name: /I run this restaurant/,
  });
  const gradeButton = page.getByRole("button", {
    name: "Grade my Google profile",
  });
  const emailField = page.locator("#google-grader-email");
  const sendButton = page.getByRole("button", { name: "Send my full report" });
  // Next.js puts an empty role="alert" route announcer on every page.
  const alert = page.locator('[role="alert"]:not(#__next-route-announcer__)');

  /** With the private link's key, so it runs while the grader is closed. */
  const goto = async (key: string): Promise<void> => {
    await page.goto(
      `${MARKETING_URL}/grader/google?key=${encodeURIComponent(key)}`,
      { waitUntil: "domcontentloaded" }
    );
  };

  const search = async (query: string): Promise<void> => {
    await nameField.fill(query);
    await searchButton.click();
  };

  /** The search result whose name contains `name`. */
  const pickResult = async (name: string | RegExp): Promise<void> => {
    await page.getByRole("button", { name }).first().click();
  };

  /** Presses Grade and resolves with the grade response. */
  const grade = async (): Promise<Response> => {
    const response = page.waitForResponse(
      (res) =>
        res.url().includes("/api/public/grader/google/grade") &&
        res.request().method() === "POST",
      // A fresh grade on the real Google takes 5 to 30 s.
      { timeout: 120_000 }
    );
    await gradeButton.click();
    return response;
  };

  const sendReport = async (email: string): Promise<void> => {
    await emailField.fill(email);
    await sendButton.click();
  };

  return {
    goto,
    search,
    pickResult,
    grade,
    sendReport,
    nameField,
    mayCheckBox,
    gradeButton,
    emailField,
    alert,
  };
};

export type GoogleGraderPage = ReturnType<typeof createGoogleGraderPage>;
