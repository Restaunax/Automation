import { test, expect } from "@playwright/test";
import { acquireSuiteLock } from "../../utils/suiteLock";

test.describe("suiteLock: one holder at a time", () => {
  test("a second taker waits until the first releases", async () => {
    const name = `unit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const release = await acquireSuiteLock(name);
    let second = false;
    const waiting = acquireSuiteLock(name, 10_000).then((r) => {
      second = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 1_500));
    expect(second, "still held by the first").toBe(false);
    release();
    (await waiting)();
    expect(second).toBe(true);
  });

  test("a lock that is never released times out with its name", async () => {
    const name = `unit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const release = await acquireSuiteLock(name);
    await expect(acquireSuiteLock(name, 1_500)).rejects.toThrow(name);
    release();
  });
});
