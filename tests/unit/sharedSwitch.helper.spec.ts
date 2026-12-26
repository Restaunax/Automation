import * as fs from "fs";
import { test, expect } from "@playwright/test";
import {
  earlierValueFile,
  holdSharedSwitch,
  RECOVERY_MS,
} from "../../utils/sharedSwitch";

const fakeSwitch = (start: boolean) => {
  const state = { on: start, broken: false, writes: 0 };
  /** A change by anyone, this run or a person in HQ. */
  const change = (on: boolean) => {
    state.on = on;
    state.writes++;
  };
  const name = `unit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const hold = () =>
    holdSharedSwitch({
      name,
      waitMs: 10_000,
      read: async () => ({ on: state.on, stamp: String(state.writes) }),
      write: async (on) => {
        if (state.broken) throw new Error("the backend is down");
        change(on);
      },
    });
  /** A run that is killed after switching to `on`: only its note stays. */
  const diesAfter = async (on: boolean) => {
    const held = await hold();
    await held.set(on);
    const note = fs.readFileSync(earlierValueFile(name), "utf8");
    await held.release();
    change(on);
    const left = { ...JSON.parse(note), stamp: String(state.writes) };
    fs.writeFileSync(earlierValueFile(name), JSON.stringify(left));
    return left as { on: boolean; stamp: string; at: number };
  };
  return { state, name, hold, change, diesAfter };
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

  test("a killed run's value is put back by the next holder", async () => {
    const { state, name, hold, diesAfter } = fakeSwitch(false);
    await diesAfter(true);
    expect(state.on).toBe(true);
    await (await hold()).release();
    expect(state.on).toBe(false);
    expect(fs.existsSync(earlierValueFile(name))).toBe(false);
  });

  test("switched on by someone after a killed run: it stays on", async () => {
    const { state, hold, change, diesAfter } = fakeSwitch(false);
    await diesAfter(true);
    change(false);
    change(true);
    const held = await hold();
    await held.set(false);
    await held.release();
    expect(state.on).toBe(true);
  });

  test("an old note is not used, even if nobody changed it since", async () => {
    const { state, name, hold, diesAfter } = fakeSwitch(false);
    const left = await diesAfter(true);
    fs.writeFileSync(
      earlierValueFile(name),
      JSON.stringify({ ...left, at: Date.now() - RECOVERY_MS - 1_000 })
    );
    await (await hold()).release();
    expect(state.on).toBe(true);
  });

  test("changed by someone during the run: release leaves it", async () => {
    const { state, hold, change } = fakeSwitch(false);
    const held = await hold();
    await held.set(true);
    change(false);
    change(true);
    await held.release();
    expect(state.on).toBe(true);
  });
});
