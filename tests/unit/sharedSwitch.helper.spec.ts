import * as fs from "fs";
import { test, expect } from "@playwright/test";
import { earlierValueFile, holdSharedSwitch } from "../../utils/sharedSwitch";

const fakeSwitch = (start: boolean) => {
  const state = { on: start, broken: false };
  const name = `unit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const hold = () =>
    holdSharedSwitch({
      name,
      waitMs: 10_000,
      read: async () => state.on,
      write: async (on) => {
        if (state.broken) throw new Error("the backend is down");
        state.on = on;
      },
    });
  return { state, name, hold };
};

test.describe("sharedSwitch: an environment-wide switch is put back", () => {
  for (const earlier of [true, false]) {
    test(`release puts back ${earlier}`, async () => {
      const { state, name, hold } = fakeSwitch(earlier);
      const held = await hold();
      await held.set(!earlier);
      expect(state.on).toBe(!earlier);
      await held.release();
      expect(state.on).toBe(earlier);
      expect(fs.existsSync(earlierValueFile(name))).toBe(false);
      // A second release must not undo what someone else did since.
      state.on = !earlier;
      await held.release();
      expect(state.on).toBe(!earlier);
    });
  }

  test("the next file waits, and sees the restored value", async () => {
    const { state, hold } = fakeSwitch(false);
    const first = await hold();
    await first.set(true);
    let entered = false;
    const second = hold().then((h) => {
      entered = true;
      return h;
    });
    await new Promise((r) => setTimeout(r, 1_200));
    expect(entered, "held by the first").toBe(false);
    await first.release();
    const held = await second;
    expect(state.on).toBe(false);
    await held.release();
  });

  test("a restore that failed is finished by the next holder", async () => {
    const { state, hold } = fakeSwitch(false);
    const first = await hold();
    await first.set(true);
    state.broken = true;
    await expect(first.release()).rejects.toThrow("the backend is down");
    expect(state.on, "left on by the dead run").toBe(true);

    state.broken = false;
    const next = await hold();
    await next.release();
    expect(state.on, "the value before the dead run").toBe(false);
  });
});
