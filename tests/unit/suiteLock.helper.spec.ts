import * as fs from "fs";
import * as os from "os";
import * as path from "path";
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

  test("a holder that is still running never looks stale", async () => {
    const name = `unit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const release = await acquireSuiteLock(name, 1_000, 50);
    const dir = path.join(os.tmpdir(), "restaunax-e2e-locks", name);
    const hourAgo = new Date(Date.now() - 3_600_000);
    fs.utimesSync(dir, hourAgo, hourAgo);
    await expect
      .poll(() => Date.now() - fs.statSync(dir).mtimeMs)
      .toBeLessThan(60_000);
    release();
    expect(fs.existsSync(dir)).toBe(false);
  });
});
