import { test, expect } from "@playwright/test";
import { oldEnoughToSweep, SWEEP_MIN_AGE_MS } from "../../utils/sweepAge";

const NOW = Date.parse("2026-11-29T20:00:00Z");

test.describe("sweepAge: a teardown sweep leaves a live run's data alone", () => {
  test("a row another run made a few minutes ago is kept", () => {
    expect(oldEnoughToSweep("2026-11-29T19:45:00Z", NOW)).toBe(false);
  });

  test("a row from just inside the window is kept, at the window it is swept", () => {
    expect(oldEnoughToSweep(new Date(NOW - SWEEP_MIN_AGE_MS + 1), NOW)).toBe(
      false
    );
    expect(oldEnoughToSweep(new Date(NOW - SWEEP_MIN_AGE_MS), NOW)).toBe(true);
  });

  test("a leftover from yesterday is swept", () => {
    expect(oldEnoughToSweep("2026-11-28T06:00:00Z", NOW)).toBe(true);
  });

  test("a row with no readable date is swept, as before the rule", () => {
    expect(oldEnoughToSweep(undefined, NOW)).toBe(true);
    expect(oldEnoughToSweep(null, NOW)).toBe(true);
    expect(oldEnoughToSweep("not a date", NOW)).toBe(true);
  });

  test("the window is longer than the CI job limit (180 minutes)", () => {
    expect(SWEEP_MIN_AGE_MS).toBeGreaterThan(180 * 60 * 1000);
  });
});
