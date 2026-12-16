import { test, expect } from "@playwright/test";
import { isLocalBackend } from "../../utils/comboFoodSurfaces";

// placePaidOnlineOrder delivers Stripe's `payment_intent.succeeded` itself
// only where Stripe's own webhook cannot arrive: a backend on this machine.
test.describe("isLocalBackend", () => {
  test("a backend on this machine is local", () => {
    expect(isLocalBackend("http://localhost:9000")).toBe(true);
    expect(isLocalBackend("http://127.0.0.1:9000/")).toBe(true);
  });

  test("QA, production and lookalike hosts are not", () => {
    expect(isLocalBackend("https://api.qa.restaunax.com")).toBe(false);
    expect(isLocalBackend("https://api.restaunax.com")).toBe(false);
    expect(isLocalBackend("https://localhost.evil.example")).toBe(false);
  });

  test("a bare or empty value is not local", () => {
    expect(isLocalBackend("localhost:9000")).toBe(false);
    expect(isLocalBackend("")).toBe(false);
  });
});
