/**
 * Which leftover rows a teardown sweep may delete.
 *
 * globalTeardown sweeps the seed restaurant by NAME ("Automation Items",
 * "Test Starters …", AUTO* coupons and deals) to clear what interrupted runs
 * left behind. Two runs can overlap on QA (a CI run and a local run, or two
 * local runs), and a name cannot tell this run's leftovers from the other
 * run's live data: on 2026-11-29 a local run's teardown deleted the seed menu
 * item under a full CI run and 57 tests failed on "item no longer available".
 *
 * So a sweep only takes rows older than any run can still be: the CI job limit
 * is 180 minutes, the sweep waits 4 hours. What a run creates itself it deletes
 * by id; what it leaves behind, a later run sweeps.
 */
export const SWEEP_MIN_AGE_MS = 4 * 60 * 60 * 1000;

/**
 * True when a row is old enough that no run can still be using it. A row with
 * no readable creation date is swept, as before the rule (the backend sends
 * `createdAt` on menu categories, coupons and deals).
 */
export function oldEnoughToSweep(
  createdAt: string | Date | null | undefined,
  now: number = Date.now(),
  minAgeMs: number = SWEEP_MIN_AGE_MS
): boolean {
  if (!createdAt) return true;
  const at = new Date(createdAt).getTime();
  if (Number.isNaN(at)) return true;
  return now - at >= minAgeMs;
}
